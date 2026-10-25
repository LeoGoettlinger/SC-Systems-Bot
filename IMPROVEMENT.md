# SC-Systems Bot – Improvement Roadmap

## Architecture & Code Quality

### TypeScript Migration
- [ ] Add `tsconfig.json` with strict mode, path aliases, and declaration emit
- [ ] Create `types/` directory with shared interfaces (Module, Command, Config, Database)
- [ ] Migrate core files first: `index.js`, `configManager.js`, `database.js`, `moduleLoader.js`
- [ ] Add JSDoc → TS migration script for gradual adoption
- [ ] Enable `checkJs` for incremental type-checking of JS files

### Input Validation Layer
- [ ] Add Zod schemas for all config files (`config.yml`, `modules.yml`, `keys.yml`, server configs)
- [ ] Validate on load + hot-reload; fail fast with clear errors
- [ ] Add request validation middleware for dashboard API endpoints
- [ ] Validate Discord interaction options before execution

### Structured Logging
- [ ] Replace custom logger with **pino** (JSON, levels, redaction, child loggers)
- [ ] Add correlation IDs per request/interaction
- [ ] Redact secrets (tokens, keys, passwords) automatically
- [ ] Structured log output for Loki/Datadog ingestion

### Error Handling
- [ ] Central error taxonomy (codes: `VALIDATION_ERROR`, `PERMISSION_DENIED`, `RATE_LIMITED`, `EXTERNAL_API_FAILED`, `INTERNAL_ERROR`)
- [ ] Rich error context: guild, user, command, shard, stack trace
- [ ] Graceful degradation: module failure shouldn't crash bot
- [ ] Dead letter queue for failed DB writes / webhook deliveries

---

## Performance & Reliability

### Database Improvements
- [ ] Prepared statement cache (Map<string, Statement>) per table
- [ ] WAL mode + NORMAL sync (already) + busy_timeout
- [ ] Connection pooling for sharded deployments (better-sqlite3 doesn't pool; document single-writer)
- [ ] Migration system (numbered SQL files, tracking table)
- [ ] Read replicas not applicable; add `PRAGMA mmap_size` for large DBs

### Module Loader Optimization
- [ ] Dependency graph (modules declare `depends: ["modlog", "economy"]`)
- [ ] Topological sort for load/unload order
- [ ] Parallel load for independent modules
- [ ] Lazy-load heavy modules (music, minecraft) on first use
- [ ] Hot-reload only changed modules (diff config)

### Command Cooldowns & Rate Limiting
- [ ] Per-user, per-guild, per-command cooldowns (configurable)
- [ ] Bucket system: global (Discord global), guild, channel, user
- [ ] Sliding window log algorithm (memory-efficient)
- [ ] Dashboard to view/configure cooldowns per module

### Health Checks & Metrics
- [ ] `/healthz` endpoint: DB latency, Lavalink nodes, shard status, memory, uptime
- [ ] `/metrics` (Prometheus format): commands_total, errors_total, guilds, users, voice_connections, queue_depth
- [ ] Structured structured logging for audit trail

---

## Security & Compliance

### Discord Policy Hardening
- [ ] Automated policy scan on key create/redeem (already in `policyChecker.js` – extend)
- [ ] Block monetization keywords in descriptions, key metadata
- [ ] Enforce "free only" at code level (not just config)
- [ ] Audit log for all key operations (immutable append-only)

### Dashboard Security
- [ ] CSRF tokens on all POST forms
- [ ] Rate limit login (already) + API endpoints
- [ ] Session rotation on privilege change
- [ ] OAuth2 PKCE flow for Discord login
- [ ] Content Security Policy headers
- [ ] Input sanitization on all user-supplied data (RSS URLs, messages, etc.)

### Secrets Management
- [ ] Support `.env` + Doppler / 1Password / Vault references
- [ ] Never log tokens; redact in all outputs
- [ ] Rotate `SESSION_SECRET` on deploy

---

## Developer Experience

### Testing
- [ ] Vitest config with Discord.js mocking (`@discordjs/mock`)
- [ ] Unit tests for: `keySystem`, `configManager`, `helpers`, `database` queries
- [ ] Integration tests: module load/unload, command registration, DB migrations
- [ ] E2E tests with temporary guild (Discord test entitlements) – optional
- [ ] CI pipeline: lint → typecheck → test → build

### Code Quality Tooling
- [ ] ESLint (typescript-eslint, plugin:discord.js, plugin:security)
- [ ] Prettier (single-quote, trailing-comma, print-width 100)
- [ ] Husky pre-commit: lint-staged + typecheck
- [ ] Commitlint (conventional commits)
- [ ] Dependabot / Renovate for deps

### Debugging & Profiling
- [ ] `--inspect` support in dev script
- [ ] Built-in profiler command (`/debug profile [command]`)
- [ ] Memory leak detection (heap snapshots on interval)
- [ ] Request tracing (pino + correlation IDs)

---

## Features & UX

### Module System Enhancements
- [ ] Module manifest schema: `name, version, description, author, depends, permissions, configSchema`
- [ ] Module marketplace (local YAML index, signed packages)
- [ ] Per-server module version pinning
- [ ] Module health status (last error, load time, memory)

### Command Infrastructure
- [ ] Subcommand groups (Discord.js v14 native)
- [ ] Autocomplete providers (shared registry)
- [ ] Context menu commands (user/message)
- [ ] Command permissions UI in dashboard (role-based overrides)

### Music System
- [ ] Lavalink v4 migration (WebSocket, better resume)
- [ ] Source managers: YouTube, SoundCloud, Bandcamp, Twitch
- [ ] Lyrics integration (LRCLIB, Genius)
- [ ] Queue persistence across restarts
- [ ] DJ role / requester-only controls

### Dashboard v2
- [ ] API versioning (`/api/v1/...`)
- [ ] OpenAPI/Swagger docs
- [ ] Real-time updates via Server-Sent Events / WebSocket
- [ ] Role-based access (admin, moderator, view-only)
- [ ] Audit log viewer with filters
- [ ] Server template import/export

### Internationalization
- [ ] Extract all strings to JSON per locale
- [ ] Pluralization, gender, formatting (ICU MessageFormat)
- [ ] Crowdin / Weblate integration
- [ ] Per-user language override

---

## DevOps & Deployment

### Containerization
- [ ] Multi-stage Dockerfile (builder → runtime, non-root user)
- [ ] docker-compose for local dev (bot + Lavalink + PostgreSQL optional)
- [ ] Health check in Dockerfile (`CMD node -e "require('./dist/health')"`)

### CI/CD
- [ ] GitHub Actions: lint, typecheck, test, build, docker push
- [ ] Release Please for automated versioning/changelog
- [ ] Staging deploy on PR; production on tag
- [ ] Dependency review action

### Observability
- [ ] OpenTelemetry instrumentation (node-sdk)
- [ ] Distributed tracing across shards
- [ ] Custom metrics: command latency p50/p95/p99, queue time, DB query time
- [ ] Alert rules: error rate > 1%, shard disconnect, Lavalink node down

### Configuration
- [ ] Environment-specific configs (dev/staging/prod) via `NODE_ENV`
- [ ] Config schema documentation (auto-generated from Zod)
- [ ] Secret injection at runtime (not build time)

---

## Nice-to-Have / Future

- [ ] Plugin system for external developers (WASM / isolated VM)
- [ ] Multi-language voice synthesis (TTS)
- [ ] AI-powered moderation (Perspective API, custom models)
- [ ] Web dashboard as separate repo (React/Vue + TypeScript)
- [ ] Mobile app for admin notifications
- [ ] GraphQL API for dashboard
- [ ] Event sourcing for audit-critical actions

---

## Priority Matrix

| Priority | Items |
|----------|-------|
| **P0 (Do First)** | TypeScript setup, Zod validation, Pino logging, Error taxonomy, Cooldowns |
| **P1 (This Sprint)** | DB prepared cache, Module dependency graph, Health/metrics, Dashboard security |
| **P2 (Next Sprint)** | Test setup, CI/CD, Docker, Config schema docs, Music v4 |
| **P3 (Backlog)** | i18n extraction, Plugin system, OpenAPI, Tracing, Web dashboard rewrite |

---

## Quick Wins (1-2 hours each)

1. Add `tsconfig.json` + `types/global.d.ts` for Discord.js augmentation
2. Replace logger with pino (5 min drop-in)
3. Add Zod schema for `config.yml` + validate on load
4. Add `/healthz` endpoint to dashboard
5. Add command cooldown map (in-memory, per guild)
6. Enable ESLint + Prettier with sensible defaults
7. Add `.github/workflows/ci.yml` with lint + typecheck
8. Document module interface in `MODULE_API.md`