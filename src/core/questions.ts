import { isFields, openedVersion, resultOf } from './read.ts';
import { type Answers, CURRENT, OLDER, type Outgoing, type Question } from './types.ts';

const META = 'io.modelcontextprotocol/';
/** A version that nobody speaks. */
const UNKNOWN = '1900-01-01';
const NO_SUCH_METHOD = 'mcp-server-version-tester/unknown';

type Client = { name: string; version: string };

/** Writes one question the way a client of that revision sends it. */
export function outgoing(question: Question, id: string, client: Client): Outgoing {
  if (question.kind === 'initialize') {
    const params = { protocolVersion: question.version, capabilities: {}, clientInfo: client };
    return { message: { jsonrpc: '2.0', id, method: 'initialize', params }, headers: {} };
  }
  const { kind } = question;
  const version = kind === 'unknownVersion' ? UNKNOWN : CURRENT;
  const method = methodOf(kind);
  const _meta = {
    [`${META}protocolVersion`]: version,
    [`${META}clientInfo`]: client,
    [`${META}clientCapabilities`]: {},
  };
  return {
    message: { jsonrpc: '2.0', id, method, params: { _meta } },
    headers: {
      'MCP-Protocol-Version': version,
      'Mcp-Method': kind === 'wrongHeader' ? 'tools/list' : method,
    },
  };
}

function methodOf(kind: Exclude<Question['kind'], 'initialize'>): string {
  if (kind === 'toolsList') return 'tools/list';
  return kind === 'unknownMethod' ? NO_SUCH_METHOD : 'server/discover';
}

/** What to ask after `discover` and the first `initialize`. */
export function nextQuestions(answers: Answers): Question[] {
  return [...newQuestions(answers), ...olderQuestions(answers)];
}

function newQuestions({ discover, transport }: Answers): Question[] {
  const result = resultOf(discover) ?? {};
  const supported = result['supportedVersions'];
  if (!Array.isArray(supported) || !supported.includes(CURRENT)) return [];
  const questions: Question[] = [{ kind: 'unknownVersion' }];
  if (transport === 'http') questions.push({ kind: 'wrongHeader' });
  questions.push({ kind: 'unknownMethod' });
  const capabilities = result['capabilities'];
  if (isFields(capabilities) && isFields(capabilities['tools'])) {
    questions.push({ kind: 'toolsList' });
  }
  return questions;
}

function olderQuestions({ initialize }: Answers): Question[] {
  const given = Object.values(initialize).map(openedVersion);
  if (given.every((version) => version === undefined)) return [];
  return OLDER.filter((version) => !(version in initialize) && !given.includes(version)).map(
    (version) => ({ kind: 'initialize', version }),
  );
}
