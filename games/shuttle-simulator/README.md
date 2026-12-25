# Shuttle Simulator

Run `pnpm dev` from this directory. For a built preview, use `pnpm build` and then `pnpm preview`.

Choose one ride at a time from the morning request list. Stop over the stripes at pick-up, follow the route hints, then stop at the airport or hotel bay. The five-minute day clock runs while you are on a ride, including when stopped on the road. It freezes in the ride list and Pause menu. Airport drop-offs count people and hotel rides pay the amount shown in the list. When time is up or you complete the list, review the day’s results and choose **Start next day**. An unfinished trip at closing time earns nothing. Restart resets the current day and repeats its seeded request list and traffic.

In menus, use Tab or arrow keys and Enter, the controller’s D-pad or left stick and south button, or tap a button. Choose **Resume** or use Escape or the controller’s east button to close the pause menu.

- **Keyboard.** Use the arrow keys or WASD. Hold Shift for Gas or Space to brake. P pauses or resumes, and R restarts the day.
- **Standard controller.** Use the D-pad or left stick. Hold the south face button or right trigger for Gas, or the east face button or left trigger to brake. Start pauses or resumes.
- **Touch.** Touch the lower-left zone and drag Open Game Maker’s floating joystick. Push up to cruise, pull down to slow and back up, and move left or right to steer proportionally. Use diagonals to steer while driving, and hold Gas to speed up or Brake to stop.

You drive from the left-hand driver's seat. Follow the bay signs and slow to a stop when the route hint says you're in the bay.

Up cruises at 75% of top speed (about 45 km/h) by default. Down takes priority over Up and Gas and slows the van before backing up. Left and Right steer. Gas accelerates harder and drives forward to top speed on its own. Release Gas while holding Up to ease back to cruise. Brake overrides Up, Down and Gas. It slows the van firmly in either direction and holds it at a stop. You can still steer while moving. Release the driving inputs to coast.

The Open Game Maker editor exposes global sliders for van handling, traffic and Trips. Day length, request count and hotel pay per passenger take effect when a day is created. The hosted game and standalone preview both use Open Game Maker’s floating joystick and hold buttons for Gas and Brake.
