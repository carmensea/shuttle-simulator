# Shuttle Simulator

Run `pnpm dev` from this directory. For a built preview, use `pnpm build` and then `pnpm preview`.

Choose one ride at a time from the morning request list. Stop over the stripes at pick-up, load the luggage, then follow the painted chevrons to the airport or hotel bay. The north-up map shows the shuttle as a triangle, the route as a dashed line and the destination as a diamond. Read the route in the HUD. The shift clock starts at 9:00 AM and advances in 15-minute steps to 5:00 PM. Time passes during play, even when the shuttle is stopped. It freezes in menus, including Help. You can keep driving until 5:00 PM after completing the last request. At closing time, unfinished trips earn no drop-off credit. Any tips already earned still count.

A week has five days. The HUD and menus show weekly airport passengers and cash. Take at least 200 passengers to the airport to earn a single $500 payment at the end of day five. Hotel rides pay $15 per passenger at drop-off. Review the day’s trips, tips, crashes and repair costs and choose **Start next day**. After quota pay, the week ends with one $450 living bill. The summary shows the week’s tips, the bill, the amount still owed and your remaining cash. If cash is short, it all goes toward the bill and the unpaid amount carries forward. At the next week’s end, you must cover both the amount carried and the new bill. If you miss the quota or fall short while carrying debt, the run ends and you can choose **Start again**. Otherwise, choose **Start next week** to carry your cash or shortfall forward and reset the passenger count.

**Restart day** resets today’s trips, luggage, earnings, charges and clock, keeping the earlier days’ progress and repeating today’s seeded requests and traffic. **Restart run** asks for confirmation before resetting the week, passengers and cash. The SDK saves progress in Open Game Maker. The standalone preview stores its SDK save in this browser when local storage is available. Restored shifts keep their saved pace, progress and requests. New shifts use the current settings.

Open **Help** from the HUD or a menu for directions, controls and shift rules. On a controller, press Start while driving and select Help in the Pause menu. Use **Next** and **Previous** to page through the instructions.

In menus, use Tab or arrow keys and Enter, the controller’s D-pad or left stick and south button, or tap a button. Choose **Resume** or use Escape or the controller’s east button to close the pause menu.

- **Keyboard.** Use the arrow keys or WASD. Hold Shift for Gas or Space to brake. P pauses or resumes, and R restarts the day.
- **Standard controller.** Use the D-pad or left stick. Hold the south face button or right trigger for Gas, or the east face button or left trigger to brake. Start pauses or resumes.
- **Touch.** Touch the lower-left zone and drag Open Game Maker’s floating joystick. Push up to cruise, pull down to slow and back up, and move left or right to steer proportionally. Use diagonals to steer while driving, and hold Gas to speed up or Brake to stop.

You drive from the left-hand driver’s seat, with a slim dark window frame, dashboard and wheel. **On board N** shows the current passenger count, and the rear-view mirror shows the same riders in their seats. The count rises once the luggage is loaded and you are back in the driver’s seat. It clears at drop-off. The airport has its own access road off the south side of the loop, a terminal with a striped drop-off bay, and a return lane that rejoins the loop. Slow to a stop when the route hint says you’re in the bay. At the corners, stop before the white line on red. Read the top, middle or bottom lamp as red, amber or green, or check “Light ahead” on the HUD. Oncoming traffic stays in its lane and cars queue at red lights.

The proposed defaults are a $20 ticket for crossing on red and a $20 repair for each counted impact with traffic or scenery. Amber is free. A continuous scrape costs one repair. Both charges use cash on hand and show a brief message. Any unpaid portion is due with the living bill and follows its carry-over rule. The week summary also shows the total repair cost for all five days.

Up cruises at 75% of top speed (about 45 km/h) by default. Down takes priority over Up and Gas and slows the van before backing up. Left and Right steer. Gas accelerates harder and drives forward to top speed on its own. Release Gas while holding Up to ease back to cruise. Brake overrides Up, Down and Gas. It slows the van firmly in either direction and holds it at a stop. You can still steer while moving. Release the driving inputs to coast.

The Open Game Maker editor exposes global sliders for van handling, traffic, trips and money. The shift duration, request mix, group sizes and hotel pay take effect when a day is created. The proposed default shift duration is 500 seconds (8 minutes 20 seconds). The default list offers four 12-passenger airport groups and one hotel group of one to three passengers. The hosted game and standalone preview both use Open Game Maker’s floating joystick and hold buttons for Gas and Brake.

## Loading luggage

At every pick-up, press **Action** to get out after stopping. Walk forward and back with Up/Down, W/S, or the joystick. Turn with Left/Right, A/D, or by moving the joystick sideways. Use E, the west face button on a controller (X or □), or tap **Action**.

Follow the diamond and the HUD prompt. Pick up each bag, carry it to the rear luggage door, and press **Action** to load it. When all bags are loaded, follow the marker to get back in. The van stays parked until you’re back in the seat. The clock continues while you’re on foot. **Easy luggage reach** in Help lets you act from farther away, and you can face any direction.

The proposed defaults are two to four seeded bags per group and a 50% chance of a tip after loading the last bag. A group that tips pays $1–$5 in whole dollars, added to cash once. Day and week summaries include tips.

## Optional art

From the repository root, run `node scripts/sync-assets.mjs` with the supplied packs unpacked in `assets-library/`. Run it before building or starting Vite. It copies 28 files (1,511,675 bytes, including seven licence files) into the ignored `games/shuttle-simulator/public/assets/` directory. Art loads after the game is ready and uses the original stand-ins wherever files are missing.

The sync uses Shuttle Kit’s minibus, derived from Kenney’s Car Kit. The game renders it in neutral greys and plays its animated rear door. The sync also uses and Kenney’s Car Kit 3.1, Mini Characters 1.0, City Kit Suburban 2.0, City Kit Roads 2.1 and Road Block Kit 2.0. The benches and streetlights are from Kay Lousberg’s KayKit City Builder Bits 1.0. All seven packs are CC0. The airport terminal, cockpit and mirror are drawn from game geometry. The bay labels and passenger counts are text. Waiting characters hold their idle pose with reduced motion enabled.

The two road models, palette and licence use 59,303 bytes. Layout tests check tile seams and the driver’s view at the bays, airport junctions and all eight signal approaches across five viewports with all 14 traffic slots enabled. The scene estimates peaked at 113 draw calls and 47,690 triangles. The game’s render-info hook reports actual renderer counts during browser checks.
