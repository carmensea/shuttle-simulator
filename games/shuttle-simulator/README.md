# Shuttle Simulator

Run `pnpm dev` from this directory. For a built preview, use `pnpm build` and then `pnpm preview`.

Choose one ride at a time from the morning request list. Stop over the stripes at pick-up, load or leave the bags, and board the group. Follow the painted chevrons or the GPS to the airport or hotel bay. The GPS stays visible on desktop and phone during play. The map turns with the shuttle, shows the route in gold and marks the destination with a diamond. Below it, read the destination, next turn and distance. Screen readers announce a new turn or destination as it comes up. The shift clock starts at 9:00 AM and advances in 15-minute steps to 5:00 PM. Time passes during play, even when the shuttle is stopped. It freezes in menus, including Help. You can keep driving until 5:00 PM after completing the last request. At closing time, unfinished trips earn no drop-off credit. Any tips already earned still count.

A week has five days. The HUD and menus show weekly airport passengers and cash. Take at least 200 passengers to the airport to earn a single $500 payment at the end of day five. Hotel rides pay $15 per passenger at drop-off. Review the day’s trips, tips, crashes and repair costs and choose **Start next day**. After quota pay, the week ends with one $450 living bill. The summary shows the week’s tips, the bill, the amount still owed and your remaining cash. If cash is short, it all goes toward the bill and the unpaid amount carries forward. At the next week’s end, you must cover both the amount carried and the new bill. If you miss the quota or fall short while carrying debt, the run ends and you can choose **Start again**. Otherwise, choose **Start next week** to carry your cash or shortfall forward and reset the passenger count.

**Restart day** resets today’s trips, luggage, earnings, charges and clock, keeping the earlier days’ progress and repeating today’s seeded requests and traffic. **Restart run** asks for confirmation before resetting the week, passengers and cash. The SDK saves progress in Open Game Maker. The standalone preview stores its SDK save in this browser when local storage is available. Restored shifts keep their saved pace, progress and requests. An older save with the van off the current roads restarts that day and keeps earlier progress. New shifts use the current settings.

Open **Help** from the HUD or a menu for directions, controls and shift rules. On a controller, press Start while driving and select Help in the Pause menu. Use **Next** and **Previous** to page through the instructions.

In menus, use Tab or arrow keys and Enter, the controller’s D-pad or left stick and south button, or tap a button. Choose **Resume** or use Escape or the controller’s east button to close the pause menu.

- **Keyboard.** Use the arrow keys or WASD. Hold Shift for Gas or Space to brake. P pauses or resumes, and R restarts the day.
- **Standard controller.** Use the D-pad or left stick. Hold the south face button or right trigger for Gas, or the east face button or left trigger to brake. Start pauses or resumes.
- **Touch.** Touch the lower-left zone and drag Open Game Maker’s floating joystick. Push up to cruise, pull down to slow and back up, and move left or right to steer proportionally. Use diagonals to steer while driving, and hold Gas to speed up or Brake to stop.

You drive from the left-hand driver’s seat, with a slim dark window frame, dashboard and wheel. **On board N** shows the current passenger count, and the rear-view mirror shows the same riders in their seats. The count rises as passengers enter the van. It clears at drop-off. The airport has its own access road off the south side of the loop, a terminal with a striped drop-off bay, and a return lane that rejoins the loop. Hold Brake when the GPS says you’re in the bay. At the corners, stop before the white line on red. Read the top, middle or bottom lamp as red, amber or green, or check “Light ahead” on the HUD. Oncoming traffic stays in its lane and cars queue at red lights.

The proposed defaults are a $20 ticket for crossing on red and a $20 repair for each counted impact with traffic or scenery. Amber is free. A continuous scrape costs one repair. Both charges use cash on hand and show a brief message. Any unpaid portion is due with the living bill and follows its carry-over rule. The week summary also shows the total repair cost for all five days.

Up cruises at 75% of top speed (about 45 km/h) by default. Down takes priority over Up and Gas and slows the van before backing up. Left and Right steer. Gas accelerates harder and drives forward to top speed on its own. Release Gas while holding Up to ease back to cruise. Brake overrides Up, Down and Gas. It slows the van firmly in either direction and holds it at a stop. You can still steer while moving. Release the driving inputs to coast.

The Open Game Maker editor exposes global sliders for van handling, traffic, trips and money. The shift duration, request mix, group sizes and hotel pay take effect when a day is created. The proposed default shift duration is 520 seconds (8 minutes 40 seconds). The default list offers four 12-passenger airport groups and one hotel group of one to three passengers. The hosted game and standalone preview both use Open Game Maker’s floating joystick and hold buttons for Gas and Brake.

## Roads to the airport

- Follow the green overhead **Airport ↑** signs along the four-lane highway.
- Yield to vehicles already circling the roundabout. Drive counter-clockwise and take the second exit when heading to the airport.
- Pass under the overpass. The pillars and work barriers count as scenery impacts and carry a proposed $20 repair charge.
- At the **Road work** sign, slow down and stay between the cones and barriers. Cones topple without a repair charge.

The signal-obeying scripted driver delivered 240 airport passengers on each of seeds 1–5 with zero crashes or red-light tickets. On seed 1, putting the hotel first every day delivered 216. Adding 22 seconds to each loading stop in that strategy missed the quota.

| Scripted trip, seed 1 | Real seconds including pickup, luggage, boarding and lights |
| --- | ---: |
| Shift start to airport | 79–108 |
| Airport to airport | 84–125 |
| Shift start to hotel | 49–68 |
| Airport to hotel | 64–70 |
| Hotel to airport | 118–158 |

## Loading luggage

At each pick-up, stop in the bay. To load bags, press **Get out**. Walk forward and back with Up/Down, W/S, or the joystick. Turn with Left/Right, A/D, or by moving the joystick sideways. Use E, the west face button on a controller (X or □), or tap the button for the current action.

Pick up bags in any order. The diamond follows the nearest waiting bag. **Pick up bag** takes that bag when it’s within reach, and **Load bag** puts it in the rear luggage door. On a phone, tap the action button with a second finger while holding the joystick. If you’re too far away, the HUD shows which way to go and how far.

When all bags are loaded, follow the marker to the driver’s door and press **Get in**. Then press **Pick up passengers**. The van stays parked until everyone is aboard, and the clock keeps running. You can face any direction for luggage and door actions. The proposed reach is 2.5 metres, or 3.75 metres with **Easy luggage reach** in Help.

With bags still unloaded, use F, the north face button on a controller (Y or △), or tap the second pickup button. On foot, **Get in** works anywhere in the kerb area and returns any carried bag to the kerb. From the seat, **Leave bags** starts boarding. You can choose **Get out** again before boarding if you want to finish loading. Either touch button works while you hold the joystick.

Leaving any bags gives up the tip for that stop. The fare and passenger count stay the same.

The proposed defaults are two to four seeded bags per group and a 50% chance of a tip after loading the last bag. A group that tips pays $1–$5 in whole dollars, added to cash once. Day and week summaries include tips.

## Airport district and optional art

From the repository root, run `node scripts/sync-assets.mjs` with the supplied packs unpacked in `assets-library/`. Run it before building or starting Vite. It stages 29 files (1,446,425 bytes, including six licence files) into the ignored `games/shuttle-simulator/public/assets/` directory. Art loads after the game is ready and uses the original stand-ins wherever files are missing.

The sync uses Shuttle Kit’s minibus, derived from Kenney’s Car Kit. The game renders it in neutral greys and plays its animated rear door. The sync also uses Kenney’s Car Kit 3.1, Mini Characters 1.0, City Kit Roads 2.1 and Road Block Kit 2.0. The benches and streetlights are from Kay Lousberg’s KayKit City Builder Bits 1.0. All six packs are CC0. The warehouses, loading docks, hangars, containers, tanks, fences, parked trucks and aircraft use the game’s own geometry in both builds. The optional art and industrial scenery are the current preview assets. If you synced an earlier build, move the old staged `kenney-city-kit-suburban` folder out of `public/assets/` before building again. With reduced motion enabled, the waiting characters hold their pose and disappear as they board.

Layout tests check pavement seams and the driver’s view at the bays, four road types, airport junctions and eight signal approaches across five viewports with all 14 traffic slots enabled. The scene test estimates these peak counts from the camera frustum, including a boarding view. The game’s render-info hook reports actual renderer counts during browser checks.

| Phone viewport | Geometry only (draw calls / triangles) | With optional art (draw calls / triangles) |
| --- | ---: | ---: |
| 320 × 568 | 92 / 27,982 | 88 / 40,852 |
| 667 × 375 | 108 / 28,102 | 97 / 42,025 |

The full pickup browser test saves `test-results/onfoot-*.png` and `test-results/drive.png`.

The road preview test uses the state-restore hook to capture `road-highway.png`, `road-roundabout.png`, `road-overpass.png` and `road-construction.png` in `test-results/`.
