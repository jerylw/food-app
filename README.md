# Food spots (installable phone app)

A private web app for saving food places. Works on iPhone and Android.
Everything you save stays on your phone (IndexedDB). No accounts, no server, no tracking.

## Install on your phone
- iPhone: open the link in Safari, tap Share, then "Add to Home Screen". Open it from the home screen icon from then on.
- Android: open the link in Chrome, tap the menu, then "Install app" / "Add to Home screen".

## Features
- Your own categories ("lists": add, rename, delete), shown as dropdown lists
- A round "+" button on the List tab, always in reach while you scroll: Add place or Add list
- Eaten / not eaten toggle, food photo, rating, price, city, country, notes
- Find places (OpenStreetMap search, optionally near you)
- Sort by nearest (GPS, only when you tap)
- Map of your spots, with "Locate me" (centre on you), "Follow me" (live position, only while the app is open)
  and "Drop pin" (move the map until the ring is on the place, then save a spot there)
- "Fill address from location" in the Add spot form, and "Use photo location" when a chosen photo has a GPS tag
  (the saved photo never keeps its location tag, so backups and shares do not leak it)
- Open in Google Maps, Apple Maps, plus Naver/Kakao in Korea and Amap in China (also in the map pin pop-ups)
- Korean help: each spot can keep its name in the local language; Korean names show in English letters plus a hint for
  common food words (for example 냉면: Naengmyeon, cold noodles). This is approximate and works offline. It is not a
  real translation. For menus and signs use your phone's Live Text or Google Lens.
- Backup to a file and restore

## External services used
- nominatim.openstreetmap.org: only when you press Search (your search words, and your rough location if you tick "near me"),
  or press "Fill address from location" (that spot's coordinates). At most one request a second.
- tile.openstreetmap.org: map images, only on the Map tab
Your saved list is never sent anywhere.

## Hosting
Plain static files. Upload the folder to GitHub Pages, Netlify or Cloudflare Pages (must be https for GPS and install to work).

## Updating the app
The app opens from a saved copy on the phone so it starts instantly, even on a weak connection. After you change
any file, change the `CACHE` name at the top of `sw.js` (for example `foodspots-v2` to `foodspots-v3`) before you
publish. The phone then fetches the new files in the background and switches over the next time you open the app
(close it fully and open it again).

## Your data and this repository
Your spots and photos live only on your phone. Backup files (`food-spots-backup-*.json`) are ignored by git on
purpose: never add them to the repository, because GitHub Pages sites are public.
