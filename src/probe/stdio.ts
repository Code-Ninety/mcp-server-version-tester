import type { Answers, CheckOptions } from '../core/types.ts';

/** Starts a server, asks it on standard input and stops it. Never throws for what it does. */
export async function askStdio(
  _target: { command: string; args?: string[]; env?: Record<string, string> },
  _options: CheckOptions,
): Promise<Answers> {
  throw new Error('Not written yet.');
}
