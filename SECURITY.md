# Security

## Authentication
- Central login at `auth.imantas.de`; the Worker verifies the platform JWT for every HTTP and WebSocket request.
- No credentials or tokens in `VITE_*` variables. Secrets live in Wrangler secrets and `.dev.vars` (never committed).

## Authorization
- Roles: `owner` (manage space, members, delete) and `member` (create/edit content, comment, leave).
- Enforce on the server for every mutation, in the shared service layer used by both HTTP and the Durable Object.
- A Durable Object only accepts connections forwarded by the Worker after membership verification. Re-check membership on sensitive actions, and disconnect removed members immediately.
- Return 404 for spaces the user is not a member of.
- Users can only mention, assign or notify current space members.

## Invitations
- Token: 32 random bytes, URL-safe; store only the SHA-256 hash.
- Expires after 7 days; single use; revocable; accept re-checks the member limit inside a transaction.
- Rate limit invitation creation per user and per space.
- Do not reveal whether an email already has an account.

## Input validation
- Validate every HTTP body and WebSocket message with zod; reject oversize messages (e.g. > 64 KB).
- Enforce text limits from `PRODUCT_REQUIREMENTS.md`.
- Render user content as text only; never use `dangerouslySetInnerHTML`. Linkify safely (http/https only, `rel="noopener noreferrer"`).
- Use parameterised D1 queries only.

## Web hardening
- Strict CSP, no third-party scripts or fonts, `SameSite` cookies, CORS limited to own origins.
- Validate the `Origin` header on WebSocket upgrades.
- Per-connection message rate limit in the Durable Object.

## Privacy
- German-first product with EU users: keep a short privacy note, store minimal profile data, support account and space deletion that removes all content.
- No analytics or tracking.

## Tests required
- Non-member cannot read or write via HTTP or WebSocket.
- Removed member loses access immediately, including open sockets.
- Member cannot delete a space or invite.
- Expired, revoked, reused and over-limit invitations are rejected.
- Oversize and malformed payloads are rejected.
