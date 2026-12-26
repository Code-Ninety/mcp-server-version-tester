import type { Answers, Report } from './types.ts';

/** Turns the answers of one server into the report. Reads only; asks nothing. */
export function judge(_target: { target: string; name?: string }, _answers: Answers): Report {
  throw new Error('Not written yet.');
}
