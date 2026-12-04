import type { ChannelReading } from '../drivers/types.ts';
import type { ChannelHint, LocalizedText, Unit } from '../shared.ts';

const HISTORY_MS = 60 * 60 * 1000;
const HISTORY_MAX = 240;

export interface Sample {
  at: number;
  value: number;
}

export interface CachedChannel {
  sourceId: string;
  key: string;
  label: LocalizedText;
  // Power is normalised to W; '%' stays; energy channels keep their unit and cannot be mapped.
  unit: Unit;
  value: number | null;
  measuredAt: number;
  hint?: ChannelHint;
  history: Sample[];
}

const TO_WATT: Partial<Record<Unit, number>> = { W: 1, kW: 1000 };

/** Latest value per channel plus the last hour in memory, never on disk. */
export class ChannelCache {
  private readonly channels = new Map<string, CachedChannel>();

  put(sourceId: string, readings: ChannelReading[]): void {
    for (const r of readings) {
      const factor = TO_WATT[r.unit];
      const unit: Unit = factor ? 'W' : r.unit;
      const value = r.value === null ? null : factor ? r.value * factor : r.value;
      const id = cacheKey(sourceId, r.key);
      const previous = this.channels.get(id);
      const at = r.measuredAt.getTime();
      const history = previous ? previous.history.filter((s) => s.at > at - HISTORY_MS) : [];
      if (value !== null && history.at(-1)?.at !== at) history.push({ at, value });
      if (history.length > HISTORY_MAX) history.splice(0, history.length - HISTORY_MAX);
      this.channels.set(id, { sourceId, key: r.key, label: r.label, unit, value, measuredAt: at, hint: r.hint, history });
    }
  }

  get(sourceId: string, key: string): CachedChannel | undefined {
    return this.channels.get(cacheKey(sourceId, key));
  }

  forSource(sourceId: string): CachedChannel[] {
    return [...this.channels.values()].filter((c) => c.sourceId === sourceId);
  }

  all(): CachedChannel[] {
    return [...this.channels.values()];
  }

  dropSource(sourceId: string): void {
    for (const [id, c] of this.channels) if (c.sourceId === sourceId) this.channels.delete(id);
  }
}

function cacheKey(sourceId: string, key: string): string {
  return `${sourceId}\u0000${key}`;
}
