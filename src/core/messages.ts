import { isFields } from './read.ts';
import type { Fields } from './types.ts';

/** Reads the text of one answer piece by piece and picks the message that answers `id`. */
export interface MessageReader {
  /** Returns the message with the right id as soon as it is complete. */
  push(text: string): Fields | undefined;
  /** At the end: that message, or else the first one with a `result` or an `error.code`. */
  end(): Fields | undefined;
}

const LINE_END = /\r\n|\r|\n/;

/** Keeps the message with our id, and the first one that looks like an answer. */
function picker(id: string) {
  let ours: Fields | undefined;
  let other: Fields | undefined;
  function keep(one: unknown): void {
    if (!isFields(one) || !('result' in one || 'error' in one)) return;
    if (one['id'] === id) ours ??= one;
    else if (isAnswer(one)) other ??= one;
  }
  return {
    take(text: string): Fields | undefined {
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch {
        // Not JSON: there is nothing to keep.
      }
      for (const one of Array.isArray(value) ? value : [value]) keep(one);
      return ours;
    },
    best: () => ours ?? other,
  };
}

function isAnswer(message: Fields): boolean {
  const error = message['error'];
  return 'result' in message || (isFields(error) && typeof error['code'] === 'number');
}

/** For a body that is one JSON message or a list of them. */
export function jsonReader(id: string): MessageReader {
  const pieces: string[] = [];
  const picked = picker(id);
  return {
    push(text) {
      pieces.push(text);
      return undefined;
    },
    end() {
      picked.take(pieces.join(''));
      return picked.best();
    },
  };
}

/** For an event stream. */
export function eventReader(id: string): MessageReader {
  const picked = picker(id);
  let line: string[] = [];
  let data: string[] = [];
  let afterReturn: boolean | undefined;

  function readLine(text: string): Fields | undefined {
    if (text === '') {
      if (data.length === 0) return undefined;
      const event = data.join('\n');
      data = [];
      return picked.take(event);
    }
    if (text.startsWith('data:')) data.push(text.slice(5));
    return undefined;
  }

  return {
    push(text) {
      if (text === '') return undefined;
      const rest = afterReturn && text.startsWith('\n') ? text.slice(1) : text;
      afterReturn = rest.endsWith('\r');
      const parts = rest.split(LINE_END);
      const open = parts.pop() as string;
      let found: Fields | undefined;
      for (const part of parts) {
        line.push(part);
        found ??= readLine(line.join(''));
        line = [];
      }
      line.push(open);
      return found;
    },
    end: () => picked.best(),
  };
}

/** True for an object with `jsonrpc` and one of `method`, `result`, `error`. */
export function isMessage(value: unknown): value is Fields {
  return (
    isFields(value) &&
    'jsonrpc' in value &&
    ('method' in value || 'result' in value || 'error' in value)
  );
}
