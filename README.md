# Shuttle Simulator

Shuttle Simulator is a 3D airport shuttle game about meeting a weekly passenger
quota while managing customers, fatigue, fuel, and money. In the current build,
choose airport or hotel rides for a five-minute work day and drive the grey-box
loop from the shuttle’s left-hand driver’s seat. Airport drop-offs count people
and hotel drop-offs pay money. The day clock stops in menus.

Play with arrows or WASD, Shift for Gas and Space to brake. On a standard
controller, use the D-pad or left stick to drive, the south button or right
trigger for Gas, and the east button or left trigger to brake. Phones use Open
Game Maker’s floating joystick and hold buttons for Gas and Brake. See the [game README](games/shuttle-simulator/README.md) for all controls.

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
