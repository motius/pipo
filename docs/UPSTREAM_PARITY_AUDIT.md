# Pipo vs. upstream (vierisid/upstream)

upstream (`(upstream source snapshot)`) and Pipo share a common
ancestor: Pipo is a rebranded fork of an older upstream snapshot (pipo's tree
has no shared git history with upstream; its initial commit is 2026-10-13).
Since then Upstream main has moved substantially ahead on both breadth and
hardening, while Pipo grew a distinct set of features (taught commands,
watchers, dictation, skills catalog, companion stage, hosted models) that
upstream does not have.

This document maps Upstream main against Pipo honestly, records the gaps closed
in this pass, and states what full parity would actually require. Sizes below
come from comparing `git ls-tree -r --name-only HEAD` on Upstream main at
`f0cf78b6d2f7c84d15478f9c1eb977803a4ff935` with Pipo's tree.

| Tree comparison | Count |
| --- | --- |
| Upstream main files | 5,608 |
| Pipo files | 3,320 |
| Paths in both | 3,175 (â‰ˆ2,035 identical, â‰ˆ1,140 differ â€” many only by the jarvisâ†’pipo rebrand) |
| upstream-only files | 2,433 (787 tests, 1,646 non-test) |
| Pipo-only files | 145 |

**Bottom line:** Pipo does **not** yet do everything upstream does. The largest
real gaps are the Brief dashboard, the `onboarding-next` flow, the managed
integration/connection layer, and the newer workflow pieces/runtime. This pass
closed the highest-risk, self-contained trust gaps (browser hardening, channel
allow-list fail-closed semantics, DNS-rebinding protection under open access,
site-preview isolation, safe markdown) and gave Pipo a distinct visual
identity. A wholesale upstream merge is not a realistic one-shot change (see
"What parity would require").

## Feature-by-feature

| # | Area | Upstream main | Pipo today | Status |
| - | ---- | ----------- | ---------- | ------ |
| 1 | **Brief dashboard** â€” decisions, recommendations, outcomes, opportunities, connected workspace, composition, attachments, memory-forget/usage/stream, profile settings, goal measurements, decision documents | `src/brief/*` (â‰ˆ100 files) + `ui/src/brief/*` (311 files); default dashboard (`UPSTREAM_DASHBOARD=legacy` fallback) | No equivalent backend or Brief UI | **Gap** |
| 2 | **Onboarding next** â€” guided interview, compose draft, activation intent, tour, diagnostics, verification, result | `src/onboarding-next/*` (103 files) + `ui/src/onboarding-next/*` (110 files) | Classic onboarding wizard (`ui/src/v2/onboarding/*`, `src/daemon/*onboarding*`) | **Gap** |
| 3 | **Integration connections** â€” Airtable, Asana, Calendly, ClickUp, Dropbox, Figma, GitHub, GitLab, Help Scout, Intercom, Linear, Mailchimp, Monday, Notion, Pipedrive, Slack, Todoist, Trello, Typeform, Webflow, Wrike, Zoom; connection options/refresh, managed refresh | `src/integrations/*` (58 files) | Workflow pieces and provider clients exist, but no unified connection/refresh store | **Partial / Gap** |
| 4 | **Workflow pieces & runtime** â€” activepieces pieces, runtime, db, credentials, sandbox-api, evaluation, runner, pieces-library | â‰ˆ638 non-test files under `src/workflows/*` | Visual workflow engine, activepieces packages, Pipo-branded pieces, triggers, retry/recovery | **Partial** â€” Pipo lacks upstream's newer pieces/runtime modules |
| 5 | **Failure explanation** â€” structured cause, step-error projection, evidence, chat interruption copy | `src/failures/*` + `docs/failure-messages.md` | Error classification exists (`src/daemon/channel-service.ts` etc.), no structured failure cause/projection layer | **Partial** |
| 6 | **Background-work budget governor** â€” preemptive budget for background LLM work | `src/llm/background-budget.ts`, `docs/background-work.md` | Usage ledger, per-subsystem cost report, `pipo budget` CLI (measurement, not preemptive governance) | **Partial** |
| 7 | **Trust boundaries** â€” boundary map, realtime taint, turn-taint carry, lifecycle gate | `src/trust-boundaries/*`, `src/agents/realtime-taint.ts`, `turn-taint-carry.ts`, `lifecycle-gate.ts`, `docs/TRUST_BOUNDARIES.md` | Authority engine, role prompts/untrusted framing (`src/roles/untrusted.ts`), approvals, audit; a formal boundary/taint map is still missing | **Partial** |
| 8 | **Authority & tool hardening** â€” approval provenance, approved-action scope, audit-email, config validation, decision-document schema, emergency persistence, governed review, reviewed call scope, job contracts, secret literals, snapshot read log, action verification, progress context, run-owner scope | `src/authority/*`, `src/actions/*`, `src/tools/*`, `src/goals/*` additions | Strong authority engine, approvals, audit trail, voice/pebble gates; several newer upstream scopes not yet ported | **Partial** |
| 9 | **Browser/comms security** â€” security headers, service-worker kill switch, open-access host check, panel-session marker, security-headers on all responses, channel allow-list hardening, edge TTS client, toast limits | `src/comms/security-headers.ts`, `service-worker-kill-switch.ts`, `open-access-host.ts`, `channels/allow-list.ts`, `panel-session-marker.ts`, `toast-limits.ts` | **Closed in this pass** (see below) | **Parity** (for these modules) |
| 10 | **Sites preview isolation** â€” strip dashboard credentials/identity/gateway headers toward dev servers, strip origin-mutating response headers, kill service workers, relay framing only | `src/sites/proxy.ts` (229 lines) | **Closed in this pass**: full request/response header stripping, query preservation for Vite HMR, service-worker kill switch, relayed response marking | **Parity** |
| 11 | **Channels owner / guest allow-list semantics** â€” owner is first valid entry, fail-closed on empty/malformed lists, problems/rejected/entries surfaced | `src/comms/channels/allow-list.ts` + Telegram/Discord/channel-service integration | **Closed in this pass** for Telegram & Discord: malformed/empty lists lock the channel and refuse to start; first valid ID is owner | **Parity** (Telegram/Discord; more channel adapters may exist upstream) |
| 12 | **Awareness** â€” opportunities, routines, evaluations | `src/awareness/*` additions (9+ evaluation files) | Continuous screen awareness, goal-event pipeline, activity inference | **Partial** |
| 13 | **Goals** â€” measurements, next-action, observations | `src/goals/*` additions | Goals/OKRs + awareness-driven key results | **Partial** |
| 14 | **Vault hardening** â€” memory forget/suppression/usage, fact trust/instruction, operational facts, chat turns/attachments, conversation lifecycle, input limits, DB guard, storage health, dashboard notifications, profile edit | `src/vault/*` additions (26 files) | Knowledge graph, facts/relations, semantic recall, vectors, secure storage | **Partial** |
| 15 | **Daemon & hosting** â€” room actions/targets/results, pebble-*, panel inventory, workspace ID, port check, channels config patch, retention, emergency state, hosted dashboard, local integration, post-setup services, restart-after-speech, sidecar event routing/offline notice, system config, voice-room action gate | `src/daemon/*` additions (28 files), `sidecar/*` changes, `sandbox-launcher/*` | Pipo daemon, services, sidecar manager, hosted/analytics dashboard, desktop controller | **Partial** |
| 16 | **LLM layer** â€” verified model catalog, OpenAI Responses API, hosted model routing | `src/llm/model-catalog.ts`, `openai-responses.ts`, `usejarvis.ts`, tier routing | Broad provider set (Anthropic, OpenAI, Gemini, Groq, OpenRouter, Ollama, LiteLLM, OmniRoute, NVIDIA, GitHub Models, Pipo AI), fallback chains, caching, usage telemetry | **Partial** |
| 17 | **Docs & product surface** â€” PRODUCT.md, TRUST_BOUNDARIES.md, failure-messages, background-work, brief-contract, provider guides | `docs/*` (22 upstream-only docs) | Operational docs, self-hosting, comparisons, workflow docs | **Partial** |
| 18 | **Pipo-only features** (upstream has no equivalent) | â€” | Taught commands with zero-LLM replay (`learned-commands`), watchers, dictation service, agent steering, budget CLI, code tools, web research + self-learn, semantic recall, skills catalog + Skills room, Panda companion / Companion stage, Pipo AI + GitHub Models providers, desktop controller, analytics dashboard, Pipo-branded workflow pieces, superpowers specs, signature Ink & Ember UI theme | **Pipo ahead** |

## Closed in this pass (ported from Upstream main, `f0cf78b`)

All ports below were adapted to Pipo's names/paths and covered by new tests.

1. **Baseline browser hardening** â€” `src/comms/security-headers.ts`:
   `Content-Security-Policy: frame-ancestors 'self'`, `X-Frame-Options: SAMEORIGIN`,
   `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` on every HTTP
   response from `src/comms/websocket.ts`; route-set headers are preserved;
   WebSocket upgrades untouched. Relayed site-preview responses receive framing
   only, so they can't set `Referrer-Policy`/`nosniff` semantics on third-party
   embeds. A Bun `error()` handler returns a hardened 500 JSON response instead
   of Bun's default HTML error page.
   Tests: `src/comms/security-headers.test.ts`.

2. **Service-worker kill switch** â€” `src/comms/service-worker-kill-switch.ts`:
   any `Service-Worker: script` fetch receives a self-unregistering script with
   `Service-Worker-Allowed: /` and `Cache-Control: no-store`, before auth and
   routing, and inside `src/sites/proxy.ts`. A preview can no longer register a
   root-scoped worker that controls the dashboard after the preview closes.

3. **Open-access DNS-rebinding guard** â€” `src/comms/open-access-host.ts`,
   wired into `src/comms/websocket.ts`: while `auth.insecure_open_access` is on,
   non-public routes only answer for localhost, IP literals, or the configured
   public origin host. LAN hostnames must be opted in via `daemon.public_url`.
   Tests: `src/comms/open-access-host.test.ts`.

4. **Site preview trust boundary** â€” `src/sites/proxy.ts`: strips `Cookie`,
   `Authorization`, `x-debug-rpc-token`, API keys and gateway identity headers
   on the way to dev servers; strips `Set-Cookie`, `Clear-Site-Data`,
   `Service-Worker-Allowed`, HSTS, NEL, reporting endpoints, CH hints and
   attribution headers on the way back; preserves query strings for Vite HMR
   (`?token=`, `?t=`, `?import`); decompresses disabled so compressed bodies
   pass through intact; marks relayed responses.

5. **Channel allow-lists fail closed** â€” `src/comms/channels/allow-list.ts`:
   strict Telegram positive-integer IDs and Discord 17â€“20 digit quoted
   snowflakes; strings are not treated as lists (so `"12345"` can no longer
   substring-match user `123`); malformed entries are reported and ignored; the
   owner is the first valid entry, never the next one after a typo; an enabled
   channel with an empty/malformed/unusable list is refused at startup
   (`src/daemon/channel-service.ts`) and the adapter gate rejects every sender
   even if constructed directly (`telegram.ts`, `discord.ts`).
   Tests: `src/comms/channels/allow-list.test.ts`.

6. **Safe rendered markdown** â€” `ui/src/components/SafeMarkdown.tsx`: raw HTML
   skipped, executable/custom URL schemes dropped, images rendered as
   click-to-open links instead of auto-fetching, footnote IDs namespaced, and
   in-page fragments scroll/focus within the result instead of changing the
   router hash. `MarkdownBody`, `AnswerRoom` and `TaskResultRoom` now render
   through it. Tests: `ui/src/components/SafeMarkdown.test.tsx`.

## Distinct UI identity (not a upstream copy)

Upstream Brief's direction is calm, light-first neutral grey (`#FAFBFC`) with a
blue accent (`#1E5FD8`). Pipo's default `dark` theme is now **"Ink & Ember"**:

- **Palette**: deep aubergine ink (`#0D0A12`) + warm plum panels, parchment
  text, ember-orange signal (`#FF6B4A`) and lilac iris (`#B794FF`); light is a
  warm cream-paper inversion (`#FBF6EE`, burnt ember `#C2410C`, violet
  `#6D28D9`) rather than a cool grey dashboard. Console (teal/mint) remains
  as an optional third theme and all legacy token aliases keep working.
- **Typography**: editorial `Fraunces` display serif for brand, room titles,
  headline copy and big numerals; `Space Grotesk` UI sans; `IBM Plex Mono`
  instrumentation.
- **Signature motifs**: orbit brand mark with ember core and iris moon,
  ember signal spine on the sidebar, emberâ†’iris hairline under the top bar,
  ember-dot widget headers, card hover lift, theme-aware ember orb and talk
  panel, and a retuned companion stage that shares the same ink/ember/iris
  palette instead of a separate bronze palette.

## What parity would require

The upstream-only surface is ~1,646 non-test files, concentrated in four
vertical products:

1. **Brief** (~411 files incl. UI) â€” a separate dashboard shell, data routes,
   decision/outcome/recommendation models, attachments and conversation routes.
2. **Onboarding next** (~213 files incl. UI) â€” new interview/compose/activation
   pipeline with its own runtime and verification.
3. **Integrations** (~58 files) â€” provider connection registry, OAuth/refresh
   lifecycle including managed refresh, and the UI that consumes it.
4. **Workflow breadth** (~638 files) â€” newer activepieces pieces plus runtime,
   evaluation, sandbox-api and credential modules.

A literal merge is risky: Pipo's rebrand touches ~1,140 shared paths, Pipo has
145 own files and its own provider/runtime wiring, and Upstream main deletes or
moves some older paths Pipo still uses. Recommended sequencing if full parity
is the goal: port upstream's self-contained hardening modules first (this pass),
then adopt features vertical by vertical with tests, tracking upstream commits
by SHA. Until Brief, onboarding-next and integrations land, Pipo should not
claim full feature parity with Upstream main.

## Verification

- `bun test src/comms/channels/allow-list.test.ts src/comms/security-headers.test.ts src/comms/open-access-host.test.ts ui/src/components/SafeMarkdown.test.tsx`
  â†’ 37 pass, 0 fail (plus existing channel/channel-service suites: 89 pass).
- `bun run build:ui` â†’ bundles `ui/index.html` and `ui/pebble.html` successfully.
- `bun test ui/src/v2/shell ui/src/v2/companion` â†’ 33 pass, 0 fail.
- `bunx tsc --noEmit` has pre-existing errors only in `src/llm/github-models*.ts`
  (uncommitted user work), none in the files touched here.
