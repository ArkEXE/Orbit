function createVisualizationCache() {
  const canvas = document.createElement("canvas");
  return {
    canvas,
    context: canvas.getContext("2d"),
    notes: null,
    duration: null,
    width: 0,
    height: 0,
    pixelRatio: 0,
  };
}

function prepareVisualizationCache(cache, width, height) {
  const pixelRatio = window.devicePixelRatio || 1;
  const canvasWidth = Math.max(1, Math.round(width * pixelRatio));
  const canvasHeight = Math.max(1, Math.round(height * pixelRatio));
  const resized =
    cache.width !== width ||
    cache.height !== height ||
    cache.pixelRatio !== pixelRatio;

  if (resized) {
    cache.canvas.width = canvasWidth;
    cache.canvas.height = canvasHeight;
    cache.context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    cache.width = width;
    cache.height = height;
    cache.pixelRatio = pixelRatio;
  }

  const changed =
    resized || cache.notes !== notes || cache.duration !== duration;
  if (changed) {
    cache.notes = notes;
    cache.duration = duration;
  }
  return changed;
}

const pianoRollCache = createVisualizationCache();
const spectralFieldCache = createVisualizationCache();
const velocityContourCache = createVisualizationCache();
const motionTraceCache = {
  notes: null,
  duration: null,
  width: 0,
  densities: [],
};
let lastAnalysisRevision = -1;
let lastChannelRevision = -1;
let channelCards = [];

function drawPianoRoll(currentTime = getVisualizationTime()) {
  const canvas = getElement("roll");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const context = contexts.roll;
  const redrawCache = prepareVisualizationCache(pianoRollCache, width, height);
  const cacheContext = pianoRollCache.context;
  if (redrawCache) {
    cacheContext.clearRect(0, 0, width, height);
    cacheContext.fillStyle = "#e6e8e7";
    cacheContext.fillRect(0, 0, width, height);
    pianoRollCache.lowestNote = null;
    pianoRollCache.highestNote = null;
  }

  if (!notes.length) {
    if (redrawCache) drawGrid(cacheContext, width, height);
    context.clearRect(0, 0, width, height);
    context.drawImage(pianoRollCache.canvas, 0, 0, width, height);
    const ambientTime = prefersReducedMotion ? 0 : performance.now() / 1000;
    const scanX = width * (0.5 + Math.sin(ambientTime * 0.22) * 0.42);
    const scanGlow = context.createLinearGradient(scanX - 18, 0, scanX + 18, 0);
    scanGlow.addColorStop(0, "rgba(179, 75, 97, 0)");
    scanGlow.addColorStop(0.5, "rgba(179, 75, 97, 0.12)");
    scanGlow.addColorStop(1, "rgba(179, 75, 97, 0)");
    context.fillStyle = scanGlow;
    context.fillRect(scanX - 18, 24, 36, height - 24);
    return;
  }

  if (redrawCache) {
    let lowestNote = Infinity;
    let highestNote = -Infinity;
    notes.forEach((note) => {
      lowestNote = Math.min(lowestNote, note.midi);
      highestNote = Math.max(highestNote, note.midi);
    });
    lowestNote -= 2;
    highestNote += 2;
    pianoRollCache.lowestNote = lowestNote;
    pianoRollCache.highestNote = highestNote;
    const noteRange = highestNote - lowestNote + 1;
    const leftPadding = 34;
    const plotTop = 24;
    const usableWidth = width - leftPadding;
    const rowHeight = (height - plotTop) / noteRange;

    for (let pitch = lowestNote; pitch <= highestNote; pitch += 1) {
      const y = height - (pitch - lowestNote + 1) * rowHeight;
      cacheContext.strokeStyle = pitch % 12 === 0 ? "#aab5b9" : "#c8cdce";
      cacheContext.lineWidth = 0.5;
      cacheContext.beginPath();
      cacheContext.moveTo(leftPadding, y);
      cacheContext.lineTo(width, y);
      cacheContext.stroke();

      if (pitch % 12 === 0) {
        cacheContext.fillStyle = "#66747b";
        cacheContext.font = "9px IBM Plex Mono";
        cacheContext.fillText(getNoteName(pitch), 4, y + 3);
      }
    }

    for (let second = 0; second <= duration; second += Math.max(1, duration / 12)) {
      const x = leftPadding + (second / duration) * usableWidth;
      cacheContext.strokeStyle = "#c4cbcc";
      cacheContext.beginPath();
      cacheContext.moveTo(x, plotTop);
      cacheContext.lineTo(x, height);
      cacheContext.stroke();
      cacheContext.fillStyle = "#78868b";
      cacheContext.fillText(second.toFixed(0), x + 2, plotTop + 10);
    }

    notes.forEach((note) => {
      const x = leftPadding + (note.time / duration) * usableWidth;
      const y = height - (note.midi - lowestNote + 1) * rowHeight;
      const noteWidth = Math.max(2, (note.duration / duration) * usableWidth);
      const noteHeight = Math.max(2, rowHeight * 0.58);
      const velocity = Math.min(1, Math.max(0, note.velocity || 0));
      cacheContext.fillStyle = `rgba(92, 139, 162, ${0.42 + velocity * 0.38})`;
      cacheContext.fillRect(x, y, noteWidth, noteHeight);

      if (noteWidth > 3) {
        cacheContext.fillStyle = "rgba(236, 244, 246, 0.52)";
        cacheContext.fillRect(x, y, noteWidth, 1);
      }
    });
  }

  context.clearRect(0, 0, width, height);
  context.drawImage(pianoRollCache.canvas, 0, 0, width, height);
  const lowestNote = pianoRollCache.lowestNote;
  const noteRange = pianoRollCache.highestNote - lowestNote + 1;
  const leftPadding = 34;
  const plotTop = 24;
  const usableWidth = width - leftPadding;
  const rowHeight = (height - plotTop) / noteRange;

  currentActiveNotes.forEach((note) => {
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
  const playheadPulse = prefersReducedMotion
    ? 0
    : (Math.sin(performance.now() / 380) + 1) / 2;
  context.shadowBlur = prefersReducedMotion ? 0 : 5 + playheadPulse * 5;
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

function drawSpectralField(currentTime = getVisualizationTime(), activeNotes = currentActiveNotes) {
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
    const ambientTime = prefersReducedMotion ? 0 : performance.now() / 1000;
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

  const redrawCache = prepareVisualizationCache(
    spectralFieldCache,
    width,
    height,
  );
  const cacheContext = spectralFieldCache.context;
  if (redrawCache) {
    cacheContext.clearRect(0, 0, width, height);
    let lowestPitch = Infinity;
    let highestPitch = -Infinity;
    notes.forEach((note) => {
      lowestPitch = Math.min(lowestPitch, note.midi);
      highestPitch = Math.max(highestPitch, note.midi);
    });
    spectralFieldCache.lowestPitch = lowestPitch;
    spectralFieldCache.pitchRange = Math.max(
      1,
      highestPitch - lowestPitch + 1,
    );
    notes.forEach((note) => {
      const x = (note.time / duration) * width;
      const y =
        plotTop +
        (height - plotTop) -
        ((note.midi - lowestPitch + 0.5) / spectralFieldCache.pitchRange) *
          (height - plotTop);
      const noteWidth = Math.max(1.5, (note.duration / duration) * width);
      cacheContext.fillStyle = `hsla(${188 + (note.midi % 12) * 5}, 32%, 47%, ${0.24 + note.velocity * 0.25})`;
      cacheContext.fillRect(x, y - 1, noteWidth, 2);
    });
  }
  context.drawImage(spectralFieldCache.canvas, 0, 0, width, height);

  const lowestPitch = spectralFieldCache.lowestPitch;
  const pitchRange = spectralFieldCache.pitchRange;
  const intensity = Number(getElement("intensity").value) / 5;
  activeNotes.forEach((note) => {
    const x = (note.time / duration) * width;
    const y =
      plotTop +
      (height - plotTop) -
      ((note.midi - lowestPitch + 0.5) / pitchRange) * (height - plotTop);
    const noteWidth = Math.max(1.5, (note.duration / duration) * width);
    context.fillStyle = "rgba(179, 75, 97, 0.85)";
    context.fillRect(x, y - 1, noteWidth, 2);
  });

  const pitchClassEnergy = Array(12).fill(0);
  const energyStart = getNoteIndexAtOrAfter(currentTime - 4);
  const energyEnd = getNoteIndexAtOrAfter(currentTime + 4);
  for (let index = energyStart; index < energyEnd; index += 1) {
    const note = notes[index];
    const distance = Math.abs(note.time - currentTime);
    if (distance < 4) {
      pitchClassEnergy[note.midi % 12] +=
        note.velocity * Math.exp(-distance * 0.7);
    }
  }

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

  const ringStart = getNoteIndexAtOrAfter(
    currentTime - longestNoteDuration - 3,
  );
  const ringEnd = getNoteIndexAtOrAfter(currentTime);
  const recentRings = [];
  for (
    let index = ringEnd - 1;
    index >= ringStart && recentRings.length < 70;
    index -= 1
  ) {
    const note = notes[index];
    if (currentTime < note.time + note.duration + 3) {
      recentRings.push(note);
    }
  }
  recentRings.reverse().forEach((note) => {
    const age = currentTime - note.time;
    const x = (note.midi * 17 + note.time * 33) % width;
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

function getMotionTraceDensities(width) {
  if (
    motionTraceCache.notes === notes &&
    motionTraceCache.duration === duration &&
    motionTraceCache.width === width
  ) {
    return motionTraceCache.densities;
  }

  const binCount = Math.ceil(width / 8);
  const windowSize = duration / 35;
  const densities = Array(binCount).fill(0);
  let startIndex = 0;
  let endIndex = 0;

  for (let bin = 0; bin < binCount; bin += 1) {
    const second = ((bin * 8) / width) * duration;
    const windowStart = second - windowSize;
    const windowEnd = second + windowSize;
    while (startIndex < notes.length && notes[startIndex].time <= windowStart) {
      startIndex += 1;
    }
    endIndex = Math.max(endIndex, startIndex);
    while (endIndex < notes.length && notes[endIndex].time < windowEnd) {
      endIndex += 1;
    }
    densities[bin] = endIndex - startIndex;
  }

  motionTraceCache.notes = notes;
  motionTraceCache.duration = duration;
  motionTraceCache.width = width;
  motionTraceCache.densities = densities;
  return densities;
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
    const ambientTime = prefersReducedMotion ? 0 : performance.now() / 1000;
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
  const densities = getMotionTraceDensities(width);
  const ambientTime = prefersReducedMotion ? 0 : performance.now() / 1000;
  densities.forEach((nearbyNotes, index) => {
    const x = index * 8;
    const barHeight = Math.min(plotHeight, Math.sqrt(nearbyNotes) * 8 * intensity);
    const ambientPulse = prefersReducedMotion
      ? 0
      : (Math.sin(ambientTime * 1.9 + index * 0.16) + 1) / 2;
    const alpha = Math.min(
      0.8,
      0.18 + nearbyNotes * 0.04 + ambientPulse * 0.08,
    );
    context.fillStyle = `rgba(91, 132, 157, ${alpha})`;
    context.fillRect(x, height - 10 - barHeight, 4, barHeight);
  });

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
  context.save();
  context.shadowColor = "rgba(179, 75, 97, 0.65)";
  context.shadowBlur = prefersReducedMotion ? 0 : 8;
  context.strokeStyle = "#b34b61";
  context.beginPath();
  context.moveTo(playheadX, 0);
  context.lineTo(playheadX, height);
  context.stroke();
  context.restore();
}

const circleOfFifths = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];
const pitchClassNames = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
];
const whiteKeyPitchClasses = new Set([0, 2, 4, 5, 7, 9, 11]);
const keybedWhiteKeyPositions = new Map();
let keybedWhiteKeyIndex = 0;
for (let pitch = 21; pitch <= 108; pitch += 1) {
  if (!whiteKeyPitchClasses.has(pitch % 12)) continue;
  keybedWhiteKeyPositions.set(pitch, keybedWhiteKeyIndex);
  keybedWhiteKeyIndex += 1;
}

function drawPitchWheel(activeNotes) {
  const canvas = getElement("pitchWheel");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const context = contexts.pitchWheel;
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#e3e9e9";
  context.fillRect(0, 0, width, height);

  const centerX = width / 2;
  const centerY = height / 2 + 4;
  const radius = Math.max(8, Math.min(width * 0.34, (height - 28) * 0.36));
  const labelRadius = radius + 15;
  const ambientTime = prefersReducedMotion ? 0 : performance.now() / 1000;
  const pulse = prefersReducedMotion
    ? 0
    : (Math.sin(ambientTime * 2.2) + 1) / 2;
  const activePitchClasses = new Set(
    activeNotes.map((note) => note.midi % 12),
  );
  const rootPitch = activeNotes.length
    ? activeNotes.reduce((lowest, note) => Math.min(lowest, note.midi), 127) %
      12
    : -1;
  const points = new Map();

  circleOfFifths.forEach((pitchClass, index) => {
    const angle = -Math.PI / 2 + (index / 12) * Math.PI * 2;
    points.set(pitchClass, {
      x: centerX + Math.cos(angle) * radius,
      y: centerY + Math.sin(angle) * radius,
      labelX: centerX + Math.cos(angle) * labelRadius,
      labelY: centerY + Math.sin(angle) * labelRadius,
    });
  });

  context.strokeStyle = "#98aab1";
  context.lineWidth = 0.8;
  context.beginPath();
  context.arc(centerX, centerY, radius, 0, Math.PI * 2);
  context.stroke();

  context.save();
  context.setLineDash([2, 5]);
  context.lineDashOffset = prefersReducedMotion ? 0 : -ambientTime * 3;
  context.strokeStyle = `rgba(179, 75, 97, ${0.16 + pulse * 0.12})`;
  context.lineWidth = 1.2;
  context.beginPath();
  context.arc(centerX, centerY, radius - 5, ambientTime * 0.22, ambientTime * 0.22 + Math.PI * 0.72);
  context.stroke();
  context.restore();

  const orbitAngle = ambientTime * 0.55;
  const orbitX = centerX + Math.cos(orbitAngle) * radius;
  const orbitY = centerY + Math.sin(orbitAngle) * radius;
  context.beginPath();
  context.arc(orbitX, orbitY, 2 + pulse * 1.5, 0, Math.PI * 2);
  context.fillStyle = "rgba(179, 75, 97, 0.75)";
  context.fill();

  if (activePitchClasses.size > 1) {
    const activePoints = circleOfFifths
      .filter((pitchClass) => activePitchClasses.has(pitchClass))
      .map((pitchClass) => points.get(pitchClass));
    context.beginPath();
    activePoints.forEach((point, index) => {
      if (index === 0) context.moveTo(point.x, point.y);
      else context.lineTo(point.x, point.y);
    });
    context.closePath();
    context.fillStyle = `rgba(120, 152, 168, ${0.1 + pulse * 0.035})`;
    context.fill();
    context.strokeStyle = "rgba(83, 111, 126, 0.65)";
    context.lineWidth = 1;
    context.stroke();
  }

  circleOfFifths.forEach((pitchClass) => {
    const point = points.get(pitchClass);
    const isActive = activePitchClasses.has(pitchClass);
    const isRoot = pitchClass === rootPitch;
    context.beginPath();
    context.arc(point.x, point.y, isActive ? 3.4 : 1.8, 0, Math.PI * 2);
    context.fillStyle = isRoot ? "#b34b61" : isActive ? "#7898a8" : "#abb9bd";
    context.fill();
    context.fillStyle = isActive ? "#465d68" : "#77858a";
    context.font = `${isActive ? "500 " : ""}8px IBM Plex Mono`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(
      pitchClassNames[pitchClass],
      point.labelX,
      point.labelY,
    );
  });
}

function drawVelocityContour(currentTime) {
  const canvas = getElement("dynamics");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const context = contexts.dynamics;
  const redrawCache = prepareVisualizationCache(
    velocityContourCache,
    width,
    height,
  );
  const cacheContext = velocityContourCache.context;
  const left = 32;
  const right = 10;
  const top = 32;
  const bottom = 20;
  const plotWidth = Math.max(1, width - left - right);
  const plotHeight = Math.max(1, height - top - bottom);
  const yForVelocity = (velocity) =>
    top + (1 - velocity / 127) * plotHeight;

  if (redrawCache) {
    cacheContext.clearRect(0, 0, width, height);
    cacheContext.fillStyle = "#dfe6e8";
    cacheContext.fillRect(0, 0, width, height);

    [
      [32, "PP"],
      [48, "MP"],
      [80, "MF"],
      [112, "FF"],
    ].forEach(([velocity, label]) => {
      const y = yForVelocity(velocity);
      cacheContext.setLineDash([3, 4]);
      cacheContext.strokeStyle = "rgba(108, 132, 144, 0.38)";
      cacheContext.beginPath();
      cacheContext.moveTo(left, y);
      cacheContext.lineTo(width - right, y);
      cacheContext.stroke();
      cacheContext.setLineDash([]);
      cacheContext.fillStyle = "#718188";
      cacheContext.font = "8px IBM Plex Mono";
      cacheContext.textAlign = "right";
      cacheContext.textBaseline = "middle";
      cacheContext.fillText(label, left - 6, y);
    });

    if (notes.length) {
      let previousX = 0;
      let previousY = 0;
      cacheContext.beginPath();
      notes.forEach((note, index) => {
        const x = left + (note.time / duration) * plotWidth;
        const y = yForVelocity((note.velocity || 0) * 127);
        if (index === 0) {
          cacheContext.moveTo(x, y);
        } else {
          const midpointX = (previousX + x) / 2;
          const midpointY = (previousY + y) / 2;
          cacheContext.quadraticCurveTo(previousX, previousY, midpointX, midpointY);
          if (index === notes.length - 1) {
            cacheContext.quadraticCurveTo(midpointX, midpointY, x, y);
          }
        }
        previousX = x;
        previousY = y;
      });
      cacheContext.strokeStyle = "rgba(83, 127, 154, 0.82)";
      cacheContext.lineWidth = 1.6;
      cacheContext.stroke();

      notes.forEach((note) => {
        const x = left + (note.time / duration) * plotWidth;
        const y = yForVelocity((note.velocity || 0) * 127);
        cacheContext.beginPath();
        cacheContext.arc(x, y, 1.8 + (note.velocity || 0) * 1.5, 0, Math.PI * 2);
        cacheContext.fillStyle = "rgba(179, 75, 97, 0.78)";
        cacheContext.fill();
      });
    } else {
      cacheContext.strokeStyle = "rgba(91, 132, 157, 0.65)";
      cacheContext.beginPath();
      cacheContext.moveTo(left, top + plotHeight * 0.65);
      cacheContext.lineTo(width - right, top + plotHeight * 0.65);
      cacheContext.stroke();
    }
  }

  context.clearRect(0, 0, width, height);
  context.drawImage(velocityContourCache.canvas, 0, 0, width, height);
  const ambientTime = prefersReducedMotion ? 0 : performance.now() / 1000;
  if (!notes.length) {
    context.beginPath();
    for (let point = 0; point <= 48; point += 1) {
      const progress = point / 48;
      const x = left + progress * plotWidth;
      const y =
        top +
        plotHeight * 0.65 +
        Math.sin(progress * 11 + ambientTime * 1.2) * plotHeight * 0.07;
      if (point === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.strokeStyle = "rgba(83, 127, 154, 0.62)";
    context.lineWidth = 1.4;
    context.stroke();
  }

  const playheadX = notes.length
    ? left + (currentTime / duration) * plotWidth
    : left + plotWidth * (0.5 + Math.sin(ambientTime * 0.24) * 0.42);
  const glow = context.createLinearGradient(playheadX - 12, 0, playheadX + 12, 0);
  glow.addColorStop(0, "rgba(179, 75, 97, 0)");
  glow.addColorStop(0.5, "rgba(179, 75, 97, 0.12)");
  glow.addColorStop(1, "rgba(179, 75, 97, 0)");
  context.fillStyle = glow;
  context.fillRect(playheadX - 12, top, 24, plotHeight);

  let markerY = top + plotHeight * 0.65;
  if (notes.length) {
    const nearestIndex = Math.min(
      notes.length - 1,
      getNoteIndexAtOrAfter(currentTime),
    );
    const nearestNote = notes[nearestIndex];
    markerY = yForVelocity((nearestNote.velocity || 0) * 127);
  } else {
    markerY += Math.sin(ambientTime * 1.2) * plotHeight * 0.07;
  }
  context.strokeStyle = "rgba(179, 75, 97, 0.8)";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(playheadX, top);
  context.lineTo(playheadX, top + plotHeight);
  context.stroke();
  context.beginPath();
  context.arc(
    playheadX,
    markerY,
    2.5 + (prefersReducedMotion ? 0 : Math.sin(ambientTime * 3) * 1.2 + 1.2),
    0,
    Math.PI * 2,
  );
  context.fillStyle = "#b34b61";
  context.shadowColor = "rgba(179, 75, 97, 0.5)";
  context.shadowBlur = prefersReducedMotion ? 0 : 7;
  context.fill();
  context.shadowBlur = 0;
}

const chordTemplates = [
  { intervals: [0, 4, 7, 11], quality: "MAJ7" },
  { intervals: [0, 4, 7, 10], quality: "7" },
  { intervals: [0, 3, 7, 10], quality: "MIN7" },
  { intervals: [0, 3, 7, 11], quality: "MIN/MAJ7" },
  { intervals: [0, 3, 6, 9], quality: "DIM7" },
  { intervals: [0, 3, 6, 10], quality: "MIN7B5" },
  { intervals: [0, 2, 4, 7], quality: "ADD9" },
  { intervals: [0, 2, 4, 7, 10], quality: "9" },
  { intervals: [0, 4, 7], quality: "MAJ" },
  { intervals: [0, 3, 7], quality: "MIN" },
  { intervals: [0, 3, 6], quality: "DIM" },
  { intervals: [0, 4, 8], quality: "AUG" },
  { intervals: [0, 2, 7], quality: "SUS2" },
  { intervals: [0, 5, 7], quality: "SUS4" },
];

function identifyActiveChord(activeNotes) {
  const pitchClasses = activeNotes;
  if (!pitchClasses.size) return "NO ACTIVE NOTES";

  for (const template of chordTemplates) {
    for (let root = 0; root < 12; root += 1) {
      const expected = template.intervals.map((interval) => (root + interval) % 12);
      if (
        expected.length === pitchClasses.size &&
        expected.every((pitchClass) => pitchClasses.has(pitchClass))
      ) {
        return `${pitchClassNames[root]} ${template.quality}`;
      }
    }
  }

  if (pitchClasses.size === 1) {
    return `${pitchClassNames[pitchClasses.values().next().value]} NOTE`;
  }
  return `${pitchClasses.size} NOTE CLUSTER`;
}

function updateHarmonicAnalysis(activeNotes) {
  if (lastAnalysisRevision === activeNoteRevision) return;
  lastAnalysisRevision = activeNoteRevision;
  const panel = getElement("harmonicPanel");
  panel.classList.toggle("is-resonating", activeNotes.length > 0);
  panel.style.setProperty(
    "--harmonic-glow",
    `${3 + Math.min(1, activeNotes.length / 8) * 5}px`,
  );

  const pitches = [...new Set(activeNotes.map((note) => note.midi))].sort(
    (first, second) => first - second,
  );
  const pitchClasses = new Set(pitches.map((pitch) => pitch % 12));
  getElement("activeChord").textContent = identifyActiveChord(pitchClasses);
  getElement("intervalVector").textContent = pitches.length
    ? [...new Set(pitches.map((pitch) => pitch - pitches[0]))].join(" - ")
    : "—";

  if (!pitches.length) {
    getElement("registerSpread").textContent = "—";
    getElement("registerRange").style.left = "0%";
    getElement("registerRange").style.width = "0%";
    return;
  }

  const lowest = pitches[0];
  const highest = pitches[pitches.length - 1];
  getElement("registerSpread").textContent =
    `${highest - lowest} SEMITONES / ${getNoteName(lowest)}–${getNoteName(highest)}`;
  getElement("registerRange").style.left = `${(lowest / 127) * 100}%`;
  getElement("registerRange").style.width =
    `${Math.max(1, ((highest - lowest) / 127) * 100)}%`;
}

function drawLedger(currentTime) {
  const rows = getElement("ledger").children;
  for (let index = 0; index < notes.length && index < 18; index += 1) {
    const row = rows[index + 1];
    if (!row) break;
    const note = notes[index];
    row.classList.toggle(
      "is-current",
      note.time <= currentTime && currentTime < note.time + note.duration,
    );
  }
}

function drawKeybed(activeNotes, currentTime) {
  const canvas = getElement("keybed");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const context = contexts.keybed;
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#e5e9e8";
  context.fillRect(0, 0, width, height);

  const firstPitch = 21;
  const lastPitch = 108;
  const whiteKeyCount = keybedWhiteKeyPositions.size;
  const whiteKeyWidth = width / whiteKeyCount;
  const keyHeight = Math.max(8, height - 23);
  const activePitches = new Set(activeNotes.map((note) => note.midi));
  const recentPitches = new Map();
  const recentStart = getNoteIndexAtOrAfter(Math.max(0, currentTime - 1.2));
  const recentEnd = getNoteIndexAtOrAfter(currentTime + 0.001);
  for (let index = recentStart; index < recentEnd; index += 1) {
    const note = notes[index];
    if (note.midi >= firstPitch && note.midi <= lastPitch) {
      recentPitches.set(note.midi, {
        age: currentTime - note.time,
        velocity: note.velocity || 0,
      });
    }
  }
  const rootPitch = activeNotes.length
    ? activeNotes.reduce((lowest, note) => Math.min(lowest, note.midi), 127)
    : -1;
  let whiteIndex = 0;
  const blackKeys = [];

  for (let pitch = firstPitch; pitch <= lastPitch; pitch += 1) {
    if (keybedWhiteKeyPositions.has(pitch)) {
      const x = whiteIndex * whiteKeyWidth;
      context.fillStyle = pitch === rootPitch ? "#b34b61" : activePitches.has(pitch) ? "#8baab8" : "#f0f1ed";
      context.fillRect(x, 0, whiteKeyWidth, keyHeight);
      const recent = recentPitches.get(pitch);
      if (recent && !activePitches.has(pitch)) {
        context.fillStyle = `rgba(179, 75, 97, ${(1 - recent.age / 1.2) * recent.velocity * 0.22})`;
        context.fillRect(x, 0, whiteKeyWidth, keyHeight);
      }
      context.strokeStyle = "#aab5b7";
      context.lineWidth = 0.6;
      context.strokeRect(x, 0, whiteKeyWidth, keyHeight);
      whiteIndex += 1;
    } else {
      blackKeys.push({ pitch, x: (whiteIndex - 0.35) * whiteKeyWidth });
    }
  }

  blackKeys.forEach(({ pitch, x }) => {
    const blackWidth = whiteKeyWidth * 0.68;
    context.fillStyle = pitch === rootPitch ? "#b34b61" : activePitches.has(pitch) ? "#6e91a1" : "#79878c";
    context.fillRect(x, 0, blackWidth, keyHeight * 0.62);
    const recent = recentPitches.get(pitch);
    if (recent && !activePitches.has(pitch)) {
      context.fillStyle = `rgba(205, 112, 128, ${(1 - recent.age / 1.2) * recent.velocity * 0.28})`;
      context.fillRect(x, 0, blackWidth, keyHeight * 0.62);
    }
  });

  const ambientTime = prefersReducedMotion ? 0 : performance.now() / 1000;
  if (!prefersReducedMotion) {
    const sweepX = ((ambientTime % 7) / 7) * (width + 72) - 36;
    const sweep = context.createLinearGradient(sweepX - 36, 0, sweepX + 36, 0);
    sweep.addColorStop(0, "rgba(255, 255, 255, 0)");
    sweep.addColorStop(0.5, "rgba(255, 255, 255, 0.25)");
    sweep.addColorStop(1, "rgba(255, 255, 255, 0)");
    context.fillStyle = sweep;
    context.fillRect(sweepX - 36, 0, 72, keyHeight);
  }

  context.fillStyle = "#718188";
  context.font = "8px IBM Plex Mono";
  context.textAlign = "center";
  context.textBaseline = "bottom";
  for (let pitch = 24; pitch <= 96; pitch += 12) {
    context.fillText(
      getNoteName(pitch),
      keybedWhiteKeyPositions.get(pitch) * whiteKeyWidth,
      height - 3,
    );
  }
}

function buildChannelMatrix() {
  const channelGrid = getElement("channelGrid");
  channelGrid.replaceChildren();
  const noteCounts = Array(midi.tracks.length).fill(0);
  notes.forEach((note) => {
    if (noteCounts[note.track] !== undefined) noteCounts[note.track] += 1;
  });
  channelCards = [];

  midi.tracks.forEach((track, trackIndex) => {
    const card = document.createElement("div");
    card.className = "channel-card";
    card.dataset.track = trackIndex;

    const heading = document.createElement("div");
    heading.className = "channel-card__heading";
    const channelLabel = document.createElement("span");
    const channelNumber =
      Number.isInteger(track.channel) && track.channel >= 0
        ? track.channel + 1
        : (trackIndex % 16) + 1;
    channelLabel.textContent = `CH ${String(channelNumber).padStart(2, "0")} / TRK ${String(trackIndex + 1).padStart(2, "0")}`;
    const noteCount = document.createElement("span");
    noteCount.className = "channel-card__count";
    noteCount.textContent = noteCounts[trackIndex] === 1
      ? "1 NOTE"
      : `${noteCounts[trackIndex]} NOTES`;
    heading.append(channelLabel, noteCount);

    const instrument = document.createElement("div");
    instrument.className = "channel-card__instrument";
    instrument.textContent = (track.name || track.instrument.name || "UNTITLED TRACK")
      .replace(/\0/g, "")
      .toUpperCase();

    const actions = document.createElement("div");
    actions.className = "channel-card__actions";
    ["mute", "solo"].forEach((mode) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.track = trackIndex;
      button.dataset.mode = mode;
      button.textContent = mode === "mute" ? "M" : "S";
      button.setAttribute("aria-label", `${mode} ${track.name || `track ${trackIndex + 1}`}`);
      button.setAttribute("aria-pressed", "false");
      actions.appendChild(button);
    });

    const meter = document.createElement("span");
    meter.className = "channel-card__meter";
    meter.setAttribute("aria-hidden", "true");
    for (let bar = 0; bar < 5; bar += 1) {
      meter.appendChild(document.createElement("i"));
    }

    card.append(heading, instrument, meter, actions);
    channelGrid.appendChild(card);
    channelCards.push({
      element: card,
      trackIndex,
      meter,
      muteButton: actions.children[0],
      soloButton: actions.children[1],
    });
  });

  updateChannelMatrix([]);
}

function updateChannelMatrix(activeNotes) {
  const activeTracks = new Set(activeNotes.map((note) => note.track));
  const trackEnergy = new Map();
  activeNotes.forEach((note) => {
    trackEnergy.set(
      note.track,
      (trackEnergy.get(note.track) || 0) + (note.velocity || 0),
    );
  });
  channelCards.forEach(({ element, trackIndex, meter, muteButton, soloButton }) => {
    element.classList.toggle("is-active", activeTracks.has(trackIndex));
    element.classList.toggle("is-muted", mutedTracks.has(trackIndex));
    element.classList.toggle("is-solo", soloedTracks.has(trackIndex));
    muteButton.setAttribute("aria-pressed", String(mutedTracks.has(trackIndex)));
    soloButton.setAttribute("aria-pressed", String(soloedTracks.has(trackIndex)));
    const energy = Math.min(1, (trackEnergy.get(trackIndex) || 0) / 4);
    element.style.setProperty(
      "--channel-meter-speed",
      `${680 - energy * 380}ms`,
    );
    meter.classList.toggle("is-live", energy > 0);
  });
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
    while (
      nextPlaybackNoteIndex < notes.length &&
      notes[nextPlaybackNoteIndex].time <= playbackTime
    ) {
      const note = notes[nextPlaybackNoteIndex];
      nextPlaybackNoteIndex += 1;
      if (note.time > playbackTime - deltaTime) {
        spawnParticle(note);
        spawnEventPopup(note);
        orbitalTrailNotes.push(note);
      }
    }

    if (particles.length > 300) {
      particles.splice(0, particles.length - 300);
    }
    if (orbitalTrailNotes.length > 500) {
      orbitalTrailNotes.splice(0, orbitalTrailNotes.length - 500);
    }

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
  const activeNotes = getActiveNotesAtTime(visualizationTime);

  drawScene(deltaTime, visualizationTime, activeNotes);
  drawPianoRoll(visualizationTime);
  drawSpectralField(visualizationTime, activeNotes);
  drawMotionTrace(visualizationTime);
  drawPitchWheel(activeNotes);
  drawVelocityContour(visualizationTime);
  drawKeybed(activeNotes, visualizationTime);
  drawLedger(visualizationTime);
  if (lastAnalysisRevision !== activeNoteRevision) {
    updateHarmonicAnalysis(activeNotes);
  }
  if (lastChannelRevision !== activeNoteRevision) {
    updateChannelMatrix(activeNotes);
    lastChannelRevision = activeNoteRevision;
  }

  if (
    midi &&
    (lastOverlayUpdateTime === 0 ||
      currentFrameTime - lastOverlayUpdateTime >= 0.1 ||
      lastOverlayUpdateTime > currentFrameTime)
  ) {
    const totalVelocity = activeNotes.reduce(
      (sum, note) => sum + note.velocity,
      0,
    );

    getElement("f2").innerHTML =
      `NOTE FIELD<br>EVENTS / ${activeNotes.length}` +
      `<br>VELOCITY / ${(totalVelocity * 100 || 0).toFixed(0).padStart(3, "0")}` +
      `<br>TIME / ${formatTime(visualizationTime)}`;
    lastOverlayUpdateTime = currentFrameTime;
  }

  const footerText = isPlaying
    ? isInIntro
      ? `INTRO / ${formatTime(firstNoteTime - visualizationTime)} SEC`
      : `${activeNotes.length} NOTES IN MOTION`
    : midi
      ? hasStartedPlayback
        ? "SIGNAL / PAUSED"
        : "SPECTRAL PREVIEW"
      : "AMBIENT ORBIT";
  const footer = getElement("f4");
  if (footer.textContent !== footerText) footer.textContent = footerText;

  if (isPlaying) {
    getElement("status").textContent = isInIntro
      ? `INTRO / ${formatTime(firstNoteTime - visualizationTime)} SEC`
      : "PLAYBACK / LIVE";
  }

  requestAnimationFrame(animationFrame);
}

