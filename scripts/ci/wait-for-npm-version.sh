#!/usr/bin/env bash
set -euo pipefail

version=${1:?A release tag is required}
version=${version#v}
attempts=${NPM_WAIT_ATTEMPTS:-30}
interval=${NPM_WAIT_INTERVAL:-10}

for ((attempt = 1; attempt <= attempts; attempt++)); do
  # Avoid stale npm metadata and bound both network retries and request time.
  if available=$(npm view "@revolist/revogrid@$version" version \
      --registry=https://registry.npmjs.org/ --prefer-online \
      --fetch-retries=0 --fetch-timeout=10000 2>/dev/null) && [[ "$available" == "$version" ]]; then
    echo "@revolist/revogrid@$version is available on npm."
    exit 0
  fi
  echo "Waiting for @revolist/revogrid@$version on npm (attempt $attempt/$attempts)."
  if (( attempt < attempts )); then sleep "$interval"; fi
done

echo "Timed out waiting for @revolist/revogrid@$version on npm; wrapper updates were not started." >&2
exit 1
