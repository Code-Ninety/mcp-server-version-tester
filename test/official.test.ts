/** Proves the answer key without this project's code: official files, schema and client. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { describe, expect, test, vi } from 'vitest';
import type { Outcome } from '../src/core/types.ts';
import { HTTP_CASES, STDIO_CASES } from './cases.ts';
import { playHttp } from './support/http-server.ts';
import { fits, official } from './support/official.ts';
import { answer, META } from './support/rules.ts';
import { stdioCommand } from './support/stdio-server.ts';

const NEW = '2026-07-28';
const { files } = official<{ files: Record<string, { sha256: string }> }>('SOURCES.json');

test.each(Object.entries(files))('%s is the official file, unchanged', (name, { sha256 }) => {
  const bytes = readFileSync(new URL(`official/${name}`, import.meta.url));
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha256);
});

describe('the server we play keeps to the official schema', () => {
  const play = { modern: [NEW], legacy: ['2025-11-25'] };
  const ask = (method: string, version?: string, more: object = {}) => {
    const _meta = version && { [`${META}protocolVersion`]: version };
    return answer(play, { id: 'a', method, params: { ...more, ...(_meta && { _meta }) } }).body;
  };
  test.each([
    [NEW, 'DiscoverResultResponse', ask('server/discover', NEW)],
    [NEW, 'ListToolsResultResponse', ask('tools/list', NEW)],
    [NEW, 'UnsupportedProtocolVersionError', ask('server/discover', '1900-01-01')],
    [NEW, 'JSONRPCErrorResponse', ask('nothing/here', NEW)],
  ])('%s %s', (version, definition, body) => {
    expect(fits(version, definition)(body)).toBe(true);
  });
  test('InitializeResult', () => {
    const body = ask('initialize', undefined, { protocolVersion: '2025-11-25' });
    expect(fits('2025-11-25', 'InitializeResult')((body as { result: unknown }).result)).toBe(true);
  });
});

/** The three kinds of clients as the official client plays them. */
const KINDS = { new: { pin: NEW }, both: 'auto', old: 'legacy' } as const;
type Transport = StreamableHTTPClientTransport | StdioClientTransport;

async function connects(kind: keyof typeof KINDS, transport: Transport): Promise<Outcome> {
  const mode = KINDS[kind];
  // On stdio the time limit covers the start of the process, which takes long on a busy machine.
  const [timeoutMs, timeout] =
    transport instanceof StdioClientTransport ? [3000, 8000] : [400, 1000];
  const probe = mode === 'legacy' ? {} : { probe: { timeoutMs } };
  const options = { versionNegotiation: { mode, ...probe } };
  const client = new Client({ name: 'test', version: '1.0.0' }, options);
  try {
    await client.connect(transport, { timeout });
    const tools = client.getServerCapabilities()?.tools !== undefined;
    if (client.getNegotiatedProtocolVersion() === NEW && tools) {
      await client.listTools(undefined, { timeout });
    }
    return 'works';
  } catch {
    return 'fails';
  } finally {
    await client.close();
  }
}

describe('the official client agrees with the key', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const known = (clients: Outcome[]) => clients.map((one) => (one === 'unclear' ? '?' : one));
  const compare = async (clients: Outcome[], open: () => Transport) => {
    const seen: string[] = [];
    for (const [at, kind] of (['new', 'both', 'old'] as const).entries()) {
      seen.push(clients[at] === 'unclear' ? '?' : await connects(kind, open()));
    }
    expect(seen).toEqual(known(clients));
  };

  test.each(HTTP_CASES.filter(({ expected }) => expected.clients))('HTTP, $name', async (one) => {
    const server = await playHttp(one.play);
    try {
      const open = () => new StreamableHTTPClientTransport(new URL(server.url));
      await compare(one.expected.clients ?? [], open);
    } finally {
      await server.close();
    }
  });

  test.each(STDIO_CASES.filter(({ expected }) => expected.clients))(
    'stdio, $name',
    async (one) => {
      const [command = '', ...args] = stdioCommand(one.play);
      await compare(
        one.expected.clients ?? [],
        () => new StdioClientTransport({ command, args, stderr: 'ignore' }),
      );
    },
    40_000,
  );
});
