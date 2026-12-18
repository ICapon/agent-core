/**
 * In-process per-conversation mutex for the Telegram relay (keeps two Telegram updates of the same chat from
 * running concurrent agent turns inside ONE API instance).
 *
 * NOTE: this does NOT work across several API replicas. The authoritative guard is the agent's own
 * `conversation_busy` (409) lock; a DB/advisory lock (e.g. on telegram_chats) replaces this helper later.
 */
export class ConversationLock {
  private readonly held = new Set<string>();

  tryAcquire(key: string): boolean {
    if (this.held.has(key)) return false;
    this.held.add(key);
    return true;
  }

  release(key: string): void {
    this.held.delete(key);
  }

  isHeld(key: string): boolean {
    return this.held.has(key);
  }

  /** Runs `fn` holding the lock; returns `undefined` without running if already held. Always releases. */
  async runExclusive<T>(key: string, fn: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }> {
    if (!this.tryAcquire(key)) return { ran: false };
    try {
      return { ran: true, value: await fn() };
    } finally {
      this.release(key);
    }
  }
}
