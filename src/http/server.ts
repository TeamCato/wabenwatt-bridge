import cookie from '@fastify/cookie';
import { REPORT_INTERVAL } from '../shared.ts';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { hashPassword, MIN_PASSWORD_LENGTH, verifyPassword } from '../auth/password.ts';
import { SessionStore } from '../auth/sessions.ts';
import { mappingSchema } from '../config/schema.ts';
import { DRIVERS, getDriver } from '../drivers/registry.ts';
import type { SourceCandidate } from '../drivers/types.ts';
import type { LogRing } from '../log/ring.ts';
import { Bridge, UserError } from '../runtime/bridge.ts';
import type { Linker } from '../runtime/link.ts';
import { testSource } from '../runtime/sources.ts';
import { VERSION } from '../version.ts';
import { UpdateCheck } from './update-check.ts';

const COOKIE = 'wbb_session';
const DISCOVERY_TIMEOUT_MS = 3_000;

export interface ServerOptions {
  bridge: Bridge;
  linker: Linker;
  logs: LogRing;
  webRoot: string | null;
}

export async function buildServer(options: ServerOptions): Promise<FastifyInstance> {
  const { bridge, linker, logs } = options;
  const sessions = new SessionStore();
  const updates = new UpdateCheck();
  const app = Fastify({ logger: false, bodyLimit: 256 * 1024 });
  await app.register(cookie);

  // Login attempts: 10 per minute and IP, enough for typos, too few to guess.
  const attempts = new Map<string, number[]>();
  const tooMany = (ip: string) => {
    const now = Date.now();
    const recent = (attempts.get(ip) ?? []).filter((t) => t > now - 60_000);
    attempts.set(ip, [...recent, now]);
    return recent.length >= 10;
  };

  const authed = (req: FastifyRequest) => sessions.valid(req.cookies[COOKIE]);
  const startSession = (reply: FastifyReply) => {
    reply.setCookie(COOKIE, sessions.create(), { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 30 * 24 * 3600 });
  };

  app.setErrorHandler((error, _req, reply) => {
    if (error instanceof UserError) return reply.code(422).send({ error: { code: error.code, message: error.message } });
    if (error instanceof z.ZodError) return reply.code(400).send({ error: { code: 'invalid_request', message: error.issues[0]?.message ?? 'invalid' } });
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) logs.log({ level: 'error', event: 'http_error', details: { message: (error as Error).message } });
    return reply.code(status).send({ error: { code: 'error', message: (error as Error).message } });
  });

  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0] ?? '';
    if (!path.startsWith('/api/')) return;
    const open = ['/api/session', '/api/setup/password', '/api/meta'];
    if (open.includes(path)) return;
    if (!authed(req)) return reply.code(401).send({ error: { code: 'unauthorized', message: 'login required' } });
  });

  app.get('/healthz', async (_req, reply) => {
    const config = bridge.current;
    const sources = config.sources.filter((s) => s.enabled);
    const healthy = sources.every((s) => bridge.sources.runtime(s.id).lastError === null);
    return reply.code(healthy ? 200 : 503).send({ ok: healthy, version: VERSION });
  });

  // Unauthenticated: just enough for the login screen.
  app.get('/api/meta', async (req) => ({
    version: VERSION,
    passwordSet: bridge.current.passwordHash !== null,
    authenticated: authed(req),
    language: bridge.current.language,
  }));

  app.post('/api/setup/password', async (req, reply) => {
    const body = z.object({ password: z.string().min(MIN_PASSWORD_LENGTH), language: z.enum(['de', 'en']).optional() }).parse(req.body);
    if (bridge.current.passwordHash !== null) return reply.code(409).send({ error: { code: 'password_set', message: 'password already set' } });
    const hash = await hashPassword(body.password);
    await bridge.update((c) => ({ ...c, passwordHash: hash, language: body.language ?? c.language }));
    startSession(reply);
    return { ok: true };
  });

  app.post('/api/session', async (req, reply) => {
    const body = z.object({ password: z.string() }).parse(req.body);
    if (tooMany(req.ip)) return reply.code(429).send({ error: { code: 'rate_limited', message: 'too many attempts' } });
    const hash = bridge.current.passwordHash;
    if (!hash || !(await verifyPassword(body.password, hash))) return reply.code(401).send({ error: { code: 'wrong_password', message: 'wrong password' } });
    startSession(reply);
    return { ok: true };
  });

  app.delete('/api/session', async (req, reply) => {
    sessions.destroy(req.cookies[COOKIE]);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/status', async () => {
    const config = bridge.current;
    void updates.maybeCheck(config.updateCheck);
    return {
      version: VERSION,
      language: config.language,
      setupCompleted: config.setupCompleted,
      reportIntervalSeconds: config.reportIntervalSeconds,
      updateCheck: config.updateCheck,
      update: config.updateCheck ? updates.current() : null,
      clientUnsupported: bridge.isClientUnsupported,
      devices: bridge.deviceViews(),
      sources: bridge.sourceViews(),
      link: linker.linkView,
      pairing: linker.pairingView,
    };
  });

  // Pairing with Wabenwatt (docs/70 on wabenwatt.de).
  app.post('/api/link/pairing', async () => linker.startPairing());
  app.delete('/api/link/pairing', async () => {
    linker.cancelPairing();
    return { ok: true };
  });
  app.post('/api/link/sync', async () => {
    await linker.sync();
    return { ok: true, link: linker.linkView };
  });
  app.delete('/api/link', async () => {
    await linker.unlink();
    return { ok: true };
  });

  app.get('/api/drivers', async () =>
    Object.values(DRIVERS).map((d) => ({ id: d.id, label: d.label, how: d.how, fields: d.fields, notice: d.notice ?? null, discoverable: Boolean(d.discover) })),
  );

  app.get('/api/discover', async () => {
    const known = new Set(bridge.current.sources.map((s) => `${s.driver}:${getDriver(s.driver)?.describe(s.config) ?? ''}`));
    const results: SourceCandidate[] = [];
    await Promise.all(
      Object.values(DRIVERS).map(async (d) => {
        if (!d.discover) return;
        try {
          results.push(...(await d.discover({ timeoutMs: DISCOVERY_TIMEOUT_MS })));
        } catch {
          // Discovery is best effort (no host network, firewall).
        }
      }),
    );
    return results.map((c) => ({ ...c, added: known.has(`${c.driver}:${getDriver(c.driver)?.describe(c.config) ?? ''}`) }));
  });

  const sourceInput = z.object({ driver: z.string(), name: z.string().min(1).max(80), config: z.record(z.string(), z.unknown()) });

  app.post('/api/sources/test', async (req) => {
    const body = sourceInput.omit({ name: true }).parse(req.body);
    try {
      const result = await testSource(body.driver, body.config);
      return { ok: true, channels: result.readings.map((r) => ({ ...r, measuredAt: r.measuredAt.getTime() })), raw: result.raw };
    } catch (error) {
      return { ok: false, message: error instanceof z.ZodError ? 'invalid_config' : error instanceof Error ? error.message : String(error) };
    }
  });

  app.post('/api/sources', async (req) => bridge.addSource(sourceInput.parse(req.body)));
  app.put('/api/sources/:id', async (req) => {
    const { id } = req.params as { id: string };
    const body = z.object({ name: z.string().min(1).max(80).optional(), enabled: z.boolean().optional(), config: z.record(z.string(), z.unknown()).optional() }).parse(req.body);
    return bridge.updateSource(id, body);
  });
  app.delete('/api/sources/:id', async (req) => {
    await bridge.removeSource((req.params as { id: string }).id);
    return { ok: true };
  });
  app.get('/api/sources/:id/raw', async (req) => ({ raw: bridge.sourceRaw((req.params as { id: string }).id) }));

  app.post('/api/devices', async (req) => {
    const body = z.object({ token: z.string().min(8).max(200) }).parse(req.body);
    return bridge.addDevice(body.token).then((d) => ({ id: d.id, info: d.info }));
  });
  app.put('/api/devices/:id/token', async (req) => {
    const body = z.object({ token: z.string().min(8).max(200) }).parse(req.body);
    await bridge.replaceToken((req.params as { id: string }).id, body.token);
    return { ok: true };
  });
  app.post('/api/devices/:id/refresh', async (req) => {
    await bridge.refreshInfo((req.params as { id: string }).id);
    return { ok: true };
  });
  app.put('/api/devices/:id/mapping', async (req) => {
    const body = z.object({ mapping: mappingSchema.nullable() }).parse(req.body);
    await bridge.setMapping((req.params as { id: string }).id, body.mapping);
    return { ok: true };
  });
  app.post('/api/devices/:id/preview', async (req) => {
    const body = z.object({ mapping: mappingSchema }).parse(req.body);
    return bridge.preview((req.params as { id: string }).id, body.mapping);
  });
  app.get('/api/devices/:id/suggest', async (req) => ({ mapping: bridge.suggest((req.params as { id: string }).id) }));
  app.put('/api/devices/:id/enabled', async (req) => {
    const body = z.object({ enabled: z.boolean() }).parse(req.body);
    await bridge.setDeviceEnabled((req.params as { id: string }).id, body.enabled);
    return { ok: true };
  });
  app.delete('/api/devices/:id', async (req) => {
    await bridge.removeDevice((req.params as { id: string }).id);
    return { ok: true };
  });

  app.put('/api/settings', async (req) => {
    const body = z
      .object({
        language: z.enum(['de', 'en']).optional(),
        reportIntervalSeconds: z.number().int().min(REPORT_INTERVAL.min).max(REPORT_INTERVAL.max).optional(),
        updateCheck: z.boolean().optional(),
        setupCompleted: z.boolean().optional(),
      })
      .parse(req.body);
    await bridge.update((c) => ({ ...c, ...Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)) }));
    await bridge.settingsChanged();
    return { ok: true };
  });

  app.post('/api/settings/password', async (req, reply) => {
    const body = z.object({ current: z.string(), next: z.string().min(MIN_PASSWORD_LENGTH) }).parse(req.body);
    const hash = bridge.current.passwordHash;
    if (!hash || !(await verifyPassword(body.current, hash))) return reply.code(422).send({ error: { code: 'wrong_password', message: 'wrong password' } });
    const nextHash = await hashPassword(body.next);
    await bridge.update((c) => ({ ...c, passwordHash: nextHash }));
    sessions.destroyAll();
    startSession(reply);
    return { ok: true };
  });

  app.post('/api/client-unsupported/retry', async () => {
    await bridge.clearClientUnsupported();
    return { ok: true };
  });

  app.get('/api/log', async () => logs.list());

  // For a Discord post: everything that helps debugging, nothing secret.
  app.get('/api/diagnostics', async (_req, reply) => {
    const config = bridge.current;
    reply.header('content-disposition', `attachment; filename="wabenwatt-bridge-diagnose-${new Date().toISOString().slice(0, 10)}.json"`);
    return {
      version: VERSION,
      node: process.version,
      createdAt: new Date().toISOString(),
      config: {
        reportIntervalSeconds: config.reportIntervalSeconds,
        // Never the bridge key (docs/70): only what helps debugging.
        link: config.link
          ? { persistent: config.link.key !== null, autoAdopt: config.link.autoAdopt, lastSyncAt: config.link.lastSyncAt, revoked: config.link.revokedAt !== null }
          : null,
        sources: config.sources.map((s) => ({ driver: s.driver, enabled: s.enabled, address: getDriver(s.driver)?.describe(s.config) })),
        devices: config.devices.map((d) => ({ type: d.info.deviceType, info: { ...d.info, siteId: undefined, siteName: undefined }, mapping: d.mapping, enabled: d.enabled, paired: Boolean(d.wabenwattId) })),
      },
      devices: bridge.deviceViews().map((d) => ({ ...d, tokenHint: undefined })),
      sources: bridge.sourceViews().map((s) => ({ ...s, config: undefined })),
      log: logs.list(),
    };
  });

  if (options.webRoot && existsSync(options.webRoot)) {
    await app.register(fastifyStatic, { root: options.webRoot, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: { code: 'not_found', message: 'not found' } });
      return reply.sendFile('index.html');
    });
  }

  return app;
}
