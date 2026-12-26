import type { Answer, Fields } from './types.ts';

/** True for a JSON object: not null, not a list. */
export function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The `result` of an answer, when it is an object. */
export function resultOf(answer: Answer | undefined): Fields | undefined {
  const result = answer?.message?.['result'];
  return isFields(result) ? result : undefined;
}

/** The `error` of an answer, when it has a number as its code. */
export function errorOf(answer: Answer | undefined): (Fields & { code: number }) | undefined {
  const error = answer?.message?.['error'];
  return isFields(error) && typeof error['code'] === 'number'
    ? (error as Fields & { code: number })
    : undefined;
}

/** The version that `initialize` gave, when it is a text. */
export function openedVersion(answer: Answer | undefined): string | undefined {
  const version = resultOf(answer)?.['protocolVersion'];
  return typeof version === 'string' ? version : undefined;
}
