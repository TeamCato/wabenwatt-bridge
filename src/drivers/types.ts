import type { ZodType } from 'zod';
import type { ChannelHint, FieldSpec, LocalizedText, Unit } from '../shared.ts';

export interface ChannelReading {
  // Stable within the source, e.g. 'site.pvPower'.
  key: string;
  label: LocalizedText;
  unit: Unit;
  value: number | null;
  // Device time if the source has one, else receive time.
  measuredAt: Date;
  hint?: ChannelHint;
}

export interface SourceCandidate {
  driver: string;
  name: string;
  address: string;
  config: Record<string, unknown>;
}

export interface SourceContext {
  // Push drivers (MQTT) call this whenever new values arrive.
  publish(readings: ChannelReading[], raw: unknown): void;
  log(event: string, details?: Record<string, unknown>): void;
}

export interface SourceSession {
  // Polling drivers implement read(); the runtime calls it every pollIntervalMs.
  read?(): Promise<{ readings: ChannelReading[]; raw: unknown }>;
  pollIntervalMs?: number;
  close(): Promise<void>;
}

export interface DiscoveryContext {
  timeoutMs: number;
}

export interface SourceDriver<C = Record<string, unknown>> {
  id: string;
  label: LocalizedText;
  // One line under the name in the driver list.
  how: LocalizedText;
  fields: FieldSpec[];
  configSchema: ZodType<C>;
  // A value older than this is not sent (Wabenwatt books the receive time).
  staleAfterMs: number;
  // Shown before the source is saved, e.g. that local mode disables a cloud.
  notice?: LocalizedText;
  discover?(ctx: DiscoveryContext): Promise<SourceCandidate[]>;
  open(config: C, ctx: SourceContext): SourceSession;
  // Address shown in lists, without secrets.
  describe(config: C): string;
}
