# Imantas Together

A mobile-first shared notebook: Apple Notes simplicity, with checklists and tasks inside notes,
private and shared spaces, real-time collaboration, and an optional visual board view.

Working domain: `together.imantas.de`. Status: specification only, no code yet.

## Documents

1. [PRODUCT_CONCEPT.md](PRODUCT_CONCEPT.md) – vision, positioning, principles
2. [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md) – MVP scope, limits, acceptance criteria
3. [UX_AND_INTERACTION.md](UX_AND_INTERACTION.md) – mobile-first screens and flows
4. [ARCHITECTURE.md](ARCHITECTURE.md) – stack, platform integration, repo layout
5. [DATA_MODEL.md](DATA_MODEL.md) – D1 schema
6. [REALTIME_COLLABORATION.md](REALTIME_COLLABORATION.md) – Durable Objects, protocol, presence
7. [API_AND_SERVICES.md](API_AND_SERVICES.md) – HTTP API and WebSocket contract
8. [SECURITY.md](SECURITY.md) – authorization, invitations, validation
9. [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) – phases with exit criteria
10. [AI_AGENT_GUIDE.md](AI_AGENT_GUIDE.md) – rules and prompts for the coding agent
11. [DECISIONS.md](DECISIONS.md) – decision log and open questions

## One-line summary

Open the app like Apple Notes (a list of notes). Notes can contain checklists and tasks. Spaces can
be private or shared with a few people. Any shared space can be switched to a board view where
the same notes are arranged as movable cards.

## Implementierungsstand

Phasen 0–6 sind in vereinfachter Form umgesetzt (Single-Package: `src/shared|worker|web`).

### Befehle
- Für `pnpm install` muss `NODE_AUTH_TOKEN` ein GitHub-Token mit `read:packages` enthalten;
  die gemeinsamen `@desrius`-Pakete werden aus GitHub Packages geladen.
- `pnpm install`, `pnpm typecheck`, `pnpm test`, `pnpm build`
- Lokal: `.dev.vars` mit `AUTH_URL=http://localhost:8788` und `PUBLIC_ORIGIN=http://localhost:8787`, dann
  `npx wrangler d1 migrations apply together --local` und `npx wrangler dev`.

### Cloudflare-Setup (offen)
1. `npx wrangler d1 create together` und die ID in `wrangler.jsonc` (`REPLACE_WITH_D1_DATABASE_ID`) eintragen.
2. `npx wrangler d1 migrations apply together --remote`
3. `npx wrangler deploy`; Domain together.imantas.de zuweisen.

### Abweichungen von der Spezifikation
- Kein Monorepo, TanStack Query, Zustand, dnd-kit, Router; kein FTS5 (Suche per LIKE).
- Checklisten-Einträge sind eigene `tasks`-Zeilen; Änderungen laufen über HTTP, der Raum broadcastet nur und trägt Presence/Soft-Locks.
- WebSocket-Token per Query-String; Inbox wird per Raum-Event und 60s-Polling aktualisiert.
- Board per Drag-Handle, kein Swipe-to-Archive; Texte fest auf Deutsch.
- Nicht umgesetzt: Offline-Queue, Web-Push, E-Mail-Versand (Einladungslink wird geteilt).
