/** Checks one server or many: refuses what cannot be asked, asks, and judges the answers. */
import { judge } from './core/judge.ts';
import type { CheckOptions, Report, Target } from './core/types.ts';
import { askHttp } from './probe/http.ts';
import { askStdio } from './probe/stdio.ts';

type CommandTarget = Extract<Target, { command: string }>;

/** Headers that are ours, or that belong to the connection. */
const OWN_HEADERS = [
  'accept',
  'content-type',
  'mcp-protocol-version',
  'mcp-method',
  'mcp-session-id',
  'host',
  'content-length',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'expect',
];
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const MAX_TIMEOUT = 600_000;
const MAX_PARALLEL = 32;

/** Checks one server. Throws a TypeError for a target that cannot be asked. */
export async function checkServer(target: Target, options: CheckOptions = {}): Promise<Report> {
  refuseOptions(options);
  refuse(target);
  return ask(target, options);
}

/** Checks many servers, a few at a time, and yields each report when it is there. */
export async function* checkServers(
  targets: readonly Target[],
  options: CheckOptions & { parallel?: number } = {},
): AsyncGenerator<{ index: number; report: Report }> {
  const { parallel = 4 } = options;
  refuseOptions(options);
  if (!(Number.isInteger(parallel) && parallel >= 1 && parallel <= MAX_PARALLEL)) {
    throw new TypeError(`parallel must be a whole number from 1 to ${MAX_PARALLEL}.`);
  }
  for (const target of targets) refuse(target);

  const waiting = byHost(targets);
  const running = new Map<string, Promise<{ host: string; index: number; report: Report }>>();
  const start = () => {
    for (const [host, queue] of waiting) {
      if (running.size >= parallel) return;
      // One host is never asked about two servers at once.
      if (running.has(host)) continue;
      const index = queue.pop() as number;
      if (queue.length === 0) waiting.delete(host);
      const checked = ask(targets[index] as Target, options);
      running.set(
        host,
        checked.then((report) => ({ host, index, report })),
      );
    }
  };
  for (start(); running.size > 0; start()) {
    const { host, index, report } = await Promise.race(running.values());
    running.delete(host);
    yield { index, report };
  }
}

/** The places in the list by host, the next one last. A command is a host of its own. */
function byHost(targets: readonly Target[]): Map<string, number[]> {
  const hosts = new Map<string, number[]>();
  for (let index = targets.length - 1; index >= 0; index -= 1) {
    const target = targets[index] as Target;
    const host = 'url' in target ? new URL(target.url).hostname : `command ${index}`;
    const queue = hosts.get(host);
    if (queue) queue.push(index);
    else hosts.set(host, [index]);
  }
  // The list was walked backwards, so the hosts stand in the wrong order.
  return new Map([...hosts].sort(([, one], [, two]) => (one.at(-1) ?? 0) - (two.at(-1) ?? 0)));
}

async function ask(target: Target, options: CheckOptions): Promise<Report> {
  const answers =
    'url' in target ? await askHttp(target, options) : await askStdio(target, options);
  const { name } = target;
  return judge({ target: shown(target), ...(name !== undefined && { name }) }, answers);
}

function refuseOptions({ timeoutMs = 10_000 }: CheckOptions): void {
  if (!(timeoutMs > 0 && timeoutMs <= MAX_TIMEOUT)) {
    throw new TypeError(`timeoutMs must be above 0 and at most ${MAX_TIMEOUT}.`);
  }
}

/** Throws a TypeError for a target that cannot be asked. It repeats no value of a header. */
function refuse(target: Target): void {
  if (!('url' in target)) {
    refuseCommand(target);
    return;
  }
  if (!URL.canParse(target.url)) throw new TypeError('The address is not an http or https URL.');
  const { protocol, username, password } = new URL(target.url);
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new TypeError('The address is not an http or https URL.');
  }
  if (username !== '' || password !== '') {
    throw new TypeError('A user name in the address is refused: give a header instead.');
  }
  for (const [name, value] of Object.entries(target.headers ?? {})) refuseHeader(name, value);
}

/** A command that could not be started as it is written. It repeats no argument or value. */
function refuseCommand({ command, args = [], env = {} }: CommandTarget): void {
  const words = [command, ...args, ...Object.entries(env).flat()];
  if (command === '' || words.some((word) => word.includes('\0'))) {
    throw new TypeError('The command is empty, or holds a zero byte.');
  }
}

function refuseHeader(name: string, value: string): void {
  if (!HEADER_NAME.test(name)) throw new TypeError(`${JSON.stringify(name)} is no header name.`);
  if (OWN_HEADERS.includes(name.toLowerCase())) {
    throw new TypeError(`The header ${name} is set by this tool and cannot be replaced.`);
  }
  try {
    new Headers().set(name, value);
  } catch {
    // The error of `Headers` repeats the value, so it is not passed on.
    throw new TypeError(`The value of the header ${name} is not allowed.`);
  }
}

/** The address without the values of its query, or the command without its arguments. */
function shown(target: Target): string {
  if ('url' in target) return shownAddress(target.url);
  const { command, args = [] } = target;
  if (args.length === 0) return command;
  return `${command} (${args.length} argument${args.length === 1 ? '' : 's'})`;
}

function shownAddress(url: string): string {
  const { origin, pathname, search } = new URL(url);
  if (search === '') return `${origin}${pathname}`;
  const query = search
    .slice(1)
    .split('&')
    .map((pair) => (pair.includes('=') ? `${pair.slice(0, pair.indexOf('='))}=…` : '…'));
  return `${origin}${pathname}?${query.join('&')}`;
}
