#!/usr/bin/env bash
# Test, build and publish Stride to Firebase Hosting.
# Run from any directory after npm ci and firebase login.
#
#   ./deploy.sh            publish to the live site
#   ./deploy.sh --check    test and build only, publish nothing
set -euo pipefail
cd "$(dirname "$0")"

project=human-stride
check=false
case "${1:-}" in
  '') ;;
  --check) check=true ;;
  *) echo "Usage: ./deploy.sh [--check]" >&2; exit 2 ;;
esac

[ -d node_modules ] || { echo "Run npm ci first." >&2; exit 1; }
if ! $check; then
  command -v firebase >/dev/null || { echo "Install the Firebase CLI: npm install -g firebase-tools" >&2; exit 1; }
fi

# The test files are independent, so run four at a time. Only failures
# print their output. Any failure stops the deploy.
echo "Testing..."
printf '%s\n' tests/*.mjs tests/*.ts | xargs -P 4 -I{} sh -c '
  if out=$(node_modules/.bin/tsx "$1" 2>&1); then echo "  ok   $1"
  else printf "  FAIL %s\n%s\n" "$1" "$out"; exit 1; fi' _ {}

echo "Building..."
npm run build

# The app cannot start without these, so never publish a build missing one.
for file in index.html heads.bin faces.jpg faces2.jpg kai.jpg arthur.jpg audience.jpg cafe.jpg; do
  [ -s "dist/$file" ] || { echo "Missing dist/$file" >&2; exit 1; }
done

if $check; then echo "Checks passed. Nothing was published."; exit; fi

firebase deploy --only hosting --project "$project" --non-interactive
echo "Live at https://$project.web.app"
