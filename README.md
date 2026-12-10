# ZATA AI

Ziar Autonomous Telegram AI is a single-Worker control plane for Telegram channels and groups. The React dashboard supports Pashto, Dari, English, RTL/LTR, and two themes. Cloudflare Cron and a secure webhook run without a phone or laptop after deployment.

[Pashto setup](docs/SETUP-PS.md) · [Security policy](SECURITY.md) · [Backup and recovery](docs/RECOVERY.md) · [Free-tier limits](docs/FREE-TIER.md) · [Pashto project report](docs/REPORT-PS.md)

## Development

Node.js 24 and npm are required. With a fresh checkout:

```bash
npm ci
npm run check
npm test
npm run build
cp wrangler.example.jsonc wrangler.jsonc
npx wrangler d1 migrations apply zata-ai --local
npx wrangler dev --test-scheduled
```

For mobile-sized Chromium and RTL tests, run `npx playwright-core install chromium` then `npm run test:ui`. Alternatively set `CHROMIUM_PATH` to an installed Chromium executable. Browser tests use a local fixture server. Backend tests mock Telegram and the Workers AI binding and exercise the real SQL schema through SQLite. No CI workflow or artifacts run automatically.

## Private forwarding

Grant the bot posting permission in your destination channel, then send
`/forwardsetup` in its private chat and select the channel once. Owner forwards
from chats that permit forwarding are translated and queued for publication in
that channel. Source registration is unnecessary. Manual mode keeps per-post
approval. `/forwardoff` converts pending automatic forwards to drafts, and the
global emergency stop pauses dispatch.

## Runtime

- `src/index.ts` routes webhooks, authenticated JSON and the five-minute Cron Trigger.
- `src/auth.ts` exchanges private Telegram sign-in links for revocable sessions. API roles are Owner, Editor and Viewer.
- `src/content.ts` handles approved source discovery, attribution, AI drafting, translation, deduplication and the publication state machine.
- `src/group.ts` handles rules, FAQs, welcomes, link/spam/flood signals, join requests, optional temporary restrictions, and optional group discussion summaries.
- `src/metrics.ts` records member samples and activity, generates reports and applies retention.
- `web/` is the React/Tailwind dashboard. `migrations/` is the D1 schema.

| Mode | Automation |
| --- | --- |
| Manual | Owner-approved scheduled posts still run. Feed discovery and routine group actions are disabled. |
| Semi-Autonomous (default) | Feed entries enter drafts. Routine configured group actions run. Owner approves publication and reviews join requests. |
| Autonomous | Individually enabled sources can schedule deterministic attributed headlines. Individually enabled groups can auto-approve join requests. AI output remains subject to approval. |
| Emergency Safe | Publishing, group mutations and AI are held. Private administrative commands and read-only health/analytics remain available. |

Explicit owner-configured timed flood restrictions are available in Semi-Autonomous and Autonomous modes. No automatic delete or permanent ban is implemented. There is no bulk messaging feature. Review a sourced draft for accuracy and publication rights before approval. Only public, same-host outbound feed URLs are eligible, and cross-domain redirects are rejected. JSON sources use the JSON Feed `items[].title` and `items[].url` format. There is no arbitrary webpage scraping or cross-source fact checking.

One due post is dispatched per five-minute tick, subject to the channel interval. Any potentially successful operation with missing confirmation remains in review. The worker has independent research, publishing and observation tasks plus bounded retention. There is no guaranteed service uptime.

## Telegram channel translation

Promote ZATA AI to administrator in the source and destination while signed in as
the configured Telegram owner. Give it posting permission only in the
destination. If a channel is missing in the dashboard, use **Channels → Connect
a Telegram channel** with a public handle/link or the numeric private channel ID.
This checks both admin roles without sending or publishing anything. Once those
channels appear in the dashboard, open the destination
and add an authorized **Telegram → Pashto** source. Enable per-channel
auto-publishing and select Autonomous mode to publish translated posts without
a separate approval. Semi-Autonomous mode creates drafts. Each source must
permit translation and republication.

The relay consumes new channel posts after registration. For a single photo or
video it reuses the original Telegram file and translates the caption. The
private Forward workflow also shows this media in the approval preview. Albums
and protected posts are skipped. A translated caption exceeding Telegram's limit
is saved as an editable draft. Posts awaiting a usable translation stay queued
or held. Destination posting intervals, emergency holds and translation budgets
still apply. Existing webhooks need the channel_post update type.

Use the temporary, already authorized deployment terminal to enable this
feature on Workers Free. The deploy helper migrates D1, enables quota-limited
Workers AI and registers the updated Webhook. It does not create channel routes.

```bash
node scripts/webhook.mjs --enable-relay WORKER_URL DATABASE_ID BOT_USERNAME
```
