# Free-tier resource analysis

Public plan documentation checked 8 December 2026, Kabul time. An individual account's current plan, eligibility, remaining quota and other workload are verified inside that account before deployment.

| Resource | Documented free allocation | ZATA AI design |
| --- | --- | --- |
| Workers | 100,000 requests per day across the account. HTTP CPU 10 ms per invocation. Five Cron Triggers per account. | One Worker and one Cron Trigger. At most 288 scheduled invocations in a 24-hour UTC day. |
| Static Assets | Direct static asset requests are free and unlimited. | Dashboard assets served directly; webhook, API and health go through the Worker. |
| D1 | 5M rows read/day, 100k rows written/day, 5 GB total and 10 databases. Per-database limit is 500 MB. | Single D1 database with bounded feed discovery, short-lived replay records, counters and snapshots. Several writes per moderated event are possible. |
| Workers AI | 10,000 Neurons per UTC day shared by the account. Supported model availability varies. | Off by default. When enabled, the project admits at most 20 AI calls/day with bounded input/output. The app counts calls, not exact Neurons, and falls back on provider rejection. |
| Workers KV | 100,000 reads/day, 1,000 writes/day and 1 GB storage. | No KV binding. D1 handles the small durable state and transactional checks. |
| D1 Time Travel | Seven days on Workers Free. | Automatic short-term point-in-time recovery. Portable encrypted export is owner-triggered. |

**Zero-budget requirement.** Keep Workers Free and avoid paid billing, payment methods, Unified Billing and AI Gateway credits. If the account or model requires paid access, keep AI disabled or use a separate authorized Free account if available. The solution remains useful with approved rule-based sources, FAQ responses, scheduled posts and moderation. The Cloudflare account provides the hard quota gate. The Worker cannot certify paid/free account state from its normal bindings. It displays unavailable account metrics honestly. Review D1 and Workers AI account usage in the Cloudflare dashboard.

Provision a free workers.dev subdomain, one D1 database, one Worker and one Cron Trigger. Use a private GitHub repository only for source and version control. The project includes no scheduled GitHub Actions or generated CI artifacts.

- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Static Assets billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)
- [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
- [Workers AI pricing and neuron limits](https://developers.cloudflare.com/workers-ai/platform/pricing/)
- [Gemma model](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/)
- [Workers KV limits](https://developers.cloudflare.com/kv/platform/limits/)
- [Telegram Bot API](https://core.telegram.org/bots/api)
