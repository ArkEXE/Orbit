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
    if (!isTrackAudible(note.track)) return;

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

function isTrackAudible(trackIndex) {
  return (
    !mutedTracks.has(trackIndex) &&
    (soloedTracks.size === 0 || soloedTracks.has(trackIndex))
  );
}

function refreshRoutedPlayback() {
  if (!isPlaying || !audioContext) return;

  playbackOffset = Math.min(duration, Math.max(0, getPlaybackTime()));
  nextPlaybackNoteIndex = getNoteIndexAtOrAfter(playbackOffset);
  audioPlaybackStartTime =
    scheduleAudioPlayback(playbackOffset) - playbackOffset;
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

