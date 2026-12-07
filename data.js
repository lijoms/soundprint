/* =========================================================
   SOUNDPRINT — data.js
   ---------------------------------------------------------
   MOCK SPOTIFY DATA
   Nothing in this file comes from the real Spotify API.
   The ten songs are real tracks (artist, album and length
   are real), but the play counts, energy and valence values
   are made up for the prototype.
   ========================================================= */

/* How songs play:
   "spotify" = Spotify's embedded player (needs the site to be hosted on a normal
               web address, e.g. GitHub Pages. Full songs play when the visitor is
               logged in to Spotify in that browser; otherwise they hear 30-second previews).
   "files"   = your own MP3s in the audio/ folder (see audio/README.md).
   If the chosen mode isn't available, the player falls back to the animated simulation. */
const playbackMode = "spotify";

const spotifyProfile = {
  name: "Constanza",
  year: 2026,
  topArtist: "Lizzy McAlpine",
  topGenre: "Indie Folk",
  listeningHours: 1284,
  peakListeningTime: "11 pm – 2 am",

  // Relative listening per hour of the day, midnight to 11 pm (mock data).
  // The profile chart draws these as 24 bars.
  listeningByHour: [190, 150, 60, 20, 8, 4, 3, 4, 8, 14, 22, 32, 44, 52, 56, 60, 58, 54, 58, 66, 78, 100, 150, 210],
  peakHours: [23, 0, 1],   // which bars get highlighted

  // Each track has a "mood" tag. The script counts these tags
  // to decide the dominant mood of the whole record.
  topTracks: [
    { title: "Spring Into Summer",              artist: "Lizzy McAlpine",         album: "Older (and Wiser)",              duration: "4:22", mood: "melancholic", energy: 38, plays: 241, valence: 30, spotify: "6oCXDaFZYL7sHnowv6pdXb", audio: "audio/01-spring-into-summer.mp3" },
    { title: "Promise",                         artist: "Laufey",                 album: "Bewitched",                      duration: "3:54", mood: "melancholic", energy: 26, plays: 226, valence: 24, spotify: "4LHq10VKu3fSIg8EeVRi09", audio: "audio/02-promise.mp3" },
    { title: "Do I Wanna Know?",                artist: "Hozier",                 album: "Live at the BBC",                duration: "4:17", mood: "melancholic", energy: 34, plays: 209, valence: 22, spotify: "3Tgv4rvWBVwnbmUTlJwzk0", audio: "audio/03-do-i-wanna-know.mp3" },
    { title: "Purple Rain",                     artist: "Prince & The Revolution", album: "Purple Rain",                   duration: "8:40", mood: "melancholic", energy: 30, plays: 193, valence: 12, spotify: "54X78diSLoUDI3joC2bjMz", audio: "audio/04-purple-rain.mp3" },
    { title: "Orbiter",                         artist: "Noah Kahan",             album: "The Great Divide: The Last Of The Bugs", duration: "4:46", mood: "melancholic", energy: 38, plays: 178, valence: 28, spotify: "77fL8ATR0dpUDLI0XLmDBV", audio: "audio/05-orbiter.mp3" },
    { title: "No Surprises",                    artist: "Radiohead",              album: "OK Computer",                    duration: "3:49", mood: "melancholic", energy: 32, plays: 164, valence: 20, spotify: "10nyNJ6zNy2YVYLrcwLccB", audio: "audio/06-no-surprises.mp3" },
    { title: "End of Beginning",                artist: "Djo",                    album: "DECIDE",                         duration: "2:39", mood: "melancholic", energy: 42, plays: 151, valence: 34, spotify: "3qhlB30KknSejmIvZZLjOD", audio: "audio/07-end-of-beginning.mp3" },
    { title: "Scott Street",                    artist: "Phoebe Bridgers",        album: "Stranger in the Alps",           duration: "5:05", mood: "melancholic", energy: 24, plays: 138, valence: 16, spotify: "6Uwi2Qk3H7fM4b4W4ExrAp", audio: "audio/08-scott-street.mp3" },
    { title: "Isimo",                           artist: "Bleachers",              album: "Bleachers",                      duration: "3:23", mood: "melancholic", energy: 44, plays: 126, valence: 36, spotify: "3rNqa21S7XpJ5v1WjoAqee", audio: "audio/09-isimo.mp3" },
    { title: "Apocalypse",                      artist: "Cigarettes After Sex",   album: "Cigarettes After Sex",           duration: "4:50", mood: "melancholic", energy: 22, plays: 112, valence: 18, spotify: "1oAwsWBovWRIp7qLMGPIet", audio: "audio/10-apocalypse.mp3" }
  ]
};

/* ---------------------------------------------------------
   MOOD LIBRARY
   Copy that changes with each mood. The colours for each
   mood live in style.css (see the "THEMES" section there).
   --------------------------------------------------------- */
const moodOrder = ["happy", "calm", "melancholic", "romantic", "intense"];

const moodLibrary = {
  happy: {
    label: "Happy",
    vinylName: "Amber haze",
    description: "Your year sounded bright, restless and a little bit reckless.",
    personality: "You treated every week like the first warm day of the year — windows down, chorus up, skipping straight to the good part.",
    sleeveNote: "Play loud. Play often."
  },
  calm: {
    label: "Calm",
    vinylName: "Sage mist",
    description: "Your year sounded soft, slow and quietly certain.",
    personality: "You found the quiet in everything — Sunday mornings, long walks, songs that never needed to raise their voice.",
    sleeveNote: "For slow mornings and open windows."
  },
  melancholic: {
    label: "Melancholic",
    vinylName: "Midnight blue",
    description: "Your year sounded nostalgic, dreamy and slightly dramatic.",
    personality: "Your year lived somewhere between late-night nostalgia, soft chaos and songs you played far too many times.",
    sleeveNote: "For the 2 a.m. walks home."
  },
  romantic: {
    label: "Romantic",
    vinylName: "Wine red",
    description: "Your year sounded warm, close and a little lovesick.",
    personality: "You listened like someone writing letters they'd never send — every song a small confession.",
    sleeveNote: "For someone, probably."
  },
  intense: {
    label: "Intense",
    vinylName: "Obsidian",
    description: "Your year sounded loud, dark and completely sure of itself.",
    personality: "You didn't listen to music so much as walk into it — heavy, close and always at full volume.",
    sleeveNote: "Do not play quietly."
  }
};

/* Real songs open on Spotify / YouTube in a new tab.
   (A published page cannot stream audio itself, so "Listen" links out.) */
function listenLinks(track) {
  const q = encodeURIComponent(`${track.title} ${track.artist}`);
  return {
    spotify: track.spotify ? `https://open.spotify.com/track/${track.spotify}` : `https://open.spotify.com/search/${q}`,
    youtube: `https://www.youtube.com/results?search_query=${q}`
  };
}
