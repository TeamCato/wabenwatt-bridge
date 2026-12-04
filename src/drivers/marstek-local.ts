import { createSocket, type Socket } from 'node:dgram';
import { z } from 'zod';
import { toNumber } from './jsonpath.ts';
import type { ChannelReading, SourceCandidate, SourceDriver } from './types.ts';
import type { ChannelHint, LocalizedText, Unit } from '../shared.ts';

const DEFAULT_PORT = 30000;
const REQUEST_TIMEOUT_MS = 8_000;
const DISCOVERY_PAYLOAD = { method: 'Marstek.GetDevice', params: { ble_mac: '0' } };

const configSchema = z.object({
  host: z.string().min(1),
  port: z.coerce.number().int().min(1).max(65535).default(DEFAULT_PORT),
});
type MarstekConfig = z.infer<typeof configSchema>;

interface FieldSpec {
  label: LocalizedText;
  unit: Unit;
  hint?: ChannelHint;
}

// Marstek Device Local API Rev 3.1.2. The document gives units but no signs;
// the signs below follow community integrations and are confirmed per device
// by the battery sign check before the first report.
const ES_FIELDS: Record<string, FieldSpec> = {
  pv_power: { label: { de: 'PV-Leistung', en: 'PV power' }, unit: 'W', hint: { role: 'pv', total: true } },
  bat_power: { label: { de: 'Akku Leistung', en: 'Battery power' }, unit: 'W', hint: { role: 'battery_power', sign: 'charge_positive' } },
  bat_soc: { label: { de: 'Akku Ladestand', en: 'Battery charge' }, unit: '%', hint: { role: 'soc' } },
  ongrid_power: { label: { de: 'AC netzseitig (PV + Akku)', en: 'AC grid side (PV + battery)' }, unit: 'W', hint: { role: 'ac_output' } },
  offgrid_power: { label: { de: 'Notstrom-Ausgang', en: 'Off-grid output' }, unit: 'W' },
};
const EM_FIELDS: Record<string, FieldSpec> = {
  total_power: { label: { de: 'CT-Zähler gesamt', en: 'CT meter total' }, unit: 'W', hint: { role: 'grid_power', sign: 'import_positive' } },
};
const PV_FIELDS: Record<string, FieldSpec> = Object.fromEntries(
  [1, 2, 3, 4].map((n) => [`pv${n}_power`, { label: { de: `PV-Eingang ${n}`, en: `PV input ${n}` }, unit: 'W' as const, hint: { role: 'pv' as const } }]),
);

export function marstekChannels(component: 'es' | 'em' | 'pv', result: Record<string, unknown>, now: Date): ChannelReading[] {
  const fields = component === 'es' ? ES_FIELDS : component === 'em' ? EM_FIELDS : PV_FIELDS;
  return Object.entries(fields).flatMap(([field, spec]) => {
    const value = toNumber(result[field]);
    return value === null ? [] : [{ key: `${component}.${field}`, label: spec.label, unit: spec.unit, value, measuredAt: now, hint: spec.hint }];
  });
}

class RpcError extends Error {
  readonly code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * One UDP socket per source and one request at a time: community reports
 * show parallel requests time out (docs/68, source 2).
 */
class MarstekRpc {
  private readonly host: string;
  private readonly port: number;
  private readonly socket: Socket;
  private nextId = 1;
  private queue: Promise<unknown> = Promise.resolve();
  private pending: { id: number; resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void } | null = null;

  constructor(host: string, port: number) {
    this.host = host;
    this.port = port;
    this.socket = createSocket('udp4');
    this.socket.on('message', (msg) => this.onMessage(msg));
    this.socket.on('error', () => {});
    this.socket.bind();
  }

  call(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    const run = () => new Promise<Record<string, unknown>>((resolve, reject) => {
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending = null;
        reject(new Error(`${method} timed out after ${REQUEST_TIMEOUT_MS / 1000} s`));
      }, REQUEST_TIMEOUT_MS);
      this.pending = {
        id,
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      };
      this.socket.send(JSON.stringify({ id, method, params }), this.port, this.host, (error) => {
        if (error) this.pending?.reject(error);
      });
    });
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private onMessage(msg: Buffer): void {
    let body: { id?: unknown; result?: unknown; error?: { code?: unknown; message?: unknown } };
    try {
      body = JSON.parse(msg.toString('utf8'));
    } catch {
      return;
    }
    const pending = this.pending;
    if (!pending || body.id !== pending.id) return;
    this.pending = null;
    if (body.error) {
      pending.reject(new RpcError(Number(body.error.code ?? 0), String(body.error.message ?? 'error')));
    } else {
      pending.resolve((body.result ?? {}) as Record<string, unknown>);
    }
  }

  close(): void {
    this.socket.close();
  }
}

async function discover(timeoutMs: number): Promise<SourceCandidate[]> {
  const socket = createSocket('udp4');
  const found = new Map<string, SourceCandidate>();
  await new Promise<void>((resolve) => socket.bind(() => resolve()));
  socket.setBroadcast(true);
  socket.on('message', (msg, rinfo) => {
    try {
      const body = JSON.parse(msg.toString('utf8')) as { src?: string; result?: { device?: string; ip?: string; ble_mac?: string } };
      const ip = body.result?.ip ?? rinfo.address;
      found.set(ip, {
        driver: 'marstek-local',
        name: `Marstek ${body.result?.device ?? body.src ?? ''}`.trim(),
        address: `${ip} · UDP ${DEFAULT_PORT}`,
        config: { host: ip, port: DEFAULT_PORT },
      });
    } catch {
      // Not a Marstek answer.
    }
  });
  socket.send(JSON.stringify({ id: 0, ...DISCOVERY_PAYLOAD }), DEFAULT_PORT, '255.255.255.255');
  await new Promise((resolve) => setTimeout(resolve, timeoutMs));
  socket.close();
  return [...found.values()];
}

export const marstekLocalDriver: SourceDriver<MarstekConfig> = {
  id: 'marstek-local',
  label: { de: 'Marstek lokal', en: 'Marstek local' },
  how: { de: 'Venus C/E/A/D, Open API über UDP', en: 'Venus C/E/A/D, Open API over UDP' },
  fields: [
    { name: 'host', label: { de: 'IP-Adresse des Speichers', en: 'Battery IP address' }, type: 'text', required: true, placeholder: '192.168.1.42' },
    { name: 'port', label: { de: 'UDP-Port (in der Marstek-App eingestellt)', en: 'UDP port (set in the Marstek app)' }, type: 'number', default: DEFAULT_PORT },
  ],
  configSchema,
  staleAfterMs: 300_000,
  notice: {
    de: 'Die lokale API wird in der Marstek-App eingeschaltet (Port, Standard 30000). Laut Marstek können dabei einzelne eingebaute Funktionen abgeschaltet werden.',
    en: 'Turn the local API on in the Marstek app (port, default 30000). Marstek notes that some built-in features may be switched off while it is on.',
  },
  discover: (ctx) => discover(ctx.timeoutMs),
  describe: (c) => `${c.host} · UDP ${c.port}`,
  open(config) {
    const rpc = new MarstekRpc(config.host, config.port);
    const unsupported = new Set<string>();
    const optional = async (method: string): Promise<Record<string, unknown> | null> => {
      if (unsupported.has(method)) return null;
      try {
        return await rpc.call(method, { id: 0 });
      } catch (error) {
        // Method not found: the model has no such component (PV only on A/D).
        if (error instanceof RpcError && error.code === -32601) unsupported.add(method);
        return null;
      }
    };
    return {
      // Community integrations advise against polling faster than 60 s.
      pollIntervalMs: 60_000,
      async read() {
        const es = await rpc.call('ES.GetStatus', { id: 0 });
        const em = await optional('EM.GetStatus');
        const pv = await optional('PV.GetStatus');
        const now = new Date();
        return {
          readings: [
            ...marstekChannels('es', es, now),
            ...(em ? marstekChannels('em', em, now) : []),
            ...(pv ? marstekChannels('pv', pv, now) : []),
          ],
          raw: { 'ES.GetStatus': es, 'EM.GetStatus': em, 'PV.GetStatus': pv },
        };
      },
      async close() {
        rpc.close();
      },
    };
  },
};
