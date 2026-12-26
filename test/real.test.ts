/** Servers made with the official packages: 2.6.0 speaks both, 1.32.3 the older versions. */
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { McpServer as OldServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { describe, expect, test } from 'vitest';
import { checkServer } from '../src/check.ts';

const info = { name: 'real', version: '1.0.0' };
const OLDER = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

async function serve(handle: (request: Request, raw: IncomingMessage) => Promise<Response>) {
  const server = createServer(async (raw, answer) => {
    const chunks: Buffer[] = [];
    for await (const chunk of raw) chunks.push(chunk);
    const headers = new Headers(raw.headers as Record<string, string>);
    const body = chunks.length > 0 ? { body: Buffer.concat(chunks) } : {};
    const request = new Request(`http://${raw.headers.host}${raw.url}`, {
      method: raw.method ?? 'POST',
      headers,
      ...body,
    });
    const response = await handle(request, raw);
    answer.writeHead(response.status, Object.fromEntries(response.headers));
    answer.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`,
    close: () => server.close(),
  };
}

function modern(legacy: 'stateless' | 'reject') {
  const make = () => {
    const server = new McpServer(info, { capabilities: { tools: {} } });
    server.registerTool('hello', { description: 'Says hello.' }, () => ({
      content: [{ type: 'text', text: 'hello' }],
    }));
    return server;
  };
  return createMcpHandler(make, { legacy });
}

describe('@modelcontextprotocol/server 2.6.0', () => {
  test.each([
    ['stateless', 'dual', ['2026-07-28', ...OLDER], 'works'],
    ['reject', 'modern', ['2026-07-28'], 'fails'],
  ] as const)('legacy: %s', async (legacy, era, versions, old) => {
    const handler = modern(legacy);
    const server = await serve((request) => handler.fetch(request));
    try {
      const report = await checkServer({ url: server.url });
      expect(report).toMatchObject({ state: 'checked', era, server: info });
      expect(report.versions).toEqual(expect.arrayContaining([...versions]));
      expect(report.clients).toEqual({ new: 'works', both: 'works', old });
      expect(report.findings.filter(({ level }) => level === 'error')).toEqual([]);
    } finally {
      server.close();
    }
  });
});

describe('@modelcontextprotocol/sdk 1.32.3', () => {
  test.each([true, false])('with sessions: %s', async (sessions) => {
    const open = new Map<string, StreamableHTTPServerTransport>();
    let next = 0;
    const server = createServer(async (request, response) => {
      const known = open.get(String(request.headers['mcp-session-id']));
      if (known) return known.handleRequest(request, response);
      const transport = new StreamableHTTPServerTransport({
        ...(sessions && {
          sessionIdGenerator: () => {
            next += 1;
            return `s${next}`;
          },
          onsessioninitialized: (id: string) => void open.set(id, transport),
          onsessionclosed: (id: string) => void open.delete(id),
        }),
      });
      const mcp = new OldServer(info, { capabilities: { tools: {}, logging: {} } });
      // The package's own types do not agree under exactOptionalPropertyTypes.
      await mcp.connect(transport as Parameters<typeof mcp.connect>[0]);
      return transport.handleRequest(request, response);
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
      const report = await checkServer({ url });
      expect(report).toMatchObject({
        era: 'legacy',
        versions: OLDER,
        clients: { new: 'fails', both: 'works', old: 'works' },
      });
      const ids = report.findings.map(({ id }) => id);
      expect(ids).toContain('change.logging');
      expect(ids.includes('change.session')).toBe(sessions);
      expect(open.size).toBe(0);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});
