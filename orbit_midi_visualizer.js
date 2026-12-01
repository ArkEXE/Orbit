const getElement = (id) => document.getElementById(id);
const canvasIds = ["scene", "field", "roll", "trace"];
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

function resizeCanvases() {
  canvasIds.forEach((id) => {
    const canvas = getElement(id);
    const bounds = canvas.getBoundingClientRect();

    canvas.width = Math.max(1, bounds.width * devicePixelRatio);
    canvas.height = Math.max(1, bounds.height * devicePixelRatio);
    contexts[id].setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  });

  drawPianoRoll();
  drawSpectralField();
}

window.addEventListener("resize", resizeCanvases);

function formatTime(seconds) {
  return seconds.toFixed(2);
}

getElement("midiFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  if (!file) return;

  try {
    const data = await file.arrayBuffer();
    midi = new Midi(data);
    notes = midi.tracks
      .flatMap((track, trackIndex) =>
        track.notes.map((note) => ({
          ...note,
          time: note.time,
          duration: note.duration,
          track: trackIndex,
          name: track.name || `TRACK ${trackIndex + 1}`,
        })),
      )
      .sort((first, second) => first.time - second.time);
    duration = Math.max(
      1,
      midi.duration || Math.max(...notes.map((note) => note.time + note.duration), 1),
    );
    stopAudioPlayback();
    soundfontPlayers = new Map();
    playbackOffset = 0;
    particles = [];
    orbitalTrailNotes = [];
    playbackTailTime = 0;
    lastPopupTime = -Infinity;
    isPlaying = false;
    hasStartedPlayback = false;
    clearEventPopups();

    getElement("play").disabled = false;
    getElement("stop").disabled = false;
    getElement("reset").disabled = false;
    getElement("empty").style.display = "none";
    getElement("status").textContent = `${file.name} / ${notes.length} NOTES`;
    getElement("headerInfo").textContent =
      `${midi.tracks.length} TRACKS / ${notes.length} EVENTS`;
    getElement("f1").innerHTML =
      `FILE / ${file.name}<br>EVENTS / ${notes.length}<br>DURATION / ${formatTime(duration)} SEC`;
    getElement("f2").innerHTML =
      `NOTE FIELD<br>CH. ${midi.tracks.length}<br>VELOCITY / ACTIVE<br>TIME / 0.00`;
    buildLedger();
    resizeCanvases();
  } catch (error) {
    getElement("status").textContent = "COULD NOT READ MIDI";
    console.error(error);
  }
});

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

getElement("play").onclick = async () => {
  if (!midi || isPlaying || isLoadingInstruments) return;

  isLoadingInstruments = true;
  getElement("play").disabled = true;
  getElement("status").textContent = "LOADING INSTRUMENTS...";

  try {
    await Tone.start();
    await loadSoundfontPlayers();

    if (playbackOffset === 0 && notes.length && notes[0].time > 0) {
      playbackOffset = notes[0].time;
    }

    if (playbackOffset >= duration) {
      playbackOffset = 0;
      orbitalTrailNotes = [];
      playbackTailTime = 0;
    }

    audioPlaybackStartTime =
      scheduleAudioPlayback(playbackOffset) - playbackOffset;
    isPlaying = true;
    hasStartedPlayback = true;
    getElement("status").textContent = "PLAYBACK / LIVE";
  } catch (error) {
    stopAudioPlayback();
    isPlaying = false;
    getElement("status").textContent = "AUDIO PLAYBACK FAILED";
    console.error("Could not load or play MIDI instruments.", error);
  } finally {
    isLoadingInstruments = false;
    getElement("play").disabled = false;
  }
};

getElement("stop").onclick = () => {
  if (isPlaying) {
    playbackOffset = Math.min(
      duration,
      Math.max(0, getPlaybackTime()),
    );
    isPlaying = false;
  }

  stopAudioPlayback();
  getElement("status").textContent = "PAUSED";
};

getElement("reset").onclick = () => {
  isPlaying = false;
  hasStartedPlayback = false;
  playbackOffset = 0;
  particles = [];
  orbitalTrailNotes = [];
  playbackTailTime = 0;
  lastPopupTime = -Infinity;
  clearEventPopups();
  stopAudioPlayback();
  getElement("status").textContent = "READY";
};

async function loadSoundfontPlayers() {
  audioContext = Tone.getContext().rawContext;

  const instrumentGroups = new Map();
  midi.tracks.forEach((track, trackIndex) => {
    const trackNotes = notes.filter((note) => note.track === trackIndex);
    if (!trackNotes.length) return;

    const program = track.instrument.number;
    const instrumentName = getSoundfontInstrumentName(track);
    const group = instrumentGroups.get(program) || {
      instrumentName,
      pitches: new Set(),
    };

    trackNotes.forEach((note) =>
      group.pitches.add(getSoundfontNoteName(note.midi)),
    );
    instrumentGroups.set(program, group);
  });

  if (
    instrumentGroups.size === soundfontPlayers.size &&
    [...instrumentGroups.keys()].every((program) => soundfontPlayers.has(program))
  ) {
    return;
  }

  await Promise.all(
    [...instrumentGroups.entries()].map(async ([program, group]) => {
      if (soundfontPlayers.has(program)) return;

      const player = await Soundfont.instrument(
        audioContext,
        group.instrumentName,
        {
          soundfont: "FluidR3_GM",
          format: "mp3",
          notes: [...group.pitches],
        },
      );
      soundfontPlayers.set(program, player);
    }),
  );
}

function getSoundfontInstrumentName(track) {
  const instrumentName = track.instrument.name || "acoustic grand piano";
  return instrumentName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function getSoundfontNoteName(noteNumber) {
  const pitchName = soundfontPitchNames[noteNumber % 12];
  const octave = Math.floor(noteNumber / 12) - 1;
  return `${pitchName}${octave}`;
}

function scheduleAudioPlayback(fromTime) {
  stopAudioPlayback();

  const audioStartTime = audioContext.currentTime + audioScheduleLead;

  notes.forEach((note) => {
    const track = midi.tracks[note.track];
    const program = track.instrument.number;
    const instrument = soundfontPlayers.get(program);
    const noteEnd = note.time + note.duration;

    if (!instrument || noteEnd <= fromTime) return;

    const noteStart = Math.max(note.time, fromTime);
    const startTime = audioStartTime + noteStart - fromTime;
    const noteDuration = noteEnd - noteStart;
    const channelVolume = getControllerValue(track, 7, noteStart, 1);
    const voice = instrument.play(note.midi, startTime, {
      duration: noteDuration,
      gain: note.velocity * channelVolume,
    });

    if (voice) {
      trackAudioVoice(voice);
      applyPitchExpression(voice, track, noteStart, noteEnd, startTime);
    }
  });

  return audioStartTime;
}

function stopAudioPlayback() {
  const voices = scheduledAudioVoices;
  scheduledAudioVoices = [];
  voices.forEach((voice) => {
    if (!voice.finished) {
      voice.stop();
    }
  });
}

function trackAudioVoice(voice) {
  const source = voice.source;
  const onEnded = source.onended;

  source.onended = function (event) {
    voice.finished = true;
    scheduledAudioVoices = scheduledAudioVoices.filter(
      (scheduledVoice) => scheduledVoice !== voice,
    );
    if (onEnded) {
      onEnded.call(this, event);
    }
  };

  scheduledAudioVoices.push(voice);
}

function clearEventPopups() {
  getElement("eventPopups").replaceChildren();
}

function getControllerValue(track, controllerNumber, atTime, defaultValue) {
  const events = track.controlChanges[String(controllerNumber)] || [];
  let value = defaultValue;

  events.forEach((event) => {
    if (event.time <= atTime) {
      value = event.value;
    }
  });

  return value;
}

function applyPitchExpression(voice, track, noteStart, noteEnd, audioStartTime) {
  const pitch = voice.source && voice.source.detune;
  if (!pitch) return;

  const pitchBends = track.pitchBends || [];
  let bendAtStart = 0;

  pitchBends.forEach((event) => {
    if (event.time <= noteStart) {
      bendAtStart = event.value;
    }
  });

  pitch.setValueAtTime(bendAtStart * 200, audioStartTime);
  pitchBends
    .filter((event) => event.time > noteStart && event.time < noteEnd)
    .forEach((event) => {
      pitch.setValueAtTime(
        event.value * 200,
        audioStartTime + event.time - noteStart,
      );
    });

  const modulationEvents = track.controlChanges["1"] || [];
  const modulationAtStart = getControllerValue(track, 1, noteStart, 0);
  const modulationDuringNote = modulationEvents.filter(
    (event) => event.time > noteStart && event.time < noteEnd,
  );

  if (modulationAtStart === 0 && modulationDuringNote.length === 0) return;

  const vibrato = audioContext.createOscillator();
  const vibratoDepth = audioContext.createGain();
  vibrato.frequency.value = 5.5;
  vibratoDepth.gain.setValueAtTime(modulationAtStart * 200, audioStartTime);
  modulationDuringNote.forEach((event) => {
    vibratoDepth.gain.setValueAtTime(
      event.value * 200,
      audioStartTime + event.time - noteStart,
    );
  });
  vibrato.connect(vibratoDepth);
  vibratoDepth.connect(pitch);
  vibrato.start(audioStartTime);
  vibrato.stop(audioStartTime + noteEnd - noteStart);
}

function getPlaybackTime() {
  return isPlaying
    ? Math.max(
        playbackOffset,
        audioContext.currentTime - audioPlaybackStartTime,
      )
    : playbackOffset;
}

function getVisualizationTime() {
  if (!midi || isPlaying || hasStartedPlayback) {
    return getPlaybackTime();
  }

  return ((performance.now() / 1000) * 1.8) % duration;
}

function drawPianoRoll(currentTime = getVisualizationTime()) {
  const canvas = getElement("roll");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const context = contexts.roll;
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#e6e8e7";
  context.fillRect(0, 0, width, height);

  if (!notes.length) {
    drawGrid(context, width, height);
    return;
  }

  const lowestNote = Math.min(...notes.map((note) => note.midi)) - 2;
  const highestNote = Math.max(...notes.map((note) => note.midi)) + 2;
  const noteRange = highestNote - lowestNote + 1;
  const leftPadding = 34;
  const plotTop = 24;
  const usableWidth = width - leftPadding;
  const rowHeight = (height - plotTop) / noteRange;

  for (let pitch = lowestNote; pitch <= highestNote; pitch += 1) {
    const y = height - (pitch - lowestNote + 1) * rowHeight;
    context.strokeStyle = pitch % 12 === 0 ? "#aab5b9" : "#c8cdce";
    context.lineWidth = 0.5;
    context.beginPath();
    context.moveTo(leftPadding, y);
    context.lineTo(width, y);
    context.stroke();

    if (pitch % 12 === 0) {
      context.fillStyle = "#66747b";
      context.font = "9px IBM Plex Mono";
      context.fillText(getNoteName(pitch), 4, y + 3);
    }
  }

  for (let second = 0; second <= duration; second += Math.max(1, duration / 12)) {
    const x = leftPadding + (second / duration) * usableWidth;
    context.strokeStyle = "#c4cbcc";
    context.beginPath();
    context.moveTo(x, plotTop);
    context.lineTo(x, height);
    context.stroke();
    context.fillStyle = "#78868b";
    context.fillText(second.toFixed(0), x + 2, plotTop + 10);
  }

  notes.forEach((note) => {
    const x = leftPadding + (note.time / duration) * usableWidth;
    const y = height - (note.midi - lowestNote + 1) * rowHeight;
    const noteWidth = Math.max(2, (note.duration / duration) * usableWidth);
    const noteHeight = Math.max(2, rowHeight * 0.58);
    const isActive =
      note.time <= currentTime && currentTime < note.time + note.duration;
    const pulse = prefersReducedMotion
      ? 0
      : (Math.sin(currentTime * 8 + note.midi * 0.35) + 1) / 2;
    const velocity = Math.min(1, Math.max(0, note.velocity || 0));
    context.fillStyle = isActive
      ? `rgba(179, 75, 97, ${0.68 + velocity * 0.24 + pulse * 0.08})`
      : `rgba(92, 139, 162, ${0.42 + velocity * 0.38})`;
    context.shadowColor = isActive ? "rgba(179, 75, 97, 0.55)" : "transparent";
    context.shadowBlur = isActive ? 5 + pulse * 6 : 0;
    context.fillRect(x, y, noteWidth, noteHeight);
    context.shadowBlur = 0;

    if (noteWidth > 3) {
      context.fillStyle = isActive
        ? `rgba(255, 239, 239, ${0.38 + pulse * 0.3})`
        : "rgba(236, 244, 246, 0.52)";
      context.fillRect(x, y, noteWidth, 1);
    }
  });

  const playheadX = leftPadding + (currentTime / duration) * usableWidth;
  const playheadGlow = context.createLinearGradient(
    playheadX - 24,
    0,
    playheadX + 10,
    0,
  );
  playheadGlow.addColorStop(0, "rgba(179, 75, 97, 0)");
  playheadGlow.addColorStop(0.7, "rgba(179, 75, 97, 0.13)");
  playheadGlow.addColorStop(1, "rgba(179, 75, 97, 0)");
  context.fillStyle = playheadGlow;
  context.fillRect(playheadX - 24, plotTop, 34, height - plotTop);
  context.strokeStyle = "#ba5264";
  context.lineWidth = 1.5;
  context.shadowColor = "rgba(179, 75, 97, 0.62)";
  context.shadowBlur = prefersReducedMotion ? 0 : 7;
  context.beginPath();
  context.moveTo(playheadX, plotTop);
  context.lineTo(playheadX, height);
  context.stroke();
  context.shadowBlur = 0;
}

function drawGrid(context, width, height) {
  context.strokeStyle = "#c1c8c9";

  for (let x = 0; x < width; x += 30) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, height);
    context.stroke();
  }

  for (let y = 0; y < height; y += 22) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }
}

function drawSpectralField(currentTime = getVisualizationTime()) {
  const canvas = getElement("field");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const context = contexts.field;
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#d9e3e8";
  context.fillRect(0, 0, width, height);
  context.strokeStyle = "rgba(110, 137, 153, 0.25)";
  const plotTop = 24;

  for (let x = 0; x < width; x += 18) {
    context.beginPath();
    context.moveTo(x, plotTop);
    context.lineTo(x, height);
    context.stroke();
  }

  for (let y = plotTop; y < height; y += 18) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }

  if (!notes.length) {
    const ambientTime = performance.now() / 1000;
    context.beginPath();
    for (let x = 0; x <= width; x += 3) {
      const y =
        height * 0.55 +
        Math.sin(x * 0.035 + ambientTime * 1.5) * height * 0.12 +
        Math.sin(x * 0.075 - ambientTime) * height * 0.06;
      if (x === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.strokeStyle = "rgba(88, 132, 157, 0.55)";
    context.lineWidth = 1.5;
    context.stroke();
    return;
  }

  const lowestPitch = Math.min(...notes.map((note) => note.midi));
  const pitchRange = Math.max(
    1,
    Math.max(...notes.map((note) => note.midi)) - lowestPitch + 1,
  );
  const intensity = Number(getElement("intensity").value) / 5;

  notes.forEach((note) => {
    const x = (note.time / duration) * width;
    const y =
      plotTop +
      (height - plotTop) -
      ((note.midi - lowestPitch + 0.5) / pitchRange) * (height - plotTop);
    const noteWidth = Math.max(1.5, (note.duration / duration) * width);
    const isActive =
      note.time <= currentTime && currentTime < note.time + note.duration;

    context.fillStyle = isActive
      ? "rgba(179, 75, 97, 0.85)"
      : `hsla(${188 + (note.midi % 12) * 5}, 32%, 47%, ${0.24 + note.velocity * 0.25})`;
    context.fillRect(x, y - 1, noteWidth, 2);
  });

  const pitchClassEnergy = Array(12).fill(0);
  notes.forEach((note) => {
    const distance = Math.abs(note.time - currentTime);
    if (distance < 4) {
      pitchClassEnergy[note.midi % 12] +=
        note.velocity * Math.exp(-distance * 0.7);
    }
  });

  const peakEnergy = Math.max(1, ...pitchClassEnergy);
  const bandWidth = width / pitchClassEnergy.length;
  pitchClassEnergy.forEach((energy, pitchClass) => {
    const barHeight = (energy / peakEnergy) * (height - plotTop) * 0.18 * intensity;
    context.fillStyle = `rgba(83, 127, 154, ${0.18 + (energy / peakEnergy) * 0.5})`;
    context.fillRect(
      pitchClass * bandWidth + 2,
      height - barHeight,
      Math.max(1, bandWidth - 4),
      barHeight,
    );
  });

  notes
    .filter((note) => note.time < currentTime && currentTime < note.time + note.duration + 3)
    .slice(-70)
    .forEach((note) => {
      const age = currentTime - note.time;
      const x = ((note.midi * 17 + note.time * 33) % width);
      const y = plotTop + ((note.midi * 9 + note.time * 20) % (height - plotTop));
      const radius = (note.velocity * 18 + age * 12) % 70;

      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.strokeStyle = `rgba(90, 129, 152, ${Math.max(0.03, 0.24 - age * 0.07)})`;
      context.stroke();
      context.fillStyle = "rgba(100, 147, 174, 0.3)";
      context.fillRect(x - 2, y - 2, 4, 4);
    });

    const scanX = (currentTime / duration) * width;
    const scanGlow = context.createLinearGradient(scanX - 10, 0, scanX + 10, 0);
    scanGlow.addColorStop(0, "rgba(179, 75, 97, 0)");
    scanGlow.addColorStop(0.5, "rgba(179, 75, 97, 0.18)");
    scanGlow.addColorStop(1, "rgba(179, 75, 97, 0)");
    context.fillStyle = scanGlow;
    context.fillRect(scanX - 10, plotTop, 20, height - plotTop);
    context.strokeStyle = "rgba(179, 75, 97, 0.8)";
    context.beginPath();
    context.moveTo(scanX, plotTop);
    context.lineTo(scanX, height);
    context.stroke();
}

function drawMotionTrace(currentTime = getVisualizationTime()) {
  const canvas = getElement("trace");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const context = contexts.trace;
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#d7e0e5";
  context.fillRect(0, 0, width, height);

  if (!notes.length) {
    const ambientTime = performance.now() / 1000;
    context.beginPath();
    for (let x = 0; x <= width; x += 3) {
      const y =
        height * 0.55 +
        Math.sin(x * 0.045 + ambientTime * 1.7) * height * 0.2;
      if (x === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.strokeStyle = "rgba(91, 132, 157, 0.7)";
    context.lineWidth = 1.5;
    context.stroke();
    return;
  }

  const intensity = Number(getElement("intensity").value) / 5;
  const plotTop = 28;
  const plotHeight = Math.max(1, height - plotTop - 10);
  for (let x = 0; x < width; x += 8) {
    const second = (x / width) * duration;
    const nearbyNotes = notes.filter(
      (note) => Math.abs(note.time - second) < duration / 35,
    ).length;
    const barHeight = Math.min(plotHeight, Math.sqrt(nearbyNotes) * 8 * intensity);
    const alpha = Math.min(0.8, 0.2 + nearbyNotes * 0.04);
    context.fillStyle = `rgba(91, 132, 157, ${alpha})`;
    context.fillRect(x, height - 10 - barHeight, 4, barHeight);
  }

  context.strokeStyle = "#9caeb7";
  context.beginPath();
  context.moveTo(0, height - 10);
  context.lineTo(width, height - 10);
  context.stroke();

  const playheadX = (currentTime / duration) * width;
  const playheadGlow = context.createLinearGradient(
    playheadX - 14,
    0,
    playheadX + 14,
    0,
  );
  playheadGlow.addColorStop(0, "rgba(179, 75, 97, 0)");
  playheadGlow.addColorStop(0.5, "rgba(179, 75, 97, 0.16)");
  playheadGlow.addColorStop(1, "rgba(179, 75, 97, 0)");
  context.fillStyle = playheadGlow;
  context.fillRect(playheadX - 14, 0, 28, height);
  context.strokeStyle = "#b34b61";
  context.beginPath();
  context.moveTo(playheadX, 0);
  context.lineTo(playheadX, height);
  context.stroke();
}

function spawnParticle(note) {
  const canvas = getElement("scene");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const angle = ((note.midi % 12) / 12) * Math.PI * 2;
  const orbitRadius = Math.min(width, height) * (0.12 + (note.midi / 127) * 0.2);

  particles.push({
    x: width / 2 + Math.cos(angle) * orbitRadius + (Math.random() - 0.5) * 12,
    y:
      height / 2 +
      Math.sin(angle) * orbitRadius * 0.46 +
      (Math.random() - 0.5) * 12,
    velocityX: (Math.random() - 0.5) * 2,
    velocityY: (Math.random() - 0.5) * 2,
    life: 1,
    radius: 4 + note.velocity * 18,
    pitch: note.midi,
    velocity: note.velocity,
    color: note.midi % 12,
  });
}

function spawnEventPopup(note) {
  if (note.time - lastPopupTime < 0.28) return;
  lastPopupTime = note.time;

  const container = getElement("eventPopups");
  while (container.childElementCount >= 4) {
    container.firstElementChild.remove();
  }

  const popup = document.createElement("div");
  popup.className = "signal-window";
  popup.style.setProperty("--signal-hue", 184 + (note.midi % 12) * 5);
  const popupWidths = [
    138, 154, 172, 190, 204, 162, 182, 146, 198, 168, 188, 150,
  ];
  const popupWidth = popupWidths[popupSequence % popupWidths.length];
  popupSequence += 1;
  popup.style.setProperty("--popup-width", `${popupWidth}px`);
  popup.style.setProperty(
    "--popup-padding",
    `${6 + Math.random() * 3}px ${8 + Math.random() * 3}px`,
  );
  popup.style.setProperty("--popup-tilt", `${(Math.random() - 0.5) * 2}deg`);

  const header = document.createElement("div");
  header.className = "signal-window__header";
  const pitchLabel = document.createElement("span");
  pitchLabel.textContent = `NOTE HIT / ${getNoteName(note.midi)}`;
  const trackLabel = document.createElement("span");
  trackLabel.textContent = `TRK ${String(note.track + 1).padStart(2, "0")}`;
  header.append(pitchLabel, trackLabel);

  const waveform = document.createElement("div");
  waveform.className = "signal-window__wave";
  for (let barIndex = 0; barIndex < 16; barIndex += 1) {
    const bar = document.createElement("i");
    const variation = Math.abs(Math.sin((note.midi + barIndex * 7) * 0.37));
    const barHeight = 3 + variation * (6 + note.velocity * 12);
    bar.style.setProperty("--wave-height", `${barHeight}px`);
    bar.style.setProperty("--wave-delay", `${-barIndex * 55}ms`);
    bar.style.setProperty("--wave-speed", `${700 + Math.random() * 900}ms`);
    waveform.appendChild(bar);
  }

  const detail = document.createElement("div");
  detail.className = "signal-window__detail";
  const instrumentLabel = document.createElement("span");
  instrumentLabel.textContent = midi.tracks[note.track].instrument.name
    .replace(/\0/g, "")
    .toUpperCase();
  const velocityLabel = document.createElement("span");
  velocityLabel.textContent = `VEL ${Math.round(note.velocity * 127)}`;
  detail.append(instrumentLabel, velocityLabel);

  popup.append(header, waveform, detail);
  popup.style.visibility = "hidden";
  container.appendChild(popup);
  const containerWidth = container.clientWidth;
  const containerHeight = container.clientHeight;
  const maxLeft = Math.max(8, containerWidth - popup.offsetWidth - 8);
  const maxTop = Math.max(8, containerHeight - popup.offsetHeight - 8);
  let left = 8;
  let top = 8;
  const allowOrbitalPlacement = Math.random() < 0.03;
  const isInOrbitalArea = (x, y) => {
    const centerX = x + popup.offsetWidth / 2;
    const centerY = y + popup.offsetHeight / 2;

    return (
      centerX > containerWidth * 0.28 &&
      centerX < containerWidth * 0.72 &&
      centerY > containerHeight * 0.16 &&
      centerY < containerHeight * 0.84
    );
  };

  for (let attempt = 0; attempt < 32; attempt += 1) {
    left = 8 + Math.random() * (maxLeft - 8);
    top = 8 + Math.random() * (maxTop - 8);

    if (!isInOrbitalArea(left, top) || allowOrbitalPlacement) break;
  }

  if (!allowOrbitalPlacement && isInOrbitalArea(left, top)) {
    const edgePositions = [
      [8, 8],
      [maxLeft, 8],
      [8, maxTop],
      [maxLeft, maxTop],
      [8, (8 + maxTop) / 2],
      [maxLeft, (8 + maxTop) / 2],
      [(8 + maxLeft) / 2, 8],
      [(8 + maxLeft) / 2, maxTop],
    ];
    const outsidePosition = edgePositions.find(
      ([x, y]) => !isInOrbitalArea(x, y),
    );
    if (outsidePosition) [left, top] = outsidePosition;
  }

  popup.style.left = `${left}px`;
  popup.style.top = `${top}px`;
  popup.style.visibility = "";
  window.setTimeout(() => popup.remove(), 3600);
}

function drawScene(deltaTime, currentTime, activeNotes) {
  const canvas = getElement("scene");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const context = contexts.scene;
  const intensity = Number(getElement("intensity").value) / 5;
  const targetEnergy = Math.min(1, activeNotes.length / 8);
  const energyBlend = 1 - Math.exp(-Math.max(0, deltaTime) / 0.22);
  orbitalEnergy += (targetEnergy - orbitalEnergy) * energyBlend;
  const orbitalTime =
    hasStartedPlayback && playbackOffset >= duration
      ? duration + playbackTailTime
      : currentTime;
  orbitalTrailNotes = orbitalTrailNotes.filter(
    (note) => note.time + note.duration + orbitalTrailDuration > orbitalTime,
  );
  context.clearRect(0, 0, width, height);

  drawOrbitalSystem(
    context,
    width,
    height,
    performance.now() / 1000,
    orbitalEnergy,
    orbitalTrailNotes,
    intensity,
    orbitalTime,
  );

  context.save();
  context.globalCompositeOperation = "screen";
  context.shadowBlur = 12 * intensity;
  context.shadowColor = "rgba(83, 127, 154, 0.55)";
  particles.forEach((particle) => {
    const fade = particle.life;
    context.beginPath();
    context.arc(
      particle.x,
      particle.y,
      particle.radius * fade,
      0,
      Math.PI * 2,
    );
    context.fillStyle = `rgba(110, 153, 179, ${fade * 0.3 * intensity})`;
    context.fill();
    context.strokeStyle = `rgba(83, 127, 154, ${fade * 0.56 * intensity})`;
    context.stroke();
  });
  context.shadowBlur = 0;
  context.restore();

  particles.forEach((particle) => {
    particle.x += particle.velocityX * deltaTime * 60;
    particle.y += particle.velocityY * deltaTime * 60;
    particle.life -= deltaTime * 0.22;
    particle.radius *= 1 + deltaTime * 0.07;
  });
  particles = particles.filter((particle) => particle.life > 0);

  if (isPlaying) {
    const playbackTime = getPlaybackTime();
    notes
      .filter((note) => note.time > playbackTime - deltaTime && note.time <= playbackTime)
      .forEach((note) => {
        spawnParticle(note);
        spawnEventPopup(note);
        orbitalTrailNotes.push(note);
      });

    if (playbackTime >= duration) {
      isPlaying = false;
      playbackOffset = duration;
      getElement("status").textContent = "END OF FILE";
    }
  }
}

function drawOrbitalSystem(
  context,
  width,
  height,
  ambientTime,
  energy,
  trailNotes,
  intensity,
  orbitalTime,
) {
  const centerX = width / 2;
  const centerY = height / 2;
  const scale = Math.min(width, height);
  const pulse = 0.5 + Math.sin(ambientTime * 1.6) * 0.5;

  context.save();
  context.globalCompositeOperation = "source-over";
  context.translate(centerX, centerY);
  context.scale(1.25, 1);

  const glow = context.createRadialGradient(0, 0, 0, 0, 0, scale * 0.56);
  glow.addColorStop(0, `rgba(119, 160, 184, ${(0.2 + energy * 0.2) * intensity})`);
  glow.addColorStop(1, "rgba(119, 160, 184, 0)");
  context.fillStyle = glow;
  context.fillRect(-centerX, -centerY, width, height);

  for (let star = 0; star < 36; star += 1) {
    const baseAngle = star * 2.399;
    const radius = scale * (0.15 + ((star * 37) % 70) / 100);
    const angle = baseAngle + ambientTime * (0.008 + (star % 4) * 0.003);
    const x = Math.cos(angle) * radius * 1.2;
    const y = Math.sin(angle) * radius * 0.7;
    const twinkle = 0.25 + (Math.sin(ambientTime * 1.8 + star) + 1) * 0.22;

    context.beginPath();
    context.arc(x, y, 0.7 + (star % 3) * 0.35, 0, Math.PI * 2);
    context.fillStyle = `rgba(72, 117, 146, ${twinkle})`;
    context.fill();
  }

  for (let orbit = 0; orbit < 5; orbit += 1) {
    const radius = scale * (0.17 + orbit * 0.105);
    const orbitAngle = ambientTime * (0.12 + orbit * 0.025) + orbit * 1.7;

    context.save();
    context.rotate(ambientTime * 0.018 * (orbit % 2 ? -1 : 1));
    context.beginPath();
    context.ellipse(0, 0, radius, radius * 0.52, 0, 0, Math.PI * 2);
    context.setLineDash(orbit % 2 ? [2, 8] : []);
    context.lineWidth = orbit === 0 ? 1.2 : 0.7;
    context.strokeStyle = `rgba(58, 99, 121, ${(0.58 + energy * 0.28) * intensity})`;
    context.stroke();
    context.setLineDash([]);

    const nodeX = Math.cos(orbitAngle) * radius;
    const nodeY = Math.sin(orbitAngle) * radius * 0.52;
    context.beginPath();
    context.arc(nodeX, nodeY, 2 + pulse * 1.5 + energy * 2, 0, Math.PI * 2);
    context.fillStyle = `rgba(179, 75, 97, ${0.55 + pulse * 0.4})`;
    context.fill();
    context.restore();
  }

  context.beginPath();
  for (let point = 0; point <= 180; point += 1) {
    const angle = (point / 180) * Math.PI * 2;
    const harmonic =
      Math.sin(angle * 7 + ambientTime * 1.4) * 0.025 +
      Math.sin(angle * 13 - ambientTime * 0.9) * 0.012 +
      Math.sin(angle * Math.max(2, energy * 8) + ambientTime * 2) *
        energy *
        0.045;
    const radius = scale * (0.49 + harmonic);
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius * 0.54;

    if (point === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
  context.fillStyle = `rgba(86, 130, 155, ${(0.08 + energy * 0.07) * intensity})`;
  context.fill();
  context.strokeStyle = `rgba(53, 96, 118, ${(0.72 + energy * 0.24) * intensity})`;
  context.lineWidth = 1.2;
  context.stroke();

  trailNotes.forEach((note) => {
    const angle = ((note.midi % 24) / 24) * Math.PI * 2 + ambientTime * 0.08;
    const radius = scale * (0.14 + (note.midi / 127) * 0.23);
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius * 0.42;
    const attackProgress = Math.min(
      1,
      Math.max(0, (orbitalTime - note.time) / 0.18),
    );
    const attack = attackProgress * attackProgress * (3 - 2 * attackProgress);
    const fadeProgress = Math.min(
      1,
      Math.max(
        0,
        (note.time + note.duration + orbitalTrailDuration - orbitalTime) /
          orbitalTrailDuration,
      ),
    );
    const fade =
      attack * fadeProgress * fadeProgress * (3 - 2 * fadeProgress);

    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(x, y);
    context.strokeStyle = `rgba(179, 75, 97, ${(0.4 + note.velocity * 0.55) * fade})`;
    context.stroke();
    context.beginPath();
    context.arc(x, y, 2 + note.velocity * 5, 0, Math.PI * 2);
    context.fillStyle = `rgba(179, 75, 97, ${0.95 * fade})`;
    context.fill();
  });

  context.restore();
}

function animationFrame(timestamp) {
  const currentFrameTime = timestamp / 1000;
  const deltaTime = Math.min(0.05, currentFrameTime - lastFrameTime);
  lastFrameTime = currentFrameTime;

  if (hasStartedPlayback && !isPlaying && playbackOffset >= duration) {
    playbackTailTime += deltaTime;
  }

  const visualizationTime = getVisualizationTime();
  const firstNoteTime = notes.length ? notes[0].time : 0;
  const isInIntro = isPlaying && visualizationTime < firstNoteTime;
  const activeNotes = notes.filter(
    (note) =>
      note.time <= visualizationTime &&
      visualizationTime < note.time + note.duration,
  );

  drawScene(deltaTime, visualizationTime, activeNotes);
  drawPianoRoll(visualizationTime);
  drawSpectralField(visualizationTime);
  drawMotionTrace(visualizationTime);

  if (midi) {
    const totalVelocity = activeNotes.reduce(
      (sum, note) => sum + note.velocity,
      0,
    );

    getElement("f2").innerHTML =
      `NOTE FIELD<br>EVENTS / ${activeNotes.length}` +
      `<br>VELOCITY / ${(totalVelocity * 100 || 0).toFixed(0).padStart(3, "0")}` +
      `<br>TIME / ${formatTime(visualizationTime)}`;
  }

  getElement("f4").textContent = isPlaying
    ? isInIntro
      ? `INTRO / ${formatTime(firstNoteTime - visualizationTime)} SEC`
      : `${activeNotes.length} NOTES IN MOTION`
    : midi
      ? hasStartedPlayback
        ? "SIGNAL / PAUSED"
        : "SPECTRAL PREVIEW"
      : "AMBIENT ORBIT";

  if (isPlaying) {
    getElement("status").textContent = isInIntro
      ? `INTRO / ${formatTime(firstNoteTime - visualizationTime)} SEC`
      : "PLAYBACK / LIVE";
  }

  requestAnimationFrame(animationFrame);
}

getElement("blur").addEventListener("input", () => {
  const blur = Number(getElement("blur").value) / 5;
  getElement("scene").style.filter = `blur(${blur}px)`;
});

resizeCanvases();
requestAnimationFrame(animationFrame);
