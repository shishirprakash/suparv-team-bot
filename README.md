# suparv-team-bot

A small Node service that runs **four Slack bots** (Ricky 🦝, Mira 🎨, Anya ✍️, Dev 🛠️) in the `#suparv-team` channel of the `labmonkey` workspace and routes work between them.

**Status:** Phase 2 — model layer + Sanity integration + rental approval flow. Defaults to **safe-mode + dry-run**: nothing real is written, nothing real is spent. Designed to be reviewed by Shishir before either flag flips off.

> Built by Ricky for Shraddha. See `../FRAMEWORK.md` for the operating model, `../DECISIONS.md` for binding decisions, `../SECRETS.md` for credential handling, `../BRAND.md` for visual/voice guidelines.

---

## What it does now (phase 2)

- ✅ All four bots connect via Slack Socket Mode (no public webhook).
- ✅ Ricky listens to `#suparv-team` only and routes events.
- ✅ Rule-based intent classification — no model spend on routing.
- ✅ Image uploads: Mira assesses (vision model), Anya drafts a structured rental listing.
- ✅ Approval flow:
  - **L0** (default): bot posts the draft + a Sanity Studio link; Shraddha publishes there.
  - **L1**: Shraddha types `approve` in thread → bot publishes to Sanity on her behalf.
  - **L2**: rentals auto-publish (still respects low-confidence drafts → fall back to manual).
- ✅ Blogs: drafts always reviewable. To publish, **@-mention Shraddha or Shishir + the word `publish`** in-thread.
- ✅ Code requests: Dev acknowledges, awaits Shishir's `approve` for the plan. (Full code pipeline coming next.)
- ✅ Per-call cost tracking in `ledger/costs.jsonl`. Daily cap (default $10) enforced before each model call.
- ✅ Sanity drafts use the `drafts.` prefix convention; publish moves them to the live id and deletes the draft atomically.

## What's deliberately still stubbed

- Blog draft generation runs but the publish path only logs approval (the full Sanity blog write is wired but blog UI/preview is not).
- Code planning by Dev — currently an ack, not a real plan.
- Image enhancement (background removal, recoloring) — Mira can assess but not yet enhance.
- ISR webhook revalidation — site picks up new content within ~5 minutes via existing `revalidate = 300`.

---

## Safety posture

Three independent locks. The bot can only do anything dangerous when *all three* permit it.

| Flag | Default | Effect when ON |
|---|---|---|
| `SUPARV_SAFE_MODE` | **ON** | Blocks construction of the Sanity write client. No external HTTP writes possible. |
| `SUPARV_DRY_RUN` | **ON** | Replaces every Anthropic call with a stub response. Cost = $0. |
| `SUPARV_AUTOPILOT_LEVEL` | **0** | L0 = nothing auto-publishes. L1 = Slack-approve publishes. L2 = rentals autopublish (still skips low-confidence). L3 = blog autopublish (unlikely). |

There is also a `SUPARV_DAILY_SPEND_CAP_USD` (default $10) — every Anthropic call pre-flight-checks it; over cap → throws and posts a pause message.

---

## Review checklist (for Shishir)

1. **No tokens in the repo.** `git grep -E 'xoxb-|xapp-|sk-|github_pat_'` should return nothing.
2. `src/config.ts` only reads from `~/.openclaw/secrets/.env.local`.
3. **Only Ricky listens.** `src/routing/router.ts` attaches the `message` event only to Ricky's app. The other three bots' apps post but never listen.
4. **Sanity writes are double-gated:**
   - `src/sanity/client.ts` `writeClient()` throws unless `safeMode=false` *and* `SANITY_WRITE_TOKEN` is set.
   - `src/sanity/rentals.ts` calls into `canWriteToSanity()` before every write.
   - The flow in `src/blog/rental-flow.ts` checks `canWriteToSanity()` before calling either Sanity helper.
5. **Model calls go through one function** (`src/models/anthropic.ts::ask`). That function:
   - returns a stub when `dryRun=true`
   - pre-flight-checks the daily cap before making a network call
   - records every call to `ledger/costs.jsonl`
6. **Per-role models** are configurable via env (`ANTHROPIC_MODEL_RICKY`, etc). Defaults: Sonnet for everyone except Dev (Opus). Cheap tier (`ANTHROPIC_MODEL_CHEAP`, default Haiku) is wired for future low-stakes calls.
7. **Slack file downloads** authenticate with the role's bot token, cap at 8 MB, and only accept `image/*` MIME types.
8. **Task state** persists to `ledger/state.json` so the bot survives VM reboots. Append-only `ledger/tasks.jsonl` is the source of truth for what happened.
9. **No GitHub writes** in this version. No fetch/HTTP calls outside Slack + Anthropic + Sanity.

`grep -RE "anthropic|openai|claude|gpt-" src/` should show only `src/models/anthropic.ts` and `src/models/pricing.ts`.
`grep -RE "fetch\\(|axios|got\\(|http\\." src/` should show only `src/services/slack-files.ts` (one `fetch` against Slack file URLs).

---

## Running locally

```bash
cd suparv-team-bot
npm install
npm run typecheck
npm run dev
```

You should see startup logs ending with `all bots online; awaiting events in #suparv-team`. Drop a message in the channel — Ricky should log an `intent=...` line and ack with appropriate persona.

To smoke-post without the loop:
```bash
npx tsx scripts/post-as.ts ricky "🦝 manual ping"
```

To exercise the rental flow safely (stubs only, no writes):
1. Leave `SUPARV_SAFE_MODE=1` and `SUPARV_DRY_RUN=1`.
2. Upload an image to `#suparv-team`.
3. Watch Mira's stub assessment, Anya's stub draft, and the "publish blocked: safe-mode" message.

To do a real end-to-end (small risk):
1. Set `SUPARV_DRY_RUN=0` (real Anthropic calls).
2. **Keep `SUPARV_SAFE_MODE=1`** for the first test — you'll see real Mira + Anya output, but no Sanity write.
3. Inspect the draft Anya posts. If it looks right:
4. Set `SUPARV_SAFE_MODE=0` and try again with a single test image.
5. The first real write will be a *draft* document (reversible — drafts can be deleted). Publish only happens after approval.

## Stopping

`Ctrl+C` cleanly disconnects all four sockets.

## What lands next (after Shishir reviews)

1. Real blog drafting + publish (Sanity write via Anya).
2. Real code-change pipeline (Dev plans → opens fork PR → posts URL).
3. `systemd` user unit for auto-restart on VM boot (decision 15).
4. ISR webhook → near-instant site updates after publish.
5. Pre-commit `gitleaks` hook in `suparv-in` (decision 9).

---

*Ricky 🦝*
