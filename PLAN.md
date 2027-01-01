# Shuttle Simulator: plan v1

Status: approved by the owner, 2026-12-24. Sources: the owner's handwritten notes dated 11/11/26 (page 1 and "Level 1", page 3 of 4) and later owner requests quoted below.
**Owner's** = from the notes or confirmed by the owner. **Proposed** = our suggestion, open to change. All numbers are first guesses to tune by playing.

## The game in one line

You drive an airport shuttle. Get enough people to the airport each week to meet your quota, without running out of patience, sleep, gas or money.

## Rules from the notes (owner's)

- You work for a shuttle company with a weekly quota of people transported.
- Only airport drop-offs count. Hotel drop-offs do not count.
- A week lasts five work days. Drop off at least 200 passengers at the airport to earn one lump-sum payment of $500 at the end of the week. Money carries into the next week. Missing the quota ends the run (owner, 2026-12-25).
- Hotel drop-offs pay $15 per passenger at drop-off (owner, 2026-12-25).
- Someone you take to a hotel may need the airport the next day, and can then start higher on the anger stat.
- Skills:
  - Strength: lift bags. Too weak and you drop them.
  - Charisma: calm customers so things keep moving. If a client goes full red, there is a cooldown before you can leave.
  - Driving: how well you weave and dodge traffic to reach the airport faster.
- Exhaustion: you need a certain amount of sleep.
- Stats: gas, vehicle maintenance (oil change), money.
- Lunch: nutritious ($$$) or trash ($). Or stop at the grocery store and pack lunch: nutritious and cheaper, but your roommate may eat it.

## Level 1 obstacles (owner's) and how each could play (proposed)

| # | Obstacle | In the game |
|---|---|---|
| 1 | Angry clients take forever to get seated | Seating time grows with anger; talk to them to speed it up |
| 2 | You drop bags because you are not strong enough | Lifting is a short timing bar; heavy bags are harder at low Strength |
| 3 | Flirting clients, more likely when you are extra strong | A chatty delay; a quick, polite Charisma reply ends it. Highlighted pink in the notes: ask why |
| 4 | A client drops a bag and everything goes everywhere | Pick up the scattered items against the clock |
| 5 | A client has a health issue; wait for the EMT | The van is held until the EMT arrives; keep the others calm |
| 6 | Your companion gets sick (moved to Level 2 by the owner, 2026-12-25) | Level 2: a money surprise; amount still to be agreed |
| 7 | You can get sick | Slower and weaker for a day; more likely with little sleep and trash lunches |
| 8 | Lunch: nutritious $$$ or trash $ | Sets your energy for the afternoon |

At most one big event (5 or 7 in Level 1) per day, so a week is never lost to bad luck alone.

## How a day plays (proposed)

1. **Morning:** choose lunch, check gas and oil, see today's requests.
2. **Pick-up:** load bags, seat people, calm anyone going red.
3. **Drive:** weave through traffic. Smooth driving keeps people calm; crashes raise anger and cost repairs.
4. **Drop-off:** airport adds to the quota; hotel pays, and that guest may be back tomorrow.
5. **Night:** pay bills, train one skill or sleep more, handle the companion and roommate.

The main choice: a hotel trip earns money now but uses time the quota needs. Keeping part of your skills after a failed run is proposed for when skills are implemented.

## Look and controls

### Owner's rules

- PC keyboard and controller come first. Phone play uses Open Game Maker’s floating joystick with Gas and Brake hold buttons. Push the joystick up to cruise, pull down to slow and reverse, and move sideways to steer proportionally. Diagonals steer while driving. Touch the lower-left zone and drag from where the stick appears. Release to centre the joystick. Release the driving controls to coast.
- Up drives forward at cruise speed. Left and Right steer. Down slows forward motion, then immediately drives in reverse. Release the drive controls to coast to a stop.
- Gas adds acceleration and raises the speed to the van's top speed, even when held on its own. Release Gas while holding Up to ease back to cruise. Down takes priority over Up and Gas.
- Hold Brake to slow firmly and stay stopped, whether moving forward or backward. Brake takes priority over Up, Down and Gas, and steering still works while moving. Use Space, the controller’s left trigger or east button, or the phone’s Brake button.

- Drive in first person from the left-hand driver's seat, with the windscreen frame, dashboard and steering wheel in view. After seeing the blue window post from the driver’s seat, the owner said “the blue bugs me”.

### Proposed

- Chunky low-poly city. One look for the whole game. Use the same slim dark cockpit with or without the optional minibus art.
- Add a Talk control later, when passenger interactions are built.
- Accessible from the start (WCAG 2.2 AA where it applies): anger is shown by face and icon as well as colour, text size and reduced motion are respected, timing bars have an easier setting, and no sound-only cues.

## How it works with Open Game Maker

Checked against aiur-team/open-game-maker, commit bcaa6339, 2026-12-24.

- **It already uses Three.js.** Its 3D games run on Three.js 0.186.1 with Rapier physics, through its own SDK. We start from its `templates/game-3d`.
- **The SDK already covers** touch/keyboard/controller input, saves, sound, traffic path-finding, seeded randomness, and tuning sliders in the editor. We write the van handling, traffic, passengers, events and money.
- **Build it as a native game, not through the external-game adapter.** The adapter gives an empty editor and no scenarios or replays. Native keeps the sliders, which is how the owner can tune the game without code.
- **Own folder, their layout.** `gm instance init` layout with `games/shuttle-simulator/`, so the game can later move into everdred's private games repo, or run on our own copy of Open Game Maker.
- **Core packages are not on npm.** Pin one Open Game Maker commit and use packages built from it.
- **Limits to respect:** about 2 MiB and 300k triangles loaded at the start on phones, no outside network calls while playing, one style family.
- The rules run as plain data on a fixed clock, separate from the 3D drawing, so a script can play hundreds of weeks to check the balance.

## Assets

The source packs live in the ignored `assets-library/` directory. `node scripts/sync-assets.mjs` stages only the selected files and licence copies under `games/shuttle-simulator/public/assets/`.

| Need | Pack | In use |
|---|---|---|
| Player shuttle | Shuttle Kit and game geometry | Neutral minibus with animated luggage door, dark cockpit and rear-view mirror showing up to 12 seated riders |
| Traffic | Kenney Car Kit 3.1 (CC0) | Van, taxi and sedan with rolling wheels |
| Passengers | Kenney Mini Characters 1.0 (CC0) and game geometry | The full waiting group, including two optional characters with idle and walk animation |
| Airport district | Game geometry | Warehouses, loading docks, hangars, containers, tanks, chain-link fences, trucks and aircraft |
| Road features | Kenney City Kit Roads 2.1 (CC0) | Bay stop signs, roundabout, highway gantries, bridge pillars, construction barriers and cones |
| Bay props | KayKit City Builder Bits 1.0 by Kay Lousberg (CC0) | Streetlights and benches |
| Road surfaces | Kenney Road Block Kit 2.0 (CC0) | Grass and sidewalk straight and corner tiles, with lane dashes and stop lines in game geometry |
| Airport terminal | Game geometry | Terminal, control tower and sign |
| Spilled items, lunch, music and sound | Pending selection | Planned |

Pack licence files were checked before use. Pack files stay outside Git. Asset-free builds use the original stand-ins.

## Build order

1. **Setup:** scaffold from the 3D template; it runs, tests pass, one Open Game Maker commit pinned.
2. **Grey-box drive:** plain boxes. Pick up one person, dodge traffic, reach the airport. **Owner approved moving on with the grey boxes.** “We will iterate on the driving.”
3. **One full day:** build Trips first, then bags, seating, anger, full-red cooldown and gas in later pieces.
4. **One full week:** quota, money, sleep, lunch, oil, skills, returning guests, saves.
5. **Level 1 obstacles:** the seven that remain in Level 1, plus the balance script.
6. **Look and sound:** real models, HUD, music, phone speed, accessibility checks.
7. **Private preview** through Open Game Maker's own checks. Publishing is a separate approval.

## Step 3, piece 1 · Trips

- **Owner’s:** “i don't want the time to be 5mins. it's like in animal crossing or other games where there's a shift 9-5 but not by the minute. time just passes”. Pick the next ride from a short list, one at a time. Only airport drop-offs count people. Hotel drop-offs pay money.
- **Proposed:** Display 9:00 AM through 5:00 PM in 15-game-minute steps, with a tunable default shift of 520 real seconds. The clock stops in menus and pause. Screen readers can read the clock on demand.
- **Proposed:** Share one pick-up bay. The van stays at the last drop-off between rides. Use the clockwise city loop for pick-up and hotel. Take the airport access road to the terminal and the return lane back to the loop.
- The shift ends at 5:00 PM. An unfinished ride earns no drop-off credit. A tip earned when loading is complete still counts. After the final ride, keep driving until closing time. Review airport passengers, hotel pay, trips, crashes and repair costs, then start another day.

## Step 3, piece 2 · Luggage and tips

- **Owner’s:** “i want the user to get out of the car, have to pick up the bags to help people put them up.  sometimes they get tipped. 1-5$.”
- **Owner’s bug report:** “ok i can get out of the bus but i can't pick up the bags.”
- **Owner’s:** “i want to add the ability to get back in the car without getting everyone's bags. if we're in a rush etc. but i also just want to test the roads rn and i can't because the door doesn't let me in”
- **Proposed:** Generate two to four bags per request from the week, day and ride slot. Walk in a bounded kerb-side area and move one bag at a time to the rear door. Pick up bags in any order. The diamond marks the nearest waiting bag, the luggage door or the way back into the van. The shift clock runs throughout loading. The driver must be seated and all passengers must be aboard to leave. Loading all the bags is optional.
- **Proposed:** While any bags are unloaded, use the second pickup button, F, or the controller’s north button. On foot, **Get in** works anywhere in the kerb area and returns a carried bag to the kerb. From the seat, **Leave bags** starts boarding and gives up the tip for that stop. **Get out** is still available before boarding. The fare and passenger count stay the same. Angry client reactions are planned for later. The pickup joystick anchors in the lower-left 28% of the screen width to leave room for both buttons on narrow phones.
- **Proposed:** Use the same joystick, arrows or WASD to walk and turn. The main Action button handles normal loading without aiming. Both pickup buttons accept a second-finger tap while the joystick is held. If Action is out of reach, the HUD gives a direction and distance. Use a 2.5-metre reach for bags, the luggage door and returning to the driver’s seat after the last bag. **Easy luggage reach** in Help extends that to 3.75 metres. The shuttle aligns with the kerb for loading or boarding.
- **Proposed:** A seeded 50% chance of a single whole-dollar tip in the owner’s range after the last bag is loaded. Tips enter cash immediately and appear in day and week summaries. Restarting the day resets today's tips and luggage and repeats the same seeded pickup for each request.

## Step 4, piece 1 · Weekly quota

- **Owner’s:** Five days, 200 airport passengers, one $500 lump-sum payment at the end of a successful week, with money carried forward. Missing the quota ends the run.
- **Proposed:** Offer four airport groups of 12 and one hotel group of one to three, seeded by day. Twenty airport rides yield 240 passengers, a 20% margin. Seventeen rides yield 204 and sixteen yield 192. Default traffic speed is 9.5 m/s.
- **Measured with luggage, boarding and the 520-second shift:** The airport-first scripted driver delivered 240 passengers on each of seeds 1–5 with zero crashes and zero red-light tickets. On seed 1 it also completed three hotel rides for $75. Taking a hotel first on day one yielded 228 airport passengers and four hotel rides. Taking the hotel first every day yielded 216 airport passengers. Adding 22 seconds to each loading stop in the hotel-first strategy missed the quota.
- **Measured trip times on seed 1:** The first three strategies took 79–108 seconds from shift start to the airport, 84–125 seconds airport to airport, 49–68 seconds from shift start to the hotel, 64–70 seconds airport to hotel, and 118–158 seconds hotel to airport. The timing includes the drive to pick-up, walking, loading, boarding and waiting at lights.

## Step 4, piece 2 · Weekly living bill

- **Owner’s:** Charge one $450 living bill at the end of each week, after any quota pay. Money is scarce, not detailed. Keep this to a single bill, without insurance, deductibles, payment plans or a grocery list.
- **Proposed carry-over rule, approved by the owner:** Apply available cash to the bill and carry any shortfall to the next week. At the next week’s end, pay the old shortfall and the new bill together. If cash still falls short, the run ends. Missing the quota still ends the run.

## Road tiles, stop lights and crash repairs

- **Owner’s:** “i want stop lights”, “can you fix the roads?”, and “crashes also hurt the bus so you need to use money to fix it”.
- **Proposed roads:** Use 30-metre tiles with 15 metres of asphalt at ground level, two lanes centred 3.4 metres from the middle, and the existing 1.65-metre minibus. Pick-up and hotel sit on the loop. The airport driveway branches from it. Box roads cover missing assets.
- **Proposed signals:** Each corner’s two approaches share a fixed 25-second cycle with 18 seconds of green, 2 of amber and 5 of red. Corners start six seconds apart. Traffic queues at the white line on red and waits behind the shuttle. The lamp position and change-only HUD text identify the light.
- **Proposed charges:** Crossing the stop line on red costs $20. Amber is free. Each counted traffic or scenery impact costs $20, with one charge through continuous contact. Both costs are tunable. Apply available cash immediately and add any unpaid portion to the money due at the weekly settlement. Any balance left after settlement follows the living bill’s carry-over rule. The day and week summaries show total repair costs.

## Passengers and airport access

- **Owner’s:** “i want to be able to see how many people are in the car. and an actual path to the airport. also as the game progresses, the user learns tricks to get to the airport quicker. routes etc”
- **Proposed, implemented in this piece:** Show **On board N** in the HUD and seated riders in the rear-view mirror. Mark the current route with painted chevrons, a map and equivalent directions in the HUD. Put the long instructions behind **Help**, with the shift clock stopped.
- **Proposed, for a later piece:** Use the plain-data road graph for additional routes once the lead proposes how players learn them and how progression works.

## Boarding, GPS and airport district

- **Owner’s:** “add a button for picking up people. and a gps so that users can see where there going. are these the final assets? i want the user to be able to see like more industrial stuff vs houses on the side. this isn't residential. it's down near an airport”
- **Proposed boarding:** From the driver’s seat, **Pick up passengers** starts boarding when the bags are loaded, and **Leave bags** starts the same boarding sequence when bags are still waiting. The group enters through the side door, the count rises and then the van can leave. The proposed animation gives a rider 1.4 seconds to walk and step inside, with a 0.14-second gap between starts.
- **Proposed GPS:** Use a heading-up map centred on the van, with the route, destination, next-turn arrow and equivalent text. Show it throughout active play, including pickup and compact phone layouts. Round the proposed distance display to five metres and announce maneuver changes.
- **Proposed scenery:** Use muted industrial geometry throughout the airport district in both preview builds. Keep optional art for the shuttle, characters, traffic, road tiles and bay props. The industrial geometry and optional art are the current preview assets.

## Road diversity

- **Owner’s:** “can we diversify the roads?” The owner approved a highway stretch to the airport with overhead signs, a roundabout, an overpass and a construction zone using the free kit. The realism pass is deferred.
- **Proposed layout:** Put all four on the pick-up-to-airport route. The north stretch has two lanes in each direction and green overhead Airport signs. At the south roundabout, entering traffic yields to vehicles already circling. The airport route takes the second exit. The west stretch passes underneath an overpass with 5 metres of clearance. The shuttle stays at ground level.
- **Proposed work zone:** A warning sign leads to a clear width of about 4.7 metres for the 1.65-metre minibus. The cones topple without a charge. Impacts with barriers or bridge pillars use the existing proposed $20 repair charge. Signals keep their existing cycle and the shuttle keeps its existing speed settings.
- **Proposed save migration:** Keep earlier progress and restart the current day if an older save would place the shuttle off the new roads.
- **Measured scene budget:** Across five viewports with 14 traffic slots, the Three.js frustum estimates peaked at 119 draw calls and 28,114 triangles with geometry only, and 105 draw calls and 43,650 triangles with optional art. At 320 × 568 the respective counts were 92 / 27,982 and 88 / 40,852. At 667 × 375 they were 108 / 28,102 and 97 / 42,025. The mirror draws in the original scene pass. Synced art totals 1,446,425 bytes including licences.

## Not in version 1

Multiplayer, more cities, van upgrades, voice acting, a story campaign.

## Owner's answers (2026-12-24)

- **Returning guests (owner's):** they remember your last ride. *Proposed:* a bad ride starts them higher on anger, a good ride lower.
- **Pink highlight on "flirting clients":** left undecided, so that obstacle is built last.
- **Companion:** a pet.
- **Notes pages 2 and 4:** plan only from the pages shared.
