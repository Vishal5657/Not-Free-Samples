# AGENTS.md — How to work in this repo

This file is the operating protocol for any AI agent (or human) working on the
**Sample-to-Credit** Shopify app. Re-read it, and the rest of `/docs`, at the
**start of every session**. The `/docs` folder is the source of truth that lets us
survive context loss across sessions.

## The seven-file protocol
`/docs` contains seven living documents. Keep them current every milestone:

1. `AGENTS.md` — this file: how to work here.
2. `project-overview.md` — mission, non-negotiable, target user, INR/India context.
3. `architecture-context.md` — stack, system diagram, where each capability lives.
4. `platform-constraints.md` — the settled Shopify platform facts (§2). **Re-read
   before adding any product-restriction or auto-apply behavior.**
5. `api-surface.md` — scopes, mutations, queries, webhooks, extension targets.
6. `implementation-plan.md` — milestones M1–M10 with acceptance tests.
7. `progress-log.md` — running log. **Append at the end of every work session.**

## Hard rules (do not violate)
- **Reward primitive is native Shopify Store Credit only.** Never implement discount
  codes, coupons, gift cards, or price-rule discounts as the reward. If you reach for
  a discount code, stop — you've misread the spec.
- **Credit mutations are server-side ONLY.** Nothing that grants or debits credit may
  live in an extension or any client code. Extensions read balances; the Remix backend
  writes them.
- **Verify GraphQL before you run it.** Validate every GraphQL operation against the
  live schema (Shopify Dev MCP tools: `mcp__Shopify__validate_graphql_codeblocks`,
  `mcp__Shopify__graphql_schema`, `mcp__Shopify__search_docs_chunks`) before calling it.
  Do not invent fields.
- **Every webhook:** verify HMAC, reject stale timestamps, dedupe via `ProcessedWebhook`.
- **Least privilege scopes** — only those listed in `api-surface.md`.
- **Secrets** live in env vars / CLI app config. Never hardcode tokens; never commit `.env`.
- **Ask a human before destructive ops** (dropping the DB, deleting extensions,
  force-push, publishing the app).
- **If reality contradicts the spec** (API changed since 2026-07), STOP, report the
  difference, propose a fix — do not silently improvise around the store-credit constraint.

## Milestone cadence
Do milestones in order. After each one, before advancing:
1. `shopify app dev` must run clean.
2. The milestone's acceptance test must pass.
3. `progress-log.md` updated.
4. A commit made.

No large untested dumps. Small, runnable steps.

## Commit conventions
- Conventional-commit style: `feat:`, `fix:`, `chore:`, `docs:`, `refactor:`.
- Scope by milestone where useful, e.g. `feat(m2): issue store credit on orders/paid`.
- One logical change per commit; keep commits runnable.

## Branch
- Develop on `claude/shopify-sample-credit-app-pdt8a8`.
- Push with `git push -u origin claude/shopify-sample-credit-app-pdt8a8`.
- Never push to another branch without explicit permission.
