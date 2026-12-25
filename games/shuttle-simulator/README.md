# Shuttle Simulator

The grey-box drive is ready to try with `pnpm dev` from this directory. For a built preview, use `pnpm build` and then `pnpm preview`. Timing starts when you drive. Stop over the stripes at pick-up, follow the loop, then stop over the stripes at the airport. Restart repeats the same traffic and keeps the best time for this play session.

- **Keyboard.** Use the arrow keys or WASD. Hold Shift for Gas or Space to brake. P pauses or resumes, and R restarts.
- **Standard controller.** Use the D-pad or left stick. Hold the south face button or right trigger for Gas, or the east face button or left trigger to brake. Start pauses or resumes.
- **Touch.** Touch the lower-left zone and drag Open Game Maker’s floating joystick. Push up to cruise, pull down to slow and back up, and move left or right to steer proportionally. Use diagonals to steer while driving, and hold Gas to speed up or Brake to stop.

You drive from the left-hand driver's seat. Follow the bay signs and slow to a stop when the route hint says you're in the bay.

Up cruises at 75% of top speed (about 45 km/h) by default. Down takes priority over Up and Gas and slows the van before backing up. Left and Right steer. Gas accelerates harder and drives forward to top speed on its own. Release Gas while holding Up to ease back to cruise. Brake overrides Up, Down and Gas. It slows the van firmly in either direction and holds it at a stop. You can still steer while moving. Release the driving inputs to coast.

The Open Game Maker editor exposes the van and traffic sliders under global controls, including the cruise fraction. The hosted game and standalone preview both use Open Game Maker’s floating joystick and hold buttons for Gas and Brake.
