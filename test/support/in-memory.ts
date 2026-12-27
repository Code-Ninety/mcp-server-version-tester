import { jsonReader } from '../../src/core/messages.ts';
import { nextQuestions, outgoing } from '../../src/core/questions.ts';
import type { Answer, Answers, Question } from '../../src/core/types.ts';
import { type HttpPlay, TYPES } from './http-server.ts';
import { answer, type Reply } from './rules.ts';

/** The answers of a played server without a network, so that the core can be tested alone. */
export function answersOf(play: HttpPlay): Answers {
  let count = 0;
  const ask = (question: Question): Answer => {
    count += 1;
    const id = `q${count}`;
    const { message, headers } = outgoing(question, id, { name: 'test', version: '1.0.0' });
    const lower = Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]);
    return arrived(play.post ?? answer(play, message, Object.fromEntries(lower)), id);
  };
  const answers: Answers = {
    transport: play.endpoint === undefined ? 'http' : 'http+sse',
    discover: ask({ kind: 'discover' }),
    initialize: { '2025-11-25': ask({ kind: 'initialize', version: '2025-11-25' }) },
  };
  for (const question of nextQuestions(answers)) {
    if (question.kind === 'initialize') answers.initialize[question.version] = ask(question);
    else answers[question.kind] = ask(question);
  }
  return answers;
}

function arrived(reply: Reply, id: string): Answer {
  if (reply.silent) return { id, failure: 'timeout' };
  if (reply.drop) return { id, failure: 'closed' };
  const { status = 200, type = 'json', body = '', headers = {} } = reply;
  const reader = jsonReader(id);
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const message = reader.push(text) ?? reader.end();
  return {
    id,
    status,
    contentType: type === 'none' || type === 'bare' ? '' : (TYPES[type]?.split(';')[0] ?? type),
    ...(message && { message }),
    ...(headers['mcp-session-id'] && { session: true }),
    ...(headers['location'] && { location: headers['location'] }),
  };
}
