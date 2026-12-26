/** What the command needs from the outside, so that tests can stand in for the process. */
export interface Surroundings {
  version: string;
  /** Reads a file, or standard input for `-`. */
  read(path: string): Promise<string>;
  out(text: string): void;
  err(text: string): void;
  /** Answers MCP messages on standard input until it closes. */
  serve(): Promise<void>;
}

/** Runs the command and returns its exit code. */
export async function run(_args: string[], _around: Surroundings): Promise<number> {
  throw new Error('Not written yet.');
}
