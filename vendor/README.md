# Open Game Maker packages

The archives contain `@gm/sdk`, `@gm/host`, `@ogm/contracts`, and `@ogm/iframe-bridge`
from [aiur-team/open-game-maker](https://github.com/aiur-team/open-game-maker)
at commit `e2bd2b05b93233263ca6645682c16e727c1306d1`. Open Game Maker is
licensed under [Apache-2.0](LICENSE). See the upstream [NOTICE](NOTICE) and the
third-party notices included in the SDK archive.

From the repository root, run `./scripts/build-core.sh` with Node.js 24 or newer
and pnpm 10.33.0. It clones the pinned source, installs from its frozen lockfile,
builds the four packages, and writes their archives here. The default source
and dependency downloads require network access. To use a local Open Game Maker
clone and a populated pnpm store, run
`npm_config_offline=true ./scripts/build-core.sh /path/to/open-game-maker`.
If the archive contents change, run `pnpm install --no-frozen-lockfile` to refresh
the game lockfile's archive integrity entries.
