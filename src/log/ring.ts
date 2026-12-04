export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
  at: string;
  level: LogLevel;
  event: string;
  deviceId?: string;
  sourceId?: string;
  details?: Record<string, unknown>;
}

export type Log = (entry: Omit<LogEntry, 'at'>) => void;

/** The last N events in memory, also written to stdout as JSON lines. */
export class LogRing {
  private readonly capacity: number;
  private readonly entries: LogEntry[] = [];
  private readonly stdout: boolean;

  constructor(capacity = 500, stdout = true) {
    this.capacity = capacity;
    this.stdout = stdout;
  }

  readonly log: Log = (entry) => {
    const full: LogEntry = { at: new Date().toISOString(), ...entry };
    this.entries.push(full);
    if (this.entries.length > this.capacity) this.entries.shift();
    if (this.stdout) process.stdout.write(`${JSON.stringify(full)}\n`);
  };

  list(): LogEntry[] {
    return [...this.entries].reverse();
  }
}
