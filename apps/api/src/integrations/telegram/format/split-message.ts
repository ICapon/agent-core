import { TELEGRAM_MAX_MESSAGE_LENGTH } from './constants';

type Atom =
  | { kind: 'text'; raw: string }
  | { kind: 'open'; raw: string; name: string }
  | { kind: 'close'; raw: string; name: string };

const TOKEN_RE = /<\/?([a-zA-Z]+)(?:\s[^>]*)?>|&[#\w]+;|[\s\S]/gu;

function tokenize(html: string): Atom[] {
  const atoms: Atom[] = [];
  for (const m of html.matchAll(TOKEN_RE)) {
    const raw = m[0];
    if (m[1] !== undefined) {
      atoms.push(raw.startsWith('</') ? { kind: 'close', raw, name: m[1] } : { kind: 'open', raw, name: m[1] });
    } else {
      atoms.push({ kind: 'text', raw });
    }
  }
  return atoms;
}

const closer = (a: { name: string }) => `</${a.name}>`;

type OpenAtom = Extract<Atom, { kind: 'open' }>;

/**
 * Splits Telegram-HTML into chunks of at most `limit` characters (counted on the raw HTML, which is conservative:
 * Telegram counts the text after parsing). Prefers paragraph breaks, then line breaks, then spaces, and only then
 * cuts inside a word. Tags (including <pre><code>) open at a cut are closed at the end of the chunk and reopened at
 * the start of the next one, so every chunk is valid HTML on its own.
 */
export function splitMessage(html: string, limit: number = TELEGRAM_MAX_MESSAGE_LENGTH): string[] {
  if (html.length === 0) return [];
  if (html.length <= limit) return [html];

  const atoms = tokenize(html);
  const chunks: string[] = [];
  let pos = 0;
  let reopen: OpenAtom[] = [];

  while (pos < atoms.length) {
    // skip separators left over at a cut
    while (pos < atoms.length && atoms[pos].kind === 'text' && /^\s$/.test(atoms[pos].raw) && reopen.length === 0) pos++;
    if (pos >= atoms.length) break;

    const stack: OpenAtom[] = [...reopen];
    let len = stack.reduce((n, a) => n + a.raw.length, 0);
    let closeLen = stack.reduce((n, a) => n + closer(a).length, 0);
    let para = -1;
    let line = -1;
    let space = -1;
    let paraStack: OpenAtom[] = [];
    let lineStack: OpenAtom[] = [];
    let spaceStack: OpenAtom[] = [];
    let i = pos;

    for (; i < atoms.length; i++) {
      const a = atoms[i];
      const add = a.raw.length;
      let dClose = 0;
      if (a.kind === 'open') dClose = closer(a).length;
      if (a.kind === 'close') dClose = -closer(a).length;
      if (len + add + closeLen + dClose > limit && i > pos) break;
      len += add;
      closeLen += dClose;
      if (a.kind === 'open') stack.push(a);
      else if (a.kind === 'close') stack.pop();
      else if (a.raw === '\n') {
        line = i + 1;
        lineStack = [...stack];
        if (atoms[i - 1]?.raw === '\n') {
          para = i + 1;
          paraStack = [...stack];
        }
      } else if (/^\s$/.test(a.raw)) {
        space = i + 1;
        spaceStack = [...stack];
      }
    }

    let cut = i;
    let snapshot = stack;
    if (i < atoms.length) {
      if (para > pos) [cut, snapshot] = [para, paraStack];
      else if (line > pos) [cut, snapshot] = [line, lineStack];
      else if (space > pos) [cut, snapshot] = [space, spaceStack];
    }

    const body = atoms.slice(pos, cut).map((a) => a.raw).join('');
    const head = reopen.map((a) => a.raw).join('');
    const tail = [...snapshot].reverse().map(closer).join('');
    const chunk = (head + body + tail).replace(/\s+(?=(?:<\/[a-z]+>)*$)/, '');
    if (chunk.replace(/<[^>]+>/g, '').trim() !== '') chunks.push(chunk);
    reopen = snapshot;
    pos = cut;
  }
  return chunks;
}
