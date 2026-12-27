# Agent ownership

The lead agent owns architecture, contracts, integration and acceptance. Specialists are Claude Code subagents, started only when a phase has independent work for them.

| Role | Owns | Active in phases |
| --- | --- | --- |
| Lead | `packages/shared`, `packages/config`, `docs/`, root files, `apps/api/src/app.module.ts` | All |
| Backend | `apps/api/src/{users,social,servers,channels,messaging,conversations,files,notifications,realtime,mail,health}` | 3 to 5 |
| Security | `apps/api/src/{auth,permissions,audit,moderation}`, `docs/SECURITY.md` content, security tests | 2, 3, 8, 9 |
| Database | `apps/api/prisma` | 1, then on request |
| Desktop | `apps/desktop` except `src/renderer/src/voice` | 1, 7 |
| Media | `apps/api/src/media`, `apps/desktop/src/renderer/src/voice`, `infra/livekit` | 6 |
| QA | `apps/*/test`, `apps/desktop/e2e` | 9, and review from 2 on |
| DevOps | `infra/docker`, `infra/nginx`, `.github` | 1, 10 |

Rules:

1. A file has one owner at a time. To change another role's file, ask the lead.
2. Contracts change first, in `packages/shared`, by the lead. Then both sides build against them.
3. The schema changes only through a migration written by the database role.
4. A handoff lists changed files, the commands run and their real output, and what is not done.
5. The lead reads the diff and runs the tests again before merging. A report is not evidence.
6. Work that touches authentication, permissions, files or media tokens gets a security review.
