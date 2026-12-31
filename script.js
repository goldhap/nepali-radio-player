/**
 * Nepali Radio Player - Core Logic
 * Includes: Web Audio API Equalizer (+ presets), Proxy Stream Support, Media Session API,
 * Favorites, Recently Played, Province Filter, Sleep Timer, Shuffle, Share,
 * Stream error auto-skip and Keyboard Shortcuts.
 * All personal state (favorites / recent / last station) lives in localStorage only.
 */

let searchInput, stationsDiv, player, playPauseBtn, nextBtn, prevBtn;
let nowPlayingName, nowPlayingLocation, mainLogo;
let provinceFilter, favoritesToggle, recentSection, recentDiv;
let shuffleBtn, shareBtn, sleepTimerSelect, sleepTimerStatus;
let stationCountEl;
let miniPlayer, miniLogo, miniName, miniMeta, miniPlayIcon;
let radios = [];
let currentStation = null;
let playbackState = "idle";

// --- FEATURE STATE ---
const PROVINCE_NAMES = {
  1: "Koshi", 2: "Madhesh", 3: "Bagmati", 4: "Gandaki",
  5: "Lumbini", 6: "Karnali", 7: "Sudurpashchim", JP: "Japan (JP)"
};
const LS_FAVORITES = "nrp-favorites";
const LS_RECENT = "nrp-recent";
const LS_LAST = "nrp-last-station";
const MAX_RECENT = 10;
const MAX_STREAM_FAILURES = 5;

let favorites = new Set(loadJSON(LS_FAVORITES, []));
let recentIds = loadJSON(LS_RECENT, []);
// Current list view: "all" | "favorites" | "recent" — driven by the
// mobile bottom tab bar (Spotify-style) and mirrored by the header
// Favorites toggle. showFavoritesOnly is derived from it.
let listView = "all";
let showFavoritesOnly = false;
// True while search / province / favorites filtering is active. In that
// state the Recently Played section hides and the main list shows every
// match, so a station still appears exactly once on screen.
let listFilterActive = false;

// --- CHUNKED LIST RENDERING ---
// All ~590 cards in the DOM at once made scrolling janky on phones.
// The list now renders in chunks: the first chunk paints immediately
// and an IntersectionObserver sentinel appends the next chunk as the
// user scrolls near the bottom, so the full list is still reachable by
// scrolling alone while the live DOM stays small.
const LIST_CHUNK_SIZE = 60;
let currentFilteredList = [];
let renderedCardCount = 0;
let listObserver = null;

// --- STREAM ERROR / AUTO-SKIP STATE ---
let consecutiveFailures = 0;
let lastFailedKey = "";
let lastFailedAt = 0;

// --- SLEEP TIMER STATE ---
let sleepTimeoutId = null;
let sleepIntervalId = null;
let sleepEndAt = null;

// --- EQ & WEB AUDIO VARIABLES ---
let audioCtx, source, bassFilter, midFilter, trebleFilter, gainNode, analyserNode;
// Volume lives in the Web Audio graph (GainNode), not in player.volume:
// iOS Safari ignores programmatic changes to an <audio> element's volume
// (hardware buttons only), but gain applied inside the graph always works.
// currentVolume is the single source of truth for the slider position.
let currentVolume = 0.8;
let webAudioFailed = false;
let audioError = "";
let isAudioContextInitialized = false;

const EQ_PRESETS = {
  flat:  { bass: 0,  mid: 0, treble: 0 },
  bass:  { bass: 6,  mid: 0, treble: 2 },
  vocal: { bass: -2, mid: 5, treble: 3 },
  music: { bass: 4,  mid: 2, treble: 5 }
};

// --- SMALL HELPERS ---
function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch (e) {
    return fallback;
  }
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    /* storage unavailable (private mode etc.) - feature just won't persist */
  }
}

function escapeHtml(text) {
  return String(text == null ? "" : text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Stations the user is allowed to see/play (existing `disabled` flag respected). */
function playableRadios() {
  return radios.filter(s => !s.disabled);
}

function findStation(id) {
  return playableRadios().find(s => s.id === id) || null;
}

/**
 * Human readable station meta from the real radios.json fields.
 * e.g. "96.1 FM • Pulchowk, Lalitpur" (replaces the old non-existent
 * station.location field, which always fell back to "Nepal").
 */
function formatStationMeta(station) {
  if (!station) return "Nepal";
  const parts = [];
  if (station.frequency) parts.push(`${station.frequency} FM`);
  if (station.prefecture) parts.push(`📍 ${station.prefecture}`, "Japan");
  else if (station.address) parts.push(station.address);
  else if (station.province && PROVINCE_NAMES[station.province]) {
    parts.push(PROVINCE_NAMES[station.province]);
  }
  return parts.length ? parts.join(" • ") : "Nepal";
}

/**
 * Initializes the Audio Context and EQ Filter Chain
 * Mandatory to run after a user gesture (click)
 */
function initEqualizer() {
  if (isAudioContextInitialized) return;

  try {
    // 1. Initialize Context
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();

    // 2. Create Source from <audio> element
    // Ensure the audio element has crossOrigin set to "anonymous" in HTML or via JS
    player.crossOrigin = "anonymous";
    source = audioCtx.createMediaElementSource(player);
    // From this line the element is routed into the graph. Mark the
    // graph as initialized NOW: if anything below ever threw, a retry
    // would call createMediaElementSource again on an already-routed
    // element, which throws InvalidStateError and poisons the fallback.
    isAudioContextInitialized = true;

    // 3. Create EQ Filters
    // Bass (Lowshelf: frequencies below 200Hz)
    bassFilter = audioCtx.createBiquadFilter();
    bassFilter.type = "lowshelf";
    bassFilter.frequency.value = 200;

    // Mid (Peaking: frequencies around 1000Hz)
    midFilter = audioCtx.createBiquadFilter();
    midFilter.type = "peaking";
    midFilter.frequency.value = 1000;
    midFilter.Q.value = 1;

    // Treble (Highshelf: frequencies above 3000Hz)
    trebleFilter = audioCtx.createBiquadFilter();
    trebleFilter.type = "highshelf";
    trebleFilter.frequency.value = 3000;

    // 4. Volume GainNode (this is what makes the volume slider work on
    // iPhone, where <audio>.volume is read-only for web pages)
    gainNode = audioCtx.createGain();
    gainNode.gain.value = currentVolume;

    // Analyser at the end of the chain: lets the status line verify
    // that audio samples are REALLY flowing through the EQ graph.
    analyserNode = audioCtx.createAnalyser();
    analyserNode.fftSize = 256;

    // 5. Connect the Chain: Source -> Bass -> Mid -> Treble -> Gain -> Analyser -> Speakers
    source.connect(bassFilter);
    bassFilter.connect(midFilter);
    midFilter.connect(trebleFilter);
    trebleFilter.connect(gainNode);
    gainNode.connect(analyserNode);
    analyserNode.connect(audioCtx.destination);

    // The graph now owns the volume; keep the element itself at full so
    // the two never multiply on browsers that honor both.
    try { player.volume = 1; } catch (e) { /* iOS: read-only, harmless */ }

    // Apply whatever the sliders currently show (e.g. a preset chosen
    // before the first play), so preset/manual choices are never lost.
    applySliderValuesToFilters();

    console.log("Audio Pipeline Connected");
  } catch (e) {
    webAudioFailed = true;
    audioError = (e && e.name) || "Error";
    console.warn("Web Audio API blocked or not supported:", e);
    // Fallback: drive the element directly (works everywhere except iOS).
    try { player.volume = currentVolume; } catch (err) { /* ignore */ }
  }
}

/**
 * Set playback volume (0..1) from any control. Routes through the
 * GainNode when the Web Audio graph is live; otherwise falls back to
 * the element's own volume. Also wakes the AudioContext — iOS parks it
 * in 'suspended'/'interrupted' and a parked context means a silent EQ.
 */
function setVolume(value) {
  const v = Math.min(1, Math.max(0, Number(value) || 0));
  currentVolume = v;
  if (gainNode) {
    gainNode.gain.value = v;
  } else if (!isAudioContextInitialized || webAudioFailed) {
    try { player.volume = v; } catch (e) { /* iOS read-only */ }
  }
  ensureAudioRunning();
}

/** Create (once) and resume the AudioContext; safe to call on any tap. */
function ensureAudioRunning() {
  initEqualizer();
  if (audioCtx && audioCtx.state !== "running") {
    const p = audioCtx.resume();
    if (p && p.catch) p.catch(() => { /* needs a user gesture; next tap retries */ });
  }
  updateAudioDiag();
}

/** Resume an existing context without creating one (plain page taps). */
function resumeAudioIfExists() {
  if (audioCtx && audioCtx.state !== "running") {
    const p = audioCtx.resume();
    if (p && p.catch) p.catch(() => { /* ignore */ });
  }
  updateAudioDiag();
}

/**
 * Small status line in the Tune panel showing the audio engine's real
 * state — turns "the EQ does nothing" into a readable diagnosis.
 */
function updateAudioDiag() {
  const el = document.getElementById("audioDiag");
  if (!el) return;
  let text;
  if (webAudioFailed) {
    text = "🔊 Engine: FAILED (" + (audioError || "error") + ") — direct sound, EQ/volume limited";
  } else if (!audioCtx) {
    text = "🔊 Engine: not started yet — play a station first";
  } else {
    const vol = gainNode ? Math.round(gainNode.gain.value * 100) + "%" : "element";
    text = "🔊 Engine: " + audioCtx.state + " • EQ connected • Volume: " + vol;
    // Ground truth while a station is audible: are samples actually
    // passing through the graph? If a browser ever routes the audio
    // around the graph, the analyser stays silent and we say so
    // instead of claiming the EQ works when it cannot.
    if (analyserNode && player && !player.paused && player.readyState >= 2) {
      const buf = new Uint8Array(analyserNode.fftSize);
      analyserNode.getByteTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) {
        const d = Math.abs(buf[i] - 128);
        if (d > peak) peak = d;
      }
      text += peak > 1 ? " • Signal: YES ✓" : " • Signal: NO — browser bypass, use hardware volume";
    }
  }
  el.textContent = text;
}

function applySliderValuesToFilters() {
  const bass = document.getElementById("bassSlider");
  const mid = document.getElementById("midSlider");
  const treble = document.getElementById("trebleSlider");
  if (bassFilter && bass) bassFilter.gain.value = Number(bass.value);
  if (midFilter && mid) midFilter.gain.value = Number(mid.value);
  if (trebleFilter && treble) trebleFilter.gain.value = Number(treble.value);
}

/** Set the three EQ bands (filters + slider positions) in one go. */
function setEQ(bass, mid, treble) {
  const bassSlider = document.getElementById("bassSlider");
  const midSlider = document.getElementById("midSlider");
  const trebleSlider = document.getElementById("trebleSlider");
  if (bassSlider) bassSlider.value = bass;
  if (midSlider) midSlider.value = mid;
  if (trebleSlider) trebleSlider.value = treble;
  if (bassFilter) bassFilter.gain.value = bass;
  if (midFilter) midFilter.gain.value = mid;
  if (trebleFilter) trebleFilter.gain.value = treble;
}

function applyPreset(name) {
  const preset = EQ_PRESETS[name];
  if (!preset) return;
  setEQ(preset.bass, preset.mid, preset.treble);
  document.querySelectorAll(".preset-btn").forEach(btn => {
    const active = btn.dataset.preset === name;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

function clearPresetHighlight() {
  document.querySelectorAll(".preset-btn").forEach(btn => {
    btn.classList.remove("active");
    btn.setAttribute("aria-pressed", "false");
  });
}

/**
 * Helper: Routes ALL streams through our own VPS proxy, same-origin
 * (/radio-stream), so the identical build works on every host that
 * serves it (radio.moklav.tokyo and nepali-radio.duckdns.org). The
 * proxy re-serves every stream with CORS headers, so the Web Audio
 * EQ/volume graph works on every station — including HTTPS stations
 * whose own servers send no Access-Control-Allow-Origin (e.g.
 * Image FM) and plain-HTTP stations that would otherwise hit Mixed
 * Content blocks. (Replaced the old Render proxy, which only handled
 * HTTP streams and had cold starts.)
 *
 * GitHub Pages exception (restored 2026-11-22 at the owner's request):
 * Pages has no /radio-stream of its own, so the Pages copy keeps the
 * pre-2025-11-15 routing — plain-HTTP streams go through the legacy
 * Render proxy (it only accepts HTTP URLs), HTTPS streams play
 * direct. The VPS hosts are unaffected.
 */
const STREAM_PROXY = "/radio-stream?url=";
const LEGACY_PROXY = "https://proxy-b9u6.onrender.com/radio-stream?url=";
const ON_GITHUB_PAGES = location.hostname === "goldhap.github.io";
function getSafeStreamUrl(url) {
  if (!url) return "";
  if (url.startsWith(STREAM_PROXY)) return url;
  if (ON_GITHUB_PAGES) {
    return url.startsWith("http://")
      ? LEGACY_PROXY + encodeURIComponent(url)
      : url;
  }
  return STREAM_PROXY + encodeURIComponent(url);
}

/**
 * Touch-warm (2026-12-26): touching/hovering a station card asks
 * the proxy to start that station's shared hub early, so the play
 * tap right after is instant even for a cold station. The warm
 * call carries no audio and does not count as a stream start.
 * Debounced per station; skipped on GitHub Pages (no hub there).
 */
const warmedAt = new Map();
function warmStation(station) {
  if (ON_GITHUB_PAGES || !station || !station.streamUrl) return;
  const now = Date.now();
  if (now - (warmedAt.get(station.id) || 0) < 30000) return;
  warmedAt.set(station.id, now);
  fetch("/radio-warm?url=" + encodeURIComponent(station.streamUrl), {
    keepalive: true,
  }).catch(() => {});
}

// --- FAVORITES / RECENT ---
function toggleFavorite(station, event) {
  if (event) event.stopPropagation();
  if (favorites.has(station.id)) favorites.delete(station.id);
  else favorites.add(station.id);
  saveJSON(LS_FAVORITES, [...favorites]);
  renderStations();
  renderRecent();
  syncNpFavBtn();
}

/** Keep the Now Playing "Favorite" button in step with the current station. */
function syncNpFavBtn() {
  const btn = document.getElementById("npFavBtn");
  if (!btn) return;
  const isFav = !!(currentStation && favorites.has(currentStation.id));
  btn.setAttribute("aria-pressed", isFav ? "true" : "false");
  const icon = btn.querySelector("i");
  if (icon) icon.className = (isFav ? "fas" : "far") + " fa-heart";
  const label = document.getElementById("npFavLabel");
  if (label) label.textContent = isFav ? "Favorited" : "Favorite";
}

/** Switch the station list between Home / Favorites / Recent views. */
function setListView(view) {
  listView = view;
  showFavoritesOnly = view === "favorites";
  document.querySelectorAll(".tab-btn").forEach(b => {
    const active = b.dataset.view === view;
    b.classList.toggle("active", active);
    b.setAttribute("aria-pressed", String(active));
  });
  if (favoritesToggle) {
    favoritesToggle.classList.toggle("active", showFavoritesOnly);
    favoritesToggle.setAttribute("aria-pressed", showFavoritesOnly ? "true" : "false");
  }
  renderStations();
}

function rememberStation(station) {
  recentIds = [station.id, ...recentIds.filter(id => id !== station.id)].slice(0, MAX_RECENT);
  saveJSON(LS_RECENT, recentIds);
  try { localStorage.setItem(LS_LAST, station.id); } catch (e) { /* ignore */ }
  renderRecent();
}


/**
 * Station logo with fallback chain: local ./logo/<id>.jpg first
 * (Nepali stations), then the station's own logo URL when present
 * (JP stations carry a `logo` favicon URL from Radio Browser /
 * station homepage — hotlinked, not copied), then default.jpg.
 */
function setStationLogo(img, station) {
  if (!img || !station) return;
  const remote = station.logo || "";
  img.dataset.logoStage = "local";
  img.onerror = () => {
    if (img.dataset.logoStage === "local" && remote) {
      img.dataset.logoStage = "remote";
      img.src = remote;
    } else {
      img.onerror = null;
      img.src = station.province === "JP" ? "./logo/jp-default.svg" : "./logo/default.jpg";
    }
  };
  img.src = `./logo/${station.id}.jpg`;
}

/** Build one station card (shared by the main list and Recently Played). */
function buildStationCard(station, extraClass) {
  const div = document.createElement("div");
  div.className = "station-card" + (extraClass ? " " + extraClass : "");
  div.dataset.stationId = station.id;
  if (currentStation && currentStation.id === station.id) div.classList.add("active");

  const isFav = favorites.has(station.id);
  const freqBadge = station.frequency ? `<span class="freq-badge">${escapeHtml(String(station.frequency))} FM</span>` : "";
  const prefBadge = station.prefecture ? `<span class="freq-badge">📍 ${escapeHtml(station.prefecture)}</span>` : "";
  const locText = station.prefecture ? "Japan" : (station.address || (station.province && PROVINCE_NAMES[station.province]) || "Nepal");
  const selectBtn = document.createElement("button");
  selectBtn.type = "button";
  selectBtn.className = "station-select";
  selectBtn.setAttribute("aria-label", `Play ${station.name}`);
  selectBtn.innerHTML = `
    <img alt="" loading="lazy" decoding="async">
    <span class="station-card-info">
      <span class="name">${escapeHtml(station.name)}</span>
      <span class="location">${freqBadge}${prefBadge}<span class="loc-text">${escapeHtml(locText)}</span></span>
    </span>
    <span class="eq-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
  `;
  setStationLogo(selectBtn.querySelector("img"), station);
  selectBtn.addEventListener("click", () => playStation(station));
  div.appendChild(selectBtn);
  // Touch-warm: finger down / mouse hover starts the hub early.
  div.addEventListener("pointerdown", () => warmStation(station), { passive: true });
  div.addEventListener("mouseenter", () => warmStation(station));

  const favBtn = document.createElement("button");
  favBtn.type = "button";
  favBtn.className = "fav-btn" + (isFav ? " favorited" : "");
  favBtn.innerHTML = `<i class="${isFav ? "fas" : "far"} fa-heart"></i>`;
  favBtn.setAttribute("aria-pressed", isFav ? "true" : "false");
  favBtn.setAttribute("aria-label", isFav
    ? `Remove ${station.name} from favorites`
    : `Add ${station.name} to favorites`);
  favBtn.addEventListener("click", (e) => toggleFavorite(station, e));
  div.appendChild(favBtn);

  return div;
}


/* 10x search: NFKC + diacritic-insensitive, multi-word AND,
   precomputed haystack per station, relevance (exact/prefix first). */
function normText(v){return String(v==null?"":v).normalize("NFKC").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ").trim();}
const hayCache=new WeakMap();
function stationHaystack(s){
  let h=hayCache.get(s);
  if(!h){
    h=normText([s.name,s.address,s.frequency!=null?s.frequency+" fm":"",s.province, s.province&&PROVINCE_NAMES[s.province],s.country].filter(Boolean).join(" "));
    hayCache.set(s,h);
  }
  return h;
}
function toast(msg){
  const t=document.getElementById("toast"); if(!t) return;
  t.textContent=msg; t.hidden=false;
  clearTimeout(t._h); t._h=setTimeout(()=>{t.hidden=true;},2600);
}
/**
 * Renders the sidebar station list.
 * Filters (all combined): text search (name + address + frequency),
 * province select, favorites-only toggle. Disabled stations never render.
 */
function renderStations(filter) {
  if (!stationsDiv) return;

  const query = (typeof filter === "string" ? filter : (searchInput ? searchInput.value : "") || "")
    .trim();
  const queryNorm = normText(query);
  const queryWords = queryNorm ? queryNorm.split(" ") : [];
  const province = provinceFilter ? provinceFilter.value : "";

  listFilterActive = !!(query || province || showFavoritesOnly || listView === "recent");
  renderRecent();

  // Recent view lists the recently played stations in play order;
  // every other view scans the full playable catalog.
  const pool = listView === "recent"
    ? recentIds.map(findStation).filter(Boolean)
    : playableRadios();

  const filtered = pool.filter(s => {
    // Default (unfiltered) view: stations already shown under
    // "Recently Played" are not repeated in the main list — each
    // station appears exactly once on screen.
    if (!listFilterActive && recentIds.includes(s.id)) return false;
    if (province && String(s.province == null ? "" : s.province) !== province) return false;
    if (showFavoritesOnly && !favorites.has(s.id)) return false;
    if (!queryWords.length) return true;
    const hay = stationHaystack(s);
    return queryWords.every(w => hay.includes(w));
  });

  if (queryNorm) {
    const rank = s => { const n = normText(s.name); return n === queryNorm ? 0 : n.startsWith(queryNorm) ? 1 : n.includes(queryNorm) ? 2 : 3; };
    filtered.sort((a,b) => rank(a)-rank(b));
  }
  // Visible result count, so a filter change is obvious at a glance.
  if (stationCountEl) {
    const recentShown = listFilterActive ? 0 : recentIds.map(findStation).filter(Boolean).length;
    const total = filtered.length + recentShown;
    let suffix = "";
    if (province && PROVINCE_NAMES[province]) suffix = ` in ${PROVINCE_NAMES[province]}`;
    else if (showFavoritesOnly) suffix = " in Favorites";
    else if (listView === "recent") suffix = " recently played";
    else if (query) suffix = ` for "${query}"`;
    stationCountEl.textContent = `${total} station${total === 1 ? "" : "s"}${suffix}`;
  }
  syncStationFilters();

  stationsDiv.innerHTML = "";
  currentFilteredList = filtered;
  renderedCardCount = 0;
  if (listObserver) { listObserver.disconnect(); listObserver = null; }

  if (filtered.length === 0) {
    stationsDiv.innerHTML = `<div class="error-msg">${
      showFavoritesOnly
        ? "No favorite stations yet — tap the heart on a station to add one."
        : listView === "recent"
          ? "Nothing played yet — tap any station and it will appear here."
          : "No stations found"
    }</div>`;
    return;
  }

  renderNextChunk();
}

/** Append the next chunk of station cards (+ keep the scroll sentinel last). */
function renderNextChunk() {
  if (!stationsDiv) return;
  const oldSentinel = stationsDiv.querySelector(".list-sentinel");
  if (oldSentinel) oldSentinel.remove();

  const frag = document.createDocumentFragment();
  const end = Math.min(renderedCardCount + LIST_CHUNK_SIZE, currentFilteredList.length);
  for (let i = renderedCardCount; i < end; i++) {
    frag.appendChild(buildStationCard(currentFilteredList[i]));
  }
  renderedCardCount = end;
  stationsDiv.appendChild(frag);

  if (renderedCardCount < currentFilteredList.length) {
    const sentinel = document.createElement("div");
    sentinel.className = "list-sentinel";
    sentinel.setAttribute("aria-hidden", "true");
    stationsDiv.appendChild(sentinel);
    if ("IntersectionObserver" in window) {
      listObserver = new IntersectionObserver(entries => {
        if (entries.some(e => e.isIntersecting)) renderNextChunk();
      }, { rootMargin: "800px 0px" });
      listObserver.observe(sentinel);
    } else {
      // Very old browser without IntersectionObserver: render the rest.
      renderNextChunk();
    }
  }
}

/**
 * Move the .active highlight to the now-playing station's card without
 * rebuilding the list (a full re-render on every play tap was a visible
 * scroll hitch). Cards not rendered yet get the highlight when their
 * chunk is built, because buildStationCard checks currentStation.
 */
function updateActiveCard() {
  if (!currentStation) return;
  document.querySelectorAll(".station-card").forEach(c => {
    c.classList.toggle("active", c.dataset.stationId === currentStation.id);
  });
}

/**
 * In the default (unfiltered) view the played station now lives under
 * Recently Played, so remove its card from the main list to keep the
 * "each station appears exactly once" rule — surgically, without a
 * full re-render. The chunk bookkeeping is adjusted so later chunks
 * still append the right stations.
 */
function removePlayedCardFromMainList(station) {
  if (!stationsDiv || listFilterActive || !station) return;
  const idx = currentFilteredList.findIndex(s => s.id === station.id);
  if (idx === -1) return;
  currentFilteredList.splice(idx, 1);
  if (idx < renderedCardCount) {
    renderedCardCount--;
    const card = stationsDiv.querySelector(`.station-card[data-station-id="${station.id}"]`);
    if (card) card.remove();
  }
}

/** Renders the "Recently Played" row above the main list (hidden when empty). */
function renderRecent() {
  if (!recentSection || !recentDiv) return;
  // While filtering/searching, the main list carries every match —
  // hide this section so no station is shown twice.
  if (listFilterActive) {
    recentSection.hidden = true;
    return;
  }
  const recentStations = recentIds.map(findStation).filter(Boolean);
  recentDiv.innerHTML = "";
  if (recentStations.length === 0) {
    recentSection.hidden = true;
    return;
  }
  recentSection.hidden = false;
  recentStations.forEach(station => {
    recentDiv.appendChild(buildStationCard(station, "recent-card"));
  });
}

/**
 * Sync the mobile mini-player bar with the current station and the
 * main player's status text. Hidden until a station is selected;
 * CSS only ever displays it below desktop width.
 */
function syncMiniPlayer() {
  if (!miniPlayer) return;
  if (!currentStation) {
    miniPlayer.hidden = true;
    document.body.classList.remove("has-mini-player");
    return;
  }
  miniPlayer.hidden = false;
  document.body.classList.add("has-mini-player");
  if (miniLogo) {
    setStationLogo(miniLogo, currentStation);
  }
  if (miniName) miniName.textContent = currentStation.name;
  if (miniMeta && nowPlayingLocation) miniMeta.textContent = nowPlayingLocation.textContent;
}

/** Keep collapsed mobile filters discoverable when a filter is applied. */
function syncStationFilters() {
  const province = provinceFilter ? provinceFilter.value : "";
  const active = Boolean(province || showFavoritesOnly);
  const toggle = document.getElementById("filterToggle");
  if (toggle) {
    toggle.classList.toggle("has-filter", active);
    const dot = toggle.querySelector(".filter-dot");
    if (dot) dot.hidden = !active;
    const expanded = toggle.getAttribute("aria-expanded") === "true";
    const detail = province && PROVINCE_NAMES[province] ? `, ${PROVINCE_NAMES[province]} selected` : "";
    toggle.setAttribute("aria-label", (expanded ? "Hide station filters" : "Show station filters") + detail);
  }
  const reset = document.getElementById("filterReset");
  if (reset) reset.hidden = !(province || (searchInput && searchInput.value.trim()) || listView !== "all");
  const jpBtn = document.getElementById("jpQuickBtn");
  const allBtn = document.getElementById("allQuickBtn");
  if (jpBtn) {
    const on = province === "JP";
    jpBtn.setAttribute("aria-pressed", String(on));
    jpBtn.style.background = on ? "#dc2626" : "transparent";
    jpBtn.style.color = on ? "#fff" : "inherit";
    jpBtn.style.borderColor = on ? "#dc2626" : "currentColor";
  }
  if (allBtn) {
    const on = !province;
    allBtn.setAttribute("aria-pressed", String(on));
    allBtn.style.background = on ? "#2563eb" : "transparent";
    allBtn.style.color = on ? "#fff" : "inherit";
    allBtn.style.borderColor = on ? "#2563eb" : "currentColor";
  }
}

/**
 * Core Playback Logic
 */
function playStation(station) {
  if (currentStation && currentStation.id === station.id) {
    if (!player.paused) return; // already playing this station
    if (player.src) { // paused on this station: resume, don't reload the stream
      ensureAudioRunning();
      player.play().catch(() => { /* 'playing' event / error handler will update UI */ });
      return;
    }
  }

  currentStation = station;
  rememberStation(station);

  // 2. UI Updates
  setStationLogo(mainLogo, station);
  nowPlayingName.textContent = station.name;
  nowPlayingLocation.textContent = "Connecting...";
  updatePlaybackStatus("tuning");

  const artwork = document.querySelector('.artwork-card');
  artwork.classList.add('loading');
  artwork.classList.remove('playing');

  // 3. Audio Stream Handling
  player.pause();
  player.src = getSafeStreamUrl(station.streamUrl);
  player.load();

  // Build/resume the Web Audio graph only now: the element already has a
  // stream loaded. Creating the media-element source earlier (e.g. on a
  // random first tap, with nothing loaded) is a known iOS Safari failure
  // mode where the graph never actually processes the audio.
  ensureAudioRunning();
  updateAudioDiag();

  player.play().then(() => {
    // A previous stream can resolve after another station was selected.
    if (!currentStation || currentStation.id !== station.id || player.paused) return;
    nowPlayingLocation.textContent = "Live • " + formatStationMeta(station);
    artwork.classList.remove('loading');
    artwork.classList.add('playing');
    syncMiniPlayer();
  }).catch(err => {
    // AbortError = play() was interrupted by a newer load()/pause()
    // (e.g. the user tapped another station) - not a dead stream.
    if (err && err.name === "AbortError") return;
    console.error("Playback Error:", err);
    handleStreamFailure(station);
  });

  removePlayedCardFromMainList(station);
  updateActiveCard();
  updateMediaSession(station);
  syncMiniPlayer();
  syncNpFavBtn();
}

/** Play the station `offset` steps away in the playable list (wraps around). */
function playRelative(offset) {
  const list = playableRadios();
  if (list.length === 0) return;
  const i = list.findIndex(r => r.id === currentStation?.id);
  if (i === -1) {
    playStation(list[0]);
    return;
  }
  playStation(list[(i + offset + list.length) % list.length]);
}

/** Shuffle / Surprise Me: random station, never the one already playing. */
function playRandomStation() {
  const list = playableRadios();
  if (list.length === 0) return;
  let pool = list;
  if (list.length > 1 && currentStation) {
    pool = list.filter(s => s.id !== currentStation.id);
  }
  playStation(pool[Math.floor(Math.random() * pool.length)]);
}

/**
 * Stream failure handling with loop protection.
 * Shows "Stream Offline", then auto-skips to the next playable station.
 * After MAX_STREAM_FAILURES consecutive failures it stops for good and
 * leaves the offline message up. The counter resets on a successful
 * 'playing' event (see init below).
 */
function handleStreamFailure(station) {
  if (!station || !currentStation || station.id !== currentStation.id) return; // stale

  // The play() promise rejection and the audio 'error' event can both
  // fire for the same broken stream - count each broken stream once.
  const key = station.id + "|" + (player.currentSrc || player.src || "");
  const now = Date.now();
  if (key === lastFailedKey && now - lastFailedAt < 3000) return;
  lastFailedKey = key;
  lastFailedAt = now;

  consecutiveFailures++;
  updatePlaybackStatus("offline");

  const artwork = document.querySelector('.artwork-card');
  if (artwork) artwork.classList.remove('loading');

  if (consecutiveFailures >= MAX_STREAM_FAILURES) {
    consecutiveFailures = 0; // a fresh manual attempt gets a fresh budget
    nowPlayingLocation.textContent = "⚠️ Stream Offline";
    syncMiniPlayer();
    return;
  }

  nowPlayingLocation.textContent = "⚠️ Stream Offline — skipping…";
  syncMiniPlayer();
  const failedId = station.id;
  setTimeout(() => {
    // Only skip if the user hasn't already moved on to something else.
    if (currentStation && currentStation.id === failedId) playRelative(1);
  }, 500);
}

// --- SLEEP TIMER ---
function clearSleepTimer() {
  if (sleepTimeoutId) clearTimeout(sleepTimeoutId);
  if (sleepIntervalId) clearInterval(sleepIntervalId);
  sleepTimeoutId = null;
  sleepIntervalId = null;
  sleepEndAt = null;
  if (sleepTimerStatus) {
    sleepTimerStatus.textContent = "";
    sleepTimerStatus.classList.remove("active");
  }
  if (sleepTimerSelect) sleepTimerSelect.classList.remove("active");
}

function setSleepTimer(minutes) {
  clearSleepTimer();
  if (!minutes || minutes <= 0) return;

  sleepEndAt = Date.now() + minutes * 60 * 1000;
  if (sleepTimerSelect) sleepTimerSelect.classList.add("active");
  if (sleepTimerStatus) sleepTimerStatus.classList.add("active");

  const tick = () => {
    const remaining = Math.max(0, sleepEndAt - Date.now());
    const totalSecs = Math.ceil(remaining / 1000);
    const m = Math.floor(totalSecs / 60);
    const s = String(totalSecs % 60).padStart(2, "0");
    if (sleepTimerStatus) sleepTimerStatus.textContent = `⏱ ${m}:${s}`;
  };
  tick();
  sleepIntervalId = setInterval(tick, 1000);

  sleepTimeoutId = setTimeout(() => {
    player.pause();
    if (sleepTimerSelect) sleepTimerSelect.value = "0";
    clearSleepTimer();
  }, minutes * 60 * 1000);
}

// --- SHARE ---
async function shareStation() {
  const url = window.location.href;
  const shareData = currentStation
    ? {
        title: currentStation.name,
        text: `📻 I'm listening to ${currentStation.name} (${formatStationMeta(currentStation)}) on Nepali Radio`,
        url
      }
    : { title: document.title, text: "📻 Nepali Radio — listen to Nepali stations live", url };

  if (navigator.share) {
    try {
      await navigator.share(shareData);
    } catch (err) {
      /* user cancelled the share sheet - nothing to do */
    }
    return;
  }

  // Fallback: copy the link and briefly confirm on the button itself.
  const label = document.getElementById("shareBtnLabel");
  let copied = false;
  try {
    await navigator.clipboard.writeText(url);
    copied = true;
  } catch (e) {
    try {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      copied = document.execCommand("copy");
      document.body.removeChild(ta);
    } catch (e2) { /* clipboard unavailable */ }
  }

  if (label) {
    const original = label.textContent;
    label.textContent = copied ? "Link Copied!" : "Copy Failed";
    setTimeout(() => { label.textContent = original; }, 1600);
  }
  if (!copied) window.prompt("Copy this link:", url);
}

/**
 * UI & Media Controls
 */
function updatePlaybackStatus(state) {
  playbackState = state;
  document.body.classList.toggle("audio-playing", state === "onair");
  const labels = { idle: "Idle", tuning: "Tuning", onair: "On air", paused: "Paused", offline: "Offline" };
  const status = document.getElementById("rxStatus");
  if (status) {
    status.textContent = labels[state] || labels.idle;
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    status.setAttribute("aria-atomic", "true");
  }
  const lamp = document.querySelector(".rx-onair");
  if (lamp) lamp.dataset.state = state;
  const artwork = document.querySelector(".artwork-card");
  if (artwork) {
    artwork.classList.toggle("playing", state === "onair");
    artwork.classList.toggle("loading", state === "tuning");
  }
}

function updateButtonStates() {
  const icon = document.getElementById("playIcon");
  const artwork = document.querySelector('.artwork-card');

  if (player.paused) {
    icon.className = "fas fa-play";
    if (miniPlayIcon) miniPlayIcon.className = "fas fa-play";
    artwork.classList.remove('playing');
  } else {
    icon.className = "fas fa-pause";
    if (miniPlayIcon) miniPlayIcon.className = "fas fa-pause";
    artwork.classList.toggle('playing', playbackState === "onair");
  }
  const label = player.paused ? "Play radio" : "Pause radio";
  if (playPauseBtn) playPauseBtn.setAttribute("aria-label", label);
  const miniPlay = document.getElementById("miniPlay");
  if (miniPlay) miniPlay.setAttribute("aria-label", label);
}

function updateMediaSession(station) {
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: station.name,
      artist: "Nepali Radio Collection",
      artwork: [{ src: station.logo || `./logo/${station.id}.jpg`, sizes: "512x512", type: "image/jpeg" }]
    });
    navigator.mediaSession.setActionHandler("play", () => player.play());
    navigator.mediaSession.setActionHandler("pause", () => player.pause());
    navigator.mediaSession.setActionHandler("previoustrack", () => playRelative(-1));
    navigator.mediaSession.setActionHandler("nexttrack", () => playRelative(1));
  }
}

/**
 * Preselect the last played station on load WITHOUT autoplaying:
 * shows its name/logo/meta with a "Ready" state so one tap resumes it.
 */
function preselectLastStation() {
  let lastId = null;
  try { lastId = localStorage.getItem(LS_LAST); } catch (e) { /* ignore */ }
  if (!lastId) return;
  const station = findStation(lastId);
  if (!station) return;

  currentStation = station;
  setStationLogo(mainLogo, station);
  nowPlayingName.textContent = station.name;
  const meta = formatStationMeta(station);
  nowPlayingLocation.textContent = (meta && meta !== "Nepal" ? meta + " • " : "") + "Ready to play";
  updatePlaybackStatus("idle");
  updateMediaSession(station);
  syncMiniPlayer();
  syncNpFavBtn();
}

/**
 * Deep link (?station=<id>, e.g. from the static stations page):
 * preselect that station WITHOUT autoplaying — the same ready-to-play
 * state as restoring the last played station. Returns true when the
 * URL named a playable station, so it wins over the last-station
 * restore.
 */
function preselectFromUrl() {
  let id = null;
  try { id = new URLSearchParams(window.location.search).get("station"); } catch (e) { /* ignore */ }
  if (!id) return false;
  const station = findStation(id);
  if (!station) return false;

  currentStation = station;
  setStationLogo(mainLogo, station);
  nowPlayingName.textContent = station.name;
  const meta = formatStationMeta(station);
  nowPlayingLocation.textContent = (meta && meta !== "Nepal" ? meta + " • " : "") + "Ready to play";
  updatePlaybackStatus("idle");
  updateMediaSession(station);
  syncMiniPlayer();
  syncNpFavBtn();
  return true;
}

/**
 * After a deep-link preselect, bring the station's card into view.
 * The card may sit in the Recently Played row (the default list hides
 * already-played stations) or in a chunk the lazy renderer has not
 * built yet — render forward until it exists, then scroll to it.
 */
function revealCurrentStationCard() {
  if (!currentStation || !stationsDiv) return;
  const selector = `.station-card[data-station-id="${currentStation.id}"]`;
  let card = stationsDiv.querySelector(selector)
    || (recentDiv ? recentDiv.querySelector(selector) : null);
  if (!card) {
    const idx = currentFilteredList.findIndex(s => s.id === currentStation.id);
    if (idx === -1) return;
    while (renderedCardCount <= idx) renderNextChunk();
    card = stationsDiv.querySelector(selector);
  }
  if (card && card.scrollIntoView) card.scrollIntoView({ block: "center" });
}

/**
 * Initialization & Event Listeners
 */
document.addEventListener("DOMContentLoaded", () => {
  searchInput = document.getElementById("search");
  stationsDiv = document.getElementById("stations");
  player = document.getElementById("player");
  playPauseBtn = document.getElementById("playPauseBtn");
  nextBtn = document.getElementById("nextBtn");
  prevBtn = document.getElementById("prevBtn");
  nowPlayingName = document.getElementById("nowPlayingName");
  nowPlayingLocation = document.getElementById("nowPlayingLocation");
  mainLogo = document.getElementById("main-logo");
  provinceFilter = document.getElementById("provinceFilter");
  favoritesToggle = document.getElementById("favoritesToggle");
  recentSection = document.getElementById("recentSection");
  recentDiv = document.getElementById("recentStations");
  shuffleBtn = document.getElementById("shuffleBtn");
  shareBtn = document.getElementById("shareBtn");
  stationCountEl = document.getElementById("stationCount");
  miniPlayer = document.getElementById("miniPlayer");
  miniLogo = document.getElementById("miniLogo");
  miniName = document.getElementById("miniName");
  miniMeta = document.getElementById("miniMeta");
  miniPlayIcon = document.getElementById("miniPlayIcon");
  sleepTimerSelect = document.getElementById("sleepTimerSelect");
  sleepTimerStatus = document.getElementById("sleepTimerStatus");

  const volumeSlider = document.getElementById("volumeSlider");
  updatePlaybackStatus("idle");
  updateButtonStates();

  // Load Station Data (skeleton first, retry on failure)
  if (stationsDiv) stationsDiv.innerHTML = '<div class="skeleton-list" aria-label="Loading stations">' + '<div class="skeleton-card"></div>'.repeat(6) + '</div>';
  if (stationCountEl) stationCountEl.textContent = "Loading stations…";
  function loadStations() {
  fetch("./radios.json")
    .then(res => {
      if (!res.ok) throw new Error("radios.json HTTP " + res.status);
      return res.json();
    })
    .then(data => {
      radios = data;
      const deepLinked = preselectFromUrl();
      if (!deepLinked) preselectLastStation();
      renderStations();
      renderRecent();
      if (deepLinked) revealCurrentStationCard();
    })
    .catch(err => {
      console.error("Failed to load station data:", err);
      if (stationsDiv) {
        stationsDiv.innerHTML = '<div class="error-msg" role="alert">⚠️ Station list load भएन — connection check गर्नुहोस्।<br><button id="loadRetry" class="retry-btn" type="button">Retry</button></div>';
        const rb = document.getElementById("loadRetry");
        if (rb) rb.addEventListener("click", loadStations);
      }
      if (stationCountEl) stationCountEl.textContent = "";
    });
  }
  loadStations();

  // Controls
  playPauseBtn.addEventListener("click", () => {
    ensureAudioRunning();

    if (!currentStation && playableRadios().length > 0) {
      playStation(playableRadios()[0]);
    } else if (currentStation && !player.src) {
      // A station is preselected (last played) but nothing is loaded yet.
      playStation(currentStation);
    } else {
      player.paused ? player.play() : player.pause();
    }
  });

  nextBtn.addEventListener("click", () => playRelative(1));
  prevBtn.addEventListener("click", () => playRelative(-1));

  if (shuffleBtn) shuffleBtn.addEventListener("click", playRandomStation);
  if (shareBtn) shareBtn.addEventListener("click", shareStation);

  // Mini-player (mobile): same behaviour as the main controls.
  const miniPlay = document.getElementById("miniPlay");
  const miniPrev = document.getElementById("miniPrev");
  const miniNext = document.getElementById("miniNext");
  if (miniPlay) miniPlay.addEventListener("click", () => playPauseBtn.click());
  if (miniPrev) miniPrev.addEventListener("click", () => playRelative(-1));
  if (miniNext) miniNext.addEventListener("click", () => playRelative(1));

  syncStationFilters();

  // Sound controls collapse consistently on mobile and desktop.
  const eqToggle = document.getElementById("eqToggle");
  if (eqToggle) {
    eqToggle.addEventListener("click", () => {
      const open = eqToggle.getAttribute("aria-expanded") !== "true";
      eqToggle.setAttribute("aria-expanded", open ? "true" : "false");
      eqToggle.setAttribute("aria-label", open ? "Hide equalizer controls" : "Show equalizer controls");
      document.querySelectorAll(".eq-container, .eq-presets").forEach(el => {
        el.classList.toggle("open", open);
      });
    });
  }

  // Sleep Timer
  if (sleepTimerSelect) {
    sleepTimerSelect.addEventListener("change", e => {
      setSleepTimer(Number(e.target.value));
    });
  }

  // Equalizer Sliders (each interaction also wakes the AudioContext —
  // on iOS a suspended context is the usual reason the EQ "does nothing")
  document.getElementById("bassSlider").addEventListener("input", e => {
    clearPresetHighlight();
    ensureAudioRunning();
    if (bassFilter) bassFilter.gain.value = e.target.value;
  });
  document.getElementById("midSlider").addEventListener("input", e => {
    clearPresetHighlight();
    ensureAudioRunning();
    if (midFilter) midFilter.gain.value = e.target.value;
  });
  document.getElementById("trebleSlider").addEventListener("input", e => {
    clearPresetHighlight();
    ensureAudioRunning();
    if (trebleFilter) trebleFilter.gain.value = e.target.value;
  });

  // Equalizer Presets
  document.querySelectorAll(".preset-btn").forEach(btn => {
    btn.setAttribute("aria-pressed", String(btn.classList.contains("active")));
    btn.addEventListener("click", () => { ensureAudioRunning(); applyPreset(btn.dataset.preset); });
  });

  // Search, Province & Favorites filters (debounced: rebuilding the
  // list on every single keystroke made typing feel laggy)
  let searchDebounce = null;
  searchInput.addEventListener("input", e => {
    const value = e.target.value;
    if (searchDebounce) clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => renderStations(value), 120);
  });
  const searchClear = document.getElementById("searchClear");
  function syncSearchClear(){ if (searchClear) searchClear.hidden = !searchInput.value; }
  searchInput.addEventListener("input", syncSearchClear); syncSearchClear();
  if (searchClear) searchClear.addEventListener("click", () => {
    searchInput.value = ""; syncSearchClear(); renderStations(""); searchInput.focus({preventScroll:true});
  });
  const recentClear = document.getElementById("recentClear");
  if (recentClear) recentClear.addEventListener("click", () => {
    recentIds = []; saveJSON(LS_RECENT, recentIds); renderStations(); toast("Recently played cleared");
  });
  if (provinceFilter) {
    // 'input' fires earlier than 'change' on some mobile pickers (iOS
    // wheel); listening to both makes the filter feel instant. Rendering
    // is idempotent, so a double fire is harmless.
    provinceFilter.addEventListener("change", () => { renderStations(); setFilterOpen(false, true); });
    provinceFilter.addEventListener("input", () => { renderStations(); });
  }
  const jpQuickBtn = document.getElementById("jpQuickBtn");
  [["pkQuickBtn","PK"],["inQuickBtn","IN"]].forEach(([id,code])=>{
    const b=document.getElementById(id);
    if(b&&provinceFilter) b.addEventListener("click",()=>{ provinceFilter.value = provinceFilter.value===code?"":code; renderStations(); });
  });
  if (jpQuickBtn && provinceFilter) {
    jpQuickBtn.addEventListener("click", () => {
      provinceFilter.value = provinceFilter.value === "JP" ? "" : "JP";
      renderStations();
    });
  }
  const allQuickBtn = document.getElementById("allQuickBtn");
  if (allQuickBtn && provinceFilter) {
    allQuickBtn.addEventListener("click", () => {
      provinceFilter.value = "";
      renderStations();
    });
  }
  if (favoritesToggle) {
    favoritesToggle.addEventListener("click", () => {
      setListView(listView === "favorites" ? "all" : "favorites");
      setFilterOpen(false, true);
    });
  }

  // Bottom tab bar (mobile): Home / Favorites / Recent views.
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => setListView(btn.dataset.view));
  });

  // Favorite button for the station in the Now Playing view.
  const helpClose = document.getElementById("helpClose");
  if (helpClose) helpClose.addEventListener("click", () => { const hd=document.getElementById("helpDialog"); if (hd) hd.close(); });
  const npFavBtn = document.getElementById("npFavBtn");
  if (npFavBtn) {
    npFavBtn.addEventListener("click", () => {
      if (currentStation) toggleFavorite(currentStation);
    });
  }

  // --- NOW PLAYING SHEET (mobile, Spotify-style) ---
  // The player controls are the SAME DOM nodes at every size: on
  // mobile the .now-playing-container moves into the full-screen
  // sheet, on desktop it lives in the hero. Moving the node keeps
  // every listener, slider position and the audio graph wiring
  // intact — nothing is duplicated.
  const npSheet = document.getElementById("nowPlayingSheet");
  const npSheetBody = document.getElementById("npSheetBody");
  const heroMain = document.querySelector(".player-hero");
  const npContainer = document.querySelector(".now-playing-container");
  const npClose = document.getElementById("npClose");
  const miniExpand = document.getElementById("miniExpand");
  const mobileMq = window.matchMedia
    ? window.matchMedia("(max-width: 1023px)")
    : { matches: false };
  const filterToggle = document.getElementById("filterToggle");
  const filterPanel = document.getElementById("filterPanel");
  const filterReset = document.getElementById("filterReset");

  // Only the 60px search row is sticky on phones. Optional filters float
  // below it when requested, without reserving any station-list space.
  function setFilterOpen(open, restoreFocus = false) {
    if (!filterPanel || !filterToggle) return;
    const mobile = mobileMq.matches;
    if (mobile && !open && restoreFocus && filterPanel.contains(document.activeElement)) {
      filterToggle.focus({ preventScroll: true });
    }
    filterPanel.hidden = mobile && !open;
    filterToggle.setAttribute("aria-expanded", String(mobile && open));
    syncStationFilters();
  }
  setFilterOpen(false);
  if (filterToggle) filterToggle.addEventListener("click", () => {
    setFilterOpen(filterToggle.getAttribute("aria-expanded") !== "true");
  });
  if (filterReset) filterReset.addEventListener("click", () => {
    searchInput.value = "";
    if (searchDebounce) clearTimeout(searchDebounce);
    if (provinceFilter) provinceFilter.value = "";
    setListView("all");
    setFilterOpen(false);
    searchInput.focus({ preventScroll: true });
  });
  document.addEventListener("pointerdown", e => {
    if (!mobileMq.matches || !filterPanel || filterPanel.hidden) return;
    if (!e.target.closest(".sidebar-header")) setFilterOpen(false, true);
  });
  const syncFilterViewport = () => setFilterOpen(false, true);
  if (mobileMq.addEventListener) mobileMq.addEventListener("change", syncFilterViewport);
  else if (mobileMq.addListener) mobileMq.addListener(syncFilterViewport);
  let sheetOpener = null;
  let inertBeforeSheet = [];

  function closeSheet(restoreFocus = true) {
    if (!npSheet || npSheet.hidden) return;
    npSheet.classList.remove("open");
    npSheet.hidden = true;
    npSheet.removeAttribute("aria-modal");
    if (miniExpand) miniExpand.setAttribute("aria-expanded", "false");
    document.body.classList.remove("sheet-open");
    inertBeforeSheet.forEach(([el, wasInert]) => { el.inert = wasInert; });
    inertBeforeSheet = [];
    if (restoreFocus && mobileMq.matches && sheetOpener && sheetOpener.isConnected) {
      sheetOpener.focus({ preventScroll: true });
    }
  }
  function openSheet(opener) {
    if (!npSheet || !mobileMq.matches || !currentStation) return;
    if (!npSheet.hidden) return;
    sheetOpener = opener || document.activeElement;
    const background = [document.querySelector(".site-header"), document.querySelector(".app-layout"), document.getElementById("tabBar"), miniPlayer];
    inertBeforeSheet = background.filter(Boolean).map(el => [el, el.inert]);
    inertBeforeSheet.forEach(([el]) => { el.inert = true; });
    npSheet.hidden = false;
    npSheet.setAttribute("aria-modal", "true");
    if (miniExpand) miniExpand.setAttribute("aria-expanded", "true");
    document.body.classList.add("sheet-open");
    requestAnimationFrame(() => {
      if (npSheet.hidden) return;
      npSheet.classList.add("open");
      if (npClose) npClose.focus({ preventScroll: true });
    });
    updateAudioDiag();
  }
  function placePlayerContainer() {
    if (!npContainer) return;
    if (mobileMq.matches) {
      if (npSheetBody) npSheetBody.appendChild(npContainer);
    } else {
      const wasOpen = npSheet && !npSheet.hidden;
      closeSheet(false);
      if (heroMain) heroMain.appendChild(npContainer);
      if (wasOpen && playPauseBtn) playPauseBtn.focus({ preventScroll: true });
    }
  }
  placePlayerContainer();
  if (mobileMq.addEventListener) mobileMq.addEventListener("change", placePlayerContainer);
  else if (mobileMq.addListener) mobileMq.addListener(placePlayerContainer);

  if (miniExpand) {
    miniExpand.addEventListener("click", () => openSheet(miniExpand));
  } else if (miniPlayer) {
    // Tapping the mini-player body (not its buttons) opens the sheet.
    miniPlayer.addEventListener("click", e => {
      if (e.target.closest("button")) return;
      openSheet();
    });
  }
  if (npClose) npClose.addEventListener("click", () => closeSheet());
  if (npSheet) npSheet.addEventListener("keydown", e => {
    if (e.key !== "Tab" || npSheet.hidden) return;
    const focusable = Array.from(npSheet.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], summary, [tabindex]:not([tabindex="-1"])'
    )).filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first) { e.preventDefault(); return; }
    if (e.shiftKey && (document.activeElement === first || !npSheet.contains(document.activeElement))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  // Volume
  volumeSlider.addEventListener("input", e => {
    setVolume(Number(e.target.value));
  });

  player.addEventListener("play", () => {
    updatePlaybackStatus("tuning");
    updateButtonStates();
  });
  player.addEventListener("pause", () => {
    updateButtonStates();
    if (player.paused && playbackState !== "offline") {
      updatePlaybackStatus(currentStation ? "paused" : "idle");
      if (currentStation) nowPlayingLocation.textContent = "Paused • " + formatStationMeta(currentStation);
      syncMiniPlayer();
    }
  });
  player.addEventListener("waiting", () => {
    if (!player.paused) {
      updatePlaybackStatus("tuning");
      nowPlayingLocation.textContent = "Connecting...";
      syncMiniPlayer();
    }
  });

  // A stream that actually starts playing clears the failure budget,
  // re-asserts the graph volume (iOS can reset context state when a
  // stream (re)starts) and refreshes the engine status line once audio
  // is really flowing, so its signal check measures a live stream.
  player.addEventListener("playing", () => {
    updatePlaybackStatus("onair");
    updateButtonStates();
    if (currentStation) nowPlayingLocation.textContent = "Live • " + formatStationMeta(currentStation);
    syncMiniPlayer();
    consecutiveFailures = 0;
    lastFailedKey = "";
    if (gainNode) gainNode.gain.value = currentVolume;
    if (audioCtx && audioCtx.state !== "running") {
      const p = audioCtx.resume();
      if (p && p.catch) p.catch(() => { /* next tap retries */ });
    }
    setTimeout(updateAudioDiag, 1200);
  });

  // Dead / unreachable stream: show offline + auto-skip (loop-guarded).
  player.addEventListener("error", () => {
    if (currentStation) handleStreamFailure(currentStation);
  });

  // Keyboard Shortcuts (ignored while typing in a field)
  document.addEventListener("keydown", e => {
    const themeDialog = document.getElementById("themeDialog");
    if (themeDialog && themeDialog.open) return;
    if (e.key === "Escape" && mobileMq.matches && filterPanel && !filterPanel.hidden) {
      setFilterOpen(false, true);
      return;
    }
    if (e.key === "Escape") { closeSheet(); return; }
    const target = e.target;
    const tag = target && target.tagName ? target.tagName.toLowerCase() : "";
    if (e.key === "Escape" && target === searchInput && searchInput.value) {
      searchInput.value = ""; const sc = document.getElementById("searchClear"); if (sc) sc.hidden = true;
      renderStations(""); return;
    }
    if (tag === "input" || tag === "select" || tag === "textarea" || (target && target.isContentEditable)) return;
    if (e.key === "/") { e.preventDefault(); searchInput.focus({preventScroll:true}); searchInput.select(); return; }
    if (e.key === "?") { const hd = document.getElementById("helpDialog"); if (hd && hd.showModal) hd.showModal(); return; }
    // Native controls must keep their own Space/arrow behavior. In particular,
    // Space on a station button should activate that station exactly once.
    if (target && target.closest && target.closest('button, a, summary, [role="button"], [role="slider"]')) return;

    const k = e.key.toLowerCase();
    if (k === "f" && currentStation) { toggleFavorite(currentStation); toast(favorites.has(currentStation.id) ? "Added to favorites" : "Removed from favorites"); }
    else if (k === "m") { const mb = document.getElementById("muteBtn"); if (mb) mb.click(); }
    else if (k === "s") { playRandomStation(); }
    else if (e.code === "Space" || e.key === " ") {
      e.preventDefault();
      playPauseBtn.click();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      playRelative(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      playRelative(-1);
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const step = e.key === "ArrowUp" ? 0.05 : -0.05;
      const next = Math.min(1, Math.max(0, currentVolume + step));
      setVolume(next);
      if (volumeSlider) volumeSlider.value = next;
    }
  });

  // iOS Background Fix: taps resume an existing context (iOS parks it
  // when the tab loses focus), but never CREATE the graph here — graph
  // creation happens in playStation, once a stream is loaded.
  document.addEventListener('click', () => {
    resumeAudioIfExists();
  });
});

/* --- Retro FM receiver extras (2026-12-07): frequency readout + needle,
   LED visualizer driven by the EXISTING analyserNode (standby pattern
   when the stream gives the analyser no signal), and a mute toggle.
   Playback code is untouched. --- */
document.addEventListener('DOMContentLoaded', () => {
  const freqEl = document.getElementById('freqDisplay');
  const needle = document.getElementById('tunerNeedle');
  function tickFreq() {
    const f = currentStation && currentStation.frequency ? Number(currentStation.frequency) : null;
    if (freqEl) freqEl.textContent = f ? f.toFixed(1) : '---.-';
    if (needle) {
      const pct = f ? Math.min(100, Math.max(0, (f - 87.5) / (108 - 87.5) * 100)) : 0;
      needle.style.left = pct + '%';
      needle.style.opacity = f ? '1' : '0.25';
    }
  }
  setInterval(tickFreq, 700);
  tickFreq();

  const viz = document.getElementById('visualizer');
  const bars = viz ? Array.from(viz.children) : [];
  const data = new Uint8Array(128);
  const reducedMotion = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : { matches: false };
  let raf = null;
  function resetBars() {
    bars.forEach(b => { b.style.height = '3px'; });
  }
  function frame(t) {
    if (reducedMotion.matches) { resetBars(); raf = null; return; }
    const playing = player && !player.paused && playbackState === 'onair';
    let real = false;
    if (analyserNode && !webAudioFailed) {
      try {
        analyserNode.getByteFrequencyData(data);
        for (let i = 0; i < data.length; i++) if (data[i] > 0) { real = true; break; }
      } catch (e) { /* analyser unavailable */ }
    }
    bars.forEach((b, i) => {
      let h;
      if (playing && real) {
        const idx = Math.floor(Math.pow(i / bars.length, 1.6) * 90) + 2;
        h = 3 + (data[idx] / 255) * 21;
      } else if (playing) {
        h = 7 + Math.sin(t / 420 + i * 0.9) * 3.5 + Math.sin(t / 173 + i * 1.7) * 1.5;
      } else {
        h = 3;
      }
      b.style.height = Math.max(3, h) + 'px';
    });
    if (playing) raf = requestAnimationFrame(frame);
    else raf = null;
  }
  setInterval(() => {
    if (!reducedMotion.matches && !raf && player && !player.paused && playbackState === 'onair') {
      raf = requestAnimationFrame(frame);
    }
  }, 600);
  const syncMotionPreference = () => {
    if (reducedMotion.matches) {
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      resetBars();
    }
  };
  if (reducedMotion.addEventListener) reducedMotion.addEventListener('change', syncMotionPreference);
  else if (reducedMotion.addListener) reducedMotion.addListener(syncMotionPreference);

  const muteBtn = document.getElementById('muteBtn');
  let savedVol = null;
  if (muteBtn) muteBtn.addEventListener('click', () => {
    const slider = document.getElementById('volumeSlider');
    if (savedVol === null) {
      savedVol = currentVolume;
      setVolume(0);
      if (slider) slider.value = 0;
      muteBtn.classList.add('muted');
      muteBtn.innerHTML = '<i class="fas fa-volume-xmark"></i>';
    } else {
      setVolume(savedVol);
      if (slider) slider.value = savedVol;
      savedVol = null;
      muteBtn.classList.remove('muted');
      muteBtn.innerHTML = '<i class="fas fa-volume-high"></i>';
    }
  });
});
