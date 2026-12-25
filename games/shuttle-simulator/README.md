# Shuttle Simulator

Run `pnpm dev` from this directory. For a built preview, use `pnpm build` and then `pnpm preview`.

Choose one ride at a time from the morning request list. Stop over the stripes at pick-up, follow the route hints, then stop at the airport or hotel bay. The five-minute day clock runs while you are on a ride, including when stopped on the road. It freezes in the ride list and Pause menu. An unfinished trip at closing time earns nothing.

A week has five days. The HUD and menus show weekly airport passengers and cash. Take at least 200 passengers to the airport to earn a single $500 payment at the end of day five. Hotel rides pay $15 per passenger at drop-off. Review the day’s results and choose **Start next day**. After quota pay, the week ends with one $450 living bill. The summary shows the bill, the amount still owed and your remaining cash. If cash is short, it all goes toward the bill and the unpaid amount carries forward. At the next week’s end, you must cover both the amount carried and the new bill. If you miss the quota or fall short while carrying debt, the run ends and you can choose **Start again**. Otherwise, choose **Start next week** to carry your cash or shortfall forward and reset the passenger count.

**Restart day** resets today’s trips, earnings and clock, keeping the earlier days’ progress and repeating today’s seeded requests and traffic. **Restart run** asks for confirmation before resetting the week, passengers and cash. The SDK saves progress in Open Game Maker. The standalone preview stores its SDK save in this browser when local storage is available.

In menus, use Tab or arrow keys and Enter, the controller’s D-pad or left stick and south button, or tap a button. Choose **Resume** or use Escape or the controller’s east button to close the pause menu.

- **Keyboard.** Use the arrow keys or WASD. Hold Shift for Gas or Space to brake. P pauses or resumes, and R restarts the day.
- **Standard controller.** Use the D-pad or left stick. Hold the south face button or right trigger for Gas, or the east face button or left trigger to brake. Start pauses or resumes.
- **Touch.** Touch the lower-left zone and drag Open Game Maker’s floating joystick. Push up to cruise, pull down to slow and back up, and move left or right to steer proportionally. Use diagonals to steer while driving, and hold Gas to speed up or Brake to stop.

You drive from the left-hand driver's seat. Follow the bay signs and slow to a stop when the route hint says you're in the bay.

Up cruises at 75% of top speed (about 45 km/h) by default. Down takes priority over Up and Gas and slows the van before backing up. Left and Right steer. Gas accelerates harder and drives forward to top speed on its own. Release Gas while holding Up to ease back to cruise. Brake overrides Up, Down and Gas. It slows the van firmly in either direction and holds it at a stop. You can still steer while moving. Release the driving inputs to coast.

The Open Game Maker editor exposes global sliders for van handling, traffic and Trips. Day length, the request mix, group sizes and hotel pay take effect when a day is created. The default list has two 24-passenger airport groups and three hotel groups of one to three passengers. The hosted game and standalone preview both use Open Game Maker’s floating joystick and hold buttons for Gas and Brake.

## Optional art

From the repository root, run `node scripts/sync-assets.mjs` with the supplied packs unpacked in `assets-library/`. Run it before building or starting Vite. It copies 24 files (1,452,372 bytes, including six licence files) into the ignored `games/shuttle-simulator/public/assets/` directory. Art loads after the game is ready and uses the original stand-ins wherever files are missing.

The sync uses Shuttle Kit’s blue minibus, derived from Kenney’s Car Kit, and Kenney’s Car Kit 3.1, Mini Characters 1.0, City Kit Suburban 2.0 and City Kit Roads 2.1. The benches and streetlights are from Kay Lousberg’s KayKit City Builder Bits 1.0. All six packs are CC0. The bay labels and passenger counts remain text. The front-seat rider is visible at the edge of the widest view. Waiting characters hold their idle pose with reduced motion enabled.

With 14 traffic slots enabled, a Three.js frustum count across the three bay approaches and five target viewports peaked at 108 draw calls and 37,803 triangles. Traffic and building instances share their source meshes’ geometries and materials. The game’s existing render-info hook reports live renderer counts during browser checks.
