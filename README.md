# MCP server tester for protocol versions

[![Tests](https://github.com/Code-Ninety/mcp-server-version-tester/actions/workflows/ci.yml/badge.svg)](https://github.com/Code-Ninety/mcp-server-version-tester/actions/workflows/ci.yml) [![Security](https://github.com/Code-Ninety/mcp-server-version-tester/actions/workflows/security.yml/badge.svg)](https://github.com/Code-Ninety/mcp-server-version-tester/actions/workflows/security.yml)

This MCP server tester tells you which versions of the Model Context Protocol your server speaks, which clients can connect to it, and what to change.

It is for people who run or publish an MCP server. Version 2026-07-28 of the protocol dropped the `initialize` handshake, so a client that speaks only the new version cannot connect to an older server. You need Node.js 22 or newer. There are no other dependencies, no account and no sign-in.

## Try it

This starts the official memory server in its release of August 2026 and checks it:

```bash
npx mcp-server-version-tester -- npx -y @modelcontextprotocol/server-memory@2026.8.31
```

```text
npx (2 arguments)
Calls itself memory-server 0.6.3
Speaks 2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05
Asked over standard input and output

Clients
  only 2026-07-28      fails
  both                 works
  older versions only  works

error: version.missing
  The server does not speak 2026-07-28.
  Change: Add 2026-07-28: update your MCP library or answer `server/discover` yourself.
  https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning#protocol-version-negotiation
```

Five more points follow, one for each thing that has to change in this server. With release 2.2.4 of the same server all three lines say `works` and there is nothing to change.

## Check your own server

**An address.** Add `--header` if the server asks for a login.

```bash
npx mcp-server-version-tester http://localhost:3000/mcp
npx mcp-server-version-tester http://localhost:3000/mcp --header "Authorization: Bearer YOUR_TOKEN"
```

**A command.** Put it after `--`. It is started without a shell and stopped at the end.

```bash
npx mcp-server-version-tester -- node my-server.js
```

**A list.** Use the settings file of your MCP client (the one with `mcpServers`), or a text file with one address per line.

```bash
npx mcp-server-version-tester --list settings.json --run-commands
```

```text
server      versions                                                    new clients  errors
memory-old  2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05              fails        1
memory-new  2026-07-28, 2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05  works        0
everything  2026-07-28, 2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05  works        0

2 of 3 servers speak 2026-07-28
```

Without `--run-commands` it starts nothing from the list and says so, because a settings file from someone else could name any program.

`--quick` asks only what tells the versions apart, `--json` prints a report a program can read, and `--help` lists the rest.

## Use it in CI

The exit code is 0 when the server speaks 2026-07-28 without errors, 1 when something is an error, and 2 when the server could not be checked. A list gives the highest code of its servers.

## What it does not do

- It is not a conformance test. The official [conformance tests](https://github.com/modelcontextprotocol/conformance) check one server in far more depth. Run them too before you publish a server.
- It does not let you try out tools. The official [Inspector](https://github.com/modelcontextprotocol/inspector) does.
- "Works" means that a client can connect and list the tools. Your tools, resources and prompts are never called or read.
- It does not log in for you and does not look for security problems.
- It does not change your code.
- On Windows, put `cmd /c` before a command such as `npx`.

## How we checked it

We wrote 82 small servers, most of them with one fault, and connected the official TypeScript client 2.6.0 to each in three ways: new version only, older versions only, and both. That gives 246 results. In 225 of them this tool says "works" or "fails", and the official client did the same every time. In the other 21 the tool says "unclear", and those are not compared.

The servers are ours, not an official test set. The messages the tool sends and reads are also compared with the official schema and examples. To repeat it, in about a minute:

```bash
git clone https://github.com/Code-Ninety/mcp-server-version-tester.git
cd mcp-server-version-tester
npm ci --ignore-scripts
npm run official
```

Machines check every change, and [anyone can read the runs](https://github.com/Code-Ninety/mcp-server-version-tester/actions):

- More than 600 tests, on Linux, macOS and Windows with Node.js 22, 24 and 26. They cover 99% of the lines.
- Small faults, put into the core one at a time: the tests have to notice at least 99 of 100.
- CodeQL, a search for secrets in the whole history, and an audit of the tools for known holes.

## How it works

It sends `server/discover`, the first question of the new version, and `initialize`, the first question of the older ones. If the server answers, it asks a few more: an unknown version, an unknown method, a wrong header, the list of tools, and each older version. Then it compares the answers with the official text. It follows no redirect and sends nothing to anyone but the server you name. Tokens and arguments are never printed.

## Use it from JavaScript or an AI client

```js
import { checkServer } from 'mcp-server-version-tester';

const report = await checkServer({ url: 'http://localhost:3000/mcp' });
console.log(report.versions, report.clients);
```

It can also run as an MCP server with one tool, `check_mcp_server`, which takes an address:

```json
{
  "mcpServers": {
    "version-tester": {
      "command": "npx",
      "args": ["-y", "mcp-server-version-tester", "mcp"]
    }
  }
}
```

The tool asks any address the AI client gives it, also one inside your network.

## Help and licence

[Issues](https://github.com/Code-Ninety/mcp-server-version-tester/issues) | [Changelog](https://github.com/Code-Ninety/mcp-server-version-tester/blob/main/CHANGELOG.md) | [Contributing](https://github.com/Code-Ninety/mcp-server-version-tester/blob/main/CONTRIBUTING.md) | [Security](https://github.com/Code-Ninety/mcp-server-version-tester/blob/main/SECURITY.md) | [MIT licence](https://github.com/Code-Ninety/mcp-server-version-tester/blob/main/LICENSE)

Maintained by [Code Ninety, AI implementation partner](https://codeninety.com/services/ai-implementation-partner)
