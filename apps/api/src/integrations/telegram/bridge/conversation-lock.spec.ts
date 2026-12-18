import { ConversationLock } from './conversation-lock';

describe('ConversationLock', () => {
  it('serializes the same key and releases on success or failure', async () => {
    const lock = new ConversationLock();
    let release!: () => void;
    const first = lock.runExclusive('c1', () => new Promise<string>((r) => (release = () => r('ok'))));
    expect(lock.isHeld('c1')).toBe(true);
    expect(await lock.runExclusive('c1', async () => 'no')).toEqual({ ran: false });
    expect(await lock.runExclusive('c2', async () => 'other')).toEqual({ ran: true, value: 'other' });
    release();
    expect(await first).toEqual({ ran: true, value: 'ok' });
    expect(lock.isHeld('c1')).toBe(false);

    await expect(lock.runExclusive('c1', async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(lock.isHeld('c1')).toBe(false);
  });
});
