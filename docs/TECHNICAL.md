# Tube Companion — Technical Reference

Detailed technical documentation extracted from the main README to keep the
portfolio landing page concise. Cross-referenced from README.md.

---

## Contents

1. [Concepts](#concepts)
2. [Authorization sequence](#authorization-sequence)
3. [Discovery metadata](#discovery-metadata)
4. [JWT verification in detail](#jwt-verification-in-detail)
5. [Per-user data isolation](#per-user-data-isolation)
6. [Automated test descriptions](#automated-test-descriptions)
7. [Test progression](#test-progression)
8. [Live XAA integration — full steps](#live-xaa-integration--full-steps)
9. [Dependency remediation](#dependency-remediation)
10. [Technical lessons learned](#technical-lessons-learned)

---

## Concepts

### Model Context Protocol (MCP)

[MCP](https://modelcontextprotocol.io) is an open protocol that lets AI agents
(such as Claude) call tools on remote servers over HTTP. The server declares its
tools and their input schemas; the agent calls them by name with JSON arguments and
receives structured text or data in response. This project uses the **Streamable
HTTP** transport, where every request is stateless and carries a bearer token.

### OAuth 2.0

OAuth 2.0 (RFC 6749) is the industry-standard protocol for delegated authorization.
In this project the server acts as an **OAuth 2.0 Resource Server**: it does not
issue tokens, it only verifies them. Tokens are issued by the XAA Authorization
Server and presented by clients in the `Authorization: Bearer <token>` header.

### Cross App Access (XAA)

[XAA](https://xaa.dev) is a playground and specification for a multi-step token
exchange pattern that lets a user's existing SSO identity (from a login with any
email) authorize access to a third-party resource without that resource needing its
own login flow. The playground Authorization Server at `https://auth.resource.xaa.dev`
acts as a trusted intermediary.

### ID-JAG and JWT Bearer Grant

XAA's flow introduces an intermediate token called an **ID-JAG** (Identity-based JWT
Access Grant), produced by a Token Exchange (RFC 8693) from the initial OpenID Connect
ID token. The ID-JAG is then presented to the Authorization Server under a **JWT
Bearer Grant** (RFC 7523) to obtain a final access token scoped to this specific
resource. The access token is a signed JWT whose `aud` claim names this server's URL.

### JSON Web Tokens (JWT)

A JWT is a compact, URL-safe token consisting of a Base64url-encoded header,
payload, and cryptographic signature. This server verifies RS256 JWTs: the
Authorization Server signs tokens with its RSA private key, and the server fetches
the corresponding public key from the Authorization Server's JWKS endpoint to verify
each token locally without a network round-trip per request (after the initial key
fetch).

---

## Authorization sequence

```mermaid
sequenceDiagram
    actor User as User (browser)
    participant XAA as XAA Tester<br/>(app.xaa.dev)
    participant AS as Authorization Server<br/>(auth.resource.xaa.dev)
    participant RS as Tube Companion<br/>MCP Server

    User->>XAA: 1. Enter email, receive 6-digit code
    XAA->>AS: OpenID Connect login
    AS-->>XAA: ID token (OpenID Connect)

    User->>XAA: 2. Token Exchange
    XAA->>AS: POST /token (grant_type=urn:ietf:params:oauth:grant-type:token-exchange)<br/>subject_token = ID token
    AS-->>XAA: ID-JAG (intermediate token)

    User->>XAA: 3. JWT Bearer Grant
    XAA->>AS: POST /token (grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer)<br/>assertion = ID-JAG, resource = <MCP URL>
    AS-->>XAA: Access token (RS256 JWT, iss=auth.resource.xaa.dev, aud=<MCP URL>)

    User->>XAA: 4. Send MCP Request
    XAA->>RS: POST /mcp<br/>Authorization: Bearer <access token><br/>{ "method": "tools/call", "params": { "name": "oyster_balance" } }
    RS->>AS: Fetch JWKS (cached after first request)
    AS-->>RS: RS256 public key set
    RS->>RS: Verify signature, iss, aud, exp, scopes
    RS-->>XAA: 200 { "result": { "content": [{ "text": "£15.00" }] } }
    XAA-->>User: Display result
```

---

## Discovery metadata

Before any login, a compliant OAuth agent can send an unauthenticated `GET` to
`/.well-known/oauth-protected-resource`. The server returns RFC 9728 metadata:

```json
{
  "resource": "https://<your-public-url>/mcp",
  "authorization_servers": ["https://auth.resource.xaa.dev"],
  "scopes_supported": ["tube.read", "oyster.use"],
  "resource_name": "Tube Companion"
}
```

This eliminates the need to hard-code Authorization Server coordinates in every
agent that wants to call this resource. Implemented via `mcpAuthMetadataRouter`
in `server/app.js` (Step 2).

---

## JWT verification in detail

Token verification is in `server/auth.js` and runs on every `/mcp` request via
the `requireBearerAuth` middleware.

```js
// server/auth.js (simplified)
const { payload } = await jwtVerify(token, jwks, {
  issuer: 'https://auth.resource.xaa.dev',
  algorithms: ['RS256'],
  requiredClaims: ['exp', 'sub', 'aud'],
});
```

| Claim / check | Requirement | Failure response |
|---|---|---|
| Signature | Must verify against the Authorization Server's RS256 public key (JWKS) | `401 invalid_token` |
| `iss` | Must equal `https://auth.resource.xaa.dev` | `401 invalid_token` |
| `aud` | Must equal the server's registered `RESOURCE_URL` | `401 invalid_token` |
| `exp` | Must be in the future | `401 invalid_token` |
| `sub` | Must be present | `401 invalid_token` |
| `scope` ⊇ `tube.read` | Required on every `/mcp` request | `403 insufficient_scope` |
| `scope` ⊇ `oyster.use` | Required for the four personal Oyster tools | `403 insufficient_scope` |

The JWKS is fetched once and cached by `jose`'s `createRemoteJWKSet`. Key rotation
is handled transparently: on a verification failure caused by an unknown `kid`,
`jose` re-fetches the JWKS automatically.

On success, `verifyAccessToken` returns an `AuthInfo` object:

```js
{
  token,
  clientId: payload.client_id ?? '',
  scopes: payload.scope.split(' '),   // ['tube.read', 'oyster.use']
  expiresAt: payload.exp,
  resource: new URL(aud),             // used for audience matching
  extra: { sub: payload.sub },        // e.g. 'customer1:alice@example.com'
}
```

The `sub` in `extra` is passed through to every tool handler as
`ctx.http.authInfo.extra.sub`, which drives per-user card isolation.

---

## Per-user data isolation

```mermaid
sequenceDiagram
    participant Alice as User Alice<br/>sub: customer1:alice@example.com
    participant RS as Tube Companion<br/>MCP Server
    participant Bob as User Bob<br/>sub: customer1:bob@example.com

    Alice->>RS: book_journey Brixton → Canary Wharf
    RS->>RS: getCard("customer1:alice@example.com")<br/>balance: 1500p → 1500 − 580 = 920p
    RS-->>Alice: charged £5.80, balance £9.20

    Bob->>RS: oyster_balance
    RS->>RS: getCard("customer1:bob@example.com")<br/>first use → create { balancePence: 1500 }
    RS-->>Bob: balance £15.00

    Alice->>RS: travel_history
    RS-->>Alice: [{ from: Brixton, to: Canary Wharf, fare: £5.80 }]

    Bob->>RS: travel_history
    RS-->>Bob: "No journeys yet."
```

The isolation mechanism is a single `Map<sub, OysterCard>` in `server/app.js`:

```js
const oysterCards = new Map();
function getCard(sub) {
  if (!oysterCards.has(sub)) oysterCards.set(sub, { balancePence: 1500, history: [] });
  return oysterCards.get(sub);
}
```

Each Oyster tool reads `ctx.http.authInfo.extra.sub` from the verified token and
calls `getCard(sub)`. Because the `sub` claim is part of the signed JWT payload,
it cannot be forged or spoofed by the caller — any such attempt fails at
signature verification before the tool is ever invoked.

---

## Automated test descriptions

Tests live in `server/test/xaa.test.js` and run with the Node.js built-in test
runner (no additional test framework required):

| Test | Description |
|---|---|
| `health and protected-resource metadata are public` | `/health` returns 200; `/.well-known/oauth-protected-resource` names the correct AS and scopes |
| `CORS: xaa.dev can call the server from the browser` | Preflight returns correct CORS headers; non-listed origins receive none |
| `no token: 401 with a resource_metadata hint` | Unauthenticated POST returns 401 with `WWW-Authenticate: Bearer resource_metadata=...` |
| `rejects wrong audience, wrong issuer, expired and forged tokens` | Each invalid token variant returns 401 |
| `token without tube.read is refused with 403` | A token with only `oyster.use` (and no `tube.read`) is rejected at the transport layer |
| `public tools work with tube.read alone` | `plan_journey` succeeds with a `tube.read`-only token |
| `oyster tools need oyster.use` | `oyster_balance` returns 403 with `insufficient_scope` for a `tube.read`-only token |
| `each traveller gets their own Oyster card` | Alice books a journey; her balance drops; Bob's balance is unchanged; histories are independent |

The tests generate a fresh RSA key pair per run, sign tokens locally, and spin up
the server on a random port. No network access or XAA account is needed.

---

## Test progression

| State | Passing | Failing | What was missing |
|---|---|---|---|
| Starter code (before any changes) | 2/8 | 6/8 | No token verification, no discovery metadata, no auth middleware |
| After Steps 1–3 (verify + discovery + auth) | 6/8 | 2/8 | Oyster tools lacked scope challenges; single global card |
| After Steps 4–5 (scope challenges + isolation) | **8/8** | 0/8 | — |

---

## Live XAA integration — full steps

The full end-to-end flow was verified against a live instance exposed via a
Cloudflare Tunnel, registered in the XAA playground at
[xaa.dev/developer/test-resource](https://xaa.dev/developer/test-resource).

### Registration values

| Field | Value |
|---|---|
| Resource Type | `MCP Server` |
| Resource Name | `Tube Companion` |
| Resource Identifier URL | `<public url>/mcp` |
| Authorization Server | XAA Playground Auth Server |
| Scope 1 | `tube.read` — Public Tube info |
| Scope 2 | `oyster.use` — Personal Oyster card |
| Health Check | `/health` |

### Verified tool calls

| Tool | Arguments | Result |
|---|---|---|
| `line_status` | `{"line":"Jubilee"}` | Current Jubilee line status |
| `plan_journey` | `{"from":"Brixton","to":"Canary Wharf"}` | Victoria + Jubilee interchange, 12 stops, fare £5.80 |
| `cockney_translator` | `{"phrase":"apples and pears"}` | "stairs" |
| `oyster_balance` | `{}` | £15.00 |
| `book_journey` | `{"from":"Brixton","to":"Canary Wharf"}` | Charged £5.80 |
| `oyster_balance` | `{}` | £9.20 |
| `travel_history` | `{}` | One journey: Brixton → Canary Wharf |

---

## Dependency remediation

During development, `npm audit` flagged a **high-severity** vulnerability in
`cross-spawn` (a transitive dependency of the development toolchain):

> **[CVE-2024-21538](https://github.com/advisories/GHSA-3xgq-45jj-v275)** —
> `cross-spawn` ≤7.0.6: improper neutralization of special elements in argument
> handling on Windows, allowing command injection via crafted arguments passed to
> spawned child processes.

**Remediation:** `cross-spawn` was updated from 7.0.6 to 7.1.2 by adding an
override in the workspace root `package.json`. The vulnerability is in tooling
code only (not in the server or client runtime path), but the update was applied
to maintain a clean audit baseline.

---

## Technical lessons learned

**OAuth 2.0 Resource Servers do not issue tokens.** The clearest thing the workshop
made concrete is the split of responsibilities: the Authorization Server does all
the identity work; the Resource Server only verifies the result. This is a simpler
and more correct mental model than conflating the two.

**Audience validation is easy to get wrong.** The token's `aud` claim must equal
`RESOURCE_URL` exactly. Without the `/mcp` suffix, `localhost` vs. `127.0.0.1`,
or a trailing slash difference will cause silent 401s that are hard to diagnose.
The XAA SDK tolerates one trailing slash difference, but the symmetry between
registration and `RESOURCE_URL` matters.

**Discovery metadata eliminates magic strings in agents.** Publishing
`/.well-known/oauth-protected-resource` lets a compliant agent find the
Authorization Server without any out-of-band configuration.

**Scopes at two layers serve different purposes.** The transport-layer scope
(`tube.read`) gates all MCP access; the tool-layer scope (`oyster.use`) gates
individual operations. The two levels let you model coarse-grained access
(can this agent use this server at all?) separately from fine-grained access
(can this agent touch personal data?).

**`jose` handles JWKS lifecycle correctly out of the box.** Key rotation, `kid`
matching and re-fetch on unknown key are all handled by `createRemoteJWKSet`.
Attempting to build this by hand would introduce subtle timing and caching bugs.

**Windows + Git Bash + `spawn`** is a recurring friction point. Node's
`child_process.spawn` does not resolve `.cmd` extensions on Windows in the same
way that the shell does, requiring the two-terminal workaround documented in the
README.
