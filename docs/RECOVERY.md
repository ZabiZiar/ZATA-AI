# Backup and recovery

## Routine backups

Cloudflare D1 Time Travel automatically retains seven days on Workers Free. It covers Cloudflare-hosted database state. Download portable encrypted exports for older recovery points. The dashboard records the date only after the Owner confirms that the separate encrypted export exists.

The export helper requires Bash, Wrangler and the free `age` utility. It writes a private temporary SQL dump and uses authenticated, passphrase-encrypted age format. Keep the encrypted files and passphrases separately. Do not commit dumps, encrypted backups or passwords.

```bash
mkdir -p backups
scripts/backup.sh zata-ai backups/zata-2026-12-08.sql.enc
```

## Restore drill

1. Set `RECOVERY_LOCK=true` in the Worker deployment config and redeploy. Confirm the lock before touching the live database. The lock stops Telegram updates, mutating dashboard calls and Cron, even if the database changes underneath the Worker.
2. For a portable restore, import into a new empty, isolated local D1 database first. A Wrangler export contains schema and rows. Never apply the dump to a populated database.

   ```bash
   umask 077
   RESTORE_DIR=$(mktemp -d)
   age -d -o "$RESTORE_DIR/export.sql" backups/zata-2026-12-08.sql.enc
   npx wrangler d1 execute zata-ai --local --persist-to "$RESTORE_DIR/d1" --file "$RESTORE_DIR/export.sql"
   npx wrangler d1 execute zata-ai --local --persist-to "$RESTORE_DIR/d1" --command "SELECT state,COUNT(*) FROM posts GROUP BY state"
   ```

   Remove the protected temporary directory once the drill ends.
3. For a real Time Travel restore, first record the current bookmark and export fallback. Then inspect the target bookmark using `npx wrangler d1 time-travel info zata-ai --timestamp="2026-12-08T00:00:00Z"` and explicitly approve `npx wrangler d1 time-travel restore zata-ai --bookmark=YOUR_VERIFIED_BOOKMARK`. Time Travel replaces data in place. Portable recovery into a fresh remote D1 also requires reviewing migration history and rebinding its database ID.
4. While locked, force `paused=1` in `control`, remove restored login links and sessions from `auth`, and review all due, sending and uncertain posts against Telegram. Older backup state can omit publications that already happened. Reconcile or cancel them before resuming. Review stale join requests and recent policy changes. Set `RECOVERY_LOCK=false`, redeploy, confirm system health, then resume as the Owner.
