# paper-planes

Interactive full-screen Boids flocking simulation in the browser where folded paper planes glide and scatter around a fire cursor.

## Play

Open `index.html` in any modern browser — no install, build step, or server required.

- **Move the mouse:** steer the fire cursor through the sky.
- **Left click (or Space):** toggle fire on / off.
- **Touch a plane with the flame:** it burns, smokes, and a fresh plane glides in from an edge.
- **M or the speaker button (top right):** mute / unmute sound effects.
- **N or the music button (top right):** mute / unmute the background music.

All audio is synthesized in the browser with the Web Audio API — no audio files or downloads. The background music is a slow, calm ambient pad (a gently crossfading Cmaj9 → Am9 → Fmaj7 → G6add9 progression) with sparse pentatonic bell notes and a whisper of breeze. Sound effects include a flame whoosh on ignition, quiet fire crackle, a paper sizzle when a plane burns, and soft air swishes as startled planes scatter. Browsers require a click before audio can start, so audio begins on your first interaction; both mute choices are remembered locally.

## Day cycle

The sky slowly cycles through **day → afternoon → evening → night** (~26 seconds per mood, looping continuously). Gradients, sun/moon position, cloud tint, twinkling stars, shadow strength, and the light direction on the folded paper all transition smoothly with the time of day.

## Flock behaviour

Planes use Boids flocking (separation, alignment, cohesion) with a spatial hash grid, plus a hard minimum-distance solver so they never collide. Population scales with screen size.

Each plane has one of three personalities:

| Type | Behaviour |
| --- | --- |
| **Calm** (~50%) | Steady, social glider that flows with the flock. |
| **Aggressive** (~22%) | Faster, sharper banking, darts through open gaps, bolder near fire. |
| **Introvert** (~28%) | Slower, keeps lots of personal space, drifts toward the outskirts, startles easily. |

## Deploy for free on GitHub Pages

1. Commit and push these files to the `main` branch of this repository.
2. In the repo on GitHub: **Settings → Pages → Build and deployment**.
3. Set **Source: Deploy from a branch**, **Branch: main**, **Folder: / (root)**, and save.
4. After a minute your site is live at `https://<username>.github.io/paper-planes/`.

## Files

- `index.html` — page shell and on-screen hint
- `styles.css` — full-screen canvas and hint styling
- `main.js` — simulation, flocking, fire, particles, and canvas rendering
- `sound.js` — procedural Web Audio sound effects and mute preference
