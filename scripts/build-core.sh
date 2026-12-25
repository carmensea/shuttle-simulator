#!/usr/bin/env bash
set -euo pipefail

ref=bcaa633931e26458bf8731506340e62986334574
source_repo=${1:-https://github.com/aiur-team/open-game-maker.git}
repo_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT

git clone --no-checkout -- "$source_repo" "$scratch/ogm"
git -C "$scratch/ogm" checkout --detach "$ref"

cd "$scratch/ogm"
# Skip upstream install scripts, including the hook installer.
pnpm install --frozen-lockfile --ignore-scripts
pnpm --filter @ogm/contracts --filter @ogm/iframe-bridge --filter @gm/sdk run build

mkdir "$scratch/packs"
for package in contracts iframe-bridge sdk; do
  pnpm --dir "packages/$package" pack --pack-destination "$scratch/packs"
done

mkdir -p "$repo_root/vendor"
cp -- "$scratch/packs/"*.tgz "$repo_root/vendor/"
