// Types shared by server and web UI. Kept free of Node imports so the web
// build can import it.

export type Locale = 'de' | 'en';

// Report interval in seconds. Wabenwatt keeps a live value for 120 s
// (DEFAULT_LIVE_TTL_SECONDS); above that a device shows as off between two
// reports. 90 leaves room for one slow or retried request. Below 30 the
// 25 s rate limit is too close.
export const REPORT_INTERVAL = { min: 30, max: 90, default: 60 } as const;
export type LocalizedText = { de: string; en: string };

export type ChannelRole = 'pv' | 'ac_output' | 'battery_power' | 'soc' | 'grid_power';
export type ChannelSign = 'discharge_positive' | 'charge_positive' | 'import_positive' | 'export_positive';
export type Unit = 'W' | 'kW' | '%' | 'Wh' | 'kWh';

export interface ChannelHint {
  role: ChannelRole;
  sign?: ChannelSign;
  // The channel already sums all PV inputs of its source.
  total?: boolean;
}

export type WabenwattDeviceType = 'plant' | 'battery' | 'meter' | 'site';

// GET /api/v1/report/whoami (docs/04-reporting.md). systemClass, hasBattery
// and zeroExport are optional: older servers do not send them.
export interface WhoAmI {
  deviceType: WabenwattDeviceType;
  name: string;
  siteId?: string | null;
  siteName?: string | null;
  systemClass?: 'plugin' | 'installed' | null;
  hasBattery?: boolean | null;
  zeroExport?: boolean | null;
}

// One summand of a mapped field: factor × value (or × |value| when abs).
export interface Term {
  sourceId: string;
  key: string;
  factor: 1 | -1;
  abs?: boolean;
}

export interface Mapping {
  power: Term[];
  soc?: Term[];
}

export type DeviceStatus = 'reporting' | 'checking' | 'warning' | 'waiting' | 'rejected' | 'stopped' | 'unmapped' | 'paused';

export type CheckId = 'source_fresh' | 'token_type' | 'value_moving' | 'soc_range' | 'battery_sign' | 'type_fit';
export type CheckState = 'ok' | 'warn' | 'observing' | 'na';

export interface CheckResult {
  id: CheckId;
  state: CheckState;
  // Key into the UI dictionary plus values for its placeholders.
  messageKey: string;
  values?: Record<string, string | number>;
  // A one-click fix the UI can offer.
  fix?: 'invert_power';
}

export interface FieldSpec {
  name: string;
  label: LocalizedText;
  type: 'text' | 'url' | 'number' | 'password' | 'channels-http' | 'channels-mqtt';
  required?: boolean;
  default?: string | number;
  placeholder?: string;
  help?: LocalizedText;
}

// ---- views served by GET /api/status --------------------------------------

export interface ReportRecord {
  at: number;
  kind: 'ok' | 'rejected' | 'failed';
  status: number | null;
  code: string | null;
  message: string | null;
  body: Record<string, number | null> | null;
}

export interface ChannelView {
  sourceId: string;
  key: string;
  label: LocalizedText;
  unit: string;
  value: number | null;
  measuredAt: number;
  hint?: ChannelHint;
  usedBy: string[];
}

export interface SourceView {
  id: string;
  driver: string;
  name: string;
  enabled: boolean;
  address: string;
  config: Record<string, unknown>;
  lastSuccessAt: number | null;
  lastError: { at: number; message: string } | null;
  staleAfterMs: number;
  channels: ChannelView[];
}

export interface DeviceView {
  id: string;
  info: WhoAmI;
  enabled: boolean;
  tokenHint: string;
  mapping: Mapping | null;
  status: DeviceStatus;
  power: number | null;
  soc: number | null;
  skipReason: string | null;
  lastReport: ReportRecord | null;
  recent: ReportRecord[];
  checks: CheckResult[];
  sparkline: number[];
  counts24h: { ok: number; rejected: number; failed: number };
  nextReportInMs: number | null;
  /** Came in through a pairing (docs/70). */
  paired: boolean;
  /** Brought in by a persistent pairing and not mapped yet. */
  isNew: boolean;
}

// A pairing in progress (docs/70-bridge-pairing.md on wabenwatt.de).
export type PairingView =
  | { phase: 'idle' }
  | { phase: 'starting' }
  | { phase: 'waiting'; userCode: string; verifyUrl: string; verifyUrlComplete: string; expiresAt: number }
  | { phase: 'done'; siteName: string; count: number; persistent: boolean }
  | { phase: 'ended'; reason: 'gone' | 'expired' | 'failed'; code: string | null };

export interface LinkView {
  siteName: string;
  persistent: boolean;
  autoAdopt: boolean;
  pairedAt: number;
  lastSyncAt: number | null;
  revoked: boolean;
  manageUrl: string;
}


export interface StatusView {
  version: string;
  language: Locale;
  setupCompleted: boolean;
  reportIntervalSeconds: number;
  updateCheck: boolean;
  update: { latest: string; url: string } | null;
  clientUnsupported: boolean;
  devices: DeviceView[];
  sources: SourceView[];
  link: LinkView | null;
  pairing: PairingView;
}

export interface DriverView {
  id: string;
  label: LocalizedText;
  how: LocalizedText;
  fields: FieldSpec[];
  notice: LocalizedText | null;
  discoverable: boolean;
}

export interface CandidateView {
  driver: string;
  name: string;
  address: string;
  config: Record<string, unknown>;
  added: boolean;
}

export interface TestChannel {
  key: string;
  label: LocalizedText;
  unit: Unit;
  value: number | null;
  measuredAt: number;
  hint?: ChannelHint;
}

export type BuildPreview =
  | { kind: 'ok'; body: Record<string, number | null>; power: number; soc: number | null }
  | { kind: 'skip'; reason: 'no_value' | 'stale' | 'wrong_unit'; term: Term };

export interface LogEntryView {
  at: string;
  level: 'info' | 'warn' | 'error';
  event: string;
  deviceId?: string;
  sourceId?: string;
  details?: Record<string, unknown>;
}
