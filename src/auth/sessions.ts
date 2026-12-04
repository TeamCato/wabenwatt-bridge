import { randomBytes } from 'node:crypto';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Sessions live in memory only: a restart logs everyone out, which for a
 * single-household tool is fine and keeps no secret on disk besides the hash.
 */
export class SessionStore {
  private readonly sessions = new Map<string, number>();

  create(now = Date.now()): string {
    const id = randomBytes(32).toString('base64url');
    this.sessions.set(id, now + SESSION_TTL_MS);
    return id;
  }

  valid(id: string | undefined, now = Date.now()): boolean {
    if (!id) return false;
    const expires = this.sessions.get(id);
    if (expires === undefined) return false;
    if (expires < now) {
      this.sessions.delete(id);
      return false;
    }
    this.sessions.set(id, now + SESSION_TTL_MS);
    return true;
  }

  destroy(id: string | undefined): void {
    if (id) this.sessions.delete(id);
  }

  destroyAll(): void {
    this.sessions.clear();
  }
}
