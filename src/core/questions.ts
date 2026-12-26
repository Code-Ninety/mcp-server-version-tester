import type { Answers, Outgoing, Question } from './types.ts';

/** Writes one question the way a client of that revision sends it. */
export function outgoing(
  _question: Question,
  _id: string,
  _client: { name: string; version: string },
): Outgoing {
  throw new Error('Not written yet.');
}

/** What to ask after `discover` and the first `initialize`. */
export function nextQuestions(_answers: Answers): Question[] {
  throw new Error('Not written yet.');
}
