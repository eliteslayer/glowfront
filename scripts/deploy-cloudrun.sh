#!/usr/bin/env bash
# Deploy the Glowfront game server to Google Cloud Run.
#
# Stages a minimal bundle (server + shared engine + production deps) in a temp
# dir and uploads it with no server-side build, so it works on the Google Cloud
# Starter Tier (no billing account) as well as on a regular project.
#
# Usage: scripts/deploy-cloudrun.sh [SERVICE_NAME] [REGION]
# Requires: gcloud (logged in, default project set), Node 22 + npm.
set -euo pipefail

SERVICE="${1:-glowfront-server}"
REGION="${2:-us-east1}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

mkdir -p "$STAGE/server" "$STAGE/shared"
cp -r "$ROOT/shared/src" "$STAGE/shared/src"
cp "$ROOT/shared/package.json" "$STAGE/shared/"
cp -r "$ROOT/server/src" "$STAGE/server/src"
cp "$ROOT/server/package.json" "$ROOT/server/package-lock.json" "$STAGE/server/"
rm -f "$STAGE"/shared/src/*.test.ts

# Run via npm so node_modules/.bin (tsx) is on PATH.
echo 'web: npm --prefix server start' > "$STAGE/Procfile"
cat > "$STAGE/.gcloudignore" <<'EOF'
.git/
.env*
coverage/
*.map
*.d.ts
*.tsbuildinfo
EOF

(cd "$STAGE/server" && npm ci --omit=dev --no-audit --no-fund)

cd "$STAGE"
# --max=1: rooms live in memory, so every player must reach the same instance.
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy "$SERVICE" \
  --project="$(gcloud config get project --quiet)" \
  --source . --no-build --base-image=nodejs22 --run-upload \
  --region="$REGION" --allow-unauthenticated \
  --labels=managed-by=antigravity \
  --max=1 --no-cpu-boost --quiet
