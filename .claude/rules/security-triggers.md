---
paths: []
---

# Security Review Triggers

Always dispatch SECURITY-REVIEWER when the diff touches any of:

- Authentication or authorization code
- User input handling (forms, URL params, request body)
- Database queries or migrations (SQL in `server/`, including SQLite migrations)
- File system operations
- External API calls
- Cryptographic operations
- Payment or financial code
- Access-control logic in `server/` (sessions, API tokens, per-route authorization)
- Outbound network calls (egress allowlist in `server/`)

When in doubt: dispatch SECURITY-REVIEWER. False positives are cheap,
missed vulnerabilities are not.