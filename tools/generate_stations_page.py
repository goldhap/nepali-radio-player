#!/usr/bin/env python3
"""Generate stations.html — a static, search-engine-readable list of
every playable station, grouped by province.

Reads radios.json (repo root) and writes stations.html next to it.
Disabled stations are excluded, matching the player. Each station
links into the player with a ?station=<id> deep link.

Run:  python3 tools/generate_stations_page.py
Re-run whenever radios.json changes; output is deterministic.
"""

import html
import json
import os
import urllib.parse

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLAYER_URL = "https://radio.moklav.tokyo/"
PAGE_URL = "https://radio.moklav.tokyo/stations.html"

PROVINCES = [
    (1, "Koshi", "koshi"),
    (2, "Madhesh", "madhesh"),
    (3, "Bagmati", "bagmati"),
    (4, "Gandaki", "gandaki"),
    (5, "Lumbini", "lumbini"),
    (6, "Karnali", "karnali"),
    (7, "Sudurpashchim", "sudurpashchim"),
    ("JP", "Japan (JP)", "japan-jp"),
    (None, "Other", "other"),
]

STYLE = """
:root {
  --bg-dark: #0f172a;
  --sidebar-bg: #1e293b;
  --accent: #007aff;
  --text-primary: #f8fafc;
  --text-dim: #94a3b8;
  --glass: rgba(255, 255, 255, 0.05);
  --glass-border: rgba(255, 255, 255, 0.1);
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  background-color: var(--bg-dark);
  color: var(--text-primary);
  font-family: 'Inter', system-ui, -apple-system, sans-serif;
  line-height: 1.5;
  min-height: 100vh;
}
.wrap { max-width: 960px; margin: 0 auto; padding: 1.5rem 1rem 3rem; }
a { color: var(--accent); }
.back-link {
  display: inline-block;
  margin-bottom: 1.25rem;
  text-decoration: none;
  font-weight: 600;
}
.back-link:hover { text-decoration: underline; }
h1 { font-size: 1.75rem; margin-bottom: 0.5rem; }
.intro { color: var(--text-dim); margin-bottom: 1.5rem; }
.province-nav {
  display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 2rem;
}
.province-nav a {
  background: var(--glass);
  border: 1px solid var(--glass-border);
  border-radius: 999px;
  color: var(--text-primary);
  padding: 6px 14px;
  text-decoration: none;
  font-size: 0.9rem;
}
.province-nav a:hover { border-color: var(--accent); color: var(--accent); }
section { margin-bottom: 2.5rem; }
h2 {
  font-size: 1.25rem;
  margin-bottom: 0.75rem;
  padding-bottom: 0.4rem;
  border-bottom: 1px solid var(--glass-border);
}
h2 .count { color: var(--text-dim); font-size: 0.95rem; font-weight: 400; }
ul.stations {
  list-style: none;
  display: grid;
  grid-template-columns: 1fr;
  gap: 10px;
}
@media (min-width: 768px) {
  ul.stations { grid-template-columns: repeat(2, 1fr); }
}
ul.stations li {
  background: var(--glass);
  border: 1px solid transparent;
  border-radius: 12px;
  padding: 12px;
}
ul.stations li:hover { border-color: var(--accent); }
.station-name {
  color: var(--text-primary);
  font-weight: 600;
  text-decoration: none;
  display: block;
}
.station-name:hover { color: var(--accent); }
.station-meta { color: var(--text-dim); font-size: 0.85rem; display: block; }
footer { color: var(--text-dim); font-size: 0.85rem; margin-top: 2rem; }
""".strip()


def format_frequency(value):
    """90.0 -> '90 MHz'; 96.1 -> '96.1 MHz'."""
    return "%g MHz" % float(value)


def station_meta(station):
    parts = []
    if station.get("frequency") is not None:
        parts.append(format_frequency(station["frequency"]))
    if station.get("address"):
        parts.append(str(station["address"]))
    return " • ".join(parts)


def main():
    with open(os.path.join(REPO_ROOT, "radios.json"), encoding="utf-8") as f:
        radios = json.load(f)

    playable = [s for s in radios if not s.get("disabled")]
    total = len(playable)

    groups = []
    for key, name, slug in PROVINCES:
        if key is None:
            members = [s for s in playable if s.get("province") not in (1, 2, 3, 4, 5, 6, 7, "JP")]
        else:
            members = [s for s in playable if s.get("province") == key]
        if members:
            groups.append((name, slug, members))

    description = (
        "Browse all %d radio stations streaming live online — Nepali stations "
        "grouped by province, plus a Japan (JP) section. Tap any station to "
        "listen free on Nepali Radio Online." % total
    )

    out = []
    out.append("<!DOCTYPE html>")
    out.append('<html lang="en">')
    out.append("<head>")
    out.append('  <meta charset="UTF-8" />')
    out.append('  <meta name="viewport" content="width=device-width, initial-scale=1.0" />')
    out.append("  <title>All Nepali Radio Stations — Full List | Nepali Radio Online</title>")
    out.append('  <meta name="description" content="%s" />' % html.escape(description, quote=True))
    out.append('  <link rel="canonical" href="%s" />' % PAGE_URL)
    out.append('  <meta name="theme-color" content="#0f172a" />')
    out.append("  <style>")
    out.append(STYLE)
    out.append("  </style>")
    out.append("</head>")
    out.append("<body>")
    out.append('  <div class="wrap">')
    out.append('    <a class="back-link" href="%s">📻 Open the radio player</a>' % PLAYER_URL)
    out.append("    <h1>All Nepali Radio Stations</h1>")
    out.append(
        '    <p class="intro">%d Nepali radio stations, streaming live and free. '
        "Pick a station to open it in the player, ready to play.</p>" % total
    )

    out.append('    <nav class="province-nav" aria-label="Provinces">')
    for name, slug, members in groups:
        out.append('      <a href="#%s">%s (%d)</a>' % (slug, html.escape(name), len(members)))
    out.append("    </nav>")

    for name, slug, members in groups:
        out.append('    <section id="%s">' % slug)
        out.append(
            '      <h2>%s <span class="count">%d stations</span></h2>'
            % (html.escape(name), len(members))
        )
        out.append('      <ul class="stations">')
        for station in members:
            href = PLAYER_URL + "?station=" + urllib.parse.quote(str(station["id"]), safe="")
            out.append("        <li>")
            out.append(
                '          <a class="station-name" href="%s">%s</a>'
                % (html.escape(href, quote=True), html.escape(str(station["name"])))
            )
            meta = station_meta(station)
            if meta:
                out.append('          <span class="station-meta">%s</span>' % html.escape(meta))
            out.append("        </li>")
        out.append("      </ul>")
        out.append("    </section>")

    out.append("    <footer>")
    out.append(
        '      <p>Part of <a href="%s">Nepali Radio Online</a> — free live Nepali radio, no sign-up.</p>'
        % PLAYER_URL
    )
    out.append("    </footer>")
    out.append("  </div>")
    out.append(
        '    <script data-goatcounter="https://radio.stats.moklav.tokyo/count" '
        'async src="https://radio.stats.moklav.tokyo/count.js"></script>'
    )
    out.append("</body>")
    out.append("</html>")

    out_path = os.path.join(REPO_ROOT, "stations.html")
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")

    print("wrote %s: %d playable stations in %d province groups" % (out_path, total, len(groups)))
    for name, slug, members in groups:
        print("  %-14s %d" % (name, len(members)))


if __name__ == "__main__":
    main()
