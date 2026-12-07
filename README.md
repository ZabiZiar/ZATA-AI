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
