/**
 * Asks a server over HTTP: the two questions that tell the versions apart at the same time, then
 * the rest. It calls no tool, follows no redirect and talks to no other address than the one given.
 */
import { randomUUID } from 'node:crypto';
import { CLIENT } from '../client.ts';
import { eventReader, jsonReader } from '../core/messages.ts';
import { nextQuestions, outgoing } from '../core/questions.ts';
import { errorOf, resultOf } from '../core/read.ts';
import { address } from '../core/text.ts';
import {
  type Answer,
  type Answers,
  type CheckOptions,
  OLDER,
  type Question,
} from '../core/types.ts';

/** The most that is read of one answer, in bytes. */
const MAX_ANSWER = 1_000_000;
const EVENT_STREAM = 'text/event-stream';
const BLANK_LINE = /\r\n\r\n|\n\n|\r\r/;
const LINE_END = /\r\n|\r|\n/;
const ENDPOINT_EVENT = /^event: ?endpoint$/;
/** Statuses with which a server of the oldest transport turns a POST away. */
const POST_REFUSED = [400, 404, 405];

interface Server {
  url: string;
  headers: Record<string, string>;
  timeoutMs: number;
  /** The sessions the server opened, to be closed at the end. */
  sessions: { id: string; version: string }[];
}

/** Asks a server over HTTP. Never throws for anything the server does. */
export async function askHttp(
  target: { url: string; headers?: Record<string, string> },
  options: CheckOptions,
): Promise<Answers> {
  const server: Server = {
    url: target.url,
    headers: target.headers ?? {},
    // `AbortSignal.timeout` takes whole numbers only.
    timeoutMs: Math.ceil(options.timeoutMs ?? 10_000),
    sessions: [],
  };
  const [discover, initialize] = await Promise.all([
    ask(server, { kind: 'discover' }),
    ask(server, { kind: 'initialize', version: OLDER[0] }),
  ]);
  const answers: Answers = {
    transport: 'http',
    discover,
    initialize: { [OLDER[0]]: initialize },
  };
  if (!options.quick) await askRest(server, answers);
  await closeSessions(server);
  if (mayBeOldest(discover, initialize) && (await opensEndpoint(server))) {
    answers.transport = 'http+sse';
  }
  return answers;
}

async function askRest(server: Server, answers: Answers): Promise<void> {
  const asked = nextQuestions(answers).map(async (question) => {
    const answer = await ask(server, question);
    if (question.kind === 'initialize') answers.initialize[question.version] = answer;
    else answers[question.kind] = answer;
  });
  await Promise.all(asked);
}

/** One request with its time limit. */
function request(server: Server, method: string, headers: Record<string, string>, body?: string) {
  return fetch(server.url, {
    method,
    headers: { ...server.headers, ...headers },
    redirect: 'manual',
    signal: AbortSignal.timeout(server.timeoutMs),
    ...(body !== undefined && { body }),
  });
}

async function ask(server: Server, question: Question): Promise<Answer> {
  const { message, headers } = outgoing(question, randomUUID(), CLIENT);
  const answer: Answer = { id: message.id };
  try {
    const sent = {
      Accept: `application/json, ${EVENT_STREAM}`,
      'Content-Type': 'application/json',
      ...headers,
    };
    const response = await request(server, 'POST', sent, JSON.stringify(message));
    readHead(server, question, response, answer);
    await readMessage(response, answer);
  } catch (error) {
    if ((error as Error).name === 'TimeoutError') answer.failure = 'timeout';
    else Object.assign(answer, { failure: 'closed', ...detailOf(error as Error) });
  }
  return answer;
}

/** Why `fetch` failed: a code of the system, or the words of `fetch` for a port it refuses. */
function detailOf({ cause }: Error): Pick<Answer, 'detail'> {
  const { code, message } = (cause ?? {}) as { code?: string; message?: string };
  const detail = code ?? (message === 'bad port' ? 'fetch refuses this port (bad port)' : '');
  return detail === '' ? {} : { detail };
}

/** Takes down what the status line and the headers say. */
function readHead(server: Server, question: Question, response: Response, answer: Answer): void {
  answer.status = response.status;
  answer.contentType = mediaType(response.headers.get('content-type') ?? '');
  const session = response.headers.get('mcp-session-id');
  if (session !== null) {
    answer.session = true;
    const version = question.kind === 'initialize' ? question.version : OLDER[0];
    server.sessions.push({ id: session, version });
  }
  const location = response.headers.get('location');
  if (location !== null && URL.canParse(location, server.url)) {
    answer.location = address(new URL(location, server.url).href);
  }
}

function mediaType(header: string): string {
  return (header.split(';')[0] as string).trim().toLowerCase();
}

/** Reads the body up to the message that answers, and leaves the rest. */
async function readMessage(response: Response, answer: Answer): Promise<void> {
  const reader =
    answer.contentType === EVENT_STREAM ? eventReader(answer.id) : jsonReader(answer.id);
  let found = undefined as Answer['message'];
  const fits = await readText(response, (text) => {
    found = reader.push(text);
    return found !== undefined;
  });
  if (!fits) {
    answer.failure = 'too-large';
    return;
  }
  const message = found ?? reader.end();
  if (message !== undefined) answer.message = message;
}

/**
 * Hands the body on piece by piece until `done` says so or it ends. False when it is larger than
 * the limit. Leaving the loop cancels the body, so no stream stays open.
 */
async function readText(response: Response, done: (text: string) => boolean): Promise<boolean> {
  const decoder = new TextDecoder();
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > MAX_ANSWER) return false;
    if (done(decoder.decode(chunk, { stream: true }))) break;
  }
  return true;
}

/** Sends a request whose answer is not read. */
async function end(server: Server, method: string, headers: Record<string, string>): Promise<void> {
  try {
    const response = await request(server, method, headers);
    await response.body?.cancel();
  } catch {
    // A session that cannot be closed expires on the server.
  }
}

async function closeSessions(server: Server): Promise<void> {
  const closed = server.sessions.map(({ id, version }) =>
    end(server, 'DELETE', { 'Mcp-Session-Id': id, 'MCP-Protocol-Version': version }),
  );
  await Promise.all(closed);
}

/** True when nothing spoke JSON-RPC and the POST was turned away. */
function mayBeOldest(discover: Answer, initialize: Answer): boolean {
  const spoke = [discover, initialize].some((one) => resultOf(one) ?? errorOf(one));
  return !spoke && POST_REFUSED.includes(initialize.status ?? 0);
}

/** The first event of a stream, or undefined while it is not complete. */
function firstEvent(text: string): string | undefined {
  return text
    .split(BLANK_LINE)
    .slice(0, -1)
    .find((block) => block.split(LINE_END).some((line) => line !== '' && !line.startsWith(':')));
}

/** True when a GET opens the stream of the transport of 2024-11-05. Its address is not called. */
async function opensEndpoint(server: Server): Promise<boolean> {
  let text = '';
  try {
    const response = await request(server, 'GET', { Accept: EVENT_STREAM });
    const type = mediaType(response.headers.get('content-type') ?? '');
    if (response.status !== 200 || type !== EVENT_STREAM) {
      await response.body?.cancel();
      return false;
    }
    await readText(response, (piece) => {
      text += piece;
      return firstEvent(text) !== undefined;
    });
  } catch {
    // What was read before the time limit still counts.
  }
  return (firstEvent(text)?.split(LINE_END) ?? []).some((line) => ENDPOINT_EVENT.test(line));
}
