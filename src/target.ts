/** Refuses a server that cannot be asked, before anything is sent or started. */
import type { Target } from './core/types.ts';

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
const NOT_A_URL = 'The address is not an http or https URL.';

/** Throws a TypeError for a target that cannot be asked. It repeats no value of a header. */
export function refuse(target: Target): void {
  if (!('url' in target)) {
    refuseCommand(target);
    return;
  }
  if (!URL.canParse(target.url)) throw new TypeError(NOT_A_URL);
  const { protocol, username, password } = new URL(target.url);
  if (protocol !== 'http:' && protocol !== 'https:') throw new TypeError(NOT_A_URL);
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
  if (!HEADER_NAME.test(name)) {
    // Not repeated: a header that is written wrong may hold a key in this place.
    throw new TypeError('The name of a header holds a character that is not allowed.');
  }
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
