# ADR-006: Login delegated to Stalwart through OIDC

- **Date**: 2026-11-29
- **Status**: superseded on 2026-11-29 by ADR-010 (internal credential check and admin API key). Kept for history.
- **Source**: `docs/PRD.md` section 6

## Context

The CRM has a single user, the owner, whose identity already lives in Stalwart. Atomail (the mail client) logs in the same way. A second credential store in the CRM would add attack surface for no benefit.

## Decision

Authorization code flow with PKCE, state and nonce. The ID token is validated (issuer, audience, expiry, nonce) and the identity must be the admin account (accountId `g`, admin@cosmohpi.com). The server then issues an HttpOnly, SameSite=Strict session cookie with an idle timeout. There is no local password, TOTP or lockout. Machine access uses separate scoped API tokens for Sluice, and a separate Stalwart service token for sync; the three credentials are never interchangeable.

## Alternatives

- Local password plus TOTP: rejected by the owner.
- Reverse-proxy authentication in front of the CRM: moves the check outside the application and cannot verify the admin identity.

## Negative

- Login depends on Stalwart availability: if Stalwart is down, nobody can open a UI session.
- Data stays readable and writable (CRM-owned data) through the Sluice API token during an outage.
- There is one identity provider and no break-glass login.
