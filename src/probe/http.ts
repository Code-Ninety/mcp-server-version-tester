import type { Answers, CheckOptions } from '../core/types.ts';

/** Asks a server over HTTP. Never throws for anything the server does. */
export async function askHttp(
  _target: { url: string; headers?: Record<string, string> },
  _options: CheckOptions,
): Promise<Answers> {
  throw new Error('Not written yet.');
}
