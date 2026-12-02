# ADR-017: Web Push sender uses the `web-push` npm package, pinned to 4.0.0

- **Date**: 2026-12-02
- **Status**: proposed (until the owner accepts it)
- **Source**: `docs/PRD.md` section 14 (Web Push, constraint 14.4 and risk R-P6), parcel PUSH-ADR of batch L25

## Context

The server must send encrypted Web Push messages (RFC 8030 delivery, RFC 8291 `aes128gcm` payload encryption, RFC 8292 VAPID) to the Apple, Google, Mozilla and Microsoft push services. The PRD names `web-push` and a hand-rolled Node `crypto` implementation as the fallback (size L). The server is Fastify and SQLite only, every outbound call goes through the egress guard (`server/src/net/egress.ts`), and `.npmrc` sets `min-release-age=1` (root and `server/`).

## Facts gathered (npm registry, 2026-12-02)

- `web-push` latest dist-tag is `4.0.0`, published 2026-11-06 (26 days old: complies with `min-release-age=1`). The previous release, 3.6.7, dates from 2024-01-16. Licence MPL-2.0 (file-level copyleft: fine for unmodified use as a dependency, we never edit it). Repository `web-push-libs/web-push`, unpacked size about 48 KB, `engines.node >= 16`.
- Direct dependencies of 4.0.0: `jws ^4.0.1`, `asn1.js ^5.3.0`, `http_ece 1.2.1`, `https-proxy-agent ^9.1.0`. `minimist` is not a dependency of 4.0.0 (it was one in 3.x for the CLI); PUSH-3 must confirm this on the lockfile.

| Transitive package | Version seen | Licence | Risk note |
| --- | --- | --- | --- |
| `jws` (with `jwa`, `safe-buffer`) | 4.0.1 (modified 2026-06-26) | MIT | Signs the VAPID JWT (ES256). Small, widely used. Low. |
| `asn1.js` (with `bn.js`, `inherits`, `minimalistic-assert`, `safer-buffer`) | 5.4.1 (last change 2022-06) | MIT | Used to convert the VAPID key to a usable form. Unmaintained but stable; pure parsing of our own key, never of remote input. Low to medium. |
| `http_ece` | 1.2.1 (last change 2024-08) | MIT | Implements RFC 8188 `aes128gcm` content encoding. Exact-pinned by `web-push`. Central to confidentiality: the PUSH-3 test decrypts a payload with the subscription keys. Medium (crypto code), mitigated by that test. |
| `https-proxy-agent` (with `debug`, `agent-base`, `proxy-agent-negotiate`) | 9.1.0 (modified 2026-06-08) | MIT | Only used when a proxy option is set; we set none. Adds install weight and `debug`. Low. |

- Default send behaviour: `web-push` performs the request with its own `https` agent (`https.request`), not our `createEgressFetch`. So the endpoint host guard does not run by itself.

## Decision

Use `web-push`, added in parcel PUSH-3 (not here), with:

- the exact version `4.0.0` in `server/package.json` (no caret, no tilde) and the lockfile committed;
- `generateRequestDetails()` for encryption and VAPID headers where possible, then our own send through a fetch with no redirects, 10 s timeout and concurrency 4; if the library's own `sendNotification` is used instead, pass `timeout: 10000` and never a proxy;
- the endpoint guard (suffix host list, https, port 443, no IP literal; PUSH-2) called before every send, and again on the stored endpoint, never only at subscription time;
- no use of the `web-push` CLI and no key generation inside the server process: the VAPID pair is made by the operator (OP-PUSH1).

A version bump is a reviewed change: read the diff of the package and of `http_ece`, check the date against `min-release-age`.

## Alternatives

- Hand-rolled `crypto` (HKDF, ECDH P-256, AES-128-GCM, ES256 JWT): no dependency and full control of the HTTP call, but about 150 lines of security-critical code to write and test (size L); a mistake breaks confidentiality silently. Rejected for now; it remains the fallback if the owner or review rejects this ADR, or if `web-push` loses maintenance. The PUSH-3 test that decrypts the payload with the subscription keys makes a later swap safe, because the sender is behind one module (`server/src/push/sender.ts`).
- Older `web-push` 3.6.7: rejected, older and still carries `minimist`, `jws 4.0.0` ranges and the CLI.

## Negative

- Dependency surface: `web-push` brings four direct dependencies and seven to twelve small transitive packages into `server/node_modules`. Each one is a supply-chain entry point we do not review line by line; the exact pin limits drift but does not remove this exposure.
- Crypto coupling: payload encryption (RFC 8188 aes128gcm content coding, used for RFC 8291 Web Push) is delegated to http_ece, an unchanged package last touched in 2024-08. A defect there would break confidentiality silently, not fail loudly, so correctness depends on the PUSH-3 decrypt test with the subscription keys rather than on our own code review.
- Unmaintained transitive code: `asn1.js` (5.4.1, last change 2022-06) stays in the VAPID path. It is safe only because it parses our own operator-generated key, never remote input. Any change to that assumption needs a new decision.
- MPL-2.0 obligations: the package is file-level copyleft. Using it unmodified imposes no source-release duty, but any future local patch to a `web-push` file must, when distributed, be published under MPL-2.0, and the licence notice must be kept if the package is ever redistributed.
- Maintenance burden: the previous release is from 2024-01 and the chosen 4.0.0 was published 26 days before this decision. Because of the exact pin, every upgrade is a manual, reviewed change (package diff, `http_ece` diff, `min-release-age` check); security fixes will not arrive automatically.
- The egress guard (`createEgressFetch`, exact-hostname allowlist per PRD 14.1) is not applied to library requests. The endpoint guard (PUSH-2 suffix list) must run before every send. Both guards are hostname-based and do not pin the resolved IP, so DNS rebinding on a vendor domain is out of their reach.
- Reversal cost: if the package is later abandoned or rejected, the fallback is roughly 150 lines of hand-written crypto (size L), so the library choice is cheap to make now but not free to undo once the sender depends on its API.

## Consequences

- Seven to twelve small transitive packages enter `server/node_modules` (risk R-P6 accepted with the exact pin and the notes above).
- MPL-2.0 is accepted as a dependency licence for an unmodified package.
- Reviewers of PUSH-3 check: exact pin, lockfile, guard before each send, no redirect following, timeout, no private key or full payload in logs.
