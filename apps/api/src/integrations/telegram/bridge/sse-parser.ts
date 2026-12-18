export interface SseEvent {
  event: string;
  data: string;
  id?: string;
}

/**
 * Incremental Server-Sent Events parser. Feed it text chunks in arrival order (chunks may split anywhere, even in
 * the middle of a line or of a CRLF pair); it returns the events completed by each chunk.
 */
export class SseParser {
  private buffer = '';
  private event = '';
  private data: string[] = [];
  private id: string | undefined;
  private lastWasCr = false;

  push(chunk: string): SseEvent[] {
    let text = chunk;
    if (this.lastWasCr && text.startsWith('\n')) text = text.slice(1);
    if (text.length > 0) this.lastWasCr = text.endsWith('\r');
    this.buffer += text;

    const events: SseEvent[] = [];
    let idx: number;
    while ((idx = this.buffer.search(/\r\n|\r|\n/)) !== -1) {
      const isCrlf = this.buffer.startsWith('\r\n', idx);
      // a lone trailing "\r" may be the first half of CRLF: handled via lastWasCr on the next chunk
      const line = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + (isCrlf ? 2 : 1));
      const ev = this.line(line);
      if (ev) events.push(ev);
    }
    return events;
  }

  /** Call at end of stream: dispatches a final event whose terminating blank line never arrived. */
  flush(): SseEvent[] {
    const events: SseEvent[] = [];
    if (this.buffer.length > 0) {
      const ev = this.line(this.buffer);
      this.buffer = '';
      if (ev) events.push(ev);
    }
    const last = this.dispatch();
    if (last) events.push(last);
    return events;
  }

  private line(line: string): SseEvent | null {
    if (line === '') return this.dispatch();
    if (line.startsWith(':')) return null; // comment / keep-alive
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') this.event = value;
    else if (field === 'data') this.data.push(value);
    else if (field === 'id') this.id = value;
    return null;
  }

  private dispatch(): SseEvent | null {
    if (this.data.length === 0) {
      this.event = '';
      return null;
    }
    const ev: SseEvent = { event: this.event || 'message', data: this.data.join('\n') };
    if (this.id !== undefined) ev.id = this.id;
    this.event = '';
    this.data = [];
    return ev;
  }
}
