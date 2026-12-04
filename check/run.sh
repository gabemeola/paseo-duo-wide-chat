#!/usr/bin/env bash
# Checks the plugin against a Paseo release without a simulator.
#
#   check/run.sh            # latest Paseo release tag
#   check/run.sh v0.20.0    # a specific tag, branch or commit
#
# 1. Lists changes since the last validated release (check/baseline) in the Paseo code the
#    plugin depends on (check/watched-paths).
# 2. Runs check/duo-wide-chat.browser.test.tsx inside that Paseo checkout, in Chromium.
#
# Paseo is cloned to .cache/paseo. Set PASEO_DIR to use another checkout; its packages/app gets a
# temporary src/__duo-wide-chat__/ directory, removed afterwards.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PASEO_DIR="${PASEO_DIR:-$ROOT/.cache/paseo}"
BASELINE="$(cat "$ROOT/check/baseline")"
TEST_DIR="$PASEO_DIR/packages/app/src/__duo-wide-chat__"
# A browser folder of our own: `playwright install` deletes builds in the shared cache that no
# current Playwright install references, which would remove other projects' browsers.
export PLAYWRIGHT_BROWSERS_PATH="$ROOT/.cache/ms-playwright"

if [ ! -d "$PASEO_DIR/.git" ]; then
  echo "Cloning Paseo into $PASEO_DIR"
  git clone --quiet --filter=blob:none https://github.com/getpaseo/paseo.git "$PASEO_DIR"
fi
git -C "$PASEO_DIR" fetch --quiet --tags origin

REF="${1:-$(git -C "$PASEO_DIR" tag --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -1)}"
rm -rf "$TEST_DIR"
git -C "$PASEO_DIR" checkout --quiet --detach "$REF"
echo "Paseo $REF (validated baseline: $BASELINE)"

echo
echo "== Changes since $BASELINE in code the plugin depends on"
WATCHED=()
while IFS= read -r path; do WATCHED+=("$path"); done < <(grep -v -e '^#' -e '^$' "$ROOT/check/watched-paths")
CHANGES="$(git -C "$PASEO_DIR" diff --stat "$BASELINE" "$REF" -- "${WATCHED[@]}")"
if [ -z "$CHANGES" ]; then echo "None."; else echo "$CHANGES"; fi
for package in react react-native @react-navigation/native; do
  before="$(git -C "$PASEO_DIR" show "$BASELINE:packages/app/package.json" | node -e "const p=JSON.parse(require('fs').readFileSync(0));console.log(p.dependencies['$package']??'-')")"
  after="$(node -e "console.log(require('$PASEO_DIR/packages/app/package.json').dependencies['$package']??'-')")"
  if [ "$before" = "$after" ]; then echo "$package $after (unchanged)"; else echo "$package $before -> $after"; fi
done

echo
echo "== Installing Paseo dependencies"
LOCK_HASH="$(shasum "$PASEO_DIR/package-lock.json" | cut -d' ' -f1)"
STAMP="$PASEO_DIR/node_modules/.duo-wide-chat-installed"
if [ "$(cat "$STAMP" 2>/dev/null)" != "$LOCK_HASH" ]; then
  (cd "$PASEO_DIR" && npm ci --no-audit --no-fund --cache "$ROOT/.cache/npm" >/dev/null)
  (cd "$PASEO_DIR" && npm run --silent build:app-deps >/dev/null)
  echo "$LOCK_HASH" > "$STAMP"
else
  echo "Up to date."
fi
PLAYWRIGHT_ARGS=(install --only-shell chromium)
if [ -n "${CI:-}" ]; then PLAYWRIGHT_ARGS+=(--with-deps); fi
if [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 25 ]; then
  # Playwright 1.58 hangs unpacking the browser on Node 25+, so that one step runs on Node 22.
  (cd "$PASEO_DIR" && npx -y -p node@22 node node_modules/playwright/cli.js "${PLAYWRIGHT_ARGS[@]}" >/dev/null)
else
  (cd "$PASEO_DIR" && node node_modules/playwright/cli.js "${PLAYWRIGHT_ARGS[@]}" >/dev/null)
fi

echo
echo "== Running the plugin against Paseo's window layout"
mkdir -p "$TEST_DIR"
cp -R "$ROOT/client" "$TEST_DIR/client"
cp "$ROOT/check/duo-wide-chat.browser.test.tsx" "$TEST_DIR/"
trap 'rm -rf "$TEST_DIR"' EXIT
(cd "$PASEO_DIR/packages/app" && npx vitest run --project browser src/__duo-wide-chat__)
