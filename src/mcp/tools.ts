/** The one tool of the MCP server: check a server at an address. It never starts a command. */
import { checkServer } from '../check.ts';
import { type Tool, ToolInputError } from './server.ts';

const text = { type: 'string' };
const outcome = { type: 'string', enum: ['works', 'unclear', 'fails'] };
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: 'object' as const,
  properties,
  required,
});

const REPORT = object(
  {
    target: text,
    name: text,
    transport: { type: 'string', enum: ['http', 'http+sse', 'stdio'] },
    state: { type: 'string', enum: ['checked', 'locked', 'unreachable', 'unreadable'] },
    reason: text,
    era: { type: 'string', enum: ['modern', 'dual', 'legacy'] },
    versions: { type: 'array', items: text },
    server: object({ name: text, version: text }),
    clients: object({ new: outcome, both: outcome, old: outcome }),
    findings: {
      type: 'array',
      items: object({
        id: text,
        level: { type: 'string', enum: ['error', 'warning', 'advice'] },
        message: text,
        fix: text,
        spec: text,
      }),
    },
  },
  ['target', 'transport', 'state', 'versions', 'findings'],
);

const checkMcpServer: Tool = {
  name: 'check_mcp_server',
  title: 'Check an MCP server',
  description:
    'Tells which versions of the Model Context Protocol the MCP server at an address speaks ' +
    '(2026-07-28 and older), what breaks with new clients and what to change. It calls no tool ' +
    'of that server. The server name in the result is what the server says about itself.',
  inputSchema: {
    ...object({ url: { type: 'string', description: 'The http or https address of the server.' } }),
    additionalProperties: false,
  },
  outputSchema: REPORT,
  annotations: { readOnlyHint: true, openWorldHint: true },
  async call(args) {
    const unknown = Object.keys(args).find((key) => key !== 'url');
    if (unknown !== undefined) throw new ToolInputError(`Unknown argument: ${unknown}`);
    const { url } = args;
    if (typeof url !== 'string') throw new ToolInputError('"url" must be a string.');
    try {
      return { ...(await checkServer({ url })) };
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      throw new ToolInputError(error.message);
    }
  },
};

export const tools: readonly Tool[] = [checkMcpServer];
