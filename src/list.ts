/** Reads a list of servers: one address per line, or the JSON settings of an MCP client. */
import { isFields } from './core/read.ts';
import { clean } from './core/text.ts';
import type { Fields, Target } from './core/types.ts';
import { refuse } from './target.ts';

export interface List {
  targets: Target[];
  /** Entries that are not checked, and why. */
  skipped: { name: string; reason: string }[];
}

const MAX_SERVERS = 100_000;
const NEITHER = 'It has neither a right url nor command.';
const PLACEHOLDER = 'It holds \u0024{...}, which is not filled in.';
const COMMAND = 'It starts a command. Add --run-commands to run it.';
const BYTE_ORDER_MARK = /^\uFEFF/;
const LINE = /^(\S+)(?:\s+(.+))?$/;

/** Reads a list. Throws an Error that says what is wrong with it. */
export function parseList(text: string, options: { runCommands?: boolean } = {}): List {
  const content = text.replace(BYTE_ORDER_MARK, '').trim();
  const json = content.startsWith('{') || content.startsWith('[');
  const list = json ? settings(content, options.runCommands ?? false) : lines(content);
  if (list.targets.length + list.skipped.length === 0) {
    throw new Error('The list names no server.');
  }
  return list;
}

function refuseMany(count: number): void {
  if (count > MAX_SERVERS) throw new Error('A list holds at most 100,000 servers.');
}

function lines(content: string): List {
  const targets: Target[] = [];
  for (const [at, raw] of content.split('\n').entries()) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const [, url = '', name] = LINE.exec(line) ?? [];
    const target = { url, ...named(name) };
    if (reasonAgainst(target) !== undefined) {
      throw new Error(
        `Line ${at + 1} of the list is no http or https address without a user name.`,
      );
    }
    targets.push(target);
    refuseMany(targets.length);
  }
  return { targets, skipped: [] };
}

function settings(content: string, runCommands: boolean): List {
  const list: List = { targets: [], skipped: [] };
  const entries = Object.entries(serversOf(content));
  refuseMany(entries.length);
  for (const [key, server] of entries) {
    const name = clean(key);
    const target = targetOf(name, server);
    const reason = target ? (reasonAgainst(target) ?? held(target, runCommands)) : NEITHER;
    if (!target || reason !== undefined) list.skipped.push({ name, reason: reason ?? NEITHER });
    else list.targets.push(target);
  }
  return list;
}

function serversOf(content: string): Fields {
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    throw new Error('The list is not valid JSON.');
  }
  const servers = isFields(value) ? (value['mcpServers'] ?? value['servers']) : undefined;
  if (!isFields(servers)) throw new Error('The list has no "mcpServers" or "servers".');
  return servers;
}

function named(name: string | undefined): { name?: string } {
  const cleaned = clean(name ?? '');
  return cleaned === '' ? {} : { name: cleaned };
}

function isTexts(value: unknown): value is Record<string, string> {
  return isFields(value) && Object.values(value).every((one) => typeof one === 'string');
}

/** The server of one entry, or undefined when the entry is not written like one. */
function targetOf(name: string, server: unknown): Target | undefined {
  if (!isFields(server)) return undefined;
  const { url, headers = {}, command, args = [], env = {} } = server;
  if (typeof url === 'string') return isTexts(headers) ? { name, url, headers } : undefined;
  const words = Array.isArray(args) && args.every((one) => typeof one === 'string');
  if (typeof command !== 'string' || !words || !isTexts(env)) return undefined;
  return { name, command, args: args as string[], env };
}

/** Why a server cannot be asked at all. */
function reasonAgainst(target: Target): string | undefined {
  try {
    refuse(target);
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
}

/** Why a server that could be asked is left out. */
function held(target: Target, runCommands: boolean): string | undefined {
  const words =
    'url' in target
      ? [target.url, ...Object.values(target.headers ?? {})]
      : [target.command, ...(target.args ?? []), ...Object.values(target.env ?? {})];
  if (words.some((word) => word.includes('${'))) return PLACEHOLDER;
  return 'command' in target && !runCommands ? COMMAND : undefined;
}
