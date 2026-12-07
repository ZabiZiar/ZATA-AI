#!/usr/bin/env bash
set -euo pipefail
umask 077
if [[ $# -ne 2 || "$2" != *.sql.enc ]]; then
  echo 'Usage: scripts/backup.sh D1_DATABASE output.sql.enc' >&2
  exit 2
fi
if [[ -e "$2" ]]; then
  echo 'Output already exists.' >&2
  exit 2
fi
command -v age >/dev/null || { echo 'Install age before exporting.' >&2; exit 2; }
temp_dir=$(mktemp -d)
trap 'rm -rf -- "$temp_dir"' EXIT
npx --no-install wrangler d1 export "$1" --remote --output "$temp_dir/export.sql"
age -p -o "$temp_dir/export.sql.enc" "$temp_dir/export.sql"
mv -n -- "$temp_dir/export.sql.enc" "$2"
