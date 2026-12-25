# Shuttle Simulator

The grey-box drive is ready to try with `pnpm dev` from this directory. For a built preview, use `pnpm build` and then `pnpm preview`. Timing starts when you drive. Stop over the stripes at pick-up, follow the loop, then stop over the stripes at the airport. Restart repeats the same traffic and keeps the best time for this play session.

- **Keyboard.** Use the arrow keys or WASD. Hold Shift for Gas. P pauses or resumes, and R restarts.
- **Standard controller.** Use the D-pad or left stick. Hold the south face button or right trigger for Gas. Start pauses or resumes.
- **Touch.** Hold a spot on the joystick or drag it. Push up to cruise, pull down to slow and back up, and move left or right to steer proportionally. Use diagonals to steer while driving, and hold Gas to speed up.

Up cruises at 60% of top speed by default. Down takes priority and slows the van before backing up. Left and Right steer. Gas accelerates harder and drives forward to top speed on its own. Release Gas while holding Up to ease back to cruise. Release the driving inputs to coast.

The Open Game Maker editor exposes the van and traffic sliders under global controls, including the cruise fraction. The hosted touch overlay uses Open Game Maker’s stick layout with a hold-to-drive Gas button. The standalone preview provides its own joystick and Gas.
