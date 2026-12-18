import { splitMessage } from './split-message';
import { TELEGRAM_MAX_MESSAGE_LENGTH } from './constants';

function assertValidHtml(html: string) {
  const stack: string[] = [];
  for (const m of html.matchAll(/<(\/?)([a-z]+)(?:\s[^>]*)?>/g)) {
    if (m[1]) expect(stack.pop()).toBe(m[2]);
    else stack.push(m[2]);
  }
  expect(stack).toEqual([]);
}

describe('splitMessage', () => {
  it('has the Telegram default limit', () => {
    expect(TELEGRAM_MAX_MESSAGE_LENGTH).toBe(4096);
  });

  it('returns [] for empty and a single chunk when short', () => {
    expect(splitMessage('')).toEqual([]);
    expect(splitMessage('hello')).toEqual(['hello']);
  });

  it('splits at paragraph boundaries first', () => {
    const chunks = splitMessage('aaaa aaaa\n\nbbbb bbbb\n\ncccc', 12);
    expect(chunks).toEqual(['aaaa aaaa', 'bbbb bbbb', 'cccc']);
  });

  it('falls back to line then space then hard cut', () => {
    expect(splitMessage('aaaa\nbbbb\ncccc', 10)).toEqual(['aaaa\nbbbb', 'cccc']);
    expect(splitMessage('aaaa bbbb cccc', 10)).toEqual(['aaaa bbbb', 'cccc']);
    expect(splitMessage('abcdefghijkl', 5)).toEqual(['abcde', 'fghij', 'kl']);
  });

  it('never exceeds the limit and every chunk is valid HTML', () => {
    const para = '<b>bold ' + 'word '.repeat(30) + '</b> and <i>it ' + 'x '.repeat(20) + '</i>';
    const html = Array.from({ length: 15 }, () => para).join('\n\n');
    const chunks = splitMessage(html, 300);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(300);
      assertValidHtml(c);
    }
  });

  it('closes and reopens tags cut in the middle of a span', () => {
    const html = '<b>' + 'word '.repeat(40) + '</b>';
    const chunks = splitMessage(html, 60);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.startsWith('<b>')).toBe(true);
      expect(c.endsWith('</b>')).toBe(true);
      expect(c.length).toBeLessThanOrEqual(60);
    }
  });

  it('keeps pre/code blocks valid across chunks, splitting by line', () => {
    const lines = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n');
    const html = `intro\n\n<pre><code class="language-ts">${lines}</code></pre>\n\noutro`;
    const chunks = splitMessage(html, 120);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(120);
      assertValidHtml(c);
    }
    const codeChunks = chunks.filter((c) => c.includes('<pre>'));
    expect(codeChunks.length).toBeGreaterThan(1);
    for (const c of codeChunks) expect(c).toContain('<pre><code class="language-ts">');
    const joined = chunks.join('\n').replace(/<[^>]+>/g, '');
    for (let i = 0; i < 40; i++) expect(joined).toContain(`line ${i}`);
  });

  it('does not cut inside an entity or a tag', () => {
    const html = 'x'.repeat(8) + '&amp;' + 'y'.repeat(8) + '<a href="https://a.com">link</a>';
    for (const limit of [9, 10, 12, 20]) {
      for (const c of splitMessage(html, limit)) {
        expect(c.replace(/&amp;/g, '').includes('&')).toBe(false);
        assertValidHtml(c);
      }
    }
  });

  it('handles very large input within default limit', () => {
    const html = ('Lorem ipsum dolor sit amet. '.repeat(50) + '\n\n').repeat(20);
    const chunks = splitMessage(html);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(4096);
  });
});
