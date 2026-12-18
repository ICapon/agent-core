/**
 * Converts the agent's Markdown into the HTML subset accepted by Telegram `parse_mode=HTML`
 * (<b> <i> <s> <code> <pre> <a> <blockquote>). Everything else is escaped. Output nesting is always valid:
 * each inline construct is rendered as a complete fragment and parked behind a placeholder before the next
 * pass runs, so passes can never interleave tags.
 */

const PH = '\uE000';
const PH_RE = /\uE000(\d+)\uE000/g;

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, '&quot;');
}

const SAFE_URL = /^(https?:\/\/|tg:\/\/|mailto:)/i;

class Fragments {
  private readonly items: string[] = [];
  park(html: string): string {
    this.items.push(html);
    return `${PH}${this.items.length - 1}${PH}`;
  }
  restore(s: string): string {
    let out = s;
    // fragments may contain placeholders of inner fragments
    for (let i = 0; i < 20 && out.includes(PH); i++) {
      out = out.replace(PH_RE, (_m, n: string) => this.items[Number(n)] ?? '');
    }
    return out;
  }
}

function renderInline(raw: string, frags: Fragments): string {
  // 1. inline code (content verbatim)
  let s = raw.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (_m, _t: string, code: string) =>
    frags.park(`<code>${escapeHtml(code)}</code>`),
  );
  // 2. escape everything else (placeholders contain no special chars)
  s = escapeHtml(s);
  // 3. links [text](url)
  s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (_m, text: string, url: string) => {
    const decoded = url.replace(/&amp;/g, '&');
    const inner = renderEmphasis(text, frags);
    if (!SAFE_URL.test(decoded)) return inner;
    return frags.park(`<a href="${escapeAttr(decoded)}">${inner}</a>`);
  });
  return renderEmphasis(s, frags);
}

function renderEmphasis(s: string, frags: Fragments): string {
  let out = s;
  out = out.replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, (_m, _d: string, inner: string) =>
    frags.park(`<b>${renderEmphasis(inner, frags)}</b>`),
  );
  out = out.replace(/~~(?=\S)([\s\S]*?\S)~~/g, (_m, inner: string) => frags.park(`<s>${renderEmphasis(inner, frags)}</s>`));
  out = out.replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\*)/g, (_m, pre: string, inner: string) =>
    `${pre}${frags.park(`<i>${renderEmphasis(inner, frags)}</i>`)}`,
  );
  out = out.replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w])/g, (_m, pre: string, inner: string) =>
    `${pre}${frags.park(`<i>${renderEmphasis(inner, frags)}</i>`)}`,
  );
  return out;
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes('-');
}

function splitRow(line: string): string[] {
  let t = line.trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|')) t = t.slice(0, -1);
  return t.split('|').map((c) => c.trim());
}

function renderTable(lines: string[]): string {
  const rows = lines.filter((l) => !isTableSeparator(l)).map(splitRow);
  const cols = Math.max(...rows.map((r) => r.length));
  const widths = Array.from({ length: cols }, (_, c) => Math.max(...rows.map((r) => (r[c] ?? '').length)));
  const text = rows
    .map((r) => widths.map((w, c) => (r[c] ?? '').padEnd(w)).join(' | ').trimEnd())
    .join('\n');
  return `<pre>${escapeHtml(text)}</pre>`;
}

export function markdownToTelegramHtml(md: string): string {
  const frags = new Fragments();
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // fenced code block
    const fence = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/.exec(line);
    if (fence) {
      const marker = fence[1];
      const lang = fence[2];
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) body.push(lines[i++]);
      i++; // closing fence (or EOF: unterminated blocks are closed)
      const code = escapeHtml(body.join('\n'));
      out.push(
        lang
          ? `<pre><code class="language-${escapeAttr(lang)}">${code}</code></pre>`
          : `<pre>${code}</pre>`,
      );
      continue;
    }

    // table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]) && line.trim() !== '') {
      const tbl: string[] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') tbl.push(lines[i++]);
      out.push(renderTable(tbl));
      continue;
    }

    // blockquote (consecutive lines)
    if (/^\s*>/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${q.map((l) => renderInline(l, frags)).join('\n')}</blockquote>`);
      continue;
    }

    // heading -> bold
    const h = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      // no nested <b> inside a heading
      out.push(`<b>${frags.restore(renderInline(h[1], frags)).replace(/<\/?b>/g, '')}</b>`);
      i++;
      continue;
    }

    // horizontal rule
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push('──────────');
      i++;
      continue;
    }

    // list items
    const li = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) {
      const indent = '  '.repeat(Math.floor(li[1].replace(/\t/g, '  ').length / 2));
      const bullet = /\d/.test(li[2]) ? li[2] : '•';
      out.push(`${indent}${bullet} ${renderInline(li[3], frags)}`);
      i++;
      continue;
    }

    out.push(renderInline(line, frags));
    i++;
  }

  const html = frags.restore(out.join('\n'));
  return html.replace(/\n{3,}/g, '\n\n').trim();
}
