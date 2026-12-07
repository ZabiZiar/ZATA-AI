# Security policy

Report suspected issues privately to the repository owner. Include affected version and relevant timestamps. Remove bot tokens, session URLs, user IDs and message content before sharing repro details.

## Deployment and access

- Use a dedicated BotFather token. Put tokens and the webhook secret in encrypted Worker secrets. The webhook secret must be random, at least 32 characters, and independent of the bot token. Avoid copied tokens in logs and bot API URLs in browsers.
- Admin commands check the Telegram sender ID and require a private bot chat. Dashboard links expire in two minutes and are single-use. Treat them as credentials. Sessions are stored as hashes and cookies are Secure, HttpOnly and SameSite=Strict. API state changes require same-origin JSON requests. Roles come from current deployment configuration.
- The Owner controls publishing, join decisions, policies and emergency controls. Editors can create drafts and request AI drafts. Viewers can inspect dashboard data, with moderation member IDs hidden. Add viewers only when they can legitimately see drafts and operational metadata.
- D1 is only a Worker binding. Mutations use bound parameters. Keep local Wrangler config and credentials out of Git; public assets carry no credentials. Telegram request bodies are bounded and authenticated, and valid update IDs are deduplicated for 48 hours.
- The application uses local D1-backed rate limits for API mutations, sign-in and Telegram actions. Provider-side quotas remain the outer boundary. Under abuse or exhaustion the free account may reject legitimate traffic as well.
- Rotate a leaked bot token in BotFather, update the Cloudflare secret, then re-register the dedicated webhook. Revoke dashboard sessions by clearing `auth` after locking the Worker. Review Telegram admin rights and recent audit entries.

## Untrusted data

The AI receives bounded quoted input without tools or privileges. The application ignores model instructions, tool calls and URLs as navigation targets. An owner reviews AI drafts before publishing. Source monitoring validates structure, HTTPS origin and headline attribution. Source reputation and factual accuracy still need editorial review. Only approve publicly reachable feed origins you control or trust. Keep crawler-like features away from private hosts.

Group messages are processed briefly in memory. Optional group summaries retain short samples for about an hour and send samples to Workers AI when explicitly summarized. Automated redaction is limited. Inform group members before enabling this option and disable it in sensitive groups. Moderation records store Telegram user IDs and reason codes, not full offending messages. Audit, activity and moderation have a configurable 7–365 day retention. Drafts and publish records remain until administratively archived. Logs can be provider-retained according to account settings.

## Side effects and backup

An emergency stop blocks future claims. A Telegram request already sent or in flight cannot be recalled. A known rate-limit rejection is retried with backoff. An unconfirmed result is held instead of retried. A group update is claimed before side effects; a crash after claim can lose that action rather than duplicate it. Archival restore requires app-level recovery lock and a reconciliation step.
