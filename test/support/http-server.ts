import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type Asked, answer, kindOf, type Play, type Reply } from './rules.ts';

export interface Request {
  verb: string;
  path: string;
  /** Undefined for GET, DELETE and bodies that are not JSON. */
  asked: Asked | undefined;
  headers: IncomingMessage['headers'];
  message: Record<string, unknown> | undefined;
}

export interface HttpPlay extends Play {
  /** The first event of the stream that the oldest transport opens on GET. */
  endpoint?: string;
  /** Answers every POST, whatever it asks. */
  post?: Reply;
}

export const TYPES: Record<string, string> = {
  json: 'application/json',
  sse: 'text/event-stream',
  html: 'text/html; charset=utf-8',
  text: 'text/plain',
};

/** Plays one MCP server on this computer. */
export async function playHttp(play: HttpPlay) {
  const seen: Request[] = [];
  const server = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    let message: Request['message'];
    try {
      message = JSON.parse(text);
    } catch {
      message = undefined;
    }
    const { method: verb = '', url: path = '', headers } = request;
    seen.push({ verb, path, asked: message && kindOf(message, headers), headers, message });
    send(response, replyTo(play, verb, headers, message));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  const close = () =>
    new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    });
  return { url: `http://127.0.0.1:${port}/mcp`, seen, close };
}

function replyTo(
  play: HttpPlay,
  verb: string,
  headers: IncomingMessage['headers'],
  message: Request['message'],
): Reply {
  if (verb === 'GET' && play.endpoint !== undefined) {
    return { type: 'text/event-stream', body: `event: endpoint\ndata: ${play.endpoint}\n\n` };
  }
  if (verb !== 'POST') return { status: 405, type: 'none' };
  if (play.post) return play.post;
  if (message === undefined) return { status: 400, type: 'text', body: 'Bad Request' };
  const accept = headers.accept ?? '';
  if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
    return { status: 406, type: 'text', body: 'Not Acceptable' };
  }
  if (!headers['content-type']?.includes('application/json')) {
    return { status: 415, type: 'text', body: 'Unsupported Media Type' };
  }
  return answer(play, message, headers);
}

function send(response: ServerResponse, reply: Reply): void {
  if (reply.silent) return;
  if (reply.drop) {
    response.destroy();
    return;
  }
  const { status = 200, type = 'json', body = '', before = [], headers = {} } = reply;
  const contentType = TYPES[type] ?? type;
  response.writeHead(
    status,
    type === 'none' || type === 'bare' ? headers : { 'content-type': contentType, ...headers },
  );
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  if (type === 'sse') {
    response.write(': ping\n\n');
    for (const one of before) response.write(`event: message\ndata: ${JSON.stringify(one)}\n\n`);
    response.write(`event: message\nid: 7\ndata: ${text}\n\n`);
    if (!reply.keepOpen) response.end();
  } else if (type === 'none') {
    response.end();
  } else {
    response.end(text);
  }
}
