# docs/images — visual assets

All seven assets are present and referenced from README.md.

## Diagrams (explanatory — not screenshots)

| Filename | Description | Type |
|---|---|---|
| `xaa-architecture.png` | Full XAA authorization flow: SSO → Token Exchange → JWT Bearer Grant → MCP call, with enforcement summary | Illustrated diagram |
| `security-and-isolation.png` | Before/after: shared-state starter vs. identity-bound secured server; shows 8/8 tests, 7 tools, 2 scopes | Illustrated diagram |

Both diagrams were created for this portfolio and carry a "CLAUDE × OKTA WORKSHOP · PROOF OF CONCEPT" watermark. They are not screenshots of running software.

## Screenshots (live demonstration)

| Filename | Description | Captured from |
|---|---|---|
| `security-tests.png` | Terminal: `npm test` (8/8 passing) + `npm audit` (0 vulnerabilities) | Git Bash on Windows |
| `xaa-authorization-success.png` | XAA tester: `line_status` returns HTTP 200 via StreamableHTTP | app.xaa.dev |
| `journey-booking.png` | XAA tester: `book_journey` Brixton → Canary Wharf — route, £5.80 charge, £9.20 balance | app.xaa.dev |
| `user-a-balance.png` | XAA tester: `oyster_balance` for User A — £9.20 (after booking) | app.xaa.dev |
| `user-b-balance.png` | XAA tester: `oyster_balance` for User B — £15.00 (independent session) | app.xaa.dev |

## Sensitive information check

All screenshots were reviewed before commit. No access tokens, email addresses,
personal names, or non-public URLs are visible in any image.

## Usage in README.md

```markdown
<!-- Diagrams -->
![Alt text](docs/images/xaa-architecture.png)
![Alt text](docs/images/security-and-isolation.png)

<!-- Screenshots -->
![Alt text](docs/images/security-tests.png)
![Alt text](docs/images/xaa-authorization-success.png)
![Alt text](docs/images/journey-booking.png)

<!-- Side-by-side user balance screenshots -->
<table>
<tr>
<th>User A</th><th>User B</th>
</tr>
<tr>
<td><img src="docs/images/user-a-balance.png" alt="User A: £9.20"></td>
<td><img src="docs/images/user-b-balance.png" alt="User B: £15.00"></td>
</tr>
</table>
```
