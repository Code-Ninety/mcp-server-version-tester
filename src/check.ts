import type { CheckOptions, Report, Target } from './core/types.ts';

/** Checks one server. Throws a TypeError for a target that cannot be asked. */
export async function checkServer(_target: Target, _options: CheckOptions = {}): Promise<Report> {
  throw new Error('Not written yet.');
}

/** Checks many servers, a few at a time, and yields each report when it is there. */
// biome-ignore lint/correctness/useYield: not written yet
export async function* checkServers(
  _targets: readonly Target[],
  _options: CheckOptions & { parallel?: number } = {},
): AsyncGenerator<{ index: number; report: Report }> {
  throw new Error('Not written yet.');
}
