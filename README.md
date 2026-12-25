# Shuttle Simulator

Shuttle Simulator is a 3D airport shuttle game about meeting a weekly passenger
quota while managing customers, fatigue, fuel, and money. The current build
includes a first-person pick-up and airport drive from the shuttle's left-hand
driver's seat in Open Game Maker. The shuttle cruises at about 45 km/h by default.

Play with arrows or WASD and Shift for Gas, or use a controller's D-pad or left
stick with the south button or right trigger for Gas. Phones use Open Game Maker’s floating joystick
and Gas button. See the [game README](games/shuttle-simulator/README.md) for all controls.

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
