/**
 * One process of a server on standard input and output. One question is open at a time. What it
 * writes to standard error is thrown away, and it runs without a shell.
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { StringDecoder } from 'node:string_decoder';
import { CLIENT } from '../client.ts';
import { isMessage } from '../core/messages.ts';
import { outgoing } from '../core/questions.ts';
import { errorOf, isFields } from '../core/read.ts';
import type { Answer, Fields, Question } from '../core/types.ts';

/** The most that is read from one process, in bytes. */
const MAX_OUTPUT = 1_000_000;
/** How long a process gets after its input was closed, and again after the polite signal. */
const GRACE_MS = 1000;
/** The most broken messages that are read from one process: each one costs time. */
const MAX_BROKEN = 1000;
const WINDOWS = process.platform === 'win32';

export interface Command {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

/** What a process did besides answering. */
export interface Manners {
  /** Standard output held something that is no MCP message. */
  noise: boolean;
  /** The process went on after its input was closed. */
  stubborn: boolean;
}

export interface Server {
  ask(question: Question): Promise<Answer>;
  /** Closes the input, then ends the process and its children. */
  stop(): Promise<Manners>;
}

type Outcome = Pick<Answer, 'message' | 'failure' | 'detail'>;

interface Open {
  id: string;
  settle(outcome: Outcome): void;
}

interface Talk {
  open: Open | undefined;
  /** Every id that was sent: a late answer to an earlier question is left alone. */
  sent: Set<string>;
  /** Why no further question can be answered. */
  over: Outcome | undefined;
  noise: boolean;
  /** How many lines began like a message and were none. */
  broken: number;
}

/** What runs now. Ends with this process, however that ends. */
const running = new Set<ChildProcess>();
function endAll(): void {
  for (const child of running) signal(child, 'SIGKILL');
}

/** Starts a server. A command that cannot be started answers every question with `closed`. */
export function start(target: Command, timeoutMs: number): Server {
  const talk: Talk = { open: undefined, sent: new Set(), over: undefined, noise: false, broken: 0 };
  const child = launch(target);
  if (!child) return dead();
  if (running.size === 0) process.once('exit', endAll);
  running.add(child);
  const exited = new Promise<void>((done) => {
    child.once('exit', () => done());
    child.once('error', () => done());
  });
  const fail = (outcome: Outcome) => {
    talk.over ??= outcome;
    talk.open?.settle(talk.over);
  };
  child.once('close', (code, name) => {
    fail({ failure: 'closed', detail: name ?? `exit code ${code}` });
  });
  child.on('error', ({ code }: NodeJS.ErrnoException) => {
    fail({ failure: 'closed', ...(code !== undefined && { detail: code }) });
  });
  // A server that no longer reads is noticed by the time limit.
  child.stdin?.on('error', () => undefined);
  listen(child, talk, fail);

  return {
    ask: (question) => ask(child, talk, question, timeoutMs),
    async stop() {
      const stubborn = await end(child, exited);
      running.delete(child);
      if (running.size === 0) process.off('exit', endAll);
      return { noise: talk.noise, stubborn };
    },
  };
}

function launch({ command, args = [], env }: Command): ChildProcess | undefined {
  try {
    return spawn(command, args, {
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'ignore'],
      // A group of its own, so that its children can be ended with it.
      detached: !WINDOWS,
      windowsHide: true,
    });
  } catch {
    return undefined;
  }
}

function dead(): Server {
  return {
    ask: async () => ({ id: randomUUID(), failure: 'closed' }),
    stop: async () => ({ noise: false, stubborn: false }),
  };
}

/** Cuts the output into lines and hands each one on, up to the limit. */
function listen(child: ChildProcess, talk: Talk, fail: (outcome: Outcome) => void): void {
  const decoder = new StringDecoder('utf8');
  let size = 0;
  let line: string[] = [];
  const stopReading = () => {
    child.stdout?.destroy();
    fail({ failure: 'too-large' });
  };
  child.stdout?.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_OUTPUT) {
      stopReading();
      return;
    }
    const [first = '', ...rest] = decoder.write(chunk).split('\n');
    line.push(first);
    for (const next of rest) {
      read(talk, line.join('').trim());
      line = [next];
      if (talk.broken > MAX_BROKEN) {
        stopReading();
        return;
      }
    }
  });
}

/** Takes one line: the answer to the open question, another message, or noise. */
function read(talk: Talk, line: string): void {
  if (line === '') return;
  const value = parsed(talk, line);
  if (talk.open && answers(value, talk, talk.open.id)) talk.open.settle({ message: value });
  else if (!isMessage(value)) talk.noise = true;
}

function parsed(talk: Talk, line: string): unknown {
  // A message is an object. A failed parse is slow, and a server can write a million short lines.
  if (!line.startsWith('{')) return undefined;
  try {
    return JSON.parse(line);
  } catch {
    talk.broken += 1;
    return undefined;
  }
}

/** An answer with our id, or with an id nobody sent: the report then says that the id is wrong. */
function answers(value: unknown, talk: Talk, id: string): value is Fields {
  if (!isFields(value) || 'method' in value) return false;
  const message = { id: '', message: value };
  if (!('result' in value || errorOf(message))) return false;
  return value['id'] === id || !talk.sent.has(value['id'] as string);
}

function ask(
  child: ChildProcess,
  talk: Talk,
  question: Question,
  timeoutMs: number,
): Promise<Answer> {
  const { message } = outgoing(question, randomUUID(), CLIENT);
  const { id } = message;
  if (talk.over) return Promise.resolve({ id, ...talk.over });
  return new Promise((done) => {
    const settle: Open['settle'] = (outcome) => {
      clearTimeout(timer);
      talk.open = undefined;
      done({ id, ...outcome });
    };
    const timer = setTimeout(() => settle({ failure: 'timeout' }), timeoutMs);
    talk.sent.add(id);
    talk.open = { id, settle };
    child.stdin?.write(`${JSON.stringify(message)}\n`);
  });
}

/** True when the process is gone within the grace time. */
async function goneSoon(exited: Promise<void>): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>((done) => {
    timer = setTimeout(done, GRACE_MS, false);
  });
  const gone = await Promise.race([exited.then(() => true), late]);
  clearTimeout(timer);
  return gone;
}

/** Signals the process and its children. */
function signal(child: ChildProcess, name: 'SIGTERM' | 'SIGKILL'): void {
  const { pid } = child;
  if (pid === undefined) return;
  if (WINDOWS) {
    spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-pid, name);
  } catch {
    // Nothing of the group is left.
  }
}

/** Ends the process, politely first. True when closing its input did not end it. */
async function end(child: ChildProcess, exited: Promise<void>): Promise<boolean> {
  child.stdin?.end();
  const polite = await goneSoon(exited);
  if (!polite) {
    signal(child, 'SIGTERM');
    if (!(await goneSoon(exited))) signal(child, 'SIGKILL');
  }
  // Whatever is left of its group, and the pipe it may still hold.
  signal(child, 'SIGKILL');
  // A process of another user cannot be ended: it is left behind, not waited for.
  if (!(await goneSoon(exited))) child.unref();
  child.stdout?.destroy();
  return !polite;
}
