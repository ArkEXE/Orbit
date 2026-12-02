const getElement = (id) => document.getElementById(id);
const canvasIds = [
  "scene",
  "field",
  "roll",
  "trace",
  "pitchWheel",
  "dynamics",
  "keybed",
];
const contexts = {};
const prefersReducedMotion = window.matchMedia(
  "(prefers-reduced-motion: reduce)",
).matches;
const soundfontPitchNames = [
  "C",
  "Db",
  "D",
  "Eb",
  "E",
  "F",
  "Gb",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
];

canvasIds.forEach((id) => {
  contexts[id] = getElement(id).getContext("2d");
});

let midi = null;
let notes = [];
let mutedTracks = new Set();
let soloedTracks = new Set();
let longestNoteDuration = 0;
let noteTimelineEvents = [];
let activeNoteSet = new Set();
let activeNoteCursor = 0;
let lastActiveNoteTime = null;
let activeNoteRevision = 0;
let currentActiveNotes = [];
let nextPlaybackNoteIndex = 0;
let lastOverlayUpdateTime = 0;
let duration = 0;
let isPlaying = false;
let hasStartedPlayback = false;
let audioPlaybackStartTime = 0;
let playbackOffset = 0;
let particles = [];
let orbitalTrailNotes = [];
let orbitalEnergy = 0;
let playbackTailTime = 0;
let lastFrameTime = 0;
let lastPopupTime = -Infinity;
let popupSequence = 0;
let audioContext = null;
let soundfontPlayers = new Map();
let scheduledAudioVoices = [];
let isLoadingInstruments = false;

const audioScheduleLead = 0.08;
const orbitalTrailDuration = 1.1;
function resizeCanvas(canvas) {
  const bounds = canvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(bounds.width * devicePixelRatio));
  const height = Math.max(1, Math.round(bounds.height * devicePixelRatio));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  contexts[canvas.id].setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
}

function resizeCanvases() {
  canvasIds.forEach((id) => resizeCanvas(getElement(id)));
}

window.addEventListener("resize", resizeCanvases);

function formatTime(seconds) {
  return seconds.toFixed(2);
}

function buildLedger() {
  const ledger = getElement("ledger");
  ledger.innerHTML =
    '<div class="rows"><div>NO.</div><div>TIME / LENGTH</div><div>PITCH</div></div>';

  notes.slice(0, 18).forEach((note, index) => {
    const row = document.createElement("div");
    row.className = "rows";
    row.style.gridColumn = "1/-1";
    row.innerHTML =
      `<div class="hot">${String(index + 1).padStart(4, "0")}</div>` +
      `<div>${formatTime(note.time)} / ${formatTime(note.duration)}</div>` +
      `<div>${getNoteName(note.midi)}</div>`;
    ledger.appendChild(row);
  });
}

function getNoteName(noteNumber) {
  const pitchNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  return pitchNames[noteNumber % 12] + (Math.floor(noteNumber / 12) - 1);
}

function getNoteIndexAtOrAfter(time) {
  let low = 0;
  let high = notes.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (notes[middle].time < time) low = middle + 1;
    else high = middle;
  }

  return low;
}

function resetActiveNoteTimeline() {
  noteTimelineEvents = [];
  notes.forEach((note) => {
    if (note.duration <= 0) return;
    noteTimelineEvents.push(
      { time: note.time, note, isStart: true },
      { time: note.time + note.duration, note, isStart: false },
    );
  });
  noteTimelineEvents.sort(
    (first, second) =>
      first.time - second.time || Number(first.isStart) - Number(second.isStart),
  );
  activeNoteSet.clear();
  activeNoteCursor = 0;
  lastActiveNoteTime = null;
  currentActiveNotes = [];
  activeNoteRevision += 1;
}

function getActiveNotesAtTime(time) {
  let changed = false;

  if (lastActiveNoteTime === null || time < lastActiveNoteTime) {
    activeNoteSet.clear();
    activeNoteCursor = 0;
    changed = true;
  }

  while (
    activeNoteCursor < noteTimelineEvents.length &&
    noteTimelineEvents[activeNoteCursor].time <= time
  ) {
    const event = noteTimelineEvents[activeNoteCursor];
    if (event.isStart) activeNoteSet.add(event.note);
    else activeNoteSet.delete(event.note);
    activeNoteCursor += 1;
    changed = true;
  }

  if (changed) {
    currentActiveNotes = [...activeNoteSet];
    activeNoteRevision += 1;
  }
  lastActiveNoteTime = time;
  return currentActiveNotes;
}

