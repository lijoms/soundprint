/* =========================================================
   SOUNDPRINT — script.js
   ---------------------------------------------------------
   The big idea, in four steps:

     mock Spotify data (data.js)
       → mood analysis      (countMoods, getDominantMood)
       → theme selection    (applyMood)
       → website changes    (CSS reads body[data-mood])

   Sections:
   1.  App state & helpers
   2.  Mood analysis
   3.  Applying a mood (theme)
   4.  Fake Spotify connection
   5.  Rendering personalised content
   6.  Simulated music player
   7.  Customisation
   8.  Cart & mock checkout
   9.  Small UI behaviours (scroll reveal, nav, menu)
   10. v2: mood strip, profile charts, share card
   11. Start-up
   ========================================================= */


/* =========================================================
   1. APP STATE & HELPERS
   ========================================================= */
const tracks = spotifyProfile.topTracks;
const PRICE = 34;      // euros per record
const SHIPPING = 6;    // flat mock shipping

// Everything that can change while the page is open lives here.
const state = {
  isConnected: false,
  spotifyMood: null,          // the mood calculated from the data
  activeMood: "neutral",      // the mood currently shown
  followSpotifyMood: true,    // false once the user picks a mood manually

  currentTrack: 0,
  isPlaying: false,
  elapsed: 0,                 // seconds into the current song
  playTimer: null,

  record: { title: "", subtitle: "", note: "", noteEdited: false },
  vinyl: { color: null, name: null },   // null = use the mood colour
  sleeveColor: null,
  cover: null,                // data URL of an uploaded cover image (null = generated sleeve)

  quantity: 1,
  cart: []
};

/* ---------- Real audio ----------
   Each track in data.js has an "audio" path (audio/01-....mp3). If that file
   exists, it plays for real; if not, the player falls back to the timer
   simulation so the site never breaks. */
const audioEl = new Audio();
audioEl.preload = "auto";
let audioOk = false;                       // true once the current track's file has loaded
/* ---------- Spotify embed ----------
   Uses Spotify's iFrame API. If the script can't load (offline, blocked, or a
   host that doesn't allow it), spReady stays false and everything else keeps working. */
let spCtrl = null, spReady = false, spStarted = false, spDur = 0, spLastPos = 0, spAdvanced = false, spCmdAt = 0;
function initSpotify() {
  if (typeof playbackMode === "undefined" || playbackMode !== "spotify") return;
  window.onSpotifyIframeApiReady = IFrameAPI => {
    const first = tracks[0].spotify;
    if (!first) return;
    IFrameAPI.createController($("#spotifyEmbed"), { uri: `spotify:track:${first}`, width: "100%", height: 80 }, ctrl => {
      spCtrl = ctrl; spReady = true;
      $("#spotifyDock").hidden = false;
      document.body.classList.add("has-spotify");
      audioEl.pause(); audioEl.removeAttribute("src");
      ctrl.addListener("playback_update", onSpotifyUpdate);
      if (state.isConnected) loadTrack(state.currentTrack);
    });
  };
  const tag = document.createElement("script");
  tag.src = "https://open.spotify.com/embed/iframe-api/v1";
  tag.async = true;
  tag.onerror = () => { /* stay on the simulation */ };
  document.head.appendChild(tag);
}
function onSpotifyUpdate(e) {
  const d = e && e.data; if (!d) return;
  const pos = (d.position || 0) / 1000, dur = (d.duration || 0) / 1000;
  if (dur) spDur = dur;
  const recent = Date.now() - spCmdAt < 2000;     // ignore the paused/0:00 blips right after we send a command
  if (!recent) {
    if (!d.isPaused && !state.isPlaying) { state.isPlaying = true; updatePlayState(); }
    if (d.isPaused && state.isPlaying && pos > 0) { state.isPlaying = false; updatePlayState(); }
  }
  if (!d.isPaused || pos > 0) { state.elapsed = pos; updateProgress(); }
  if (dur) $("#timeTotal").textContent = formatTime(dur);
  const ended = dur && !spAdvanced && (pos >= dur - 0.6 || (d.isPaused && pos === 0 && spLastPos >= dur - 2));
  if (ended) { spAdvanced = true; spLastPos = 0; nextTrack(); return; }
  if (pos > 0.5) spAdvanced = false;
  spLastPos = pos;
}
const trackDuration = () => (spReady && spDur) ? spDur : (audioOk && isFinite(audioEl.duration)) ? audioEl.duration : toSeconds(tracks[state.currentTrack].duration);
audioEl.addEventListener("canplay", () => {
  audioOk = true;
  $("#timeTotal").textContent = formatTime(trackDuration());
  if (state.isPlaying && audioEl.paused) audioEl.play().catch(() => {});
});
audioEl.addEventListener("error", () => { audioOk = false; });
audioEl.addEventListener("ended", () => { if (audioOk) nextTrack(); });

// Short helpers for selecting elements
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

// Writes the same text into every element with data-bind="key".
// e.g. bindText("recordTitle", "Constanza's 2026") updates the
// sleeve, the vinyl labels, the order page, etc. all at once.
function bindText(key, value) {
  $$(`[data-bind="${key}"]`).forEach(el => { el.textContent = value; });
}

// "3:42" → 222
function toSeconds(duration) {
  const [minutes, seconds] = duration.split(":").map(Number);
  return minutes * 60 + seconds;
}

// 222 → "3:42"
function formatTime(totalSeconds) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

// Track 0–4 are side A, 5–9 are side B → "A1", "B3"…
function sideLabel(index) {
  return index < 5 ? `A${index + 1}` : `B${index - 4}`;
}

// Decides whether text on a colour should be dark or light
function isLightColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
}

// Anything the user types (title, subtitle) must be escaped before it goes
// into innerHTML, otherwise "<b>" or "&" would break the cart.
function escapeHTML(text) {
  return String(text).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

function formatPrice(amount) {
  return `€${amount}`;
}


/* =========================================================
   2. MOOD ANALYSIS
   Count how many top tracks have each mood, then pick the
   mood with the highest count.
   ========================================================= */
function countMoods(trackList) {
  const counts = { happy: 0, calm: 0, melancholic: 0, romantic: 0, intense: 0 };
  trackList.forEach(track => {
    counts[track.mood] += 1;
  });
  return counts;
}

function getDominantMood(trackList) {
  const counts = countMoods(trackList);
  let dominantMood = "calm";
  let highestCount = -1;

  for (const mood in counts) {
    if (counts[mood] > highestCount) {
      highestCount = counts[mood];
      dominantMood = mood;
    }
  }
  return dominantMood;
}

// Extra numbers for the profile page
function getEnergyScore(trackList) {
  const total = trackList.reduce((sum, track) => sum + track.energy, 0);
  return Math.round(total / trackList.length);
}

// Honest labels in live mode: Spotify shares neither play counts nor total listening time
function hoursStat() {
  const p = spotifyProfile;
  if (p.live) return { label: "Top ten, in minutes", value: p.liveMinutes.toLocaleString("en-GB"), unit: "MIN", scene: `${p.liveMinutes} min`,
    note: "Spotify doesn't share total listening time, so this is your ten songs back to back." };
  return { label: "Hours listened", value: p.listeningHours.toLocaleString("en-GB"), unit: "HRS", scene: `${p.listeningHours.toLocaleString("en-GB")} hrs`,
    note: `About ${Math.round(p.listeningHours / 24)} full days of music.` };
}
const playsText = t => (t.live ? `#${t.rank} on your list` : `${t.plays} plays`);

function getTopTrack(trackList) {
  return trackList.reduce((top, track) => (track.plays > top.plays ? track : top));
}

function getTotalRuntime(trackList) {
  return trackList.reduce((sum, track) => sum + toSeconds(track.duration), 0);
}


/* =========================================================
   3. APPLYING A MOOD (THEME)
   Changing data-mood on <body> swaps all the CSS colour
   variables. The rest of this function updates the copy.
   ========================================================= */
// Icons for the records (24x24 paths). Each mood has its own emblem.
const ICON_PATHS = {
  sun: "M12 7a5 5 0 100 10 5 5 0 000-10zM11 1h2v3h-2zM11 20h2v3h-2zM1 11h3v2H1zM20 11h3v2h-3zM4.2 5.6l1.4-1.4 2.1 2.1-1.4 1.4zM16.3 17.7l1.4-1.4 2.1 2.1-1.4 1.4zM4.2 18.4l2.1-2.1 1.4 1.4-2.1 2.1zM16.3 6.3l2.1-2.1 1.4 1.4-2.1 2.1z",
  moon: "M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z",
  drop: "M12 2c3.200 4.700 6.500 7.700 6.500 11.500a6.500 6.500 0 01-13 0C5.500 9.700 8.800 6.700 12 2z",
  heart: "M12 21s-8.500-5.300-8.500-11.300A4.700 4.700 0 0112 7.200a4.700 4.700 0 018.500 2.500C20.500 15.700 12 21 12 21z",
  bolt: "M13.500 1.500L4 14h6.500l-1.500 8.500L20 10h-6.500l1-8.500z",
  star: "M12 1.500l3 6.800 7.400.7-5.600 4.900 1.700 7.300L12 17.400 5.500 21.200l1.700-7.300L1.600 9l7.400-.7L12 1.500z",
  sparkle: "M12 1c.8 5.800 3.200 9.700 11 11-7.800 1.300-10.200 5.200-11 11-.8-5.800-3.200-9.700-11-11 7.800-1.300 10.200-5.200 11-11z"
};
const MOOD_ICON = { happy: "sun", calm: "moon", melancholic: "drop", romantic: "heart", intense: "bolt" };
const iconSVG = (name, cls = "") => `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON_PATHS[name]}" fill="currentColor"/></svg>`;

// Stickers + emblems on every record and sleeve (flat 2D versions).
function decorateRecords() {
  const mood = document.body.dataset.mood || "melancholic";
  $$(".vinyl__label").forEach(label => {
    let emblem = $(".vinyl__icon", label);
    if (!emblem) {
      emblem = document.createElement("span");
      emblem.className = "vinyl__icon";
      const meta = $(".vinyl__label-meta", label);
      label.insertBefore(emblem, meta);
    }
    emblem.innerHTML = iconSVG(MOOD_ICON[mood] || "star");
  });
  $$(".mood-card__disc, .crate__disc, .share-card__disc").forEach(disc => {
    const m = disc.closest("[data-mood]")?.dataset.mood || mood;
    disc.innerHTML = `<span class="disc-emblem">${iconSVG(MOOD_ICON[m] || "star")}</span>`;
  });
  $$(".sleeve").forEach(sleeve => {
    if (!$(".sleeve__stickers", sleeve)) {
      const box = document.createElement("div");
      box.className = "sleeve__stickers";
      box.setAttribute("aria-hidden", "true");
      box.innerHTML = `<span class="stk stk--emblem"></span>
        <span class="stk stk--stereo">HI-FI<br>STEREO</span>
        <span class="stk stk--star">${iconSVG("star")}</span>
        <span class="stk stk--sparkle">${iconSVG("sparkle")}</span>
        <span class="stk stk--code">▌▎▍▌▎▌▍▎▌</span>`;
      sleeve.appendChild(box);
    }
    $(".stk--emblem", sleeve).innerHTML = iconSVG(MOOD_ICON[mood] || "star");
  });
}

function applyMood(mood) {
  state.activeMood = mood;
  document.body.dataset.mood = mood;
  decorateRecords();

  const copy = moodLibrary[mood];
  bindText("moodLabel", copy.label);
  bindText("moodDescription", copy.description);
  bindText("personality", copy.personality);

  // The small sleeve text follows the mood until the user writes their own
  if (!state.record.noteEdited) {
    state.record.note = copy.sleeveNote;
    $("#inputNote").value = copy.sleeveNote;
    bindText("recordNote", copy.sleeveNote);
  }

  // A new mood resets custom colours so the full theme is visible
  setVinylColor(null, null);
  setSleeveColor(null);
  updateMoodControls();
  markScatterMatches();
  updateCrate();
}

function setVinylColor(color, name) {
  state.vinyl = { color, name };
  if (color) {
    document.body.style.setProperty("--vinyl", color);
  } else {
    document.body.style.removeProperty("--vinyl");   // back to the mood colour
  }
  const moodCopy = moodLibrary[state.activeMood];
  bindText("vinylName", name || (moodCopy ? moodCopy.vinylName : "Classic black"));
  markActiveSwatch("#vinylSwatches", color);
}

function setSleeveColor(color) {
  state.sleeveColor = color;
  if (color) {
    document.body.style.setProperty("--sleeve", color);
    document.body.style.setProperty("--sleeve-ink", isLightColor(color) ? "#1f1c19" : "#f4ede1");
  } else {
    document.body.style.removeProperty("--sleeve");
    document.body.style.removeProperty("--sleeve-ink");
  }
  markActiveSwatch("#sleeveSwatches", color);
}

function markActiveSwatch(containerSelector, color) {
  $$(`${containerSelector} .swatch`).forEach(swatch => {
    swatch.classList.toggle("is-active", swatch.dataset.color === (color || ""));
  });
}

function updateMoodControls() {
  $$("[data-mood-choice]").forEach(pill => {
    const choice = pill.dataset.moodChoice;
    const isActive = state.followSpotifyMood ? choice === "auto" : choice === state.activeMood;
    pill.classList.toggle("is-active", isActive);
  });

  const spotifyLabel = moodLibrary[state.spotifyMood].label;
  $("#moodStatus").textContent = state.followSpotifyMood
    ? `Following your Spotify mood: ${spotifyLabel}.`
    : `Custom mood: ${moodLibrary[state.activeMood].label}. Your Spotify mood was ${spotifyLabel}.`;
}


/* =========================================================
   4. FAKE SPOTIFY CONNECTION
   A timed sequence of messages. No real login happens.
   ========================================================= */
const connectionSteps = [
  "Connecting to Spotify…",
  "Reading your listening history…",
  "Finding the songs you couldn't stop playing…",
  "Understanding your mood…",
  "Pressing your record…"
];
const STEP_TIME = 1100;   // milliseconds per step

function startConnection() {
  // After connecting, the same button just scrolls to the record
  if (state.isConnected) {
    $("#home").scrollIntoView({ behavior: "smooth" });
    if (!state.isPlaying) togglePlay();
    return;
  }

  // The index stage pulls a record from the stack and spins it while connecting
  if (window.ixConnect) { window.ixConnect(); return; }

  if (state.isLanding) return;
  state.isLanding = true;
  // 1. the record flies out of the sleeve and lands on the player, 2. then the connect steps run
  landRecord(runConnection);
}

function runConnection() {
  const overlay = $("#connectOverlay");
  const list = $("#connectSteps");
  const bar = $("#connectProgress");

  list.innerHTML = connectionSteps
    .map((text, i) => `<li class="connect__step"><span class="connect__num">0${i + 1}</span><span>${text}</span></li>`)
    .join("");
  const items = $$(".connect__step", list);

  bindText("name", spotifyProfile.name);
  overlay.classList.remove("is-done");
  overlay.classList.add("is-open");
  overlay.setAttribute("aria-hidden", "false");
  document.body.classList.add("no-scroll");

  // Show each step one after the other
  items.forEach((item, i) => {
    setTimeout(() => {
      if (i > 0) {
        items[i - 1].classList.remove("is-active");
        items[i - 1].classList.add("is-done");
      }
      item.classList.add("is-active");
      bar.style.width = `${((i + 1) / items.length) * 100}%`;
    }, 300 + i * STEP_TIME);
  });

  // "Spotify connected"
  const doneAt = 300 + items.length * STEP_TIME;
  setTimeout(() => {
    const last = items[items.length - 1];
    last.classList.remove("is-active");
    last.classList.add("is-done");
    overlay.classList.add("is-done");
  }, doneAt);

  // Reveal the personalised site
  setTimeout(finishConnection, doneAt + 1500);
}

// goTo: optional section to land on (the index stage passes "#home")
function finishConnection(goTo) {
  state.isConnected = true;

  // Mock data → mood analysis
  state.spotifyMood = getDominantMood(tracks);
  state.followSpotifyMood = true;

  document.body.classList.add("is-connected");
  renderProfile();
  renderCharts();
  renderCrate();
  renderTracklist();
  renderOrderTracks();
  setDefaultRecordText();

  // Mood analysis → theme
  applyMood(state.spotifyMood);
  loadTrack(0);

  $$(".js-connect-label").forEach(label => { label.textContent = "Play your record"; });

  const overlay = $("#connectOverlay");
  overlay.classList.remove("is-open");
  overlay.setAttribute("aria-hidden", "true");
  document.body.classList.remove("no-scroll");

  if (goTo) $(goTo).scrollIntoView({ behavior: "smooth" });
  else if (lab.scenes) startScenes();
  else setTimeout(() => $("#record").scrollIntoView({ behavior: "smooth" }), 300);
}

// On the landing page the record flies out of its sleeve onto the 3D player, then the page carries on.
function landRecord(done) {
  const canvas = $("#ttCanvas");
  const src = $(".sleeve-stage--hero .vinyl");
  if (!window.Turntable || !document.body.classList.contains("has-3d") || !canvas || !src) { setTimeout(done, 300); return; }
  { const r0 = canvas.getBoundingClientRect();   // on a phone the player sits below the headline
    if (r0.top > innerHeight * .35 || r0.bottom < innerHeight * .5) window.scrollTo({ top: Math.max(0, r0.top + scrollY - 100), behavior: "auto" }); }
  setTimeout(() => {
    const a = src.getBoundingClientRect(), c = canvas.getBoundingClientRect();
    const spot = Turntable.discScreen && Turntable.discScreen();   // where the camera sees the platter
    const size = spot ? spot.w : c.width * .44;       // the record on the platter
    const squash = spot ? spot.squash : .56;
    const cx = c.left + (spot ? spot.x : c.width * .495), cy = c.top + (spot ? spot.y : c.height * .56);
    const fly = src.cloneNode(true);
    fly.classList.add("fly-record");
    Object.assign(fly.style, { left: a.left + "px", top: a.top + "px", width: a.width + "px", height: a.width + "px", animation: "none" });
    document.body.appendChild(fly);
    document.body.classList.add("landing");
    void fly.offsetWidth;
    const dx = cx - (a.left + a.width / 2), dy = cy - (a.top + a.height / 2), k = size / a.width;
    // up and over...
    fly.style.transform = `translate(${dx * .55}px, ${dy - 150}px) scale(${k * 1.25}) scaleY(${Math.min(1, squash + .24)})`;
    // ...then down onto the platter
    setTimeout(() => {
      fly.classList.add("is-down");
      fly.style.transform = `translate(${dx}px, ${dy}px) scale(${k}) scaleY(${squash})`;
    }, 800);
    setTimeout(() => { Turntable.place(); }, 1250);          // the 3D record takes over
    setTimeout(() => { fly.style.opacity = "0"; }, 1300);
    setTimeout(() => { fly.remove(); document.body.classList.remove("landing"); document.body.classList.add("has-landed"); done(); }, 1900);
  }, 200);
}


/* =========================================================
   5. RENDERING PERSONALISED CONTENT
   ========================================================= */
function renderProfile() {
  const profile = spotifyProfile;
  const topTrack = getTopTrack(tracks);
  const energy = getEnergyScore(tracks);

  bindText("name", profile.name);
  bindText("year", profile.year);
  bindText("topArtist", profile.topArtist);
  bindText("topGenre", profile.topGenre);
  const hs = hoursStat();
  bindText("listeningHours", hs.value);
  bindText("hoursLabel", hs.label);
  bindText("hoursUnit", hs.unit.toLowerCase());
  bindText("hoursNote", hs.note);
  bindText("peakTime", profile.peakListeningTime);
  bindText("topTrack", topTrack.title);
  bindText("topTrackMeta", `${topTrack.artist} · ${playsText(topTrack)}`);
  bindText("energyScore", energy);
  bindText("trackCount", tracks.length);
  bindText("runtime", `${Math.round(getTotalRuntime(tracks) / 60)} min`);

  // Mood breakdown: shows the counting logic on screen
  const counts = countMoods(tracks);
  const dominant = getDominantMood(tracks);
  $("#moodBreakdown").innerHTML = moodOrder.map(mood => `
    <li class="moodbar ${mood === dominant ? "is-dominant" : ""}">
      <span class="moodbar__label">${moodLibrary[mood].label}</span>
      <span class="moodbar__track"><span class="moodbar__fill" style="width:0%" data-width="${(counts[mood] / tracks.length) * 100}"></span></span>
      <span class="moodbar__count">${counts[mood]} / ${tracks.length}</span>
    </li>`).join("");

  // Animate the bars a moment after they appear
  setTimeout(() => {
    $$(".moodbar__fill").forEach(fill => { fill.style.width = `${fill.dataset.width}%`; });
    $("#energyFill").style.width = `${energy}%`;
  }, 600);
}

const playIcon = `<svg class="icon-play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>`;
const pauseIcon = `<svg class="icon-pause" viewBox="0 0 24 24"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>`;

function renderTracklist() {
  $("#tracklist").innerHTML = tracks.map((track, i) => `
    <li class="track" data-index="${i}">
      <button class="track__btn" aria-label="Play ${track.title} by ${track.artist}">
        <span class="track__side">${sideLabel(i)}</span>
        <span class="track__main">
          <span class="track__title">${track.title}</span>
          <span class="track__artist">${track.artist}</span>
        </span>
        <span class="track__eq" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="track__time">${track.duration}</span>
        <span class="track__icon" aria-hidden="true">${playIcon}${pauseIcon}</span>
      </button>
      <button class="track__story" data-story="${i}">Story</button>
      <a class="track__listen" href="${listenLinks(track).spotify}" target="_blank" rel="noopener" aria-label="Listen to ${escapeHTML(track.title)} on Spotify">Listen ↗</a>
    </li>`).join("");
}

function renderOrderTracks() {
  const item = track => `<li>${track.title} <span class="hint">— ${track.artist}</span></li>`;
  $("#sideA").innerHTML = tracks.slice(0, 5).map(item).join("");
  $("#sideB").innerHTML = tracks.slice(5).map(item).join("");
}


/* =========================================================
   6. SIMULATED MUSIC PLAYER
   No audio is streamed. A timer moves the progress bar and
   the CSS spins the record while body has .is-playing.
   ========================================================= */
function loadTrack(index) {
  state.currentTrack = index;
  state.elapsed = 0;
  const track = tracks[index];
  audioOk = false;
  audioEl.pause();
  spDur = 0; spLastPos = 0; spAdvanced = false; spStarted = false;
  if (spReady && track.spotify) { spCmdAt = Date.now(); spCtrl.loadUri(`spotify:track:${track.spotify}`); }
  else if (track.audio && !spReady) { audioEl.src = track.audio; audioEl.load(); } else { audioEl.removeAttribute("src"); }

  $("#playerTitle").textContent = track.title;
  $("#playerArtist").textContent = track.artist;
  $("#playerSide").textContent = sideLabel(index);
  const pl = $("#playerListen");
  if (pl) pl.href = listenLinks(track).spotify;
  $("#timeTotal").textContent = track.duration;
  updateProgress();

  renderPolas();

  // Highlight the current row in the tracklist
  $$(".track").forEach(row => {
    row.classList.toggle("is-current", Number(row.dataset.index) === index);
  });
}

function play() {
  state.isPlaying = true;
  if (spReady && tracks[state.currentTrack].spotify) {
    spCmdAt = Date.now();
    if (!spStarted) { spStarted = true; spCtrl.play(); } else spCtrl.resume();
  } else if (audioEl.getAttribute("src")) audioEl.play().catch(() => {});
  clearInterval(state.playTimer);
  state.playTimer = setInterval(tick, 250);
  updatePlayState();
}

function pause() {
  state.isPlaying = false;
  audioEl.pause();
  if (spReady) { spCmdAt = Date.now(); spCtrl.pause(); }
  clearInterval(state.playTimer);
  updatePlayState();
}

function togglePlay() {
  state.isPlaying ? pause() : play();
}

function playTrack(index) {
  loadTrack(index);
  play();
}

// Runs four times a second while "playing"
function tick() {
  if (spReady) { updateProgress(); return; }   // Spotify drives the clock via playback_update
  if (audioOk) {                           // real file: follow the audio clock; "ended" moves to the next song
    state.elapsed = audioEl.currentTime;
    updateProgress();
    return;
  }
  state.elapsed += 0.25;                   // no file yet: simulate
  if (state.elapsed >= toSeconds(tracks[state.currentTrack].duration)) {
    nextTrack();
    return;
  }
  updateProgress();
}

function nextTrack() {
  playTrack((state.currentTrack + 1) % tracks.length);
}

function prevTrack() {
  // Like a real player: restart the song if we're more than 3s in
  if (state.elapsed > 3) {
    state.elapsed = 0;
    if (audioOk) audioEl.currentTime = 0;
    if (spReady) spCtrl.seek(0);
    updateProgress();
    return;
  }
  playTrack((state.currentTrack - 1 + tracks.length) % tracks.length);
}

function updateProgress() {
  const duration = trackDuration();
  $("#progressFill").style.width = `${(state.elapsed / duration) * 100}%`;
  $("#timeCurrent").textContent = formatTime(state.elapsed);
}

function updatePlayState() {
  document.body.classList.toggle("is-playing", state.isPlaying);
  $("#playBtn").setAttribute("aria-label", state.isPlaying ? "Pause" : "Play");
}

function seek(event) {
  const bar = $("#progressBar").getBoundingClientRect();
  const ratio = Math.min(Math.max((event.clientX - bar.left) / bar.width, 0), 1);
  state.elapsed = ratio * trackDuration();
  if (audioOk) audioEl.currentTime = state.elapsed;
  if (spReady && spStarted) spCtrl.seek(state.elapsed);
  updateProgress();
}

function setupPlayer() {
  // Clicking a track: play it, or pause/resume if it's already current
  $("#tracklist").addEventListener("click", event => {
    const row = event.target.closest(".track");
    if (!row) return;
    if (event.target.closest(".track__listen")) return;
    if (event.target.closest(".track__story")) { openStory(Number(row.dataset.index)); return; }
    const index = Number(row.dataset.index);
    if (index === state.currentTrack) togglePlay();
    else playTrack(index);
  });

  $("#playBtn").addEventListener("click", togglePlay);
  $("#nextBtn").addEventListener("click", nextTrack);
  $("#prevBtn").addEventListener("click", prevTrack);
  $("#progressBar").addEventListener("click", seek);

  // Spacebar = play/pause (but not while typing)
  document.addEventListener("keydown", event => {
    const typing = ["INPUT", "TEXTAREA", "BUTTON"].includes(event.target.tagName);
    if (event.code === "Space" && state.isConnected && !typing) {
      event.preventDefault();
      togglePlay();
    }
  });
}


/* =========================================================
   7. CUSTOMISATION
   Every input writes straight into the state and updates
   all previews through bindText().
   ========================================================= */
function setDefaultRecordText() {
  state.record.title = `${spotifyProfile.name}'s ${spotifyProfile.year}`;
  state.record.subtitle = "Ten songs that followed me everywhere";
  state.record.noteEdited = false;

  $("#inputTitle").value = state.record.title;
  $("#inputSubtitle").value = state.record.subtitle;
  bindText("recordTitle", state.record.title);
  bindText("recordSubtitle", state.record.subtitle);
}

/* ---------- Cover image upload ----------
   The file is read in the browser, cropped square from the centre and
   shrunk to 1200px. It is never sent anywhere. The result is stored as a
   CSS variable (--cover-url), so every sleeve on the page picks it up. */
function setCover(dataUrl) {
  state.cover = dataUrl || null;
  document.body.classList.toggle("has-cover", !!dataUrl);
  if (dataUrl) document.body.style.setProperty("--cover-url", `url("${dataUrl}")`);
  else document.body.style.removeProperty("--cover-url");
  const thumb = $("#coverThumb"), remove = $("#coverRemove");
  if (thumb) { thumb.hidden = !dataUrl; if (dataUrl) thumb.src = dataUrl; }
  if (remove) remove.hidden = !dataUrl;
  const label = $(".cover-up__btn");
  if (label) label.textContent = dataUrl ? "Replace image" : "Upload an image";
}

function loadCoverFile(file) {
  const status = $("#coverStatus");
  if (!file) return;
  if (!file.type.startsWith("image/")) { status.textContent = "That file isn't an image. Try a JPG, PNG or WebP."; return; }
  if (file.size > 30 * 1024 * 1024) { status.textContent = "That image is over 30 MB. Try a smaller one."; return; }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    const side = Math.min(img.naturalWidth, img.naturalHeight), out = Math.min(1200, side);
    const c = document.createElement("canvas");
    c.width = c.height = out;
    c.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
    URL.revokeObjectURL(url);
    setCover(c.toDataURL("image/jpeg", 0.88));
    status.textContent = "Cover added. It shows on the sleeve everywhere, and on the share card.";
  };
  img.onerror = () => { URL.revokeObjectURL(url); status.textContent = "Couldn't read that image. Try a JPG, PNG or WebP."; };
  img.src = url;
}

function setupCoverUpload() {
  const input = $("#coverInput");
  if (!input) return;
  input.addEventListener("change", () => { loadCoverFile(input.files[0]); input.value = ""; });
  $("#coverRemove").addEventListener("click", () => {
    setCover(null);
    $("#coverStatus").textContent = "Cover removed. Back to the generated sleeve.";
  });
  const drop = $(".customize__preview");
  ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("is-drop"); }));
  ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("is-drop"); }));
  drop.addEventListener("drop", e => loadCoverFile(e.dataTransfer && e.dataTransfer.files[0]));
}

function setupCustomization() {
  setupCoverUpload();
  $("#inputTitle").addEventListener("input", event => {
    state.record.title = event.target.value.trim() || "Untitled";
    bindText("recordTitle", state.record.title);
  });

  $("#inputSubtitle").addEventListener("input", event => {
    state.record.subtitle = event.target.value;
    bindText("recordSubtitle", state.record.subtitle);
  });

  $("#inputNote").addEventListener("input", event => {
    state.record.note = event.target.value;
    state.record.noteEdited = true;
    bindText("recordNote", state.record.note);
  });

  // Mood pills
  $$("[data-mood-choice]").forEach(pill => {
    pill.addEventListener("click", () => {
      const choice = pill.dataset.moodChoice;
      if (choice === "auto") {
        state.followSpotifyMood = true;
        applyMood(state.spotifyMood);
      } else {
        state.followSpotifyMood = false;
        applyMood(choice);
      }
    });
  });

  // Colour swatches (an empty data-color means "use the mood colour")
  $$("#vinylSwatches .swatch").forEach(swatch => {
    swatch.addEventListener("click", () => {
      setVinylColor(swatch.dataset.color || null, swatch.dataset.name || null);
    });
  });
  $$("#sleeveSwatches .swatch").forEach(swatch => {
    swatch.addEventListener("click", () => setSleeveColor(swatch.dataset.color || null));
  });

  $("#resetCustom").addEventListener("click", () => {
    setCover(null);
    state.followSpotifyMood = true;
    setDefaultRecordText();
    applyMood(state.spotifyMood);
  });
}


/* =========================================================
   8. CART & MOCK CHECKOUT
   ========================================================= */
function setupOrder() {
  const updateQuantity = change => {
    state.quantity = Math.min(Math.max(state.quantity + change, 1), 10);
    $("#qtyValue").textContent = state.quantity;
    $("#orderPrice").textContent = formatPrice(PRICE * state.quantity);
  };
  $("#qtyMinus").addEventListener("click", () => updateQuantity(-1));
  $("#qtyPlus").addEventListener("click", () => updateQuantity(1));

  $("#addToCart").addEventListener("click", addToCart);
  $("#cartToggle").addEventListener("click", openCart);
  $("#closeCart").addEventListener("click", closeCart);
  $("#drawerBackdrop").addEventListener("click", closeCart);
  document.addEventListener("keydown", event => { if (event.key === "Escape") closeCart(); });

  // Buttons inside the drawer are created dynamically, so listen on the container
  $("#cartBody").addEventListener("click", event => {
    const removeBtn = event.target.closest("[data-remove]");
    if (removeBtn) {
      state.cart.splice(Number(removeBtn.dataset.remove), 1);
      renderCart();
    }
    if (event.target.closest("#checkoutBtn")) checkout();
    if (event.target.closest("[data-close-cart]")) closeCart();
  });
}

function addToCart() {
  // Take a "snapshot" of the record as it looks right now
  const styles = getComputedStyle(document.body);
  const item = {
    title: state.record.title,
    mood: moodLibrary[state.activeMood].label,
    vinylName: $("[data-bind='vinylName']").textContent,
    vinylColor: styles.getPropertyValue("--vinyl").trim(),
    labelColor: styles.getPropertyValue("--label").trim(),
    sleeveColor: styles.getPropertyValue("--sleeve").trim(),
    quantity: state.quantity
  };

  // Same design already in the cart? Just add to its quantity.
  const existing = state.cart.find(entry =>
    entry.title === item.title && entry.vinylName === item.vinylName &&
    entry.mood === item.mood && entry.sleeveColor === item.sleeveColor);
  if (existing) existing.quantity += item.quantity;
  else state.cart.push(item);

  renderCart();
  openCart();

  const button = $("#addToCart");
  button.textContent = "Added ✓";
  setTimeout(() => { button.textContent = "Add to cart"; }, 1600);
}

function getCartCount() {
  return state.cart.reduce((sum, item) => sum + item.quantity, 0);
}

function renderCart() {
  const count = getCartCount();
  const countEl = $("#cartCount");
  countEl.textContent = count;
  countEl.classList.remove("bump");
  void countEl.offsetWidth;          // restart the little bump animation
  countEl.classList.add("bump");

  const body = $("#cartBody");
  if (state.cart.length === 0) {
    body.innerHTML = `
      <div class="cart-empty">
        <p>Nothing pressed yet.</p>
        <a href="#order" class="text-link" data-close-cart>Back to your record</a>
      </div>`;
    return;
  }

  const subtotal = count * PRICE;
  body.innerHTML = `
    ${state.cart.map((item, i) => `
      <div class="cart-item">
        <span class="cart-item__disc" style="--item-vinyl:${item.vinylColor}; --item-label:${item.labelColor}"></span>
        <div>
          <p class="cart-item__title">${escapeHTML(item.title)}</p>
          <p class="cart-item__meta">${item.vinylName} vinyl · ${item.mood} · Qty ${item.quantity}</p>
        </div>
        <div class="cart-item__side">
          <span>${formatPrice(item.quantity * PRICE)}</span>
          <button class="cart-item__remove" data-remove="${i}">Remove</button>
        </div>
      </div>`).join("")}
    <div class="cart-summary">
      <div class="cart-summary__row"><span>Subtotal</span><span>${formatPrice(subtotal)}</span></div>
      <div class="cart-summary__row"><span>Shipping</span><span>${formatPrice(SHIPPING)}</span></div>
      <div class="cart-summary__row cart-summary__row--total"><span>Total</span><span>${formatPrice(subtotal + SHIPPING)}</span></div>
      <button class="btn btn--primary" id="checkoutBtn">Checkout</button>
      <p class="hint" style="text-align:center;margin-top:.8rem">Mock checkout. No payment is taken.</p>
    </div>`;
}

function checkout() {
  const orderNumber = `SND-${Math.floor(10000 + Math.random() * 89999)}`;
  state.cart = [];
  $("#cartCount").textContent = "0";

  $("#cartBody").innerHTML = `
    <div class="cart-confirm">
      <div class="vinyl">
        <div class="vinyl__disc">
          <div class="vinyl__label">
            <span class="vinyl__label-brand">Soundprint</span>
            <span class="vinyl__label-title">${escapeHTML(state.record.title)}</span>
            <span class="vinyl__label-meta">Side A</span>
          </div>
        </div>
        <span class="vinyl__hole"></span>
        <span class="vinyl__shine"></span>
      </div>
      <p class="eyebrow" style="margin:0">Order ${orderNumber}</p>
      <h3>Your record is ready to be pressed.</h3>
      <p class="hint">If this were real, it would arrive in 3–4 weeks.</p>
      <button class="text-link" data-close-cart>Back to the music</button>
    </div>`;
}

function openCart() {
  if (state.cart.length === 0 && !$(".cart-confirm")) renderCart();
  document.body.classList.add("cart-open");
  $("#cartDrawer").setAttribute("aria-hidden", "false");
}

function closeCart() {
  document.body.classList.remove("cart-open");
  $("#cartDrawer").setAttribute("aria-hidden", "true");
}


/* =========================================================
   9. SMALL UI BEHAVIOURS
   ========================================================= */
function setupRevealOnScroll() {
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.15 });

  $$(".reveal").forEach(el => observer.observe(el));
}

function setupNavigation() {
  // The header is always a glass bar now; it only needs a hint once you scroll.
  // Section highlighting and the bottom pill live in stage.js.
  const header = $("#siteHeader");
  window.addEventListener("scroll", () => {
    header.classList.toggle("is-scrolled", window.scrollY > 20);
  }, { passive: true });

  // Every "Connect Spotify" button
  $$(".js-connect").forEach(button => button.addEventListener("click", startConnection));
}


/* =========================================================
   10. V2: MOOD STRIP, PROFILE CHARTS, SHARE CARD
   ========================================================= */


// --- Crate: a 3D cover-flow of the five mood pressings.
// The centred sleeve is the record on the player. Each sleeve has its own
// data-mood, so it shows that mood's palette without changing the page.
function renderCrate() {
  $("#crateFlow").innerHTML = moodOrder.map((mood, i) => `
    <button class="crate__item" data-mood="${mood}" data-pick="${mood}" aria-label="Load ${moodLibrary[mood].vinylName}">
      <span class="crate__disc"></span>
      <span class="crate__sleeve">
        <img class="crate__img" src="img/${({happy:"store",calm:"cozy",melancholic:"dim",romantic:"hands-rings",intense:"digging"})[mood]}.jpg" alt="" />
        <span class="crate__no">No. 0${i + 1}</span>
        <span class="crate__name">${moodLibrary[mood].label}</span>
        <span class="crate__vinyl">${moodLibrary[mood].vinylName}</span>
        <span class="crate__badge">${iconSVG(MOOD_ICON[mood])}</span>
        <span class="crate__stamp">HI-FI<br>STEREO</span>
      </span>
    </button>`).join("");
  updateCrate();
  decorateRecords();
}

function pickMood(mood) {
  state.followSpotifyMood = (mood === state.spotifyMood);
  applyMood(mood);
}

function updateCrate() {
  const items = $$("#crateFlow .crate__item");
  if (!items.length) return;
  const active = moodOrder.indexOf(state.activeMood);
  items.forEach((item, i) => {
    const off = i - active;
    item.style.setProperty("--off", off);
    item.style.setProperty("--abs", Math.abs(off));
    item.style.zIndex = 10 - Math.abs(off);
    item.classList.toggle("is-active", off === 0);
    item.classList.toggle("is-match", item.dataset.mood === state.spotifyMood);
  });
  const copy = moodLibrary[state.activeMood];
  if (!copy) return;                       // before the first mood is applied
  const isMatch = state.activeMood === state.spotifyMood;
  $("#crateCaption").textContent = `${copy.vinylName} · ${copy.label}${isMatch ? " · your Spotify match" : ""}`;
}

function setupCrate() {
  $("#crateFlow").addEventListener("click", event => {
    const item = event.target.closest("[data-pick]");
    if (item) pickMood(item.dataset.pick);
  });
  const step = delta => {
    const next = (moodOrder.indexOf(state.activeMood) + delta + moodOrder.length) % moodOrder.length;
    pickMood(moodOrder[next]);
  };
  $("#cratePrev").addEventListener("click", () => step(-1));
  $("#crateNext").addEventListener("click", () => step(1));
}


// --- Hero decoration: ridge lines (seeded, so it looks the same every load)
function renderRidges() {
  const el = $("#heroRidge");
  if (!el) return;
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const W = 1200, H = 300, rows = 24, step = 6;
  const peaks = [[.2, .09, .55], [.34, .06, .9], [.5, .05, 1], [.62, .07, .75], [.8, .08, .6]];
  let paths = "";
  for (let r = 0; r < rows; r++) {
    const base = 52 + r * ((H - 62) / rows);
    let d = `M0,${H} L0,${base}`;
    for (let x = 0; x <= W; x += step) {
      const t = x / W;
      let amp = 0;
      peaks.forEach(([c, w, a]) => { amp += a * Math.exp(-Math.pow((t - c) / w, 2)); });
      const noise = rand() * 0.6 + 0.4;
      d += ` L${x},${(base - amp * noise * 62 * (0.6 + r / rows * 0.7)).toFixed(1)}`;
    }
    d += ` L${W},${H} Z`;
    paths += `<path d="${d}"/>`;
  }
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${paths}</svg>`;
}

// --- Scroll-linked hero: the vinyl slides out of its sleeve as you scroll
function setupScrollPull() {
  const hero = $("#home");
  const update = () => {
    const pull = Math.min(Math.max(window.scrollY / (hero.offsetHeight * 0.7), 0), 1);
    document.documentElement.style.setProperty("--pull", pull.toFixed(3));
  };
  window.addEventListener("scroll", update, { passive: true });
  update();
}

// --- Home: the five mood cards. Before connecting they start the fake
// connection; afterwards they switch the whole site to that mood.
function setupMoodStrip() {
  $$("#moodStrip .mood-card").forEach(card => {
    card.addEventListener("click", () => {
      if (!state.isConnected) { startConnection(); return; }
      state.followSpotifyMood = false;
      applyMood(card.dataset.mood);
      $("#home").scrollIntoView({ behavior: "smooth" });
    });
  });
}

// --- Profile: listening-by-hour bars and the mood x energy scatter
function renderCharts() {
  const hours = spotifyProfile.listeningByHour;
  const peak = Math.max(...hours);
  const hourName = h => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "am" : "pm"}`;

  $("#hoursChart").innerHTML = hours.map((value, hour) => `
    <span class="hours__bar ${spotifyProfile.peakHours.includes(hour) ? "is-peak" : ""}"
          data-height="${(value / peak) * 100}" title="${hourName(hour)}"></span>`).join("");

  // Dots: x = valence (dark to bright), y = energy, size = plays
  const scatter = $("#scatter");
  if (!scatter) {
    setTimeout(() => { $$(".hours__bar").forEach(bar => { bar.style.height = `${bar.dataset.height}%`; }); }, 700);
    return;
  }
  $$(".scatter__dot", scatter).forEach(dot => dot.remove());
  scatter.insertAdjacentHTML("beforeend", tracks.map(track => {
    const size = Math.round(14 + track.plays / 8);
    return `<span class="scatter__dot" data-track-mood="${track.mood}"
              data-label="${escapeHTML(track.title)} · ${playsText(track)}"
              style="left:${track.valence}%; bottom:${track.energy}%; width:${size}px; height:${size}px"></span>`;
  }).join(""));
  markScatterMatches();

  // Animate in a moment after the section appears
  setTimeout(() => {
    $$(".hours__bar").forEach(bar => { bar.style.height = `${bar.dataset.height}%`; });
    scatter.classList.add("is-drawn");
  }, 700);
}

// Filled dots = songs that share the mood currently shown
function markScatterMatches() {
  $$(".scatter__dot").forEach(dot => {
    dot.classList.toggle("is-match", dot.dataset.trackMood === state.activeMood);
  });
}

// --- Share card: copy link + draw a 1080 x 1350 PNG on a <canvas>
function wrapLines(ctx, text, maxWidth) {
  const lines = [];
  let line = "";
  text.split(" ").forEach(word => {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; }
    else line = test;
  });
  if (line) lines.push(line);
  return lines;
}

async function downloadCard() {
  const status = $("#shareStatus");
  status.textContent = "Pressing your image…";
  if (document.fonts && document.fonts.load) {
    try { await Promise.all([document.fonts.load("800 100px Archivo"), document.fonts.load("400 26px 'IBM Plex Mono'")]); } catch (e) {}
  }
  if (document.fonts && document.fonts.ready) await document.fonts.ready;

  const css = getComputedStyle(document.body);
  const get = name => css.getPropertyValue(name).trim();
  const sleeve = get("--sleeve"), ink = state.cover ? "#f6efe0" : get("--sleeve-ink");
  const vinyl = get("--vinyl"), label = get("--label");
  const weight = get("--display-weight") || "360";

  const W = 1080, H = 1350, pad = 82;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");

  // Paper + sound rings (or the uploaded cover, darkened so the text stays readable)
  ctx.fillStyle = sleeve; ctx.fillRect(0, 0, W, H);
  if (state.cover) {
    try {
      const art = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = state.cover; });
      const side = Math.min(art.width, art.height);
      const scale = Math.max(W, H) / side;                    // cover-fit
      ctx.drawImage(art, (art.width - side) / 2, (art.height - side) / 2, side, side, (W - side * scale) / 2, (H - side * scale) / 2, side * scale, side * scale);
      const shade = ctx.createLinearGradient(0, 0, 0, H);
      shade.addColorStop(0, "rgba(0,0,0,.35)"); shade.addColorStop(.45, "rgba(0,0,0,.15)"); shade.addColorStop(1, "rgba(0,0,0,.7)");
      ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
    } catch (e) { /* fall back to the plain sleeve colour */ }
  }
  ctx.save();
  ctx.strokeStyle = ink; ctx.globalAlpha = .2; ctx.lineWidth = 2;
  for (let r = 40; r < 1400; r += 34) { ctx.beginPath(); ctx.arc(W * .78, H * .56, r, 0, Math.PI * 2); ctx.stroke(); }
  ctx.restore();

  // Header row
  ctx.fillStyle = ink; ctx.globalAlpha = .85;
  ctx.font = "400 26px 'IBM Plex Mono', monospace";
  ctx.textAlign = "left"; ctx.fillText("SOUNDPRINT — NO. 01", pad, pad + 20);
  ctx.textAlign = "right"; ctx.fillText(String(spotifyProfile.year), W - pad, pad + 20);
  ctx.globalAlpha = 1;

  // Record
  const cx = W / 2, cy = 560, R = 290;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = 60; ctx.shadowOffsetY = 30;
  ctx.fillStyle = vinyl; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = "rgba(0,0,0,.16)"; ctx.lineWidth = 1;
  for (let r = R * .36; r < R; r += 4) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke(); }
  ctx.fillStyle = label; ctx.beginPath(); ctx.arc(cx, cy, R * .3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = sleeve; ctx.beginPath(); ctx.arc(cx, cy, 9, 0, Math.PI * 2); ctx.fill();

  // Bottom block, laid out from the bottom up
  ctx.fillStyle = ink; ctx.textAlign = "left";
  const stats = [`${hoursStat().value} ${hoursStat().unit}`, spotifyProfile.topArtist.toUpperCase(), spotifyProfile.peakListeningTime.toUpperCase()];
  const statsY = H - pad;
  ctx.font = "400 24px 'IBM Plex Mono', monospace";
  ctx.textAlign = "left";  ctx.fillText(stats[0], pad, statsY);
  ctx.textAlign = "center"; ctx.fillText(stats[1], W / 2, statsY);
  ctx.textAlign = "right"; ctx.fillText(stats[2], W - pad, statsY);
  ctx.globalAlpha = .3; ctx.fillRect(pad, statsY - 56, W - pad * 2, 2); ctx.globalAlpha = 1;

  ctx.textAlign = "left";
  const subY = statsY - 56 - 36;
  ctx.font = "400 34px 'IBM Plex Mono', monospace"; ctx.globalAlpha = .9;
  ctx.fillText(`${$("[data-bind='vinylName']").textContent} · ${moodLibrary[state.activeMood].label}`.toUpperCase(), pad, subY);
  ctx.globalAlpha = 1;

  let size = 150;
  const title = state.record.title.toUpperCase();
  const titleFont = px => `800 ${px}px Archivo, "Arial Narrow", sans-serif`;
  ctx.font = titleFont(size);
  let lines = wrapLines(ctx, title, W - pad * 2);
  if (lines.length > 2) { size = 104; ctx.font = titleFont(size); lines = wrapLines(ctx, title, W - pad * 2); }
  // a single long word can still be wider than the card: shrink until every line fits
  while (size > 56 && Math.max(...lines.map(l => ctx.measureText(l).width)) > W - pad * 2) { size -= 6; ctx.font = titleFont(size); lines = wrapLines(ctx, title, W - pad * 2); }
  const lineHeight = size * 0.98;
  const firstY = subY - 70 - (lines.length - 1) * lineHeight;
  lines.forEach((line, i) => ctx.fillText(line, pad, firstY + i * lineHeight));

  canvas.toBlob(blob => {
    const link = document.createElement("a");
    const safeName = state.record.title.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "my-record";
    link.href = URL.createObjectURL(blob);
    link.download = `Soundprint - ${safeName}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    status.textContent = "Downloaded ✓";
    setTimeout(() => { status.textContent = "Exports a 1080 × 1350 PNG."; }, 2500);
  }, "image/png");
}

function setupShare() {
  $("#downloadCard").addEventListener("click", downloadCard);
  $("#copyLink").addEventListener("click", async () => {
    const status = $("#shareStatus");
    try {
      await navigator.clipboard.writeText(location.href);
      status.textContent = "Link copied ✓";
    } catch (error) {
      status.textContent = "Couldn't copy here — copy the address bar instead.";
    }
    setTimeout(() => { status.textContent = "Exports a 1080 × 1350 PNG."; }, 2500);
  });
}



/* =========================================================
   10b. LAB — experiments you can switch on and off
   Switches live in the "Lab" panel (bottom left) and are
   remembered in the browser. Add a new experiment by adding
   a key to `lab`, a checkbox with data-lab="key" in index.html,
   and reading lab.key where it matters.
   ========================================================= */
const lab = { scenes: true, gravity: true, collage: false };
try { Object.assign(lab, JSON.parse(localStorage.getItem("soundprintLab") || "{}")); } catch (error) { /* private mode */ }

function applyLab() {
  document.body.classList.toggle("collage", lab.collage);
  document.body.classList.toggle("no-gravity", !lab.gravity);
  $$("[data-lab]").forEach(box => { box.checked = !!lab[box.dataset.lab]; });
  try { localStorage.setItem("soundprintLab", JSON.stringify(lab)); } catch (error) { /* ignore */ }
}

function setupLab() {
  if (/[?&]lab\b/.test(location.search)) $("#lab").hidden = false;
  $("#labToggle").addEventListener("click", () => {
    const panel = $("#labPanel");
    panel.hidden = !panel.hidden;
    $("#labToggle").setAttribute("aria-expanded", String(!panel.hidden));
  });
  $$("[data-lab]").forEach(box => box.addEventListener("change", () => {
    lab[box.dataset.lab] = box.checked;
    applyLab();
  }));
  $("#labReplay").addEventListener("click", () => {
    if (!state.isConnected) { startConnection(); return; }
    $("#labPanel").hidden = true;
    startScenes();
  });
  applyLab();
}

// --- Intro scenes: four full-screen moments, one "Next" button
const sceneState = { index: 0, scenes: [] };

function buildScenes() {
  const p = spotifyProfile, mood = moodLibrary[state.activeMood];
  return [
    { kicker: "Your top artist", big: p.topArtist, small: `${p.topGenre}, on repeat all year.` },
    { kicker: p.live ? "Your ten songs" : "Time spent", big: hoursStat().scene, small: hoursStat().note },
    { kicker: p.live ? "Peak hours" : "After dark", big: p.peakListeningTime, small: p.live ? "Based on your most recent plays. This is when you pressed play most." : "The late shift. This is when you pressed play most." },
    { kicker: "Your mood", big: mood.label, small: mood.description }
  ];
}

function startScenes() {
  sceneState.scenes = buildScenes();
  sceneState.index = 0;
  $("#scenesStage").innerHTML = sceneState.scenes.map((sc, i) => `
    <section class="scene scene--${i + 1}" data-scene="${i}">
      <p class="scene__kicker">${escapeHTML(sc.kicker)}</p>
      <h2 class="scene__big">${escapeHTML(sc.big)}</h2>
      <p class="scene__small">${escapeHTML(sc.small)}</p>
    </section>`).join("");
  $("#scenesDots").innerHTML = sceneState.scenes.map(() => "<i></i>").join("");
  const overlay = $("#scenes");
  overlay.classList.add("is-open");
  overlay.setAttribute("aria-hidden", "false");
  document.body.classList.add("no-scroll");
  showScene(0);
}

function showScene(index) {
  sceneState.index = index;
  $$(".scene").forEach((el, i) => {
    el.classList.toggle("is-active", i === index);
    el.classList.toggle("is-past", i < index);
  });
  $$("#scenesDots i").forEach((dot, i) => dot.classList.toggle("is-on", i <= index));
  const last = index === sceneState.scenes.length - 1;
  $("#scenesNext").textContent = last ? "See my record" : "Next";
}

function nextScene() {
  if (sceneState.index < sceneState.scenes.length - 1) showScene(sceneState.index + 1);
  else closeScenes(true);
}

function closeScenes(scroll) {
  const overlay = $("#scenes");
  overlay.classList.remove("is-open");
  overlay.setAttribute("aria-hidden", "true");
  document.body.classList.remove("no-scroll");
  if (scroll) setTimeout(() => $("#record").scrollIntoView({ behavior: "smooth" }), 250);
}

function setupScenes() {
  $("#scenesNext").addEventListener("click", nextScene);
  $("#scenesSkip").addEventListener("click", () => closeScenes(true));
  document.addEventListener("keydown", event => {
    if (!$("#scenes").classList.contains("is-open")) return;
    if (event.key === "ArrowRight" || event.key === "Enter") nextScene();
    if (event.key === "Escape") closeScenes(true);
  });
}

/* =========================================================
   10c. CLARITY: step tracker, section hints, song stories
   ========================================================= */
const howText = {
  record: "Press play, or press a song below. Use Story on any song for its scrapbook page.",
  crate: "Flip through the other moods. Press one to re-theme the whole site.",
  profile: "Your year in numbers. Nothing to do here, just look.",
  customize: "Pick colours and a title for your record. The preview updates as you go.",
  share: "Make a picture of your record to post.",
  order: "Choose a size and add it to your cart. This is a demo, so no real payment."
};

function setupClarity() {
  $$("[data-vstyle]").forEach(btn => btn.addEventListener("click", () => {
    $$("[data-vstyle]").forEach(b => b.classList.toggle("is-active", b === btn));
    if (window.setVinylStyle) window.setVinylStyle(btn.dataset.vstyle);
  }));
  Object.keys(howText).forEach(id => {
    const sec = document.getElementById(id);
    if (!sec || sec.querySelector(".how")) return;
    const p = document.createElement("p");
    p.className = "how";
    p.textContent = "What to do: " + howText[id];
    const eyebrow = sec.querySelector(".eyebrow");
    if (eyebrow) eyebrow.insertAdjacentElement("afterend", p); else sec.prepend(p);
  });

  // Player hint fades after a few seconds
  setTimeout(() => { const hint = $(".tt-hint"); if (hint) hint.classList.add("is-faded"); }, 9000);

  // 3D player prev / next
  $("#ttPrev").addEventListener("click", prevTrack);
  $("#ttNext").addEventListener("click", nextTrack);

  // Story modal
  $("#story").addEventListener("click", e => { if (e.target.id === "story" || e.target.closest(".story__close")) closeStory(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeStory(); });
}

function openStory(i) {
  const t = tracks[i], mood = moodLibrary[state.activeMood] || {};
  const hour = [11, 2, 0, 10, 23, 14, 21, 1, 22, 8][i % 10];
  const hh = h => (h % 12 || 12) + (h < 12 ? " am" : " pm");
  const notes = ["this one got me through the 2 am walks", "on repeat all summer", "never skipped. not once", "best with headphones", "play it loud", "the one I send to everyone"];
  const swatches = [0, 1, 2, 3, 4].map(n => `<i style="background:color-mix(in srgb, var(--accent) ${100 - n * 22}%, var(--ink))"></i>`).join("");
  $("#storyPaper").innerHTML = `
    <button class="story__close" aria-label="Close">Close ✕</button>
    <p class="story__side">${sideLabel(i)} · ${t.album}</p>
    <h3 class="story__title">“${escapeHTML(t.title)}”</h3>
    <p class="story__kind">SINGLE · ${escapeHTML(t.artist)}</p>
    <div class="story__facts">
      <b>${t.live ? "Rank:" : "Played:"}</b> ${t.live ? `#${t.rank} in your top ten` : `${t.plays} times this year`}<br>
      <b>Usually at:</b> ${hh(hour)}<br>
      <b>Mood:</b> ${t.mood} · energy ${t.energy}%
    </div>
    <div class="story__swatch">${swatches}</div>
    <div class="story__polaroid"><img class="photo" src="${t.cover || `img/${i % 2 ? 'polaroid2' : 'polaroid'}.jpg`}" alt=""><em>${escapeHTML(t.album)}</em></div>
    <p class="story__note">${notes[i % notes.length]} ↗</p>
    <button class="btn btn--primary story__play" id="storyPlay">Play this song</button>
    <p class="story__listen"><a href="${listenLinks(t).spotify}" target="_blank" rel="noopener">Listen to the full song on Spotify ↗</a> · <a href="${listenLinks(t).youtube}" target="_blank" rel="noopener">YouTube ↗</a></p>`;
  $("#storyPlay").addEventListener("click", () => { closeStory(); playTrack(i); });
  $("#story").hidden = false;
  document.body.classList.add("no-scroll");
}
function closeStory() {
  const el = $("#story");
  if (el.hidden) return;
  el.hidden = true;
  document.body.classList.remove("no-scroll");
}

/* =========================================================
   11. START-UP
   ========================================================= */
setupNavigation();
setupRevealOnScroll();
setupPlayer();
setupCustomization();
setupOrder();
setupMoodStrip();
renderRidges();
setupScrollPull();
setupCrate();
setupShare();
setupLab();
setupScenes();
window.addEventListener("load", () => { if (!(window.Turntable && Turntable.init($("#turntable3d")))) document.body.classList.add("no-3d"); });   // 3D player lives on the landing page
setupClarity();
initSpotify();


// Polaroid stack: the albums on your record. The first one is the album that is playing.
const albumPalette = ["#6b4a35", "#3d4a47", "#5a3a3a", "#4a4a5e", "#7a6240", "#33302c"];
function renderPolas() {
  const box = $("#polas");
  if (!box) return;
  const albums = [];
  tracks.forEach((t, i) => { if (!albums.find(a => a.album === t.album)) albums.push({ album: t.album, artist: t.artist, first: i, cover: t.cover }); });
  const cur = albums.findIndex(a => a.album === tracks[state.currentTrack].album);
  const order = [0, 1, 2].map(n => albums[(cur + n) % albums.length]);
  const rot = [-7, 4, -3], top = [0, 175, 350], left = [0, 70, 6];
  box.innerHTML = order.map((a, n) => {
    const idx = albums.indexOf(a);
    return `<button class="pola${n === 0 ? " is-now" : ""}" data-first="${a.first}" style="--c:${albumPalette[idx % albumPalette.length]};--r:${rot[n]}deg;--t:${top[n]}px;--l:${left[n]}px">
      <span class="pola__icon">${iconSVG(["star","sparkle","heart","bolt","moon","sun"][idx % 6])}</span>
      <span class="pola__art"><img class="pola__img" src="${a.cover || `img/${["dim","cozy","player-tea","store","hands","digging"][idx % 6]}.jpg`}" alt="" /><i></i><b>${escapeHTML(a.album)}</b><em>${escapeHTML(a.artist)}</em></span>
      <span class="pola__cap"><span>${spotifyProfile.year}</span><span>${n === 0 ? "NOW" : "NO." + (idx + 1)}</span><span>${escapeHTML(a.artist.split(" ").pop())}</span></span>
    </button>`;
  }).join("");
  $$(".pola", box).forEach(b => b.addEventListener("click", () => { loadTrack(Number(b.dataset.first)); play(); }));
}

document.addEventListener("DOMContentLoaded", decorateRecords);


/* =========================================================
   Draggable vinyls (the discs on the "Flip through the stack" section)
   Grab a record, move it anywhere in the section, let go and it keeps a little momentum.
   ========================================================= */
function setupDraggableDiscs() {
  const discs = $$(".disc-cluster i");
  if (!discs.length) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let topZ = 5;
  discs.forEach(disc => {
    let dx = 0, dy = 0, rot = 0, vx = 0, vy = 0, lastX = 0, lastY = 0, lastT = 0, drag = false, raf = null, sx = 0, sy = 0;
    const apply = () => {
      disc.style.translate = `${dx}px ${dy}px`; disc.style.rotate = `${rot}deg`;
      // keep the record inside its section
      const box = disc.closest(".crate").getBoundingClientRect(), r = disc.getBoundingClientRect();
      const fx = r.left < box.left ? box.left - r.left : r.right > box.right ? box.right - r.right : 0;
      const fy = r.top < box.top ? box.top - r.top : r.bottom > box.bottom ? box.bottom - r.bottom : 0;
      if (fx || fy) { dx += fx; dy += fy; if (fx) vx *= -0.5; if (fy) vy *= -0.5; disc.style.translate = `${dx}px ${dy}px`; }
    };
    const glide = () => {
      if (drag) return;
      vx *= 0.94; vy *= 0.94;
      dx += vx; dy += vy; rot += vx * 1.4;
      apply();
      if (Math.abs(vx) + Math.abs(vy) > 0.15) raf = requestAnimationFrame(glide);
    };
    disc.addEventListener("pointerdown", e => {
      drag = true; cancelAnimationFrame(raf);
      disc.setPointerCapture(e.pointerId);
      disc.classList.add("is-grabbed");
      disc.style.zIndex = ++topZ;
      sx = e.clientX - dx; sy = e.clientY - dy;
      lastX = e.clientX; lastY = e.clientY; lastT = performance.now(); vx = vy = 0;
      e.preventDefault();
    });
    disc.addEventListener("pointermove", e => {
      if (!drag) return;
      const now = performance.now(), dt = Math.max(1, now - lastT);
      vx = (e.clientX - lastX) / dt * 16; vy = (e.clientY - lastY) / dt * 16;
      lastX = e.clientX; lastY = e.clientY; lastT = now;
      const nx = e.clientX - sx;
      rot += (nx - dx) * 0.5;
      dx = nx; dy = e.clientY - sy;
      apply();
    });
    const end = () => {
      if (!drag) return;
      drag = false; disc.classList.remove("is-grabbed");
      if (!reduce) raf = requestAnimationFrame(glide);
    };
    disc.addEventListener("pointerup", end);
    disc.addEventListener("pointercancel", end);
  });
}
setupDraggableDiscs();
