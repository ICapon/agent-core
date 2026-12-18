import { SseParser } from './sse-parser';

const STREAM = 'event: meta\ndata: {"a":1}\n\nevent: delta\ndata: {"text":"hi"}\n\n';

describe('SseParser', () => {
  it('parses complete frames', () => {
    expect(new SseParser().push(STREAM)).toEqual([
      { event: 'meta', data: '{"a":1}' },
      { event: 'delta', data: '{"text":"hi"}' },
    ]);
  });

  it('yields the same events for every possible 2-way chunk split', () => {
    const expected = new SseParser().push(STREAM);
    for (let i = 0; i <= STREAM.length; i++) {
      const p = new SseParser();
      const got = [...p.push(STREAM.slice(0, i)), ...p.push(STREAM.slice(i)), ...p.flush()];
      expect(got).toEqual(expected);
    }
  });

  it('works byte-by-byte', () => {
    const p = new SseParser();
    const got = [...STREAM].flatMap((c) => p.push(c));
    expect(got).toHaveLength(2);
  });

  it('handles CRLF, even split between chunks', () => {
    const p = new SseParser();
    const got = [
      ...p.push('event: delta\r'),
      ...p.push('\ndata: x\r'),
      ...p.push('\n\r'),
      ...p.push('\n'),
    ];
    expect(got).toEqual([{ event: 'delta', data: 'x' }]);
  });

  it('joins multi-line data, ignores comments, defaults event to message', () => {
    const p = new SseParser();
    expect(p.push(': keep-alive\n\ndata: a\ndata: b\n\n')).toEqual([{ event: 'message', data: 'a\nb' }]);
  });

  it('strips only one leading space and supports ids', () => {
    expect(new SseParser().push('id: 7\nevent: x\ndata:  two\n\n')).toEqual([{ event: 'x', data: ' two', id: '7' }]);
  });

  it('flush dispatches an unterminated last event; blank lines alone dispatch nothing', () => {
    const p = new SseParser();
    expect(p.push('\n\n\n')).toEqual([]);
    expect(p.push('event: done\ndata: {}')).toEqual([]);
    expect(p.flush()).toEqual([{ event: 'done', data: '{}' }]);
  });

  it('keeps multibyte text intact', () => {
    expect(new SseParser().push('data: {"t":"ñ😀"}\n\n')[0].data).toBe('{"t":"ñ😀"}');
  });
});
