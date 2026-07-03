# Progress Log

Append at the end of every work session. Newest entry at the top.

---

## 2026-07-03 — Session 1 — STEP 0 (project-context bootstrap)

**Done:**
- Confirmed repo state: fresh, empty repo on branch
  `claude/shopify-sample-credit-app-pdt8a8` (no commits yet).
- Environment probe: Node v22.22.2 ✓, npm 10.9.7 ✓, git 2.43.0 ✓,
  **Shopify CLI: MISSING** (not installed in this environment).
- Created the seven `/docs` context files (STEP 0 complete):
  `AGENTS.md`, `project-overview.md`, `architecture-context.md`,
  `platform-constraints.md`, `api-surface.md`, `implementation-plan.md`,
  `progress-log.md`.

**Open questions / blockers (need human confirmation before M1):**
1. **Shopify Partner account + development store** created? (§0.1)
2. Dev store on **new Customer Accounts** (not legacy)? (§0.2 — hard blocker)
3. **Store credit toggle ON**? (§0.3)
4. Dev store **seeded**: a `sample-pack`-tagged product, its full-size parent, and a
   test customer with a placed+paid test order? (§0.4)
5. **Shopify CLI** — not present in this environment. M1 (`shopify app init`,
   `shopify app dev`) needs it. How do we want to proceed:
   - install the CLI here, OR
   - scaffold the Remix app structure manually / offline and run `shopify app dev`
     from a machine that has the CLI + tunnel + dev store?
6. Confirm the **API version** the CLI offers (target 2026-07 or latest stable).

**Next:** Await human confirmation of prerequisites 1–4 and a decision on 5.
Then start **M1 — Scaffold + install**.

**Decisions made:** none yet (bootstrap only).
