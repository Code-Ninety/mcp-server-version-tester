/**
 * Asks a server on standard input and output. `server/discover` comes first; if it gives no result,
 * `initialize` follows in the same process, as a client falls back. Each older version is asked in
 * a process of its own. One process runs at a time.
 */
import { nextQuestions } from '../core/questions.ts';
import { resultOf } from '../core/read.ts';
import {
  type Answer,
  type Answers,
  type CheckOptions,
  OLDER,
  type Question,
} from '../core/types.ts';
import { type Command, type Server, start } from './process.ts';

/** Starts a process, lets `talk` use it, stops it and takes down how it behaved. */
type Session = <T>(talk: (server: Server) => Promise<T>) => Promise<T>;

/** Starts a server, asks it on standard input and stops it. Never throws for what it does. */
export async function askStdio(target: Command, options: CheckOptions): Promise<Answers> {
  const { timeoutMs = 10_000, quick = false } = options;
  const manners = { noise: false, stubborn: false };
  const session: Session = async (talk) => {
    const server = start(target, timeoutMs);
    try {
      return await talk(server);
    } finally {
      const { noise, stubborn } = await server.stop();
      manners.noise ||= noise;
      manners.stubborn ||= stubborn;
    }
  };

  const answers = await session((server) => first(server, quick));
  const initialize = { kind: 'initialize', version: OLDER[0] } as const;
  answers.initialize[OLDER[0]] ??= await session((server) => server.ask(initialize));
  const older = quick ? [] : nextQuestions(answers).filter((one) => one.kind === 'initialize');
  for (const question of older) {
    answers.initialize[question.version] = await session((server) => server.ask(question));
  }
  return {
    ...answers,
    ...(manners.noise && { noise: true }),
    ...(manners.stubborn && { stubborn: true }),
  };
}

/** What the first process is asked. */
async function first(server: Server, quick: boolean): Promise<Answers> {
  const discover = await server.ask({ kind: 'discover' });
  const answers: Answers = { transport: 'stdio', discover, initialize: {} };
  if (resultOf(discover)) {
    if (!quick) await askAll(server, nextQuestions(answers), answers);
    return answers;
  }
  const fallback: Answer = await server.ask({ kind: 'initialize', version: OLDER[0] });
  answers.fallback = fallback;
  if (resultOf(fallback)) answers.initialize[OLDER[0]] = fallback;
  return answers;
}

/** Questions about the new version, one after the other. */
async function askAll(server: Server, questions: Question[], answers: Answers): Promise<void> {
  for (const question of questions) {
    if (question.kind !== 'initialize') answers[question.kind] = await server.ask(question);
  }
}
