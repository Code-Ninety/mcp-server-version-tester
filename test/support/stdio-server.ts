// Plays one MCP server on standard input and output: node stdio-server.ts '<StdioPlay as JSON>'
import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { answer, type Play } from './rules.ts';

export interface StdioPlay extends Play {
  /** Lines written to standard output at the start. */
  noise?: string[];
  /** Goes on when its input closes, and ignores the polite signal. */
  stubborn?: boolean;
  /** Writes one line for each start (`start <pid>`) and each request to this file. */
  log?: string;
  /** After the first question every later one stays without an answer. */
  oneAnswer?: boolean;
}

/** The command that starts this server. */
export const stdioCommand = (play: StdioPlay): string[] => [
  process.execPath,
  fileURLToPath(import.meta.url),
  JSON.stringify(play),
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const play = JSON.parse(process.argv[2] ?? '{}') as StdioPlay;
  const log = (line: string) => play.log !== undefined && appendFileSync(play.log, `${line}\n`);
  log(`start ${process.pid}`);
  for (const line of play.noise ?? []) process.stdout.write(`${line}\n`);
  if (play.stubborn) {
    process.on('SIGTERM', () => log('asked to stop'));
    // Never outlives a test for long, whatever the code under test forgets.
    setTimeout(() => process.exit(0), 15_000);
  }
  let answered = 0;
  for await (const line of createInterface({ input: process.stdin })) {
    const message = JSON.parse(line) as Record<string, unknown>;
    log(String(message['method']));
    if (message['id'] === undefined) continue;
    const reply = answer(play, message);
    if (reply.drop) process.exit(1);
    if (reply.silent || (play.oneAnswer && answered > 0)) continue;
    answered += 1;
    for (const one of reply.before ?? []) process.stdout.write(`${JSON.stringify(one)}\n`);
    const { body } = reply;
    process.stdout.write(`${typeof body === 'string' ? body : JSON.stringify(body)}\n`);
  }
}
