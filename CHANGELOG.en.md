# Clawtillery for Windows · Changelog

[Deutsch](CHANGELOG.md) · **English** · [Clawtillery](README.en.md)

Here you can find the changes in every published Windows version, newest first. Click a version number to open the download and the full notes for that build.

You can update the game via **F2 → Updates → Check for updates**. For an online match, everyone should have the same full version number. [Help with changing versions and transferring your profile](Tools/Versionen.en.md)

## January 1, 2027

### [v0.1.0-20270101-161820](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20270101-161820) · Camera, gas station and three new ways to play

- **Camera and gas station.** Large changes of view during turn handoffs, supply drops and projectile flights now use a short crossfade. Aiming stays responsive. Cats no longer start too close to ramp edges at the gas station. The camera looks for an open lane on tight maps. In calm mode, track supply drops on the map.
- **Practice range, weekly shot and Courtyard Cup.** Press **G** on the home screen for the practice range. Use **F5** to retry a shot with the same wind and terrain. Press **J** for the weekly challenge or **H** to play for the cup on one PC. The first team to win two matches takes the cup.
- **Hiss Jet and zoom.** The jet now has 15 seconds of thrust, up from 9. Glide to save fuel. Use the mouse wheel to pull back as far as six times the standard camera distance. Spectators can adjust their view independently.
- **Campaign and arsenal.** Mission 1 starts with a visible opponent and a power marker. Mission 2 counts Yarn Rocket damage. Clicking after scrolling confirms the highlighted weapon. Smaller nameplates leave more room at the screen edges.
- **Online play and replays.** The lobby explains how long your seat stays reserved and how to rejoin. Disabling the killcam releases its buffer. The game waits briefly for clip saves on exit.

## December 31, 2026

### [v0.1.0-20261231-111251](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261231-111251) · Killcam, bigger maps and recoil

- **Movement and aiming.** Cats walk more slowly. Tap Space twice within 0.4 seconds for a high backflip. Hold Shift to steady your aim. The SMG kicks up and sideways, and both the SMG and shotgun lose power at long range.
- **Combat.** Use one utility and then one weapon in a regular turn. Royal Claw strikes four times. Utility crates can give double or, rarely, triple damage for that turn. Bots take the bonus into account.
- **Maps.** Eight maps have more room to move. The B54 and the gas station have new details. The tsunami now reaches low ground even on high maps. Watch out for your own team. Starting a 16-cat match on the B54 or at the gas station takes a little longer than in the previous build.
- **Crates and hits.** Watch a supply drop before the turn clock starts or press Space to skip it. The relief map highlights new crates. Only the collecting team sees what was inside. The attack summary includes instant hits and keeps counting damage while another message is on screen.
- **Local replays.** Big hits get a slow-motion replay. Press **S** to save it or **Space** to skip it. Open the arsenal with **Tab**, then press **R** for saved clips or **X** to toggle replays. Online matches keep their usual pace without the killcam. ([#174](https://github.com/demarc7/clawtillery/pull/174))

### [v0.1.0-20261231-013109](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261231-013109) · Smoother camera and new starting weapons

- In **Artillery**, each team starts with a Lucky Cat and a Wellness Ham. **Alley Brawl** adds Primal Purr and Trading Places. Crates can refill these weapons. Campaign supplies stay the same. ([#167](https://github.com/demarc7/clawtillery/pull/167))
- The camera swings around bots when they turn to run and changes direction less abruptly near walls and doorways. Release **Q** under a low roof to return behind your cat. **Calm Camera** cuts back from distant blasts. ([#168](https://github.com/demarc7/clawtillery/pull/168), [#172](https://github.com/demarc7/clawtillery/pull/172), [#173](https://github.com/demarc7/clawtillery/pull/173))
- Fences and roofs are less likely to hide the **Midnight Mask** target during the attack and its final strike. ([#170](https://github.com/demarc7/clawtillery/pull/170))
- When you jump under a low ledge, your cat can step back to clear it if there is room. ([#169](https://github.com/demarc7/clawtillery/pull/169))
- Aiming **Scratch Tunnel** too high over open ground now gives you a hint and lets you aim again without losing a charge or ending your turn. The check also covers glancing angles and walls beyond digging range. ([#171](https://github.com/demarc7/clawtillery/pull/171))

## December 30, 2026

### [v0.1.0-20261230-212803](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-212803) · Smaller Windows download and clearer camera views

- The Windows ZIP is **667.9 MB**, down from 928.2 MB (28% smaller). It keeps all 21 maps, voice packs, music and graphics settings. The build drops the old WebGL renderer and offline path tracing models and uses stronger lossless compression.
- Fire **Primal Purr** into a wall and you can see your cat and the tunnel entrance. The **Midnight Mask** camera keeps the mark in view near walls and under low roofs. ([#163](https://github.com/demarc7/clawtillery/pull/163))
- On **Casa, Hdorf, B54 and Gas Station**, the camera clears boards close to the lens. Fences, gates and gutters move out of sight when they hide the active cat. Solid cover still stops shots. The camera checks its path in both directions. ([#164](https://github.com/demarc7/clawtillery/pull/164), [#165](https://github.com/demarc7/clawtillery/pull/165))
- Window shutters on B54 and Gas Station now clear the door frames. ([#166](https://github.com/demarc7/clawtillery/pull/166))

### [v0.1.0-20261230-183247](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-183247) · Crate Craze, seven weapons and the B54 expansion

- **Crate Craze** is available under **F2 → Rule Set**. Start with a Yarn Rocket and a Paw Nudge. With automatic drops, two weapon crates are waiting when you arrive and up to two more drop after each turn. The host can turn off rare Lucky Cat Crates. ([#158](https://github.com/demarc7/clawtillery/pull/158))
- **Seven new weapons** bring the arsenal to 57 entries including Skip Turn. Try the Purr UFO, Disco Ball, Lucky Cat, Trading Places, Primal Purr, Wellness Ham and Midnight Mask from round one in **Total Mayhem**. ([#156](https://github.com/demarc7/clawtillery/pull/156))
- **B54 Hirnsdorf** now extends south of the road. Cross three bridges to reach farms and the orchard, or follow the brook to the drains under the road. ([#152](https://github.com/demarc7/clawtillery/pull/152))
- The opening camera rises over houses and approaches cats under low ceilings at a shallower angle. The camera stays above the crater through all three Lucky Cat stomps. Grass no longer covers roads, plaster and tree trunks on Casa, Hdorf, B54, the gas station and the backyard. ([#157](https://github.com/demarc7/clawtillery/pull/157), [#153](https://github.com/demarc7/clawtillery/pull/153))
- **Bots** keep their direction along a wall or give up the chase. In Crate Craze they remember which crates they failed to reach for the rest of the turn, including the retreat after firing. ([#160](https://github.com/demarc7/clawtillery/pull/160))
- The **Catnip Cloud** now looks like mist. Leaves shrink near the camera and large area effects have thinner outlines. ([#161](https://github.com/demarc7/clawtillery/pull/161))
- On **Medium and Ultra**, trees on B54, at the gas station, on Casa and in Hirnsdorf have more foliage. Blasts that destroy a crown take its leaves with it. ([#162](https://github.com/demarc7/clawtillery/pull/162))
- On **Ultra**, Lumen uses distance fields for reflections and keeps hardware ray tracing for lighting. This change aims to prevent crashes reported when loading several matches at once on the RX 6800. ([#159](https://github.com/demarc7/clawtillery/pull/159))
- In English, guests now see update messages in their chosen language when joining a match. The perch notice uses the team name shown in the team list and preserves custom names. ([#154](https://github.com/demarc7/clawtillery/pull/154), [#155](https://github.com/demarc7/clawtillery/pull/155))

### [v0.1.0-20261230-144722](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-144722) · B54 Hirnsdorf and Feistritztal Gas Station

- **B54 Hirnsdorf** and **Feistritztal Gas Station** bring the map count to 21. Press **F2** to pick a map. ([#151](https://github.com/demarc7/clawtillery/pull/151))
- On the **B54**, climb the round silo behind the farm for a view over the village. Take either of the two drains to cross under the road.
- At the **gas station**, walk onto the canopy from the shop roof or the car wash. Neither route requires a jump. Take the cellar route to cross beneath the pumps.

### [v0.1.0-20261230-130739](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-130739) · Casa, Hdorf and fairer starting positions

- **Casa and Hdorf.** Press **F2** to choose from 19 maps. In Casa, drop from the wooden balcony onto the terrace and slip through the carport arches into the orchard. In Hdorf, follow the lane on the right to the large farmyard. Take cover behind the tractor, harrow, trailer or straw bales and return through the passage under the solar panels.
- **German and English.** Press **O**, then **L** to switch languages, even during a match. Menus, HUD, weapon tips, campaign, lobby and updater follow your choice. Each team’s voice pack controls its voices and subtitles. The ZIP now includes both German and English guides.
- **Starting positions.** In classic matches with multiple cats per team, the game distributes starting spots more evenly by height, distance to opponents and distance from the centre. Missions and one-on-one duels keep their original starts. ([#149](https://github.com/demarc7/clawtillery/pull/149))
- **Camera and expressions.** The mouse wheel zooms smoothly in map view. Cats squeeze their eyes shut when hit. ([#148](https://github.com/demarc7/clawtillery/pull/148), [#150](https://github.com/demarc7/clawtillery/pull/150))

### [v0.1.0-20261230-105946](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-105946) · German and English for menus and HUD

- **Menu language.** Press **O** to open the settings, then click **English** in the top right or press **L**. The same button takes you back to German. You can also switch during a match. Your choice is saved in `Clawtillery.json` under `uiLanguage`. Older profiles start in German.
- **Game text.** The English interface covers match setup, the team editor, the HUD, all 50 weapons with their help texts, the 32 campaign missions, the lobby and the Windows updater. The updater reads the language when it opens.
- **Multiplayer.** Each player can choose their language independently. Custom team and cat names, voice packs and their subtitles stay unchanged. You can adjust the voices separately under **F1**.

### [v0.1.0-20261230-095803](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-095803) · Smoother camera moves, a new graphics preset and more map details

- **Camera.** The camera accelerates gently when switching to the next cat. During fast pans, Unreal can keep using the previous frames for anti-aliasing. For distant hits, the camera keeps flying smoothly even when a wall briefly blocks the view. During a tidal wave, it accounts for height differences earlier. ([#138](https://github.com/demarc7/clawtillery/pull/138), [#139](https://github.com/demarc7/clawtillery/pull/139), [#145](https://github.com/demarc7/clawtillery/pull/145), [#147](https://github.com/demarc7/clawtillery/pull/147))
- **Graphics presets.** Under **F1 → F1** you can now choose **Low, Medium and Ultra**. “Medium” keeps the scene details and simplifies lighting, shadows and reflections. “Smooth” is now called “Low”. Your previous choice is kept. Under sustained high GPU load, the game can temporarily lower the internal resolution, including under DirectX 12 with Unreal 5.7. Text and HUD stay sharp. With **Clawtillery-Nativ.cmd** the resolution stays at 100 percent. ([#140](https://github.com/demarc7/clawtillery/pull/140))
- **Team colors.** If a panel or another name is in the way, the name tag can move to the side or below the cat. ([#141](https://github.com/demarc7/clawtillery/pull/141))
- **Maps.** Grasses and flowers grow in the meadows of Hirnsdorf. The Murinsel in Graz has steel plates, the Castle has fabric upholstery and the Weed Shop has wooden floors. On Medium and Ultra, the background trees have more branches and leaves. In the market, shelves and tiles are easier to tell apart. The lounge has wooden tables and the Harbor Pub has a matte tablecloth. ([#142](https://github.com/demarc7/clawtillery/pull/142), [#143](https://github.com/demarc7/clawtillery/pull/143), [#144](https://github.com/demarc7/clawtillery/pull/144))
- **Online.** When the host closes the room, guests have up to eight seconds to receive the closing message. This prevents unnecessary connection attempts after a brief hitch. If the program is terminated abruptly, the message may still not arrive. ([#146](https://github.com/demarc7/clawtillery/pull/146))

### [v0.1.0-20261230-003451](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261230-003451) · More direct mouse control, a steadier camera and new lighting

- **Mouse and camera.** Press **O** to set the sensitivity from **0.20 to 6.00**. **X** resets it to 1.00. When you look around, the camera follows the mouse directly. Keyboard pans stay smooth. ([#125](https://github.com/demarc7/clawtillery/pull/125), [#128](https://github.com/demarc7/clawtillery/pull/128))
- **Turn changes and hits.** On its way to the next cat, the camera avoids obstacles earlier. For Mint Mist and Giant Paw, it looks for an angle that better shows the cats hit beside pillars and ledges. After a close-range hit, the return to the shooter starts from the last visible frame. Directly in front of a wall, the camera rises gradually as it returns. ([#137](https://github.com/demarc7/clawtillery/pull/137), [#126](https://github.com/demarc7/clawtillery/pull/126), [#136](https://github.com/demarc7/clawtillery/pull/136))
- **Teams.** Names in team colors, symbols beside the names and bandanas identify the teams. Dark names are brightened for better readability. The glowing outlines and ground circles are gone. On the overview map, a ring marks the active cat. ([#127](https://github.com/demarc7/clawtillery/pull/127))
- **Rendering.** The engine is notified of camera jumps so that it rechecks hidden characters after a cut. It renders fewer frames in advance. Grass and small objects keep their assignments, and briefly hidden models can be reused. If a model changes just as it is hidden, the game discards the old shape. ([#129](https://github.com/demarc7/clawtillery/pull/129), [#131](https://github.com/demarc7/clawtillery/pull/131), [#132](https://github.com/demarc7/clawtillery/pull/132), [#133](https://github.com/demarc7/clawtillery/pull/133))
- **Light, grass and water.** On Ultra, shadows have more color and blades of grass receive light from both sides. The lawn is denser. The harbor has teal water and the garden pond has greenish water. The more detailed lighting can cost more GPU performance on Ultra. ([#134](https://github.com/demarc7/clawtillery/pull/134), [#135](https://github.com/demarc7/clawtillery/pull/135))
- **Tests.** The package check now verifies all change lists of the game core. The mouse slider tests cover all 59 positions. ([#130](https://github.com/demarc7/clawtillery/pull/130), [#125](https://github.com/demarc7/clawtillery/pull/125))

## December 29, 2026

### [v0.1.0-20261229-213814](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261229-213814) · Four new maps, a steadier projectile camera and finer fur details

- Free play and the online lobby now offer **17 maps**. New additions are **Hirnsdorf** with a pigsty, haylofts and a tractor, **Graz** with the clock tower and Murinsel, **Castle** with drawbridges and wall walks, and **Weed Shop** with planting tables and neon shelves. All four have their own ground patterns, menu images and simplified scenery for Low.
- If a projectile comes to rest in a corner or under a ledge, the camera holds its clear viewing position. This reduces the back and forth before the explosion. [#121](https://github.com/demarc7/clawtillery/pull/121)
- On Ultra, the back fur of startled or hit cats bristles in fine tufts. Low keeps the simpler look. [#122](https://github.com/demarc7/clawtillery/pull/122)
- In the kitchen missions, the view from the window matches the time of day. In “Expired”, the village windows glow at night, and in “In the Pantry”, the sun sets. [#123](https://github.com/demarc7/clawtillery/pull/123)
- After a camera cut, previously hidden cats should be visible immediately. To achieve this, the engine’s delayed occlusion query is turned off. Depending on the scene, this can cost slightly more graphics performance. [#124](https://github.com/demarc7/clawtillery/pull/124)

### [v0.1.0-20261229-185907](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261229-185907) · Smoother movement, new ground surfaces and traces of weather

- When a cat lands, throws or switches weapons, its paws, legs and tail swing into the next pose. The cat still follows the crosshair directly while aiming.
- If a rocket grazes a wall or roof, the camera keeps its distance where possible and looks for a clear angle when the view is blocked.
- Garden soil, ship planks and the abbey’s stone slabs have their own surfaces. Grass no longer grows on the planks. In the winter village, fine powder snow replaces the repeating ring pattern.
- Rain leaves wet ground and puddles, and snow now settles outside the winter village too. On High and Ultra, cats get wet outdoors. After explosions, soot stays in their fur for a short time.
- When replacing destroyed pieces of terrain, the game uses a different ray tracing setting. It is intended to prevent a rare crash.
- **Known issue** On a test PC with an RTX 4090, a GPU error occurred in the garden at 4K Ultra. The cause is still unknown. `Clawtillery-Low.cmd` starts the game in a 1080p window.

### [v0.1.0-20261229-122128](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261229-122128) · Smoother camera moves and clean crater edges

- The camera can pan past bottles, barrels and plants without them immediately flashing back into view. The brief hiding ends on a camera cut and on the overview map.
- The Ultra version loads large scenery as soon as the map starts. This means the game has fewer models to load during the approach to the first cat.
- Craters appear as a whole, even when the next hit lands right beside them. Thin walls show fewer dark notches. Carpets, tables and patterns in the winter village, abbey and Harbor Pub have smoother edges.
- The gables of the winter houses are closed. The pub sign, poster and Christmas tree stand clear of other objects. In the living room, flowerpots no longer overlap.

### [v0.1.0-20261229-090603](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261229-090603) · New scenery and more visible hits

- On Ultra, the maps get more details of their own. Towels hang in the bathroom, the winter house has windows and a door wreath, and the reef keeps its underwater scenery at every time of day. On the pirate map, the skull now has eye sockets, individual teeth and a jaw.
- On Ultra, the sun disappears behind the sea at the horizon. Only one moon now hangs above the rooftops. The windmill, mountain ranges and gas giant have also been remodeled.
- After a short dig, the camera switches to the tunnel view only if there is enough space. When it follows a launched cat up close, it hides objects that block the view of the cat.
- During explosions, gray clumps of smoke obscure the hit less often. The flash sphere is more transparent, and in the Harbor Pub the smoke drifts past the innkeeper’s face.
- Bowls and cushions show fewer sharp notches. The change affects the visible surface. Collision stays the same.

## December 28, 2026

### [v0.1.0-20261228-230447](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-230447) · Steadier camera and surer footing

- The camera slows down more gently as it approaches the first cat. It also keeps its arc when you turn with the mouse.
- When cats are launched, the camera follows from the same side. At the end of the turn, the hit stays in view briefly so that the view jumps back to the shooter less often during the switch.
- For your own cats that are far away, the view cuts to them directly. The shoulder view is usually in place before control is handed over. Near tight walls, the weapon stays more visible during the switch to the shoulder view.
- On steep slopes, cats hop on the spot less often and get past rocks more easily. On the pirate map’s ferries, they keep their footing more reliably against the ship’s hull.

### [v0.1.0-20261228-201037](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-201037) · Facades, mountains and trees

- On Ultra, walls and roofs show brick, wood, plaster and natural stone with relief. Windows reflect their surroundings. The scenery of all 13 maps has been reworked.
- Mountains and hills get ridges, gullies and snow. Foliage, fir trees, ivy and reeds are more finely detailed. On the winter map, the tree ornaments now hang from branching limbs.
- On Low, the geometry stays the same. In the garden, some building colors change. Obstacle positions and game rules remain unchanged.

### [v0.1.0-20261228-191303](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-191303) · Fairer bots, a steadier camera and new landscapes

- Bots only head for crates once they have landed and stopped moving. Their reaction time varies.
- The camera pans more gently when bots switch and after shots. **Steady Camera** cuts directly to the next cat. The view stays clear more often near craters and behind projectiles.
- When jumping off the ferry, the cat carries over its speed. Against the ship’s hull, there is no extra push when the deck slides away beneath the cat.
- Ten ground materials show more relief. On Ultra, plants, stones and weathered scenery look more natural. Scenery disappears less often at the edge of the map. On the space station, solar grids are less likely to float in the air after impacts.
- On systems with several graphics cards, the automatic graphics preset takes the preferred hardware GPU into account. After a failed update, the game explains both ways to try again.

### [v0.1.0-20261228-161008](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-161008) · Camera moves, team rings and ferry

- At the start, the camera flies directly to the first cat. On long shots, it follows the projectile with fewer changes of direction. Under overhangs and during falls, it keeps more distance from the fur.
- The team ring stays visible behind hidden obstacles. In the victory scene, crates block the winning cat less often.
- On steep slopes, the cat and team ring jitter less. Cats get stuck on walls less often and jump more reliably under slight overhangs.
- On the pirate map, you can jump off the ferry even when it pushes you against the ship’s hull. Actively walking into the side of the ship can still cause some stutter.

### [v0.1.0-20261228-133741](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-133741) · Movement, camera and cat flaps

- Cats slide past barrels, shelves and walls more easily. You can still jump or do a backflip up to a tenth of a second after leaving an edge.
- On slopes, in tunnels and on the Yarn Rope, the camera looks for a clear view. When a cat falls back into a crater, the camera rises earlier. Signal smoke obscures the action less often.
- The Tomcat Ace shows **ARMED!** as soon as you can detonate it. For the Robot Vacuum, the aiming view warns you about possibly hitting yourself when you are right beside a wall.
- If there is no ground at the exit of a cat flap, the cat falls through and can land. The endless loop between the flaps is fixed.
- In races, the mission panel shows the direction of the target. The league uses the map’s flood scoring. Long names have more space in the victory scene.

### [v0.1.0-20261228-091445](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-091445) · Impacts, Bubble Battle and online results

- When an impact is hidden, the camera looks to the side for a clear view. During the tsunami, it follows the wave until you move your cat. The overview map keeps space around the crosshair.
- If all teams go under at the same time in **Bubble Battle**, free play first counts the cats and then the HP immediately before the flood. If that is also tied, the match remains a draw. Press **T** before the match to choose the classic draw.
- Once all guests have confirmed the result, “sending” disappears. The room stays open for a rematch.

### [v0.1.0-20261228-081352](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261228-081352) · Campaign, weapons and weather

- The results explain why a mission or race was lost. In the finale, Lady Velvet gets her second water rescue.
- The Hiss Jet and Yarn Rope align more reliably after walking. When playing on one PC, the handover now waits for the next person after a bot’s turn too.
- Grenades settle better in corners. The Robo-Vac Bomb climbs more steps. The Catnip Cluster Bomb spreads its charges around the target and has the same effect radius as the Hairball Grenade.
- Bots check the path of the Blast Hound, account for the delayed explosions of the Tuna Chain and use the Laser Dot Rocket more precisely near shorelines.
- The sky and time of day match the mission. Rain, snow and effect radii are easier to see. The team editor offers more space for names.

## December 27, 2026

### [v0.1.0-20261227-204344](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261227-204344) · Hiss Jet, parachute and flood AI

- On the ground, you can ready the Hiss Jet with a click. Only **W**, **S** or **Space** uses a charge. Turning and canceling are free. In the air, the jet starts immediately.
- You keep the parachute after harmless jumps and flips. The Blast Hound’s running distance no longer depends on how long you take to aim.
- The Catnip Cloud now confuses only opponents. The help text for the Vacuum Monster warns about damage to your own team.
- When fleeing, landing with the jet or teleporting, bots consider how high the water will be on the same cat’s next turn. In co-op, a flood victory against the Duchess now shows the correct message.

### [v0.1.0-20261227-134437](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261227-134437) · Game speed, flight time and weapons

- The Hiss Jet provides nine seconds of thrust. Gliding saves fuel, and checkpoints in races refill the tank.
- On a clear path, the Mega Yarn Ball rolls until it reaches an obstacle, the waterline or the edge of the map.
- The opening camera gives you more time to get your bearings. Bots show their weapon before firing and aim more steadily.
- The mouse responds faster when selecting weapons and aiming. Hold **Shift** for fine aiming.
- The flamethrower shows a jet of fire with embers and smoke. The menu music has been raised by 6 dB. Your volume settings are kept.

### [v0.1.0-20261227-113520](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261227-113520) · First Windows release on GitHub

- Via **F2 → Updates** you can check for new Windows versions without a GitHub account. The updater verifies the package, transfers teams and settings, and backs up the previous installation.
- With **Select ZIP** you can install a package offline. In the online lobby, you can match versions via **Get Version**.
- For the first launch, fully extract `Clawtillery-Win64.zip` and open `ClawtilleryUE.exe`. For lower graphics load, use `Clawtillery-Low.cmd`.
