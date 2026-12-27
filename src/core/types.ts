/** Any JSON object. */
export type Fields = Record<string, unknown>;

/** The revision this tool asks for. */
export const CURRENT = '2026-07-28';

/** The revisions before it, newest first. They open with `initialize`. */
export const OLDER = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;

/** One question to a server. */
export type Question =
  | { kind: 'discover' | 'unknownVersion' | 'wrongHeader' | 'unknownMethod' | 'toolsList' }
  | { kind: 'initialize'; version: string };

/** A question as it is sent. `headers` belong to HTTP; stdio sends the message alone. */
export interface Outgoing {
  message: Fields & { id: string };
  headers: Record<string, string>;
}

/** What came back for one question. Nothing in it is trusted. */
export interface Answer {
  /** The id that was sent. */
  id: string;
  /** The JSON-RPC message, if there was one. */
  message?: Fields;
  /** Why there is no complete answer. `closed`: connection cut, refused, or the process ended. */
  failure?: 'timeout' | 'closed' | 'too-large';
  /** What this computer says about `closed`, such as `ECONNREFUSED`. Never a text of the server. */
  detail?: string;
  /** HTTP only. */
  status?: number;
  /** HTTP only: the media type in lower case, without its parameters. Empty without the header. */
  contentType?: string;
  /** HTTP only: the answer carried an Mcp-Session-Id. */
  session?: boolean;
  /** HTTP only: the target of a redirect. */
  location?: string;
}

/** Everything one server answered. */
export interface Answers {
  transport: 'http' | 'http+sse' | 'stdio';
  discover: Answer;
  /** `initialize` by the version that was asked for. `2025-11-25` is always asked. */
  initialize: { [version: string]: Answer };
  unknownVersion?: Answer;
  wrongHeader?: Answer;
  unknownMethod?: Answer;
  toolsList?: Answer;
  /** stdio: `initialize` in the process that had been asked `server/discover` before. */
  fallback?: Answer;
  /** stdio: standard output held something that is no MCP message. */
  noise?: boolean;
  /** stdio: the process went on after its input was closed. */
  stubborn?: boolean;
}

export type Level = 'error' | 'warning' | 'advice';

/** One thing that breaks, or one thing to change. */
export interface Finding {
  /** Stable name, such as `discover.ttlMs`. */
  id: string;
  level: Level;
  /** What was seen. */
  message: string;
  /** What to change. */
  fix: string;
  /** The place in the official text. */
  spec: string;
}

export type Outcome = 'works' | 'unclear' | 'fails';

export interface Report {
  /** The address without user name, password and query values, or the command. */
  target: string;
  /** Only when the list gave one. */
  name?: string;
  transport: Answers['transport'];
  /**
   * `checked`: the server spoke MCP. `locked`: it asks for a login. `unreachable`: no answer, or
   * 404, 410 or 5xx. `unreadable`: it answered, but not with MCP.
   */
  state: 'checked' | 'locked' | 'unreachable' | 'unreadable';
  /** Why it was not checked, such as `HTTP status 404`. Absent when `checked`. */
  reason?: string;
  /** `dual`: both 2026-07-28 or later and older versions. Absent unless `checked`. */
  era?: 'modern' | 'dual' | 'legacy';
  /** Every version the server speaks, newest first. */
  versions: string[];
  /** As the server names itself: not verified, cleaned and cut to 100 characters. */
  server?: { name: string; version: string };
  /** What happens to three kinds of clients. Absent unless `checked`. */
  clients?: {
    /** Speaks 2026-07-28 only. */
    new: Outcome;
    /** Speaks both. */
    both: Outcome;
    /** Speaks 2025-11-25 and older only. */
    old: Outcome;
  };
  /** Errors first, then warnings, then advice. */
  findings: Finding[];
}

/** A server to check: an address, or a command that starts it. */
export type Target =
  | { name?: string; url: string; headers?: Record<string, string> }
  | { name?: string; command: string; args?: string[]; env?: Record<string, string> };

export interface CheckOptions {
  /** For each question. Default 10,000. */
  timeoutMs?: number;
  /** Asks only the two questions that tell the versions apart. */
  quick?: boolean;
}
