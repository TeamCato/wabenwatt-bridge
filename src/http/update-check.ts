import { VERSION } from '../version.ts';

const RELEASES_URL = 'https://api.github.com/repos/TeamCato/wabenwatt-bridge/releases/latest';
const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;

export interface UpdateInfo {
  latest: string;
  url: string;
}

/** Once a day, if enabled: is there a newer release? Never updates anything. */
export class UpdateCheck {
  private info: UpdateInfo | null = null;
  private checkedAt = Number.NEGATIVE_INFINITY;

  current(): UpdateInfo | null {
    return this.info;
  }

  async maybeCheck(enabled: boolean, now = Date.now()): Promise<void> {
    if (!enabled || now - this.checkedAt < DAY_MS) return;
    this.checkedAt = now;
    try {
      const response = await fetch(RELEASES_URL, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': `wabenwatt-bridge/${VERSION}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return this.retrySoon(now);
      const body = (await response.json()) as { tag_name?: string; html_url?: string };
      const latest = body.tag_name?.replace(/^v/, '');
      this.info = latest && newer(latest, VERSION) ? { latest, url: body.html_url ?? '' } : null;
    } catch {
      this.retrySoon(now);
    }
  }

  // Offline or GitHub down: try again in an hour, not tomorrow.
  private retrySoon(now: number): void {
    this.checkedAt = now - DAY_MS + RETRY_MS;
  }
}

export function newer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}
