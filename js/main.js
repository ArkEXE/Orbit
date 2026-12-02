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
    mutedTracks.clear();
    soloedTracks.clear();
    resetActiveNoteTimeline();
    nextPlaybackNoteIndex = 0;
    longestNoteDuration = notes.reduce(
      (longest, note) => Math.max(longest, note.duration),
      0,
    );
    duration = Math.max(
      1,
      midi.duration ||
        notes.reduce(
          (latest, note) => Math.max(latest, note.time + note.duration),
          1,
        ),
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
    buildChannelMatrix();
    resizeCanvases();
  } catch (error) {
    getElement("status").textContent = "COULD NOT READ MIDI";
    console.error(error);
  }
});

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

    nextPlaybackNoteIndex = getNoteIndexAtOrAfter(playbackOffset);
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
  nextPlaybackNoteIndex = 0;
  particles = [];
  orbitalTrailNotes = [];
  playbackTailTime = 0;
  lastPopupTime = -Infinity;
  clearEventPopups();
  stopAudioPlayback();
  getElement("status").textContent = "READY";
};

getElement("resetLayout").addEventListener("click", resetModularLayout);

getElement("blur").addEventListener("input", () => {
  const blur = Number(getElement("blur").value) / 5;
  getElement("scene").style.filter = `blur(${blur}px)`;
});

getElement("channelGrid").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-track][data-mode]");
  if (!button) return;

  const trackIndex = Number(button.dataset.track);
  const trackSet = button.dataset.mode === "mute" ? mutedTracks : soloedTracks;
  if (trackSet.has(trackIndex)) trackSet.delete(trackIndex);
  else trackSet.add(trackIndex);

  updateChannelMatrix(currentActiveNotes);
  lastChannelRevision = activeNoteRevision;
  refreshRoutedPlayback();
});

initializeModularLayout();
resizeCanvases();
requestAnimationFrame(animationFrame);
