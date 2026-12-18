import { markdownToTelegramHtml as md } from './markdown-to-telegram-html';

/** Asserts tags are balanced and properly nested. */
function assertValidNesting(html: string) {
  const stack: string[] = [];
  for (const m of html.matchAll(/<(\/?)([a-z]+)(?:\s[^>]*)?>/g)) {
    if (m[1]) expect(stack.pop()).toBe(m[2]);
    else stack.push(m[2]);
  }
  expect(stack).toEqual([]);
}

describe('markdownToTelegramHtml', () => {
  it('escapes HTML', () => {
    expect(md('a < b & c > d <script>')).toBe('a &lt; b &amp; c &gt; d &lt;script&gt;');
  });

  it('renders bold, italic, strike', () => {
    expect(md('**b** and __b2__')).toBe('<b>b</b> and <b>b2</b>');
    expect(md('*i* and _i2_')).toBe('<i>i</i> and <i>i2</i>');
    expect(md('~~x~~')).toBe('<s>x</s>');
  });

  it('nests italic inside bold validly', () => {
    const out = md('**bold *it* end**');
    expect(out).toBe('<b>bold <i>it</i> end</b>');
    assertValidNesting(out);
  });

  it('does not treat snake_case or math as italics', () => {
    expect(md('use snake_case_name here')).toBe('use snake_case_name here');
    expect(md('2 * 3 * 4')).toBe('2 * 3 * 4');
  });

  it('renders inline code verbatim and escaped', () => {
    expect(md('run `a < b *x*`')).toBe('run <code>a &lt; b *x*</code>');
  });

  it('renders fenced code blocks with language', () => {
    expect(md('```ts\nconst a = "<b>";\n```')).toBe(
      '<pre><code class="language-ts">const a = "&lt;b&gt;";</code></pre>',
    );
    expect(md('```\nx **y**\n```')).toBe('<pre>x **y**</pre>');
  });

  it('closes an unterminated fence', () => {
    const out = md('```\nabc');
    expect(out).toBe('<pre>abc</pre>');
  });

  it('renders links and drops unsafe schemes', () => {
    expect(md('[site](https://a.com/x?a=1&b=2)')).toBe('<a href="https://a.com/x?a=1&amp;b=2">site</a>');
    expect(md('[bad](javascript:alert(1))')).toBe('bad)');
    expect(md('[**b**](https://a.com)')).toBe('<a href="https://a.com"><b>b</b></a>');
  });

  it('keeps underscores in URLs', () => {
    const out = md('[x](https://a.com/a_b_c) _it_');
    expect(out).toBe('<a href="https://a.com/a_b_c">x</a> <i>it</i>');
  });

  it('renders headings as bold without nested bold', () => {
    const out = md('## Title with **bold**');
    expect(out).toBe('<b>Title with bold</b>');
    assertValidNesting(out);
  });

  it('renders lists', () => {
    expect(md('- one\n* two\n  - nested **b**\n1. first')).toBe('• one\n• two\n  • nested <b>b</b>\n1. first');
  });

  it('renders blockquotes', () => {
    expect(md('> quote *i*\n> more')).toBe('<blockquote>quote <i>i</i>\nmore</blockquote>');
  });

  it('renders tables as aligned monospace', () => {
    const out = md('| Name | Price |\n|---|---|\n| Burger | 10 |\n| <X> | 5 |');
    expect(out).toBe('<pre>Name   | Price\nBurger | 10\n&lt;X&gt;    | 5</pre>');
  });

  it('does not format inside tables', () => {
    expect(md('| a | b |\n|---|---|\n| **x** | y |')).toContain('**x**');
  });

  it('collapses excess blank lines and trims', () => {
    expect(md('\n\na\n\n\n\nb\n')).toBe('a\n\nb');
  });

  it('never emits invalid nesting for malformed/interleaved markers', () => {
    for (const input of [
      '**a *b** c*',
      '*a **b* c**',
      '**[a *b](https://x.com)** *',
      '__a _b__ c_',
      '`a **b` c**',
      '**unclosed',
      '[a](b',
      '~~**x~~**',
    ]) {
      assertValidNesting(md(input));
    }
  });

  it('handles CRLF input', () => {
    expect(md('a\r\n**b**')).toBe('a\n<b>b</b>');
  });
});
