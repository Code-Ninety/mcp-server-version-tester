# Review, 27 Dec 2026

By a reader who did not build it. Every fault below was first a failing test, then a fix. Where a client's behaviour is claimed, the official client 2.6.0 was run against the same played server (`test/official.test.ts`).

## Wrong answers, fixed
| What was wrong | Test |
|---|---|
| A result with HTTP status 202, 4xx or 5xx was "works, no findings"; the official client fails. New finding `answer.status` | `test/cases.ts` |
| A result without any `Content-Type` was "works"; the client fails. Now `answer.content-type`. The played test server could not show this: the test kit hid it | `test/cases.ts` |
| A result with `error` beside it, even `null`, was "works"; the client fails. New finding `answer.both` | `test/cases.ts` |
| `initialize` that gives a version no client takes (`1.0`, or 2026-07-28 itself) was "older clients work". Now `initialize.protocolVersion` | `test/cases.ts` |
| `server/discover` refused as plain text with status 200: a client for both versions fails, we said it works. Now `fallback` | `test/cases.ts` |
| A time limit with a fraction of a millisecond made every HTTP server "unreachable" | `test/http.test.ts` |
| A named version `constructor` counted as "refused when asked", though never asked | `test/cases.ts` |

## Crashes, hangs, processes left behind, fixed
| What was wrong | Test |
|---|---|
| A line of a list with 80,000 spaces took 18 s, growing with the square of the length (regular expression) | `test/list.test.ts` |
| A message with a deeply nested version ended our own MCP server | `test/mcp.test.ts` |
| One very long address widened every line of the table until memory ran out | `test/edges.test.ts` |
| 249,000 broken messages on standard output kept us busy 5 s past the time limit. Now at most 1,000 are read | `test/stdio.test.ts` |
| Ctrl-C or SIGTERM left a started server running | `test/stdio.test.ts` |
| A process we may not end (another user's) was waited for without end | `test/stdio.test.ts` |

## Safety and use, fixed
| What was wrong | Test |
|---|---|
| A header written wrong (`Authorization Basic key:x`) was repeated in the error, with part of the key | `test/command.test.ts` |
| A server name in a registry could add an address to the list, by a line end | `test/registry.test.ts` |
| "Unreachable" did not say why. Reports now have `reason`: status, time limit, `ECONNREFUSED`, `ENOENT`, exit code, refused port | `test/command.test.ts`, `test/core/findings.test.ts` |
| The same header given twice: the first was dropped without a word. Now refused | `test/command.test.ts` |
| `test/official.test.ts` failed now and then on a busy Mac: 400 ms had to cover the start of Node. Longer limits on stdio | seen in 2 of 4 runs, then 2 full runs without |

## Looked at, nothing wrong
No shell, no redirect followed, no address of a server opened, commands of a list only with `--run-commands`; server text in reports only as name and versions, cleaned. A 300 MB answer packed to a small one stops at the limit (57 ms); a body that drips ends at the time limit. All 18 links into the official text lead to an anchor that exists. No secrets in the files.

## Not fixed, and why
- An event stream of 125,000 broken events costs about one second of computing for each answer. It is bounded by the 1,000,000 bytes.
- Our MCP server answers one message after the other: during a check of a silent server a `ping` waits. Bounded by the time limits.
- `cwd` in a settings file is not used, and not mentioned in the report.
- Its tool asks any address it is given, also inside a network. That is its purpose; the page should say it.

## Not tried
- Windows and Linux, and Node 22 and 26: only this Mac with Node 24. Code for Windows is the uncovered part of `src/probe/process.ts`.
- The workflow files were read, not run; actionlint, zizmor, gitleaks and CodeQL are not on this Mac.
- The count over the registry was not run. No server of other people was contacted.
- There is no README.md yet: it is the next step.

## Numbers
| Command | Result |
|---|---|
| `npm run check` | exit 0, twice in a row: 609 tests in 13 files; statements 98.05%, branches 95.47%, functions 97.09%, lines 99.05%; package 27,927 of 29,000 bytes, unpacked 93,937 of 97,000; no runtime dependency; installed package works |
| `node ../_held/mcp-server-check/run.ts $PWD` | 28 of 28 right, before and after the fixes |
| `npm run mutation` | first full run after the fixes 97.73 (30 not killed, all in new code of `judge.ts`, `answers.ts`, `older.ts`). Tests added, then `npx stryker run --mutate src/core/judge.ts,src/core/answers.ts,src/core/older.ts`: 100 (703 killed). The other core files had 100 in the full run and were not changed since |
| `npm audit` | 0 vulnerabilities |

**As a new user:** package packed, installed into an empty folder, run with `npx mcp-server-version-tester`: one address (exit 1, what to change), a list of three (table, exit 2 because one was not there), its own MCP server by command (exit 0), `--json`. All as described in SPEC.md.
