#!/usr/bin/env bash
set -euo pipefail

ref=e2bd2b05b93233263ca6645682c16e727c1306d1
source_repo=${1:-https://github.com/aiur-team/open-game-maker.git}
repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT

git clone --no-checkout -- "$source_repo" "$scratch/ogm"
git -C "$scratch/ogm" checkout --detach "$ref"

cd "$scratch/ogm"
# Skip upstream install scripts, including the hook installer.
pnpm install --frozen-lockfile --ignore-scripts
pnpm --filter @ogm/contracts --filter @ogm/iframe-bridge --filter @gm/sdk --filter @gm/host run build

mkdir "$scratch/packs"
for package in contracts iframe-bridge sdk host; do
  pnpm --dir "packages/$package" pack --pack-destination "$scratch/packs"
done

mkdir -p "$repo_root/vendor"
cp -- "$scratch/packs/"*.tgz "$repo_root/vendor/"
