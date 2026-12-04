import { getDriver } from '../drivers/registry.ts';
import { redact } from '../drivers/redact.ts';
import type { ChannelReading, SourceSession } from '../drivers/types.ts';
import type { SourceConfig } from '../config/schema.ts';
import type { Log } from '../log/ring.ts';
import type { ChannelCache } from './cache.ts';

export interface SourceRuntime {
  lastSuccessAt: number | null;
  lastError: { at: number; message: string } | null;
  raw: unknown;
}

interface Running {
  session: SourceSession;
  timer: NodeJS.Timeout | null;
}

const TEST_TIMEOUT_MS = 12_000;

/** Opens one session per enabled source and feeds the channel cache. */
export class SourceManager {
  private readonly cache: ChannelCache;
  private readonly log: Log;
  private readonly running = new Map<string, Running>();
  private readonly state = new Map<string, SourceRuntime>();

  constructor(cache: ChannelCache, log: Log) {
    this.cache = cache;
    this.log = log;
  }

  runtime(sourceId: string): SourceRuntime {
    return this.state.get(sourceId) ?? { lastSuccessAt: null, lastError: null, raw: null };
  }

  async sync(sources: SourceConfig[]): Promise<void> {
    const wanted = new Map(sources.filter((s) => s.enabled).map((s) => [s.id, s]));
    for (const id of [...this.running.keys()]) if (!wanted.has(id)) await this.stop(id);
    for (const source of wanted.values()) if (!this.running.has(source.id)) this.start(source);
  }

  async restart(source: SourceConfig): Promise<void> {
    await this.stop(source.id);
    if (source.enabled) this.start(source);
  }

  async stopAll(): Promise<void> {
    for (const id of [...this.running.keys()]) await this.stop(id);
  }

  private start(source: SourceConfig): void {
    const driver = getDriver(source.driver);
    if (!driver) {
      this.fail(source.id, `unknown driver ${source.driver}`);
      return;
    }
    const parsed = driver.configSchema.safeParse(source.config);
    if (!parsed.success) {
      this.fail(source.id, 'invalid configuration');
      return;
    }
    const session = driver.open(parsed.data, {
      publish: (readings: ChannelReading[], raw: unknown) => this.succeed(source.id, readings, raw),
      log: (event: string, details?: Record<string, unknown>) => this.log({ level: 'info', event, sourceId: source.id, details }),
    });
    const running: Running = { session, timer: null };
    this.running.set(source.id, running);
    if (session.read) {
      const poll = async () => {
        try {
          const { readings, raw } = await session.read!();
          if (this.running.get(source.id) === running) this.succeed(source.id, readings, raw);
        } catch (error) {
          if (this.running.get(source.id) === running) this.fail(source.id, error instanceof Error ? error.message : String(error));
        }
      };
      void poll();
      running.timer = setInterval(poll, session.pollIntervalMs ?? 30_000);
    }
  }

  private async stop(id: string): Promise<void> {
    const running = this.running.get(id);
    if (!running) return;
    this.running.delete(id);
    if (running.timer) clearInterval(running.timer);
    await running.session.close().catch(() => undefined);
    this.cache.dropSource(id);
    this.state.delete(id);
  }

  private succeed(id: string, readings: ChannelReading[], raw: unknown): void {
    const before = this.runtime(id);
    if (before.lastError) this.log({ level: 'info', event: 'source_recovered', sourceId: id });
    this.cache.put(id, readings);
    this.state.set(id, { lastSuccessAt: Date.now(), lastError: null, raw: redact(raw) });
  }

  private fail(id: string, message: string): void {
    const before = this.runtime(id);
    if (before.lastError?.message !== message) this.log({ level: 'warn', event: 'source_failed', sourceId: id, details: { message } });
    this.state.set(id, { ...before, lastError: { at: Date.now(), message } });
  }
}

/** One read with a config that is not saved yet, for the "test" button. */
export async function testSource(driverId: string, config: unknown): Promise<{ readings: ChannelReading[]; raw: unknown }> {
  const driver = getDriver(driverId);
  if (!driver) throw new Error(`unknown driver ${driverId}`);
  const parsed = driver.configSchema.parse(config);
  let pushed: { readings: ChannelReading[]; raw: unknown } | null = null;
  const session = driver.open(parsed, {
    publish: (readings, raw) => { pushed = { readings, raw }; },
    log: () => {},
  });
  try {
    if (session.read) {
      const result = await session.read();
      return { readings: result.readings, raw: redact(result.raw) };
    }
    const started = Date.now();
    while (pushed === null && Date.now() - started < TEST_TIMEOUT_MS) await new Promise((r) => setTimeout(r, 250));
    if (pushed === null) throw new Error('no message within 12 s');
    const got = pushed as { readings: ChannelReading[]; raw: unknown };
    return { readings: got.readings, raw: redact(got.raw) };
  } finally {
    await session.close().catch(() => undefined);
  }
}
