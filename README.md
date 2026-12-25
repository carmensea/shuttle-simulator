# Shuttle Simulator

Shuttle Simulator is a 3D airport shuttle game about meeting a weekly passenger
quota while managing customers, fatigue, fuel, and money. The current setup runs
the Open Game Maker 3D scaffold.

Use Node.js 24 or newer and pnpm 10.33.0. From the repository root, install and
start the local dev server, then open the URL Vite prints.

```sh
pnpm install --frozen-lockfile
pnpm --filter @game/shuttle-simulator dev
```

Run the setup checks from the repository root.

```sh
pnpm typecheck
pnpm test
pnpm build
```
