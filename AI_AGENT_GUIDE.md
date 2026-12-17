# AI Agent Guide

Instructions for the coding agent (VS Code, Copilot or MAI 2) implementing Imantas Together.

## Before coding
1. Read all files in this folder, in the order listed in `README.md`.
2. Inspect `../news`, `../contract-manager`, `../vacation-planner` and `../imantas-platform` for conventions: pnpm, Vite, wrangler config, how `@desrius/*` packages and auth are used, test setup. Match them.
3. State a short plan for the current phase and wait for confirmation if anything is ambiguous.

## Rules
- Implement one roadmap phase at a time, in small reviewable steps.
- Mobile first: build and test at 390px width before desktop.
- Do not add features listed as non-goals or "Later".
- Do not add CRDT/Yjs, tldraw, R2, or WASM.
- Do not duplicate auth, app shell or design tokens; use the platform packages.
- All input validated with zod schemas from `packages/core`; authorization in the shared service layer.
- Never store presence, cursors or locks in D1.
- No secrets in the repo or in `VITE_*` variables.
- Write tests for permissions, limits, invitations and the realtime protocol. Keep them focused.
- Record any deviation or new decision in `DECISIONS.md`.
- Keep changes minimal and consistent with existing code style; comment only non-obvious logic.

## Definition of done for a phase
- Exit criteria in `IMPLEMENTATION_ROADMAP.md` met.
- `pnpm typecheck`, `pnpm test`, `pnpm build` pass.
- Manually verified on a phone-sized viewport.
- Docs updated if behaviour changed.

## Starter prompts

Phase 0:
> Read the specification in `together/`. Inspect the existing apps and platform packages for conventions. Implement Phase 0 of IMPLEMENTATION_ROADMAP.md only. Show the plan first, then implement, then run typecheck, tests and build.

Next phases:
> Implement Phase N of IMPLEMENTATION_ROADMAP.md. Follow DATA_MODEL.md, API_AND_SERVICES.md and SECURITY.md. Add tests for the listed requirements and stop when the exit criteria are met.

Review:
> Review the current phase against SECURITY.md and the acceptance criteria. List gaps, do not change code.
