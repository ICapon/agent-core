import { FakeTelegramClient } from './fake-telegram-client';
import { TelegramSender, htmlToPlain } from './telegram-sender';

const make = () => {
  const tg = new FakeTelegramClient();
  const sender = new TelegramSender(tg);
  sender.minIntervalMs = 0;
  return { tg, sender };
};

describe('TelegramSender', () => {
  it('converts markdown to HTML and splits long replies, keyboard only on the last chunk', async () => {
    const { tg, sender } = make();
    const kb = { inlineKeyboard: [[{ text: 'x', callbackData: 'y' }]] };
    await sender.sendMarkdown(1, `${'palabra '.repeat(900)}`, kb);
    expect(tg.sent.length).toBeGreaterThan(1);
    expect(tg.sent.every((m) => m.parseMode === 'HTML' && m.text.length <= 4096)).toBe(true);
    expect(tg.sent.map((m) => !!m.replyMarkup)).toEqual(tg.sent.map((_, i) => i === tg.sent.length - 1));
  });

  it('falls back to plain text on a 400 (parse error)', async () => {
    const { tg, sender } = make();
    tg.failNext(1, 'sendMessage', 400);
    await sender.sendHtml(1, '<b>hola</b> &amp; adios');
    expect(tg.sent).toHaveLength(1);
    expect(tg.sent[0].text).toBe('hola & adios');
    expect(tg.sent[0].parseMode).toBeUndefined();
  });

  it('retries a 429 honouring retry_after and gives up after 3 attempts', async () => {
    const { tg, sender } = make();
    tg.failNext(1, 'sendMessage', 429);
    await sender.sendPlain(1, 'hi');
    expect(tg.calls).toEqual(['sendMessage', 'sendMessage']);
    const second = make();
    second.tg.failNext(5, 'sendMessage', 429);
    await expect(second.sender.sendPlain(1, 'hi')).rejects.toMatchObject({ status: 429 });
    expect(second.tg.calls).toHaveLength(3);
  }, 15000);

  it('paces messages to the same chat', async () => {
    const { tg, sender } = make();
    sender.minIntervalMs = 120;
    const t0 = Date.now();
    await sender.sendPlain(1, 'a');
    await sender.sendPlain(1, 'b');
    await sender.sendPlain(2, 'c');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(110);
    expect(tg.sent).toHaveLength(3);
  });

  it('htmlToPlain strips tags and unescapes entities', () => {
    expect(htmlToPlain('<b>a &lt; b</b> &amp; <i>c</i>')).toBe('a < b & c');
  });
});
