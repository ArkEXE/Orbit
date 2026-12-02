# ORBIT | MIDI Visualizer

ORBIT is a browser-based MIDI visualizer. It turns a MIDI file into an animated
orbital scene, a pitch-and-time note matrix, a spectral field, and a motion
trace. You can also play the MIDI through browser audio.

## Run

Open `index.html` in a modern browser. There is no build step or
package installation.

An internet connection is needed to load the fonts and JavaScript libraries
referenced by the page. Audio playback also loads instrument sounds on demand.

## Use

1. Select **IMPORT MIDI** and choose a `.mid` or `.midi` file.
2. Select **PLAY** to hear the MIDI and follow its visualizations.
3. Use **STOP** to pause and **RESET** to return to the beginning.
4. Adjust **BLUR** and **INTENSITY** to change the visual presentation.
5. Drag a panel's **MOVE** handle or resize grip to arrange the dashboard.
   The grid appears while arranging panels; layouts snap to it and are saved
   in this browser. A starter layout is applied on the first visit.
   Select **RESET LAYOUT** to restore the starter arrangement.
   Keyboard users can focus either handle and use arrow keys.

The note matrix maps pitch vertically and time horizontally. Its playhead follows
the current visualization or playback time, and active notes are highlighted.
Additional panels show active harmony, pitch-class relationships, velocity
contours, and the current keybed voicing. Use **M** and **S** in the track matrix
to mute or solo parts during playback.

## Privacy

The MIDI file is read in the browser and is not uploaded by the app. The page
does request external fonts, libraries, and instrument sounds as described
above.

## Project files

- `index.html` : page structure and external library references
- `css/visualizer.css` : layout, colors, and interface styling
- `js/main.js` : page controls and application startup
- `js/state.js` : shared state, canvas setup, and common helpers
- `js/layout.js` : movable and resizable dashboard panels
- `js/audio.js` : soundfont loading and MIDI playback
- `js/visualizations.js` : canvas rendering and animation loop