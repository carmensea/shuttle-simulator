# Shuttle Simulator

Shuttle Simulator is a 3D airport shuttle game about meeting a weekly passenger
quota while managing customers, fatigue, fuel, and money. In the current build,
drive five 9 AM to 5 PM shifts through the city and out to the airport terminal from the shuttle’s
left-hand driver’s seat. The in-game clock advances in quarter-hour steps.
At the proposed default pace, a shift is 8 minutes 40 seconds of play. Deliver 200 passengers to the airport in a week to
earn one $500 payment. Hotel drop-offs pay $15 per passenger. A $450 living
bill comes out of your cash at the end of each week, after quota pay. Any
unpaid amount carries over and must be paid with the next bill. Missing the
quota or falling short on a bill while carrying debt ends the run. The day
clock stops in menus.

Stop at the white line on red. The signal’s top lamp and HUD text both
identify red lights. The proposed defaults are $20 per red-light ticket and
$20 per counted crash for repairs. Unpaid charges join the weekly bill.
The HUD and rear-view mirror show how many people are on board. Follow the painted
chevrons or the heading-up GPS to the next stop. The GPS shows the destination,
next turn and distance on desktop and phone. Drive past industrial warehouses
and freight yards to the terminal and back. The airport route goes under an
overpass, through a coned work zone and along a four-lane highway. Follow the
green Airport signs, yield at the roundabout and take the second exit.

At each pick-up, stop in the bay. To load bags, select **Get out** and walk along the kerb
and carry each bag to the rear luggage door. Pick up bags in any order. The diamond
marks the closest waiting bag, and the HUD gives directions if you’re out of reach.
Select **Get in**, then
**Pick up passengers**. Wait for the group to board before driving away.
Use E, the controller’s west button, or the labelled touch button at each step.
On a phone you can tap the button while holding the joystick.
**Easy luggage reach** in Help
extends the interaction range. The shift clock keeps running while you load,
and groups sometimes tip $1–$5. Day and week summaries show tips.

To leave the bags, select **Leave bags** from the driver’s seat and wait for
everyone to board. While on foot with bags still unloaded, select **Get in**
from anywhere in the kerb area. Any bag in your hands goes back to the kerb.
Use F, the controller’s north button, or the second pickup button for either
shortcut. Leaving bags gives up the tip for that stop. The same passengers
board and the fare stays the same.

Play with arrows or WASD, Shift for Gas and Space to brake. On a standard
controller, use the D-pad or left stick to drive, the south button or right
trigger for Gas, and the east button or left trigger to brake. Phones use Open
Game Maker’s floating joystick and hold buttons for Gas and Brake. Open Help to see the controls and pause the shift. See the [game README](games/shuttle-simulator/README.md) for all controls.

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

The game draws the industrial district from its own geometry. To add the optional CC0 art, unpack the
supplied packs into `assets-library/` and run `node scripts/sync-assets.mjs`
from the repository root before starting Vite or building. The script copies
the models, dependencies and licences into the ignored
`games/shuttle-simulator/public/assets/` directory. Restart Vite after the
first sync so it picks up the art. A clone without those files plays with the
stand-ins. See the [game README](games/shuttle-simulator/README.md) for pack
credits and scene measurements.
