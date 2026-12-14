# Food spots (installable phone app)

A private web app for saving food places. Works on iPhone and Android.
Everything you save stays on your phone (IndexedDB). No accounts, no server, no tracking.

## Install on your phone
- iPhone: open the link in Safari, tap Share, then "Add to Home Screen". Open it from the home screen icon from then on.
- Android: open the link in Chrome, tap the menu, then "Install app" / "Add to Home screen".

## Features
- Your own categories (add, rename, delete), shown as dropdown lists
- Eaten / not eaten toggle, food photo, rating, price, city, country, notes
- Find places (OpenStreetMap search, optionally near you)
- Sort by nearest (GPS, only when you tap)
- Map of your spots, with "Locate me" (centre on you) and "Follow me" (live position, only while the app is open)
- Open in Google Maps, Apple Maps, plus Naver/Kakao in Korea and Amap in China
- Backup to a file and restore

## External services used
- nominatim.openstreetmap.org: only when you press Search (your search words, and your rough location if you tick "near me")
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
