# YUMMIZZ (installable phone app)

A private web app for saving food places. Works on iPhone and Android.
Everything you save stays on your phone (IndexedDB). No accounts, no server, no tracking.

## What is in this folder

```
food app/
  docs/        THE APP. This folder is what gets published (GitHub only allows "docs" or the top level).
    index.html, sw.js, manifest.webmanifest
    js/        logic.js (the thinking: cleaning data, links, distances, backups)  app.js (the screen)
    css/       style.css
    icons/     the home-screen icons
    vendor/    the map library (Leaflet), bundled so nothing is loaded from other websites
  tests/       THE CHECKER. Separate from the app: it tests the app from the outside (see below).
  tools/       Helper scripts for Windows: start-app.bat, check.bat, stamp.bat
  README.md    this file
```

## Install on your phone
- iPhone: open the link in Safari, tap Share, then "Add to Home Screen". Open it from the home screen icon from then on.
- Android: open the link in Chrome, tap the menu, then "Install app" / "Add to Home screen".

## How the app works
- The **map is the main page**. Your lists sit behind it: the three boxes at the bottom (Saved / To try / Eaten) and the
  "Lists" button slide the lists up over the map. Each box opens the lists already filtered to what it counts.
- **Three ways to put a spot on the map**
  1. "Pin my location": the phone suggests where you are (with how accurate it thinks it is). Check the ring, move the map
     if it is off, then press "Use this spot". Nothing is saved until you press Save in the form.
  2. Press and hold the map (right-click on a computer): the spot you pressed moves under the ring, then confirm.
  3. "Drop pin": move the map until the ring is on the place, then confirm.
- "Locate me" shows your blue dot once. There is no live tracking.
- Spots: name, category, city, country, address, position, 1-5 stars, price, notes, optional Google Maps link, eaten
  tick, photo (shrunk to 1400 px, saved without its location tag).
- The map starts with **no pins**. Pick a list in the "Pins" menu above the map and it shows that list's 10 spots
  nearest the middle of the map ("Show 10 more" adds more). A spot you just saved, or "See on my map", gets a pin on
  its own. This keeps a crowded area from becoming a wall of pins.
- **Import from Google Maps** (Menu, or the Find places tab): Google does not let apps read your saved places, but you
  can export them from takeout.google.com ("Saved" and "Maps (your places)"). Pick the `.csv` files (one per Google
  list) and/or `Saved Places.json`. Each Google list becomes a list here. Files are read on the phone, nothing is
  uploaded, and importing the same files again adds nothing twice. Google's list CSVs often have no coordinates, so
  those spots appear in your lists but only get pins once you open them in Google Maps and paste the link, or edit them.
- Each saved spot shows three buttons: the **eaten tick**, **Directions** (opens the individual maps: your own map,
  Google, Google directions, Apple, plus Naver/Kakao in Korea and Amap in China) and **Settings** (Share, Edit).
- "Fill address from location" and "Use photo location" help fill in the form.
- Find places (OpenStreetMap search, optionally near you). Small stalls can be missing: add them by pin or by hand.
- Sort by nearest (GPS, only when you tap).
- Korean help: each spot can keep its name in the local language. Korean names show in English letters plus a hint for
  common food words (냉면: Naengmyeon, cold noodles). This is approximate, works offline, and is not a real translation.
  For menus and signs use your phone's Live Text or Google Lens.
- Share one spot (name, address, map link; never your notes), backup to a file, restore from a file.

## External services used
- nominatim.openstreetmap.org: only when you press Search, or "Fill address from location". It receives what you typed
  (or two coordinates), and your rough position only if you tick "near me". At most one request a second.
- tile.openstreetmap.org: the map pictures, which load when the app opens.
- Google / Apple / Naver / Kakao / Amap: only when you tap their buttons. Those open in their own app or site.
Your saved list is never sent anywhere.

## Publishing (GitHub Pages)
In the repository: Settings, Pages, "Deploy from a branch", branch `main`, folder **`/docs`**.
The site address stays `https://<your-name>.github.io/food-app/`.

**After changing any file in `docs/`, run `tools\stamp.bat` before you commit.** It writes a short version code into
`docs/sw.js` (made from the files themselves). Phones see the new code, fetch the new files in the background and switch
over the next time the app is opened. If you forget, the checker fails and tells you.

## The checker (`tests/`)
Double-click `tools\check.bat`. It starts a small web server that only your own computer can reach, opens the checker
page, and runs about 140 checks in a few seconds. A green banner means everything passed; red groups show what failed.
- **Logic**: known answers (distances, links, Korean reading, GPS tags read from a hand-built photo), hostile and random
  junk (fixed seed, so a failure can be repeated), and "do it twice, same result" checks (cleaning a record again, restoring
  the same backup again, saving again, ticking then unticking, sorting again).
- **Files**: every file is present and listed for offline use, the version code is current, the security policy has not
  been loosened, the code only names the websites it is allowed to talk to, no tracking or remote-code tricks.
- **The real app**: opened in a hidden frame with a throw-away database (`foodspots-test-...`, never your real one), with
  the phone's position and the network faked: adding, editing, double-tapping Save, lists, backup and restore round trip,
  all three pin methods, what is sent to OpenStreetMap, hostile text, damaged storage, photos.
Run it after every change. It cannot test a real GPS, the iPhone share sheet, or a real phone being offline: try those by hand.

## Running it from a computer or a USB stick
Copy the whole folder anywhere (a USB stick is fine) and double-click `tools\start-app.bat` (Windows). It serves the
`docs` folder on `http://localhost:8765` and opens it. A phone cannot do this: use the GitHub link on a phone.
Your spots are stored by the browser on the device you use, **not in the folder**. To move spots between devices use
Settings, "Save backup file", and "Restore from backup" on the other one. Restoring only adds and updates, never deletes.

## Your data and this repository
Your spots and photos live only on your phone. Backup files (`yummizz-backup-*.json`, and older `food-spots-backup-*.json`
ones, which still restore fine) are ignored by git on purpose: never add them to the repository, because GitHub Pages
sites are public.

The app used to be called "Food spots". Inside, the storage is still named `foodspots` on purpose: renaming it would
hide the spots already saved on a phone.
