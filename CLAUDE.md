# Eclipse

Desktop communication platform: Electron and React client, NestJS modular monolith, LiveKit for media.

Read `docs/STATUS.md` first for the current phase. Then read only what the task needs: `docs/ARCHITECTURE.md` (modules, decisions), `docs/SECURITY.md` (rules for auth, permissions, files, media), `docs/DATABASE.md`, `docs/API.md`, `docs/AGENT-OWNERSHIP.md`.

## Rules

- Node 24 and pnpm. Exact dependency versions. Do not raise TypeScript past 6.0 or Prisma past 7 without rereading the decisions in ARCHITECTURE.md.
- Contracts live in `packages/shared` as Zod schemas. Change them there first.
- Authorization goes through `PermissionService` or `SocialPolicy`. Never write a second check. IDs the caller cannot see return 404.
- A module touches only its own tables.
- Publish real-time events after the transaction commits, to the narrowest room.
- Never log tokens, passwords or message content. Never swallow an error.
- No placeholder controls in the interface.
- After a change run `pnpm lint`, `pnpm typecheck` and the tests of what you touched. Commands are in `docs/DEVELOPMENT.md`.
- A feature is done when a test exercises it. Update `docs/STATUS.md` in the same change.
