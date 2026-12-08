![Tube Companion - a winter London skyline](tube-companion.svg)

# Tube Companion — Enterprise MCP × XAA

![Node.js ≥22.12](https://img.shields.io/badge/Node.js-%E2%89%A522.12-339933?logo=node.js&logoColor=white)
![MCP SDK 2.x](https://img.shields.io/badge/MCP%20SDK-2.x-6C47FF)
![Tests 8/8](https://img.shields.io/badge/tests-8%2F8%20passing-brightgreen)
![npm audit: 0 vulnerabilities](https://img.shields.io/badge/npm%20audit-0%20vulnerabilities-brightgreen)

A London Underground MCP server and companion client, extended during the
**Claude Community London × Okta Developer** workshop (3 December 2026) to become
a fully authenticated OAuth 2.0 Resource App using
[XAA (Cross App Access)](https://xaa.dev).

The server accepts bearer tokens issued by the XAA playground Authorization Server,
verifies them locally using JWKS, enforces scopes per tool, and maintains per-user
Oyster card state keyed by the JWT `sub` claim.

> **Scope of this repository.** The workshop starter code was written by the Okta
> Developer team. The security implementation (Steps 1–5 in `task.md`) and all
> integration testing documented here were completed by me with assistance from
> Claude Code and ChatGPT. This is not a production system, an official Transport for
> London integration, or an independently built-from-scratch project.

---

## Architecture

> **Diagram** — illustrates the protocol flow from browser login through token
> exchange to authorized MCP tool execution. Not a screenshot.

![XAA authorization architecture: from identity to authorized tool execution](docs/images/xaa-architecture.png)

The XAA Playground acts as the MCP client throughout the exchange. Four steps move
a user identity through SSO → Token Exchange (RFC 8693) → JWT Bearer Grant
(RFC 7523) → authenticated MCP call. The Resource Server (this project) only
verifies; it never issues tokens.

---

## Security implementation

> **Diagram** — before/after comparison of the starter code vs. the secured
> implementation. Not a screenshot.

![Security and isolation: shared state vs. identity-bound access](docs/images/security-and-isolation.png)

The original starter was a completely open server with globally shared Oyster card
state. Five sequential steps in `task.md` converted it into an OAuth 2.0 Resource
Server:

| Step | Change |
|---|---|
| **1 — Verify tokens** | `createTokenVerifier` in `server/auth.js`: RS256 via JWKS, issuer and expiry checks, `sub` extraction |
| **2 — Discovery metadata** | `mcpAuthMetadataRouter` publishes `/.well-known/oauth-protected-resource` (RFC 9728) |
| **3 — Require a token** | `requireBearerAuth` middleware; unauthenticated requests receive `401` with a `WWW-Authenticate` challenge |
| **4 — Scope-protect Oyster tools** | `scopeChallenge: requireScopes(SCOPES.OYSTER)` on the four personal tools; `tube.read`-only tokens get `403 insufficient_scope` |
| **5 — Per-user card state** | Global Oyster object replaced with a `Map` keyed by `ctx.http.authInfo.extra.sub` |

---

## MCP tools and permissions

The minimum scope for any tool call is `tube.read` (enforced at the transport
layer). Oyster tools additionally require `oyster.use`, enforced at the tool layer.

| Tool | Description | Required scope |
|---|---|---|
| `line_status` | Current service status for one line or all lines | `tube.read` |
| `plan_journey` | Route between two stations with interchanges and fare | `tube.read` |
| `cockney_translator` | Translate a Cockney rhyming slang phrase | `tube.read` |
| `oyster_balance` | Check the calling user's Oyster card balance | `tube.read` + `oyster.use` |
| `top_up_oyster` | Add £1–£50 to the calling user's Oyster card | `tube.read` + `oyster.use` |
| `book_journey` | Plan a route and charge the fare to the calling user's card | `tube.read` + `oyster.use` |
| `travel_history` | List journeys taken by the calling user | `tube.read` + `oyster.use` |

Scope names are exact: `tube.read` and `oyster.use` (dot-separated).

---

## Live demonstration

### Automated tests — 8/8 passing, 0 vulnerabilities

> **Screenshot** — terminal output of `npm test` and `npm audit` on this machine.

![All 8 tests passing; npm audit reports 0 vulnerabilities](docs/images/security-tests.png)

Tests generate a fresh RSA key pair per run, sign tokens locally, and spin up the
server on a random port. No network access or XAA account is needed.
See [docs/TECHNICAL.md — Automated test descriptions](docs/TECHNICAL.md#automated-test-descriptions) for the full test list.

### XAA tester — authorized MCP tool call

> **Screenshot** — the XAA playground tester returning HTTP 200 from a live call
> to `line_status` via StreamableHTTP.

![XAA tester showing MCP tool call succeeded with HTTP 200](docs/images/xaa-authorization-success.png)

### Journey booking — `book_journey` live response

> **Screenshot** — `book_journey {"from":"Brixton","to":"Canary Wharf"}` returns
> the full route (Victoria + Jubilee interchange, 12 stops), charges £5.80, and
> returns the new balance.

![book_journey response: Brixton → Canary Wharf via Victoria + Jubilee, charged £5.80, balance £9.20](docs/images/journey-booking.png)

### Per-user Oyster isolation — two simultaneous logins

The two screenshots below were captured from separate logins in the XAA tester.
User A had already booked Brixton → Canary Wharf; User B logged in independently.
Each `sub` claim maps to its own card in the server-side `Map` — the state is
completely independent.

> **Screenshots** — live `oyster_balance` responses from two separate XAA sessions.

<table>
<tr>
<th align="center">User A — after booking Brixton → Canary Wharf (£5.80 charged)</th>
<th align="center">User B — independent session, fresh card</th>
</tr>
<tr>
<td><img src="docs/images/user-a-balance.png" alt="User A oyster_balance response: £9.20"></td>
<td><img src="docs/images/user-b-balance.png" alt="User B oyster_balance response: £15.00"></td>
</tr>
</table>

User B's card is completely unaffected by User A's booking because each card is
keyed by the JWT `sub` claim, which is set by the Authorization Server and cannot
be altered by the caller.

---

## Technology stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 22 LTS (ESM) |
| MCP server framework | `@modelcontextprotocol/server` 2.x, `@modelcontextprotocol/express` 2.x |
| MCP transport | `@modelcontextprotocol/node` — Streamable HTTP (stateless per-request) |
| MCP client | `@modelcontextprotocol/client` 2.x |
| HTTP framework | Express 5 |
| JWT / JWKS | [`jose`](https://github.com/panva/jose) 6.x |
| Schema validation | Zod 4.x |
| Authorization Server | XAA playground — `https://auth.resource.xaa.dev` |
| Test runner | Node.js built-in `node:test` |

---

## Repository structure

```
mcp-lab/
├── server/
│   ├── auth.js          Scopes, JWKS loader, createTokenVerifier (Step 1)
│   ├── app.js           Express app, MCP tools, auth middleware (Steps 2–5)
│   ├── server.js        Entry point; reads PORT, AUTH_URL, RESOURCE_URL
│   ├── london.js        Tube line data, Dijkstra journey planner, fare table
│   ├── logger.js        Request logger middleware
│   └── test/
│       └── xaa.test.js  8 integration tests (Node built-in test runner)
├── client/
│   └── client.js        Interactive terminal MCP client
├── scripts/
│   └── dev.js           Starts server then client in one process (npm run dev)
├── docs/
│   ├── TECHNICAL.md     Detailed technical reference (concepts, JWT, lessons learned)
│   └── images/          Architecture diagrams and live screenshots
├── task.md              Original workshop task (steps 1–7)
├── package.json         Workspace root (Node ≥22.12)
├── tube-companion.svg   Header illustration
└── README.md            This file
```

---

## Quick start

### Prerequisites

- Node.js 22.12 or newer (22 LTS). Verify: `node -v`
- npm 10+ (bundled with Node 22)

### Install

```sh
git clone https://github.com/TheIbrahimMalik/tube-companion-xaa
cd tube-companion-xaa
npm install
```

### Run (two separate terminals)

```sh
# Terminal 1
npm run server

# Terminal 2 — requires a valid XAA access token
MCP_TOKEN=<access token> npm run client
```

The server starts on port 8080. Use `PORT=9090` to change it. Once the security
implementation is in place, the server responds with `401` to any request without
a bearer token — there is no anonymous mode.

### Client usage

```
mcp> tools
mcp> call line_status {"line":"Jubilee"}
mcp> call plan_journey {"from":"Brixton","to":"Canary Wharf"}
mcp> call oyster_balance
mcp> quit
```

### Windows Git Bash: `npm run dev` fails with `spawn npm ENOENT`

`npm run dev` uses `scripts/dev.js`, which calls `spawn('npm', ...)`. On Windows,
npm is installed as `npm.cmd`, not `npm`, and Git Bash does not expose `.cmd`
files as plain executables to `child_process.spawn`.

**Workaround:** run the server and client in two separate terminals (shown above),
or run `npm run dev` from PowerShell or Command Prompt where `npm.cmd` is on
`PATH` as `npm`.

---

## Running with a public URL (XAA integration)

The XAA tester runs in the browser. Its tokens name the resource by URL, so the
server must be reachable at a **public HTTPS address**, and `RESOURCE_URL` must
match that address exactly (including the `/mcp` path).

**Option A — GitHub Codespaces:** open the Ports tab, find port 8080, set
visibility to Public, and copy the forwarded address. The server reads
`CODESPACE_NAME` automatically.

**Option B — Cloudflare Tunnel:**

```sh
cloudflared tunnel --url http://localhost:8080
# prints: https://<random-subdomain>.trycloudflare.com
```

**Start the server with the public URL:**

```sh
RESOURCE_URL=https://<your-public-url>/mcp npm run server
```

Verify:

```sh
curl https://<your-public-url>/mcp/health   # → {"status":"ok"}
curl -i -X POST https://<your-public-url>/mcp  # → 401 with WWW-Authenticate
```

> **Note:** the free `trycloudflare.com` subdomain changes on each tunnel restart,
> requiring re-registration in the XAA wizard each time.

---

## Security considerations

### What this implementation does well

- Token verification is local and uses `jose` — no verification logic is hand-rolled.
- The `aud` check prevents token reuse across resources.
- Scope enforcement is layered: `tube.read` at the transport and `oyster.use` at
  the tool, so a misconfigured tool cannot accidentally serve privileged data to an
  unprivileged token.
- Per-user isolation is derived from a signed claim, not from client-supplied input.

### Known production limitations

- **In-memory state.** The Oyster card Map is lost on server restart and cannot be
  shared across instances. A production system would use a database with atomic
  debit operations.
- **No token revocation.** Tokens are valid until their `exp` claim passes.
- **Single Authorization Server.** The `issuer` is hard-coded to the XAA playground.
- **No rate limiting** per `sub` or IP.
- **Ephemeral tunnel URL.** Free Cloudflare subdomains change on each restart.

---

## Further reading

- [docs/TECHNICAL.md](docs/TECHNICAL.md) — full concepts, JWT verification table,
  authorization sequence diagram, isolation mermaid, test descriptions, dependency
  remediation detail, and lessons learned.
- [task.md](task.md) — the original workshop task specification (Steps 1–7).

---

## Attribution and acknowledgements

**Workshop**  
Claude Community London × Okta Developer: *Build Enterprise-Ready MCP for AI Agents*  
3 December 2026

**Speakers**
- Aaron Parecki — Okta
- Paul Carleton — Anthropic
- Sohail Pathan — Okta

**Upstream starter code**  
[github.com/oktadev/ema-mcp](https://github.com/oktadev/ema-mcp) — the original
workshop repository. The starter code, task specification, Tube data, test
scaffolding, CORS setup, logger, and `dev.js` script are from that repository.
The upstream repository has no explicit licence; this fork does not claim
redistribution rights beyond personal portfolio use.

**XAA platform**  
[xaa.dev](https://xaa.dev) — Cross App Access playground and Authorization Server,
developed by the Okta Developer team.

**Security implementation**  
Steps 1–5 (`server/auth.js` and `server/app.js`) were implemented by
[Ibrahim Malik](https://github.com/TheIbrahimMalik) with assistance from
Claude Code (Anthropic) and ChatGPT (OpenAI).
