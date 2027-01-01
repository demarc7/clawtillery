# Clawtillery for Unreal Engine on Windows

[Deutsch](README.md) · **English**

**[Download for Windows](https://github.com/demarc7/clawtillery/releases) · [Changelog](CHANGELOG.en.md) · [Suggest a game idea](https://github.com/demarc7/clawtillery/issues/new?template=feature.yml) · [Report a bug](https://github.com/demarc7/clawtillery/issues/new?template=bug.yml)**

Clawtillery is a turn-based 3D artillery game for Windows. Two to four teams of cats battle across 21 maps. Play against bots, take turns on one PC or invite friends to play online.

## Quick start

**Local test build from source** · On the home screen, press **G** for the practice range, **J** for the weekly shot or **H** for the two-team Courtyard Cup on one PC. **F5** retries a practice shot with identical wind and terrain. **Home** returns from match setup to the home screen. The public download below is still the previous release.

Download [Clawtillery-Win64.zip](https://github.com/demarc7/clawtillery/releases/download/v0.1.0-20261231-111251/Clawtillery-Win64.zip), extract the whole archive into its own folder and start **ClawtilleryUE.exe**. Press **O** in setup or during play, then click **English** in the top right or press **L**. The game starts in German and saves your choice in your portable profile. Each player can use a different interface language. The menus, HUD, weapon descriptions, campaign, lobby and updater follow that choice. To choose the cats’ voices and their subtitles separately, press **F1** in setup.

To update, open **F2 → Updates** or start **Clawtillery-Update.exe** in the game folder. You can download and update without a GitHub account.

**New in this build** · Try a backflip with two quick taps of Space. Local matches replay highlights. Press S to save one, then Tab and R to watch it again.

## Guides and feedback

| Deutsch | English |
| --- | --- |
| [Steuerung und Spielregeln](Tools/Spielen.txt) | [Controls and rules](Tools/Spielen.en.txt) |
| [Teams, Katzen und Stimmen](Tools/Teams.txt) | [Teams, cats and voices](Tools/Teams.en.txt) |
| [Updates und Profile](Tools/Versionen.md) | [Updates and profiles](Tools/Versionen.en.md) |
| [Hinweise zur Testversion](Tools/Neu.txt) | [Playtest notes](Tools/Neu.en.txt) |
| [Testbogen für vier Spieler](Tools/Spieltest70.md) | [Four-player feedback sheet](Tools/Spieltest70.en.md) |
| [Prüfliste zur Veröffentlichung](Tools/Freigabe77.md) | [Release checklist](Tools/Freigabe77.en.md) |
| [Prüfung der Familienpakete](Tools/Redaktion77.md) | [Family voice pack review](Tools/Redaktion77.en.md) |
| [Katzenmodelle und Mimik](Tools/CatArt/README.md) | [Cat models and facial animation](Tools/CatArt/README.en.md) |

## For playtesters

1. Under [Releases](https://github.com/demarc7/clawtillery/releases), choose the **Clawtillery-Win64.zip** package and extract all of it into its own folder. The automatically generated source archives are meant for development.
2. Start **ClawtilleryUE.exe** in the extracted folder. On weaker graphics cards, use **Clawtillery-Low.cmd**. If you are updating, read the [guide to carrying over your profile](Tools/Versionen.en.md) first.
3. If you have an idea, look through the [existing suggestions](https://github.com/demarc7/clawtillery/issues?q=is%3Aissue+label%3Aenhancement). Use 👍 to support a request. You can add an example or expand on the idea in a comment.
4. Use [New issue](https://github.com/demarc7/clawtillery/issues/new/choose) to submit your own request or report a bug. It helps most if you describe a specific game situation.

The download page and the game are freely accessible. You need a GitHub account to post on GitHub. Posts are public. Remove room codes, email addresses and other private information, including from screenshots and videos.

**[Windows version v0.1.0-20261231-111251](https://github.com/demarc7/clawtillery/releases/tag/v0.1.0-20261231-111251)** · The portable Windows pre-release contains 21 maps and uses Unreal Engine 5.7.4. Two to four people can play online by invitation from a host.

Press **F1 → F1** to choose **Low, Medium or Ultra**. The choice takes effect the next time you start the game. “Medium” keeps the details of the game world and reduces the load on the graphics card. A saved choice of the former “Flüssig” setting now appears as “Low”.

Press **O** to open the settings for language, mouse, sound and camera. Click **English** in the top right or press **L**. Use **Deutsch** or press **L** again to switch back. The game saves your choice under `uiLanguage` in `Clawtillery.json` (values `de` and `en`). The voices and their subtitles depend on the selected voice pack. Mouse sensitivity goes up to **6.00**. Press **X** to restore the default of **1.00**. All changes to the camera, maps and online play are listed in the [changelog](CHANGELOG.en.md).

### New in Hirnsdorf – from the B54 to the gas station

Press **F2** to open setup and use the arrows to find the two new maps. Both are based on the streets of Hirnsdorf in Styria.

| B54 Hirnsdorf | Feistritztal Gas Station |
| --- | --- |
| [![Pillared villa, yellow house, garden gate and barn with brick lattices on the B54](Docs/Karten/b54.png)](Docs/Karten/b54.png) | [![Large canopy with pumps, tanker and price board](Docs/Karten/tankstelle.png)](Docs/Karten/tankstelle.png) |

[![Back of the farm with silos, grey barn and brick wall](Docs/Karten/b54-hof.png)](Docs/Karten/b54-hof.png)

[![View south across the road with the bus stop, brook, bridges and farms](Docs/Karten/b54-sued.png)](Docs/Karten/b54-sued.png)

[Kartenbild.cjs](Tools/Kartenbild.cjs) renders all four previews. Unreal Engine handles lighting and surfaces in the game.

| Map | What to expect | Launch parameter |
| --- | --- | --- |
| B54 Hirnsdorf | The road through the village with a pillared villa, barns, a bus stop, the fire station and a gas station. A grey barn and silos stand behind the farm, and the round silo is the lookout. Across the road, three bridges lead over the brook to an orchard and more farms. Two drains run below the road. | `-ClawMap=b54` |
| Feistritztal Gas Station | Walk up to the canopy from the shop or car wash roof. Take the cellar route to cross beneath the pumps. | `-ClawMap=tankstelle` |

### Casa, Hdorf and four more places to play

Press **F2** to open setup and use the arrows on the map preview to browse. Everyone in an online match needs the same game version.

| Casa | Hdorf |
| --- | --- |
| [![Casa with balcony, terrace and garage](Docs/Karten/casa.png)](Docs/Karten/casa.png) | [![Hdorf farmyard with tractor, harrow and trailer](Docs/Karten/hdorf.png)](Docs/Karten/hdorf.png) |
| **Hirnsdorf** | **Graz** |
| [![Pig farm with barn and tractor](Docs/Karten/hirnsdorf.png)](Docs/Karten/hirnsdorf.png) | [![Murinsel and the Graz Clock Tower](Docs/Karten/graz.png)](Docs/Karten/graz.png) |
| **Castle** | **Weed Shop** |
| [![Castle courtyard and battlements](Docs/Karten/schloss.png)](Docs/Karten/schloss.png) | [![Planting tables and neon shelves](Docs/Karten/weedshop.png)](Docs/Karten/weedshop.png) |

The images show the Ultra setting in Unreal Engine. Click an image to open it.

| Map | What to expect | Launch parameter |
| --- | --- | --- |
| Casa | From the balcony, cross the terrace and duck through the carport arches into the orchard. | `-ClawMap=casa` |
| Hdorf | Take the right lane to the tractor, trailer and harrow in the rear yard. Head back under the solar roof. | `-ClawMap=hdorf` |
| Hirnsdorf | A pigsty, hay wagon and tractor. The haylofts offer cover above the feeding aisle. | `-ClawMap=hirnsdorf` |
| Graz | Below the Clock Tower, two bridges and the lower-lying Murinsel connect the river banks. | `-ClawMap=graz` |
| Castle | Four ramps lead from the mosaic courtyard to the battlements above the water. | `-ClawMap=schloss` |
| Weed Shop | A low passage runs between the planting tables beneath the illuminated shelves. | `-ClawMap=weedshop` |

## Getting a new version

Press **F2** to open setup, then click **Updates** to the right of “Customize team” or press **U**. Outside the game, start **Clawtillery-Update.exe** in the game folder.

| You have … | What to do |
| --- | --- |
| an invitation from the host | Join the lobby and choose **Download version** if needed. This works without a GitHub account. |
| a Windows ZIP from the host | Open **Clawtillery-Update.exe** in your current game folder and select the ZIP. This method works offline. |
| internet access | Choose **Check for updates** in the updater. This works without an account. Alternatively, download the ZIP from [Releases](https://github.com/demarc7/clawtillery/releases) and select it locally. |

After verification, close the game and confirm the installation. The game keeps your teams and settings. If your folder does not have an updater yet, update once through the lobby or carry over your profile as described in the [guide](Tools/Versionen.en.md).

## Playing

Extract the entire ZIP file and start `ClawtilleryUE.exe`. The `ClawtilleryUE\runtime` subfolder must stay in place. No installation is needed. Controls and launch parameters are listed in [Spielen.en.txt](Tools/Spielen.en.txt).

- **P** opens the first match or continues the campaign. **F5** moves on after a mission victory. **L** selects the Pub Round with The Tab and standard rules. **T** switches between the classic flood and points scoring. By default, scoring is only enabled in Bubble Battle.
- **O** opens quick settings. While paused, you can directly adjust mouse speed, steady camera, subtitles and volume levels. Online matches keep running while you change settings.
- **F1** in match setup opens the “Customize team” editor for names, colors, appearance, mouse sensitivity and voice pack. Changes saved in the editor apply from the next match.
- **F2** opens match setup with the map, ruleset, teams, cats, bots and crates.
- **F3** opens the campaign. All 32 missions are playable right away.
- **F7** in match setup hosts an online match and **F8** joins one. See [Playing online](#playing-online) for instructions.
- `Clawtillery.json` next to the EXE contains teams, cats, mouse sensitivity, voice pack and the preselected options for the next match. The game creates the file from the template on first launch. All fields are explained in [Teams.en.txt](Tools/Teams.en.txt).

### Playing online

| Mode | Players | Connection |
| --- | --- | --- |
| Local | Two to four teams taking turns on one computer, bots allowed | No network needed |
| Online | Two to four people on their own Windows computers, without bots | Public address through Tailscale Funnel |

**As host**

1. Use the latest game version. Install and start Tailscale. Your Tailscale network needs HTTPS and permission to use Funnel. Stop any other Serve or Funnel shares first.
2. Press F2 to open match setup. Set the number of people, map, ruleset, cats per team and crates.
3. Only then press F7 and confirm with Enter. To allow a rematch, turn on **R** before confirming. The room then stays open for up to two minutes after the match so players can agree to play again. Without this option, it closes as before.
4. Press F9 to copy the secret invitation code and send it privately to your guests.
5. Stay in the lobby while guests update their version. Once all slots are filled, press Enter to start.

**As guest**

1. Start the portable Windows release with version matching. Older releases need [the new ZIP once](#switching-to-a-new-version). Guests do not need Tailscale.
2. Copy the host’s invitation code.
3. Press F2 to open match setup, then press F8.
4. If the lobby offers a newer version, choose **Download version** and, after verification, confirm with **Install and close**. Both steps work with a mouse click or U. After restarting, rejoin with the same invitation. If your own version is newer, the host must update their game.

F10 followed by Enter leaves the online match. Esc cancels the prompt.

**Good to know**

- Names and appearance come from the first team in your own `Clawtillery.json`. The color depends on the slot. Saved profiles are not overwritten.
- After a disconnect, the game tries to reconnect for 45 seconds. The lobby reserves the seat for 15 seconds. Another guest can then take it. During a match, everyone waits up to 45 seconds for the guest. If the connection is lost for good, the match ends. A room opened for a rematch in advance can then be refilled with two or three people present. Everyone must agree again after a slot change. The game must keep running throughout.
- Cross-play with the browser version and host migration are not possible.

**Security for the host**

- While you are hosting, the game is publicly reachable through Tailscale Funnel on port 8443. The encrypted connection leads only to the local game. No router setup is needed.
- Tailscale’s Shields Up protection is turned off during this time. Other devices on the Tailscale network can reach the computer as far as the network rules allow.
- The game turns Shields Up on when hosting ends. After a crash, a helper process tries to close the share and turn Shields Up back on. Afterwards, check in Tailscale that Shields Up is active and the share on 8443 has ended.
- After a power failure, the game tries to turn Shields Up back on at the next launch. Then check in Tailscale that Shields Up is on.

### Switching to a new version

**First switch or manual update.** Close all instances. Extract the ZIP from a trusted source into a new folder. Before the first launch, copy your own `Clawtillery.json` from the previous game folder next to the new `ClawtilleryUE.exe`. This keeps your teams, cats, voices and settings.

**Later updates as a guest.** [Version matching in the lobby](Tools/Versionen.en.md) downloads missing data blocks, verifies the signed file manifest and carries over the local profile after the game closes. The old release remains under `Clawtillery-Vorher-…` next to the game folder. The parent folder must be writable and have room for another complete copy plus 160 MiB in reserve.

## Building the project

A distributable version requires the build account’s local Windows signing key. Read the details on [publishing and key management](Tools/Versionen.en.md#publishing) before running the packaging process. Players only need the extracted ZIP.

The original game remains separate. The game code needed for the Unreal version is included in the `runtime` directory. A short working directory such as `C:\Games\ClawtilleryUE` is a good choice. You do not need to install Node.js or npm.

1. Install Unreal Engine 5.7 or later for Windows through the [Epic Games Launcher](https://dev.epicgames.com/documentation/en-us/unreal-engine/install-unreal-engine). The current state is built with 5.7.4. The script uses the newest version it finds. For a different installation location, specify the path with `-EngineRoot`.
2. Install the [Microsoft C++ build tools for UE](https://dev.epicgames.com/documentation/en-us/unreal-engine/setting-up-visual-studio-development-environment-for-cplusplus-projects-in-unreal-engine) with MSVC 14.44 for x64, Windows SDK 10.0.26100.0 and .NET Framework SDK 4.8.
3. After cloning, run `.\Tools\Get-Node.ps1` once in PowerShell from the project folder. The script fetches the intended Node runtime with its license and verifies the checksum and publisher. Then run `Build-Windows.cmd`. For a system check only, use `.\Tools\Package-Windows.ps1 -CheckOnly` in PowerShell. The build first runs the tests, compiles the editor module, generates textures and materials in `Content/Claw` and builds the Shipping release. The import checks the inputs in `Tools/Surfaces` and generates the corresponding textures and materials when needed. Use `-ImportSurfaces` to force the import.
4. To edit the project, open it in the editor after the materials have been generated. Players should only receive the extracted contents of the timestamped `Dist/<timestamp>/Clawtillery-Win64.zip`. The ZIP file is only written once the packaged EXE passes two launch checks. The first requires 16 cats, two seconds of simulation and a visible 3D image. The second starts with the included profile template. Afterwards, test the game folder on a second Windows computer without developer tools.

Example of a custom engine path

```powershell
.\Tools\Package-Windows.ps1 -EngineRoot 'D:\Epic Games\UE_5.7'
```

## Scope

- Two to four local teams with one to four cats each. The default is four teams of four cats. The AI can control individual teams or all of them. Press F2 to choose the map, ruleset and team size. Command-line parameters are listed in [Spielen.en.txt](Tools/Spielen.en.txt).
- Online matches are for two to four people with one team each. Bots are disabled.
- The campaign under F3 contains all 32 missions. The game saves the last selected mission, the point to continue from and the missions won in the `campaign` section of `Clawtillery.json`. Press **P** to continue the campaign after a restart. After a victory, **F5** leads to the next mission. To move to another computer, take the profile file with you. Cutscenes are still missing.
- The game has 57 arsenal entries (including Skip Turn), 21 maps and 32 missions. The core modules come from the web version. [Sync-Core.cjs](Tools/Sync-Core.cjs) adds the Unreal adaptations, including the [six regional maps](Tools/Region.js), the [two maps of Hirnsdorf](Tools/Country.js), [scenery](Tools/RegionArt.js) and [simplified Low models](Tools/LowSet72.js).
- Opus 5.6 at xhigh provided the input adapter, the comparison tests and the first version of the HUD and weapon menu. Integration and corrections are included in this project.
- The UE module manages input, camera, HUD, lighting, fog, water, particles and procedural geometry. Rendering uses DX12 with Shader Model 6, TSR, Lumen and virtual shadow maps. The surfaces use 56 PNG source images, including 21 map-specific ground patterns and dedicated relief images for the base materials. The `-ClawLow` launch parameter reduces resolution and lighting cost.
- The original rules run at 60 fixed steps per game second in the included signed Node process for Windows x64. It communicates through two local pipes. The editor does not host a web page. The game release does not need a browser. Local matches work without open ports. When you host an online match, Tailscale Funnel forwards public port 8443 to the local game over WSS. The `runtime` subfolder must stay next to the `Binaries` folder in the project. The Node license is in `runtime/node/LICENSE`. The online connection uses the `ws` library under the MIT license.
- F1 opens the selection of 36 voice packs, 24 fixed voice roles, mix and pub mode. Music and effects can be controlled separately. The abbreviations are listed in [Teams.en.txt](Tools/Teams.en.txt).
- The original shaders, complex facial deformations and lip sync have not yet been fully ported to Unreal. A complete input and multiplayer test is still outstanding.

## Hardware

| Launch | Graphics |
| --- | --- |
| `ClawtilleryUE.exe` | Selected automatically on first launch. Press F1, then F1 again and choose the graphics level. The choice takes effect after a restart. Medium (`-ClawMedium`) shows the same scene as Ultra with simpler lighting. At 4K, Medium renders the game world internally at up to 1920 × 1080 pixels and Ultra at up to 94% per axis. Under high GPU load, the game may temporarily lower the internal resolution. Text and HUD stay native. |
| `Clawtillery-Nativ.cmd` | Ultra at 100% internal resolution, even in 4K. Same effect as `-ClawNative`. |
| `Clawtillery-Low.cmd` | 1080p windowed, up to 80% internal resolution, simpler shadows and no Lumen. |

All three launch options use the same profile. Use [Test-Grafik.ps1](Tools/Test-Grafik.ps1) for measurements on the target device.

When several game instances run on the same PC, the game limits additional background windows to at most 60 FPS. The first game and the active window keep their frame rate. Use `-ClawUncapped` to disable this limit for the respective window.

Earlier automated LAN matches in 4K ran on an RTX 4090, an RTX 5090 and an RX 6800. Local Unreal image checks on the RTX 4090 are available for the four new maps. An RX 6600 XT has not been measured yet. The automated matches replace neither a complete check of the controls nor an internet playtest with human players.

## Testing

See [Neu.en.txt](Tools/Neu.en.txt) for the scope of the test version. The [release checklist](Tools/Freigabe77.en.md) documents the contents and outstanding evidence. For quick feedback in the extracted game, `Fehlerbericht.cmd` creates a local text form. Nothing is uploaded.

The optional rematch test runs on loopback with standard rules using `.\runtime\node\node.exe Tools\Serie77.cjs`. `--quick` and `--crates` are available for independent rooms. `--all` includes all 21 maps in the series. `--region` plays Hirnsdorf, Graz, Castle, Weed Shop, Casa, Hdorf, B54 Hirnsdorf and Feistritztal Gas Station in the same room. `--courtyards` selects Casa and Hdorf. With `--gaps`, it instead simulates a guest dropping out for 10, 40 and 55 seconds. The `Tools\Test-Grafik.ps1` measurement supports `-MitTon` and `-DreiExplosionen`. Evaluate frame times from the moment input is enabled separately from the initial loading frames.

`.\Tools\Package-Windows.ps1 -TestsOnly` runs the match, scene transfer, voice and campaign tests in PowerShell. Unreal is not needed for this. The campaign test covers all 32 missions. The shot sequence test starts the real Windows runtime with redirected standard input and output. The map test checks camera values, geometry and position data with a virtual window size of 3840 × 2160. It does not produce rendered images.

```powershell
.\runtime\node\node.exe --no-addons Tools\Soak.cjs tavern pirates abbey
.\runtime\node\node.exe Tools\Sync-Core.cjs ..\clawtillery --check
```

The second command compares the files with the original game in the adjacent folder and checks the deviations intended for Unreal. If an error occurs before packaging, check the source and the corresponding patch file first.

When syncing the web sources, [NativeCore.cjs](Tools/NativeCore.cjs) keeps the geometry, camera projection and fur data. Unreal handles rendering and shoreline calculations. The sync omits the WebGL shaders and the browser JPEG atlas. The Windows build uses Lumen without the offline path tracer and packages files with lossless ZIP compression. The build log reports the ZIP size in bytes.

For unrendered endurance runs, there is a separate mode, `-ClawProbe -ClawFullMatch -ClawHeadlessMatch -ClawAllowFinish -ClawReviewStats -unattended -nullrhi -NoSound`. It tests the match without screen capture and does not provide valid graphics measurements. `Package-Windows.ps1 -ProbeAdapter 1` selects the DXGI adapter with index 1 only for the graphics checks during packaging. This choice is not saved.

To capture a test image, start the game with `-ClawProbe -ClawPixels -ClawSaveFrame`. In addition, `-ClawReview=setup` shows match setup, `-ClawReview=hud` the in-match display, `-ClawReview=arsenal` the weapons and `-ClawReview=book` the mission selection. With `-ClawMission=2`, the selection opens the second mission and the launch check expects its team size. The image is named `ClawProbe.png` and is located in the game’s Saved directory. Return value 42 means the check passed.

| Map | Simulation steps | Weapons fired | Winner |
| --- | ---: | ---: | --- |
| Harbor Pub | 68 208 | 106 | Team 4 |
| Paw Cove | 53 608 | 83 | Team 3 |
| Cat-hedral | 106 776 | 155 | Team 1 |

The three matches were simulated to the end at accelerated speed with four AI teams, four cats per team, medium difficulty and seed 476. The count uses the original game’s fire events.
