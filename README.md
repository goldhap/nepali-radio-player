<p align="center">
  <img src="assets/banner.svg" alt="Nepali Radio — listen live to Nepali FM stations" width="100%">
</p>

<p align="center">
  <strong>📻 नेपाली रेडियो संग्रह | Nepali Radio Online — listen live, free, in your browser.</strong><br>
  No account, no sign-up, no app-store download. Just open it and press play.
</p>

<p align="center">
  <a href="https://radio.moklav.tokyo"><img alt="Live site: radio.moklav.tokyo" src="https://img.shields.io/badge/live-radio.moklav.tokyo-brightgreen"></a>
  <img alt="305 playable stations" src="https://img.shields.io/badge/stations-305%20playable-orange">
  <img alt="All 7 provinces" src="https://img.shields.io/badge/provinces-all%207-blue">
  <img alt="PWA installable" src="https://img.shields.io/badge/PWA-installable-purple">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green">
</p>

Nepali Radio is a lightweight web player for FM stations from across Nepal —
made for Nepalis at home and abroad who just want to hear home. It lists
**589 stations, of which 305 are currently playable**; the rest are kept in
the directory as disabled until a working stream is found for them. Streams
belong to the stations themselves, so any single station can go offline at
any time — if one doesn't play, try another and please
[report it](#-contributing).

**▶️ Listen now: [radio.moklav.tokyo](https://radio.moklav.tokyo)**

## 📸 Screenshot

<p align="center">
  <img src="docs/screenshots/live-dhaka-loom.png" alt="Nepali Radio live site in the Dhaka Loom theme — station grid, search, recently played and the player bar" width="720">
</p>

<p align="center"><em>The live site in the Dhaka Loom theme: search, recently played, station grid and player bar.</em></p>

## ✨ Features

- **305 playable stations** (589 listed) from **all 7 provinces** of Nepal,
  each with its frequency and place.
- **Five Nepal-inspired themes** — Himal Atlas, Patrika, Valley Vinyl,
  Dhaka Loom and Sajha Ticket. Your choice is remembered on your device, and
  switching themes never interrupts playback, favorites, volume or EQ.
- **Search** by station name or place, plus a **province filter** — on mobile
  a compact search row stays pinned while you scroll, with filters one tap
  away.
- **Favorites & Recently Played** — heart a station to keep it close; your
  recent stations are one tap from the home screen.
- **Equalizer and sleep timer** for comfortable late-night listening.
- **Installable PWA** — add it to your home screen and it opens like an app
  (see [Install as an app](#-install-as-an-app-pwa)).
- **Station deep-links** — share a link that opens the player with a station
  already selected (see [Deep-links](#-station-deep-links)).
- **Station directory page** — every playable station listed by province at
  [radio.moklav.tokyo/stations.html](https://radio.moklav.tokyo/stations.html).
- **Mobile + desktop** — comfortable on a phone, a tablet or a computer,
  with keyboard-accessible controls.

## 🎧 How to use

1. Open **[radio.moklav.tokyo](https://radio.moklav.tokyo)** in any modern
   browser.
2. **Search** for a station or place, or tap the filter icon and pick a
   **province**.
3. Tap a station card — it starts playing in the player bar at the bottom.
   Use the play/pause and previous/next buttons there.
4. Tap the **♥ heart** on any station to save it under **Favorites**.
5. Tap **Themes** (top right) to switch between Himal Atlas, Patrika,
   Valley Vinyl, Dhaka Loom and Sajha Ticket.
6. Open the player controls for the **equalizer** and **sleep timer**.

That's it — no account, nothing to configure.

## 📱 Install as an app (PWA)

Nepali Radio is a Progressive Web App, so you can install it straight from
the browser:

- **Android (Chrome):** open the site → menu **⋮** → **Add to Home screen**
  (or **Install app** if offered) → **Install**.
- **iPhone / iPad (Safari):** open the site → **Share** button →
  **Add to Home Screen** → **Add**.
- **Desktop (Chrome / Edge):** open the site → click the **install icon**
  in the address bar → **Install**.

It then launches full-screen from your home screen or dock, like a native
app. Listening still needs an internet connection — it's live radio.

## 🔗 Station deep-links

Share a link that opens the player with one station already selected
(it doesn't autoplay — the listener presses play):

```
https://radio.moklav.tokyo/?station=<station-id>
```

Example — Ujyaalo Radio Network:

```
https://radio.moklav.tokyo/?station=Y_OOEauq-U3AB9GcRyuee
```

Station IDs are the `id` field of each entry in
[`radios.json`](radios.json).

## 🗂 Station directory

[stations.html](https://radio.moklav.tokyo/stations.html) lists all 305
playable stations grouped by province — handy for browsing, sharing, and
search engines. It's generated from `radios.json` with
`tools/generate_stations_page.py`.

## 🎨 Themes

| Theme | Feel |
|---|---|
| **Himal Atlas** | Dark teal topographic-map look |
| **Patrika** | Light cream newspaper — "The Daily Dial" |
| **Valley Vinyl** | Dark, warm, with a big vinyl record |
| **Dhaka Loom** | Deep plum woven-dhaka pattern (shown above) |
| **Sajha Ticket** | Teal bus-ticket nostalgia |

Pick one from the **Themes** button; the choice is saved on your device.

## 🛠 Run locally (for developers)

No build step, no dependencies — it's plain HTML, CSS and JavaScript.

```bash
git clone https://github.com/goldhap/nepali-radio-player.git
cd nepali-radio-player
python3 -m http.server 8080
```

Then open <http://localhost:8080> in your browser.

> **Playback note:** on the live site, streams are routed through a
> same-origin proxy (`/radio-stream`) so stations play reliably in the
> browser. That proxy is part of the live deployment, not this repo — so
> when you run the files locally (or on static hosting like GitHub Pages),
> the interface works but some stations may not play. For full playback,
> use [radio.moklav.tokyo](https://radio.moklav.tokyo).

### Project structure

```
index.html          Player page
stations.html       Station directory (generated, by province)
radios.json         Station data — 589 entries, 305 playable
script.js           Player logic (search, favorites, EQ, sleep timer…)
style.css           Base styles
themes.css/.js      The five Nepal-inspired themes
sw.js               Service worker (PWA / offline shell)
site.webmanifest    PWA manifest
offline.html        Offline fallback page
tools/              generate_stations_page.py
assets/             README banner
docs/screenshots/   Screenshots used in this README
```

### Adding or fixing a station

Stations live in [`radios.json`](radios.json). Each entry looks like:

```json
{
  "id": "Y_OOEauq-U3AB9GcRyuee",
  "name": "Ujyaalo Radio Network",
  "streamUrl": "https://stream-151.zeno.fm/h527zwd11uquv",
  "frequency": 90.0,
  "address": "Ujyaalo Ghar (Behind Central Zoo), Lalitpur - 4, Shanti Chowk, Jawalakhel",
  "province": 3
}
```

- `province` is 1–7 (Koshi, Madhesh, Bagmati, Gandaki, Lumbini, Karnali,
  Sudurpashchim).
- Entries with `"disabled": true` are listed but not playable — that's how
  the 284 stations without a working stream are kept. If you find a working
  stream for one, remove `disabled`, fix `streamUrl`, and it becomes
  playable.
- After changing station data, regenerate the directory page:
  `python3 tools/generate_stations_page.py`.

## 🤝 Contributing

Know a Nepali station that's missing, or found a working stream for a
disabled one? Open an issue or pull request with:

- station name and frequency,
- district / province,
- the stream URL (please check it actually plays first).

Bug reports are welcome too — say which station, which browser/device, and
what happened. Code contributions: fork, branch, make the change, and open a
pull request. Keep it lightweight — no build step, no frameworks.

## ❓ Troubleshooting

- **A station won't play / says offline:** the station's own stream is
  probably down right now. Try another station, and try again later. If it
  stays broken, [open an issue](#-contributing) so it can be fixed or
  disabled.
- **The site looks old after an update:** the PWA caches the app shell.
  Close the tab/app completely and reopen it; if needed, hard-refresh
  (Ctrl/Cmd + Shift + R).
- **Playback works on the live site but not from a local copy:** that's the
  proxy note above — local/static copies can't route every stream.

## 📄 License

[MIT](LICENSE) — free to use, modify and share. Station names, logos and
streams belong to their respective stations.

---

<p align="center">
  Made with ❤️ for Nepalis everywhere · <a href="https://radio.moklav.tokyo">radio.moklav.tokyo</a>
</p>
