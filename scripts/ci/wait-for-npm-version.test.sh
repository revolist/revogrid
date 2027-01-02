#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cat > "$tmp/npm" <<'STUB'
#!/usr/bin/env bash
count=0
[[ ! -f "$COUNT_FILE" ]] || count=$(cat "$COUNT_FILE")
count=$((count + 1))
echo "$count" > "$COUNT_FILE"
if (( count >= READY_AFTER )); then echo "$EXPECTED_VERSION"; else exit 1; fi
STUB
cat > "$tmp/sleep" <<'STUB'
#!/usr/bin/env bash
exit 0
STUB
chmod +x "$tmp/npm" "$tmp/sleep"
export PATH="$tmp:$PATH" COUNT_FILE="$tmp/count" EXPECTED_VERSION=4.32.5
export NPM_WAIT_ATTEMPTS=3 NPM_WAIT_INTERVAL=0
for READY_AFTER in 1 3; do
  export READY_AFTER
  rm -f "$COUNT_FILE"
  bash "$root/scripts/ci/wait-for-npm-version.sh" v4.32.5
  [[ $(cat "$COUNT_FILE") == "$READY_AFTER" ]]
done
export READY_AFTER=4
rm -f "$COUNT_FILE"
if bash "$root/scripts/ci/wait-for-npm-version.sh" v4.32.5; then
  echo 'Expected timeout failure' >&2
  exit 1
fi
[[ $(cat "$COUNT_FILE") == 3 ]]
echo 'Registry readiness tests passed'
