# Mind (Hosted)
This is the hosted version of [Mind](https://github.com/Jesse-Dur/mind) — a cloud-deployed, multi-user edition with authentication and a managed database. Everything is still open-source.

If you want to run Mind fully locally on your own machine with no accounts or cloud services, use the [local version](https://github.com/Jesse-Dur/mind) instead.

---

## A bit about why i made this
Does a random idea, something you need to do later, or just an interesting thought ever pop into your mind and you have to scramble to write it down else you risk forgetting?
Well, this happens (or should i say *happened*) to me. Every day.
I used to write it down on notepad (back in my microslop windows days), or write it in Goodnotes on my iPad, on a piece of paper, or set a reminder on my phone. But no matter what i did, i found there was no one place I could centralise all of these thoughts, so I made one.

Lying in bed, I began to imagine a blank slate, where i could create tiles and put my 'thoughts', so made it (with the help of AI, of course). I never intended to make this public, but many people have been very interested, so I thought i'd open-source it, the logical solution! But this does mean it's largely vibecoded slop, so feel free to contribute, or to put your time towards a better cause (or touch grass).

Privacy is important to me. Thought processing and voice transcription run through OpenRouter and its downstream providers. Text processing sends your input and relevant tile, tag, and thought context; transcription sends your audio.

Both requests require Zero Data Retention (ZDR) routing and deny provider data collection. The OpenRouter workspace or key must also enforce ZDR only with Safety Retention excluded; the request flag follows those settings. OpenRouter defines ZDR as no routine storage after processing, with a legal/CSAM retention exception ([policy](https://openrouter.ai/docs/guides/features/zdr)).

Your saved thoughts and AI input/action History remain in the account-scoped managed Postgres database, and offline data remains in your browser. Recordings are forwarded for transcription without being saved by the backend; AI diagnostic logs exclude audio, transcripts, and note content.

You're welcome to open issues, fork the project, make it commercial, heck i dont care. All i ask is you be a good person & those are the terms you agree to by interacting with this project.

---

## Features

- **Freeform canvas** — drag to draw tiles anywhere on a canvas that scales to your screen
- **Thoughts** — dot-point notes inside tiles, draggable to reorder or move between tiles. Save spinners scale with the thought font without resizing the row or rewrapping its text; desktop tag dots slide into place when the indicator clears.
- **Tags** — colour-coded dots scale with the thought's font size and open a floating panel headed "Tags" on hover or tap. Dots move into labelled pills without shifting the thought; each pill's X removes that tag from the thought. Right-click or long-press a thought to toggle tags. Both popups share the original "Tag as" menu's outer box and heading style; their text, dots, controls, and spacing follow the Font Size setting. The expanded mobile view keeps larger close targets. Tags are searchable via Spotlight.
- **Spotlight** (`Cmd+K`) — fuzzy search across tiles, thoughts, and tags. Workspace and Past results stay current while search is open. Type `#tag` to filter by tag, `>` to send to AI, or `t` to create a new tile
- **AI processing** — type a thought in natural language, the AI classifies it, splits compound inputs, applies tags, and files it in the right tile. Can also update, delete, and move existing thoughts
- **History** — local and synced actions share the same badges. Older local entries load as you scroll; every entry is retained, and unresolved sync issues stay available. Expand appears only for additional information, such as before/after values, positions, tags, full text, or AI input and actions.
- **Sidebar** — Tags, History, and Settings panels
- **Auth** — secure accounts via Clerk, your data is scoped to you
- **Offline sync** — canvases, tiles, thoughts, and tags are cached locally and local edits are queued when the connection is unreliable
- **Installable mobile workspace** — the PWA has a phone/tablet split view, canvas overview, direct touch gestures, and cross-canvas thought and tile dragging without an app store
- **Mobile thought entry** — tap blank space in the focused tile's thought list to focus the add-thought input.
- **Mobile thought editing** — tap thought text to edit; swipes scroll without starting an edit. Dismissing the software keyboard saves the thought and exits editing. Scrolling also commits an active edit while preserving text selection.
- **Mobile canvas tabs** — swipe across tabs to scroll. Hold briefly, then move to reorder; hold and release to open tab actions. Tap to switch canvases or double-tap to rename.
- **Sync transitions** — on desktop and mobile, removed thoughts fade out before the remaining rows slide into place. Incoming thoughts fade in, and mobile overview previews follow the same movement. Canvas tabs also fade and slide when synced additions, removals, reordering, or renames change the tab strip. Reduced-motion preferences are respected.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Bun |
| Backend | Hono (VPS, managed by PM2 behind Nginx) |
| Database | Neon (Postgres) |
| Frontend | React + TypeScript + Vite (hosted on Vercel) |
| State | Zustand |
| Offline storage | IndexedDB via Dexie |
| AI | OpenRouter (`z-ai/glm-5.3-flash`) |
| Transcription | OpenRouter (`elevenlabs/scribe-v2`) |
| Auth | Clerk |

---

## Offline sync model

Mind uses a local-first sync engine for app data. Zustand is still the fast in-memory UI store, while IndexedDB stores durable cached entities and a mutation outbox. Dexie is the small wrapper used to keep the IndexedDB code transactional and readable.

The sync implementation is split by responsibility: frontend enqueue/flush/pull/runtime modules live under `frontend/src/sync`, while backend apply/upsert/delete/events/snapshot/pull modules live under `backend/db/sync`. The public facades remain `frontend/src/sync/engine.ts` and `backend/db/sync.ts`.

The sync engine prioritises the active canvas:

- On boot, cached canvases, tiles, thoughts, and tags can render before network requests finish.
- Server refreshes use `GET /api/sync/snapshot`, scoped to the active canvas where possible, so current-state repair does not need the old entity CRUD routes.
- After default-canvas initialization, snapshots capture their revision before reading canvases and other entity data. Changes made during those reads remain eligible for the next pull, including changes already visible in the snapshot.
- The active canvas is pulled and reconciled before inactive canvases.
- Background canvas hydration is sequential and stops when the active canvas changes, so the newly selected tab gets priority.
- Local creates, edits, moves, resizes, reorders, and deletes are written to the outbox and flushed later if the connection drops.
- IndexedDB is partitioned by Clerk user. Existing unpartitioned data is claimed once by the signed-in account, and signed-out account caches cannot be opened by another account. Account switches pause sync before changing authentication and resume after the matching local database is ready.
- Workspace startup failures retry automatically with increasing delays capped at 15 seconds. The loading screen stays visible; if the first retry also fails, it shows “Loading failed, automatically retrying” beneath the icon.
- Entity spinners show queued local saves. As the grey ring closes, its tip darkens. The dark arc grows forwards while its tail keeps moving clockwise. After acknowledgement the arc shrinks to the top and the ring unwinds clockwise. Tile and thought spinners scale with the canvas text size on desktop and mobile. Soft red attention markers flag failures, while an outlined orange dot identifies intentionally device-only changes. The durable status history and resolution actions are available in History.
- History starts loading its next pages when about 25 displayed events remain below the viewport, with a spinner at the bottom on desktop and mobile. History, AI processing, transcription and saves share the same spinner and 750 ms exit. During transcription the ring spins around the visible microphone. The initial microphone access request keeps its separate, one-time fill. New work restores a partially unwound ring. Reduced motion shows a static indicator and removes it immediately on completion.
- Temporary failures to obtain an authentication token pause uploads without blocking later attempts. Reconnecting rechecks authentication, so queued changes can resume without a manual retry.
- Pending uploads, including temporary network failures, appear as “Syncing” without error text. Reconnecting bypasses their retry delay; rejected and intentionally device-only changes still require their existing resolution actions.
- Desktop and mobile publish a sync cycle's accepted changes together. Existing tiles move and resize to their final geometry over 250 ms; content changes, additions, and deletions appear immediately without purple flashes. Reduced-motion preferences disable the geometry animation.
- Local moves stay immediate while syncing. Assigning a newly created tile or thought its server ID preserves newer local edits. Mobile tile drags, resizes, and Undo continue through that ID change without showing a second tile or resetting the position.
- Creates use `client_id` idempotency keys so a retried request cannot create duplicates after packet loss.
- Creation acknowledgements normalize server IDs before linking queued children. Retry now also normalizes parent IDs saved as text by older clients, preserving failed thought creations and moves.
- Normal writes use `POST /api/sync/push`; incremental multi-device updates use `GET /api/sync/pull`.
- Tag renames and deletions lock the current tag row before reading its name. Server-ID and client-ID updates share that lock; thought-label propagation and History commit in the same transaction.

The multi-device model is sequential rather than realtime collaborative editing. A device pushes revisioned changes to the server, and another device pulls those revisions later. For v1, conflict handling is intentionally simple: pending local changes are preserved over stale server lists, and same-field conflicts resolve by the latest accepted server operation.

Sync event publication uses a short transaction with a per-user advisory lock across backend instances. Each publisher acquires the lock before allocating a revision and holds it through commit, so a pull cannot advance past an event that later commits with a lower revision for that user. Different users can publish concurrently. Revision gaps from rollbacks are allowed; the `sync_events` sequence must retain its default `CACHE 1` setting. Entity mutations and event publication still commit separately.

When upgrading an existing installation to serialized publication, stop and drain the old backend writers before starting the updated backend. Clients that already missed events need fresh snapshots for their cached canvases; snapshot reconciliation preserves pending local work and the outbox.

AI processing and voice transcription require network access to OpenRouter. AI writes are restricted to thoughts and go through the same backend sync mutation path internally, so AI-created, updated, deleted, and moved thoughts emit `sync_events` and are picked up by normal pull flows.

The public app data API is intentionally narrow:

- `POST /api/sync/push` for browser outbox writes.
- `GET /api/sync/pull` for revisioned incremental updates.
- `GET /api/sync/snapshot` for boot, tab switches, background canvas hydration, and cache repair.
- Feature-specific routes remain for AI, voice transcription, history, and background refresh of Spotlight's local Past cache.
- `GET/PUT /api/preferences/device` stores per-installation layout preferences and supplies the newest same-class phone, tablet, or desktop profile to a new device.

---

## Versions and releases

The app version displayed in Settings is calculated from Git history, using two integer parts: `6.9` is followed by `6.10`. `release.json` defines the major number and its initial minor counter. The migration continues after the existing `6.25` release at `6.26`; each subsequent first-parent commit on `main` advances the counter once, so a merged PR counts once regardless of its internal commits. Every merged change counts, including dependencies, backend changes, configuration and documentation. Failed or paused deployments can leave gaps in published versions.

Routine PRs do not edit a version number or need a preparation commit. For an intentional major milestone or incompatibility, increasing `major` in `release.json` and setting `initialMinor` to zero starts a new sequence such as `7.0`. Other edits to that file are rejected to prevent resetting or reusing the counter. Existing tags and release history remain unchanged.

CI's **Version policy** check validates the release configuration and its history against current `main`; **Test suite** depends on it. Branch protection on `main` requires both checks, up-to-date branches, and pull requests, with administrator enforcement enabled. New code changes dismiss stale approvals. Kody's approval status remains advisory for human-authored PRs; dependency automation separately enforces its review rules.

Production frontend builds and backend release publication use the same version calculator for the exact commit. CI and release checkouts include complete Git history. Vercel builds fetch missing history before calculating the version, using Vercel's repository owner and slug when the checkout has no `origin` remote. Fetches have a 30-second timeout and up to three attempts with backoff. Persistent fetch failures or shallow history stop the build instead of producing an incorrect number. Preview builds add `-preview.<sha>` and local builds add `-local` to distinguish them from releases.

After the backend deployment and health check succeed, **Deploy Backend** creates an annotated `v<version>` tag on the exact deployed commit and publishes a GitHub release with generated notes. This also runs for explicitly dispatched dependency deployments. Failed or paused deployments do not publish releases. Reruns preserve an existing matching tag and release, and a tag pointing to another commit causes failure. Tags and published versions must never be moved or reused. GitHub releases identify the source version; frontend rollout remains managed by Vercel independently.

---

## Dependency updates

Dependabot follows the SMILES website update schedule: backend, frontend, and runtime Bun packages are checked daily at 06:00 Australia/Adelaide, and GitHub Actions at 06:20. `runtime/package.json` and its lockfile pin the Bun executable and PM2, using the official npm packages. Runtime updates stay separate from application updates. React, React DOM, and their corresponding type packages share a group so runtime versions can advance together. Other routine application patches wait two days after release and are grouped; runtime patches are individual PRs. Minors and majors wait four days and otherwise remain separate. GitHub Actions updates wait four days. Security updates have no cooldown and are not grouped by this configuration.

Every PR and backend deployment runs the same **Test suite**. CI installs all three lockfiles, runs the automation and application tests, checks types, and builds the frontend. It executes both packaged Bun entry points directly and checks the runtime lockfile for installer and Linux platform metadata. The backend lockfile must resolve a single version of `@clerk/backend`. A runtime smoke test starts and resurrects a temporary Bun process under the proposed PM2 using an isolated process-manager directory. CI uses Node 22 for PM2 and a disposable PostgreSQL service with external billing disabled.

CI runs `bun audit` in `runtime/` on every run. It also removes each exact runtime override in a temporary copy and asks Bun to resolve the lockfile again without running install scripts. The check fails if the override downgrades any upstream version, changes no versions, or targets a package that is no longer used. To check locally after installing the runtime, run `runtime/node_modules/.bin/bun .github/scripts/check-runtime-overrides.ts` from the repository root. When an override becomes redundant, remove it from `runtime/package.json` and regenerate `runtime/bun.lock` with the pinned Bun version.

Dependency automation evaluates same-repository Dependabot PRs targeting `main` using trusted base-branch code. A repository Actions policy allows `pull_request_target` for the Dependabot policy and Kody status workflows. Initial PR events classify the exact dependency commit. CI completion, reviews, and scheduled scans resume verification. If classification is missing, a scan can recover the update level from a single GitHub-verified Dependabot commit. Recovery leaves security classification unverified and defers to the regular classifier when both are available. If neither can classify the current revision, the gate reports it on the PR. Privileged jobs never install dependencies or execute PR scripts.

The gate scans eligible PRs oldest first and merges at most one ready update per run. It continues past stale branches, pending CI or reviews, and updates needing manual intervention. If Kody has no review in progress and has not approved the current revision, the gate requests a full review with `@kody review --force` once per exact head commit.

Dependency automation merges patches, minors, and verified security fixes only after both **Version policy** and **Test suite** pass and **kody-ai[bot]** approves the exact current commit. Normal major upgrades also need Jesse-Dur's approval of that commit; GitHub Actions changes remain manual. Before merging, the gate confirms the tested branch includes live `main`, then rechecks the head, checks, reviews and main revision. Stale branches wait for Dependabot to refresh them. The guarded merge request and strict branch protection prevent concurrent changes from bypassing verification. Updates needing attention are assigned to Jesse-Dur. Human-authored PRs receive a Kody approval indicator but are not automatically merged.

The repository variable `DEPENDENCY_AUTO_MERGE_PAUSED=true` suspends automatic merging while leaving update PRs, classification, CI, reviews, and manual merges available. Manually dispatching **Dependabot policy** with its PR number and `verify_only=true` verifies an update without merging, including while paused. `PRODUCTION_DEPLOYMENT_PAUSED=true` suspends the deployment job. These switches are independent and take effect on new workflow runs.

The hosted Kody app must have access to the repository. `kodus-config.yml` enables automatic reviews, approvals, and requests for changes, including dependency manifests and lockfiles. Dependabot alerts and security updates must be enabled in the repository security settings. The optional Actions secret `DEPENDABOT_ALERTS_TOKEN` grants only Dependabot-alert and pull-request read access; without it, unverified major security fixes follow the normal manual-major policy.

Pushes to `main` start **Deploy Backend**, which calls the CI workflow for the exact commit before connecting to the VPS. A failed or cancelled CI run blocks deployment and release. Manually dispatching **Deploy Backend** on `main` runs the same checks. Dispatching **CI** alone only runs checks.

Dependency-policy merges explicitly dispatch **Deploy Backend** because merges made with `GITHUB_TOKEN` do not trigger push workflows. The policy retries dispatch up to three times. If none is confirmed, the workflow fails and attempts to assign the merged PR and post deployment recovery instructions. Deployments run one at a time and verify the commit against the current tip of `main`.

---

## Production VPS

### Deployment

The Oracle Linux 9 VPS `mind-backend` uses `PRODUCTION_ISOLATED_DEPLOYMENT=true`. GitHub Actions connects as `mind-deploy` using the `VPS_HOST`, `VPS_ISOLATED_SSH_KEY`, and `VPS_SSH_HOST_FINGERPRINT` secrets. The deployment key blocks forwarding and interactive terminal access. The account can publish releases and its only sudo permission is to restart `mind-backend.service`. The `opc` account is reserved for administration. The old CI key has been removed from `opc`, and `pm2-opc.service` is disabled. [Deployment workflow](.github/workflows/deploy-backend.yml) · [Sudo policy](.github/deploy/mind-deploy.sudoers)

The root-owned `mind-backend.service` starts at boot and runs PM2 and Bun as `mind-app`, a service account with no interactive login or sudo. The service reads `/etc/mind/backend.env`, which is owned by `root:mind-app` with mode `0640`. Bun listens on `127.0.0.1:3000`. Nginx terminates HTTPS for `api.mind.durik.com.au` and proxies requests to that loopback address. [Systemd unit](.github/deploy/mind-backend.service)

The deployer stages the exact commit with its locked application and runtime dependencies under `/srv/mind/releases`. It checks that the commit still matches `main` and switches `/srv/mind/current` before restarting the service. The unauthenticated local `GET /api/sync/pull` must return `401`. If the release fails to start or pass that check, the deployer restores the previously active application and runtime together and reports the failure to GitHub. After a successful switch to a different release, `/srv/mind/previous` points to the prior release. Database schema changes are outside this rollback. [Deployment script](.github/scripts/deploy-isolated-runtime.mjs)

### Host security and recovery

- The private Ansible inventory lists this instance as `mind_backend`. Run `ansible-playbook -i inventory.yml security.yml --limit mind_backend` from that repository to apply its SSH, Fail2ban, and update settings to this host alone. SSH uses public-key authentication, with direct root login, password and keyboard-interactive authentication, GSSAPI, and X11 forwarding disabled. The Fail2ban SSH jail uses the systemd journal and firewalld. It bans an address for one hour after five failures in ten minutes. [Ansible baseline](https://github.com/Jesse-Dur/ansible-playbooks/blob/main/security.yml)
- The host firewall allows inbound SSH and HTTPS. The `rpcbind` service and socket are disabled. `dnf-automatic.timer` installs OS security updates and reboots when needed. The OS package manager also maintains Node.
- SELinux runs in enforcing mode at boot, and `auditd` starts at boot with rotating local logs under `/var/log/audit`. The production deployment and Certbot renewal dry run have both passed under enforcement. [Deployment verification](https://github.com/Jesse-Dur/mind-hosted/actions/runs/48911261039)

For boot recovery, open **Compute → Instances → mind-backend → OS Management → Console connection** in Oracle Cloud. A serial connection gets you to the OS login prompt. Privileged recovery requires an OS account with a password and sudo. The temporary account used during SELinux maintenance was removed. The VPS retains the SELinux configuration and boot-entry backups under `/root/mind-selinux-rollout.*` and `/root/mind-selinux-enforcing.*`.

For a quick check, run `getenforce` and `systemctl --failed` on the VPS, then request `https://api.mind.durik.com.au/api/sync/pull` without credentials. Expect `Enforcing`, no failed units, and HTTP `401`.

---

## Production certificate renewal

The VPS uses Certbot's Route 53 DNS challenge to renew `api.mind.durik.com.au`; port 80 is not required. The enabled `certbot-renew.timer` runs the renewal service on a randomized schedule. After a successful renewal, `/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh` validates the Nginx configuration and gracefully reloads Nginx to serve the new certificate. The backend process does not need to restart.

---

## Self-hosting

### Prerequisites

The backend listens on `127.0.0.1:3000` by default. Set `MIND_BACKEND_HOST` or `MIND_BACKEND_PORT` to use a different bind address or port.

- **[Bun](https://bun.sh)** — use the version pinned in `runtime/package.json`
- Node 22.12+ and npm for local development, PM2, and runtime tests
- A [Neon](https://neon.tech) Postgres database
- An [OpenRouter](https://openrouter.ai/settings/keys) API key from a workspace configured for strict ZDR
- A [Clerk](https://clerk.com) application

### Setup

```bash
# Install dependencies
bun install
bun install --cwd runtime --frozen-lockfile
cd frontend && bun install && cd ..
```

### Configuration

| Environment variable | Description |
|---|---|
| `DATABASE_URL` | Neon Postgres connection string |
| `OPENROUTER_API_KEY` | Server-only OpenRouter API key |
| `OPENROUTER_AI_MODEL` | Optional; defaults to `z-ai/glm-5.3-flash` |
| `OPENROUTER_TRANSCRIPTION_MODEL` | Optional; defaults to `elevenlabs/scribe-v2` |
| `CLERK_SECRET_KEY` | Clerk secret key |
| `CLERK_PUBLISHABLE_KEY` | Clerk publishable key (backend) |
| `VITE_CLERK_PUBLISHABLE_KEY` | Clerk publishable key (frontend) |

In OpenRouter, enforce ZDR for all model groups, select **ZDR only** for both Google and other models (exclude Safety Retention), and keep prompt/completion logging and training opt-ins disabled. Apply these settings to the workspace/key used by the backend before sending user data. Requests fail when no eligible provider is available; retries do not relax privacy settings. Never put the API key in frontend variables.

The browser preserves its recorded audio format, including WebM and MP4/M4A. Uploads are limited to 25 MB, with request sizes capped before parsing. Scribe v2 detects the language automatically and serves the existing `/api/whisper/transcribe` URL. OpenRouter attempts time out after five minutes for transcription and one minute for thought processing; uncertain network failures are not replayed automatically.

Desktop and mobile share the recording lifecycle. Stopping by button, typing, shortcut, or silence releases the microphone before transcription. Escape cancels without transcribing; closing Spotlight or leaving the page also releases the microphone. If permission arrives after cancellation, that stream is released immediately.

Run `bun run test:ai-integration` for mocked provider, tool-mutation, recording-format, and microphone lifecycle regression checks. The existing `bun run bench:ai-prompts` command makes live model calls and writes benchmark fixtures; use an isolated test database.

### Running

```bash
bun run dev
```

This starts both servers concurrently:
- **Backend** — `http://localhost:3000` (Hono + Postgres)
- **Frontend** — `http://localhost:5173` (Vite + React)

Open `http://localhost:5173` in your browser.

The development service worker prefers network responses while online so reloads use current Vite modules, with cached files as an offline fallback. Production uses separate build-specific caches.

Production updates finish caching files and release the cache lock before requesting activation. Update failures distinguish timeouts, downloads, device storage, and activation errors; reconnect advice appears only after a failed download when the browser reports being offline. The update prompt offers **Try again** after a failure.

---

## Credits
- The icon of the project & svg is from [freesvg.org](https://freesvg.org/colorful-brain)
- Built with [Amazon Q Developer](https://aws.amazon.com/q/developer/) then Codex. (and my brain too!)

Peace.

### Billing Config
Autumn is the source of truth for tiers, daily limits, paid plans, PAYG, and user-specific overrides.

#### Environment
- `AUTUMN_SECRET_KEY`: Autumn secret key.
- `AUTUMN_FREE_PLAN_ID`: optional free plan to auto-enable when a customer is first created.
- `AUTUMN_API_BASE`: optional, defaults to `https://api.useautumn.com`.
- `AUTUMN_FAIL_OPEN`: defaults to fail-open. Set to `false` to fail closed when Autumn is unavailable.
- `AUTUMN_DISABLED`: set to `true` in automated tests so test users are not created in Autumn.

#### Usage model
- AI processing is consumed atomically with Autumn `balances.check` and `send_event`.
- Transcription is consumed as `transcription_seconds`; current server-side duration is estimated from uploaded audio size.
- Storage is tracked locally with an explicit byte estimate, not measured row or file size, and lazily synced to Autumn as rounded-up megabytes (`1 unit = 1 MB`).
- PostgreSQL is authoritative for active canvas, tile, and thought counts; Autumn is authoritative for plans and limits.
- Resource counts are reconciled to Autumn as absolute values after count-changing mutations and whenever billing usage is loaded. Ordinary edits do not trigger reconciliation.
- At a resource limit, only new creation of that resource is blocked. Above any resource limit, all non-delete operations are frozen until cleanup brings the account back to the limit.
- Billing access checks may fail open on network or Autumn 5xx failures when configured, but provider 4xx responses and plan mutations never report false success.
- Soft-deleted tiles and thoughts do not count.
- Hourly limits are intentionally not implemented here; model daily/monthly/PAYG limits in Autumn.
- Autumn `past_due` subscriptions are treated as active access here while payment retry is in progress. If you want access blocked during `past_due`, enable that policy in Autumn first.

#### Usage endpoint
`GET /api/billing/usage` returns local active counts, local estimated storage usage, and Autumn allowance metadata. Loading it reconciles active resource counts and the current estimated storage MB to Autumn.

#### Testing
Automated tests must not call the real Autumn API. The backend test script sets `AUTUMN_DISABLED=true`, so billing checks fail open and storage usage remains local. Test Autumn itself only in an explicit integration test suite against a sandbox account with cleanup.
