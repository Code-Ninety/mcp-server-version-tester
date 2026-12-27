#!/usr/bin/env node
import { createReadStream, readFileSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { run } from './command.ts';
import { answerLines } from './mcp/lines.ts';
import { createServer } from './mcp/server.ts';
import { tools } from './mcp/tools.ts';
import { MAX_LIST, readText } from './read.ts';

// A reader that stops early, such as `head`, is not an error.
process.stdout.on('error', (error: NodeJS.ErrnoException) => {
  process.exit(error.code === 'EPIPE' ? 0 : 2);
});

// A signal ends this process without its `exit` event, which ends the servers it started.
for (const [name, number] of [
  ['SIGHUP', 1],
  ['SIGINT', 2],
  ['SIGTERM', 15],
] as const) {
  process.once(name, () => process.exit(128 + number));
}

const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };

process.exitCode = await run(process.argv.slice(2), {
  version,
  read: (path) => readText(path === '-' ? process.stdin : createReadStream(path), MAX_LIST),
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  serve: () => {
    const answer = createServer({ name: 'mcp-server-version-tester', version, tools });
    return pipeline(process.stdin, (input) => answerLines(input, answer), process.stdout);
  },
});
