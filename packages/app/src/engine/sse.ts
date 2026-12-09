/** Incremental parser for `data: <json>` server-sent events; chunks may split anywhere. */
export class SseParser<E> {
  private buf = '';
  private afterCr = false;
  constructor(private readonly onEvent: (e: E) => void, private readonly onMalformed?: () => void) {}

  feed(chunk: string): void {
    // CRLF can straddle chunks. A CR is itself a line ending; consume its optional LF later.
    for (const char of chunk) {
      if (this.afterCr && char === '\n') { this.afterCr = false; continue; }
      this.afterCr = char === '\r';
      this.buf += this.afterCr ? '\n' : char;
    }
    let i: number;
    while ((i = this.buf.indexOf('\n\n')) >= 0) {
      const block = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 2);
      const data = block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).replace(/^ /, ''))
        .join('\n');
      if (!data) continue; // comments / keep-alives
      let event: E;
      try { event = JSON.parse(data) as E; }
      catch { this.onMalformed?.(); continue; /* Generic consumers may skip malformed JSON; paid protocols reject it. */ }
      this.onEvent(event);
    }
  }
}
