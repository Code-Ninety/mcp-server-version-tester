import type { Fields } from './types.ts';

/** Reads the text of one answer piece by piece and picks the message that answers `id`. */
export interface MessageReader {
  /** Returns the message with the right id as soon as it is complete. */
  push(text: string): Fields | undefined;
  /** At the end: that message, or else the first one with a `result` or an `error.code`. */
  end(): Fields | undefined;
}

/** For a body that is one JSON message or a list of them. */
export function jsonReader(_id: string): MessageReader {
  throw new Error('Not written yet.');
}

/** For an event stream. */
export function eventReader(_id: string): MessageReader {
  throw new Error('Not written yet.');
}

/** True for an object with `jsonrpc` and one of `method`, `result`, `error`. */
export function isMessage(_value: unknown): _value is Fields {
  throw new Error('Not written yet.');
}
