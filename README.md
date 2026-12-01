# ORBIT | MIDI Visualizer

ORBIT is a browser-based MIDI visualizer. It turns a MIDI file into an animated
orbital scene, a pitch-and-time note matrix, a spectral field, and a motion
trace. You can also play the MIDI through browser audio.

## Run

Open `orbit_midi_visualizer.html` in a modern browser. There is no build step or
package installation.

An internet connection is needed to load the fonts and JavaScript libraries
referenced by the page. Audio playback also loads instrument sounds on demand.

## Use

1. Select **IMPORT MIDI** and choose a `.mid` or `.midi` file.
2. Select **PLAY** to hear the MIDI and follow its visualizations.
3. Use **STOP** to pause and **RESET** to return to the beginning.
4. Adjust **BLUR** and **INTENSITY** to change the visual presentation.

The note matrix maps pitch vertically and time horizontally. Its playhead follows
the current visualization or playback time, and active notes are highlighted.

## Privacy

The MIDI file is read in the browser and is not uploaded by the app. The page
does request external fonts, libraries, and instrument sounds as described
above.

## Project files

- `orbit_midi_visualizer.html` : page structure and external library references
- `orbit_midi_visualizer.css` : layout, colors, and interface styling
- `orbit_midi_visualizer.js` : MIDI parsing, playback, and canvas visualizations