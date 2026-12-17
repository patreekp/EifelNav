# EifelNav

[![Latest release](https://img.shields.io/github/v/release/patreekp/EifelNav)](https://github.com/patreekp/EifelNav/releases/latest)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

**Location banner, minimap, turn-by-turn directions and quick search for the Eifel Free Roam of Assetto Corsa EVO.**

EifelNav is an open-source HUD mod that runs inside the game: no SimHub, no external overlay, no second screen.
It always tells you *where you are*: town, street and the nearest point of interest. When a destination is set in
the game's navigator, EifelNav turns the game's route into Google-Maps-style directions such as
"Turn left onto Bertrodtstraße – 130 m" or "Roundabout: exit 2".

**[⬇️ Download the latest release](https://github.com/patreekp/EifelNav/releases/latest)**, then see
[Installation](#installation).

| Turn-by-turn directions | Meeting point, night map |
|:---:|:---:|
| ![Banner, turn-by-turn card and rotating minimap in Adenau](docs/images/main.png) | ![Meeting-point pin on the north-up night map, ready to send to chat](docs/images/share.png) |
| **Quick search** | **Settings** |
| ![Search for "muhle" finding places named Mühle](docs/images/search.png) | ![Settings panel over the light map style](docs/images/settings.png) |

## Features

### Location banner
- Shows the current town (and district) and the street.
- Shows the nearest POI on a second line.
- Prefers the game's own POI and town names, so they match what the game shows.
- Long names are shortened with an ellipsis so the banner never gets wider than the map.

### Minimap
- Draws the **game's own map tiles**, which it loads at runtime from your game installation, so roads line up exactly
  with the game. No game files are copied or shipped.
- Can switch to an OpenStreetMap rendering of roads, woods, water and buildings. That map is also the fallback when
  the tiles can't be loaded.
- Shows:
  - the game's POIs, with the game's own icons and colours;
  - town names;
  - the other drivers as white arrows, and you as a red arrow;
  - the active route.
- Map style:
  - rotating or north-up;
  - speed-based auto zoom;
  - three styles for the OpenStreetMap rendering (standard, night, light).

### Turn-by-turn directions
- Reads the route set in the game's navigator.
- The card shows the next manoeuvre's icon, the distance to it, the road to take, the destination and the
  remaining distance.
- Only real junctions and roundabouts produce instructions; the many bends of the Eifel roads don't.
- The card appears in three cases:
  - when a route is set;
  - before each manoeuvre;
  - near the destination.
- The game recalculates its route all the time, so EifelNav keeps track of where the destination is, to keep the
  route's direction stable.
- The **×** on the card cancels the navigation.

### Quick search
- Searches towns, game POIs, drivers in the session and OpenStreetMap places, with suggestions while you type.
- No German keyboard needed: `muhle`, `muehle` and `mühle` all find *Mühle*, and `nurburg` finds *Nürburg*.
- Picking a result:
  - **Game POI or town**: starts the game's navigation to it.
  - **Any other place**: the game can only navigate to its own POIs and towns, so EifelNav navigates to the game point
    nearest to it and drops a pin on the exact spot. The message tells you which point it used and how far it is from
    your result.
  - **Driver**: drops a pin on the map that follows them.

### Share your position
- Click the banner to share where you are, or click any point of the map to share a meeting point.
- **SEND TO CHAT** posts a message to the game chat, such as *"I'm in Nürburg, Hauptstraße (L 93) (near Pension Daniels)"*.
- Messages in English, Italian or German.

### Controls and settings
- Controls sit on an arc band that follows the map's edge.
- Notifications close on their own, or with their **×**.
- With the minimap turned off, a single settings button stays visible, so you can always turn the map back on.
- The settings panel opens from the map:
  - map source and style;
  - layers;
  - auto zoom;
  - directions;
  - language;
  - and more.
- The HUD can be dragged anywhere, and its position is saved.

## Installation

You only need the game on Windows; there is nothing else to install.

1. Download `EifelNav-<version>.zip` from the [Releases](https://github.com/patreekp/EifelNav/releases/latest) page
   (not the "Source code" archives) and extract it anywhere.
2. Double-click **`Install EifelNav.bat`**.
3. Fully restart the game, then drive in the Eifel Free Roam.

The installer finds the game through Steam, or asks you for its folder if it can't. It then picks the right way to
install:

- **With [ACE UI App Loader](https://github.com/dreasgrech/ACEUIAppLoader)**: EifelNav is added as one of its apps.
- **Without the loader**: the installer builds `EifelNav.kspkg` in `Saved Games\ACE\mods`. The game loads HUD mods
  through its `hud.html`, which belongs to Kunos and is therefore **not** included here. The installer reads it from
  *your* game installation and adds EifelNav to it.

To update, extract the new zip and run `Install EifelNav.bat` again. To remove EifelNav, run
`Uninstall EifelNav.bat`.

> **Standalone install only:** run `Install EifelNav.bat` again after every game update, and whenever you add or remove
> other `.kspkg` mods. Either can make the game go back to its own HUD page, and EifelNav then doesn't appear.
>
> **EvoNav** also replaces `hud.html`, so it can't run together with a standalone EifelNav. If it's installed, the
> installer asks before disabling it (it is only renamed), and the uninstaller can turn it back on.

<details>
<summary>Manual installation and command-line options</summary>

- Loader app by hand: copy the contents of `ui` to
  `Saved Games\ACE\mods\uiresources\ACEUIAppLoader\eifelnav\`, and create the empty file
  `Saved Games\ACE\Video\ACEUIAppLoader-eifelnav.settingspreset`.
- Installer options:

  ```
  powershell -ExecutionPolicy Bypass -File install\installer.ps1 [-Mode auto|loader|standalone] [-Game "<AC EVO folder>"] [-Mods "<mods folder>"] [-Yes] [-Uninstall]
  ```
</details>

## Usage

The arc band under the map holds five buttons, from left to right:

| Control | Action |
|---|---|
| ☰ | Settings |
| − | Zoom out |
| Red button (centre) | Toggle rotating / north-up map |
| + | Zoom in |
| Magnifier | Quick search: type, then use ↑/↓ and Enter. Esc closes |

Other controls:

| Control | Action |
|---|---|
| Compass (top of the map) | Toggle rotating / north-up map |
| Banner | Click to share your position (green card → **SEND TO CHAT**). Drag to move the HUD |
| Map | Click to drop a meeting-point pin and share it. Click the pin again to remove it |
| × on the green directions card | Cancel the navigation |
| × on a notification | Close it |

## How it works

- **Game data.** The game's UI (Coherent Gameface) exposes the following to HUD scripts:
  - the car's position;
  - the POIs;
  - the other drivers;
  - the navigation route, as an SVG path in world coordinates.

  EifelNav reads these, and it sends the same UI commands the game's own map uses to start and cancel navigation and
  to post to the chat.
- **Map tiles.** The game ships its map as two tile pyramids, `background` and `roads`, in
  `content/tracks/eifel/generated/chart/`. Level *L* covers 512·2^*L* m per 1024-px tile. EifelNav draws the tiles at
  the level that matches the zoom, in game coordinates, so the map, your car, the POIs and the route line up exactly.
- **OpenStreetMap data.** This data provides what the game's map doesn't have:
  - town and street names for the banner;
  - the junctions used to compute the directions;
  - the searchable places;
  - the fallback map.

  `tools/build_data.py` converts it to game coordinates with a similarity transform plus a local correction field
  fitted to recorded driving lines (`tools/calibrate.py`). While you drive, a small local correction keeps the street
  names aligned with the road you're on.
- **Host layer.** `ui/eifelnav-host.js` hides the difference between loader mode and standalone mode.
- **Standalone package.** The game merges the file tables of all packages with an unstable sort and uses the first entry
  it finds for a path, so a package that replaces `hud.html` can lose to the game's own copy. The installer repeats that
  sort with the packages you have installed and picks a layout (extra entries and empty folders) that wins.

| File | Purpose |
|---|---|
| `ui/eifelnav.js` | Main app: banner, settings, search UI, navigation, alignment |
| `ui/eifelnav-map.js` | Canvas minimap: game tiles, OSM fallback, POIs, drivers, route |
| `ui/eifelnav-locate.js` | Town / street / POI lookup |
| `ui/eifelnav-guide.js` | Route → manoeuvres, progress, manoeuvre icons |
| `ui/eifelnav-search.js` | Accent- and umlaut-tolerant search |
| `ui/eifelnav-host.js` | Loader / standalone host, game commands, storage |
| `ui/eifelnav-data.js` | Generated map data (OpenStreetMap, ODbL) |
| `ui/app.json`, `ui/eifelnav.css` | Loader manifest, styles |
| `tools/build_data.py` | Downloads OSM data (Overpass) and builds `eifelnav-data.js` |
| `tools/calibrate.py` | Fits the game ↔ WGS84 alignment from recorded positions |
| `Install EifelNav.bat`, `Uninstall EifelNav.bat`, `install/installer.ps1` | Installer (PowerShell plus inline C#, no dependencies) |
| `tools/make_release.ps1` | Builds `dist/EifelNav-<version>.zip` for the Releases page |
| `tools/kspkg.py` | Lists and extracts files from `.kspkg` packages |
| `tools/preview/` | Browser preview with simulated data, README screenshots |
| `probe/` | Shared-memory reader used to collect the first calibration data |

## Development

```powershell
python tools\build_data.py                       # rebuild map data from the cached OSM extracts (--refresh to download again)
python tools\calibrate.py                        # refit the alignment from probe CSVs and "[EifelNav] trk" lines in the game logs
powershell -File tools\recalibrate.ps1           # both of the above, then install into the loader
powershell -File tools\preview\screenshots.ps1   # re-render the README screenshots in docs/images with headless Edge
powershell -File tools\make_release.ps1          # build dist\EifelNav-<version>.zip for a GitHub release
```

To work on the UI without starting the game, open `tools/preview/preview.html#main` in a browser. It runs the real UI
code with simulated game data. The browser can't read the game's files, so it draws the OpenStreetMap map. The other
scenes are `#share`, `#meet`, `#search`, `#settings` and `#nomap`. URL parameters choose the town, map style, zoom and
more, for example `preview.html?town=Adenau&style=night&north=1#meet`; the full list is at the top of `preview.html`.

The game writes the HUD's console output, including every `[EifelNav]` line, to
`%USERPROFILE%\Saved Games\ACE\Logs\`.

## Known limitations

- Navigating to another driver uses a guessed request format. If the game refuses it, EifelNav falls back to a pin
  that follows the driver.
- Directions come from the game's route geometry plus OpenStreetMap junctions. Where the game's road network
  differs from the real one, an instruction can be missing or late.
- Street names in the banner come from OpenStreetMap, so near a junction they can be off by a few metres.

## Reporting problems

Open an [issue](https://github.com/patreekp/EifelNav/issues). Please say:
- where you were driving;
- whether you use ACE UI App Loader or the standalone install.

If you can, also attach the `[EifelNav]` lines from the latest log in `%USERPROFILE%\Saved Games\ACE\Logs\`.

## Privacy

EifelNav talks only to the game: it doesn't send anything over the internet. A message reaches the game chat only when
you press **SEND TO CHAT**. The optional *"Log driving lines"* setting is **off by default**. When turned on, it
writes anonymous coordinates (no names) to the game's local log. Only `tools/calibrate.py` uses them, to improve the
alignment.

## Licence and credits

- Code: [MIT](LICENSE).
- Map data: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, available under the
  [Open Database Licence (ODbL)](https://opendatacommons.org/licenses/odbl/). `ui/eifelnav-data.js` is a derived
  database under the ODbL.
- The game's map tiles, icon font and `hud.html` are read from the user's own installation at runtime and are not
  redistributed.
- Inspired by EvoNav; no code from it is used.
- Optional host: [ACE UI App Loader](https://github.com/dreasgrech/ACEUIAppLoader) (MIT). Its documentation also explains
  how the game chooses between packages.
- Not affiliated with Kunos Simulazioni or 505 Games.
