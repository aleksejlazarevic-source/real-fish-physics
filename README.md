# Real fish physics

Reef sharks, a spotted eagle ray and pond koi that swim the way real ones do. Seen from above, in a sunlit lagoon, at 60 FPS in the browser. Vanilla ES modules and WebGL2, **zero dependencies**. The physics also runs on its own, in Node, a worker or under your own renderer.

[![Six swimmers roaming a turquoise lagoon](media/preview.webp)](https://aleksejlazarevic-source.github.io/real-fish-physics/)

**[▶ Live demo](https://aleksejlazarevic-source.github.io/real-fish-physics/)** · [`standalone.html`](standalone.html) (single file, double-click to run) · [`examples/`](examples/) (Node, Canvas 2D & React)

## Why fish on the web look fake

| The usual shortcut | What you see | What happens here |
|---|---|---|
| A sine wave along the whole body | The front half wags; the fish looks like a flag | **Sharks** play body shapes recorded from a swimming catshark in the lab at nine speeds, blended by speed and effort. **Koi** ride a trout's stroke, measured on a treadmill at three speeds and kept as one smooth curve |
| Turning = rotating the sprite | A cardboard cut-out on a pin | Turns bend the spine. Shark turns are whole-body shapes tracked from free-swimming reef sharks; a koi's head steers, and its back follows round the same curve to the tail while the stroke rides on top |
| A ray that is a flat, rotating card | No depth, no weight | The wings are a flexible mesh. A wave runs from the leading edge to the rear margin, raised wings get narrower, catch the light and throw a farther, softer shadow |
| Figure-eights, ovals, splines | You spot the loop within a minute | No paths at all. Each animal draws its next leg by lot, remembers where it has been, and keeps a way out from every wall |
| One constant cruising speed | A toy on a motor | Sharks surge and glide: hard strokes build speed, a coast spends it. Every animal also has moods of its own, so one can prowl while another idles |
| One physics step per frame | Stutter at 144 Hz | Physics runs at a fixed 120 Hz and every frame is blended between two complete poses |

## The swimmers

**Reef sharks** ([`src/sharks.js`](src/sharks.js)). They surge and glide. A shark works its tail until it has built up enough way, then lets go and rides it until it wants the next strokes. Thrust is read off the sideways sweep of the tail as drawn, drag comes from the water, and speed is only ever the sum of the two; a working shark also keeps a least speed, so it never stalls in a turn. Before a turn ends, the engine searches the lab stroke for the phase whose tail shape and direction match, so the swim resumes without a seam. The blacktip's tail blade also folds under water load. The leopard-patterned one is a fantasy skin on the same body.

**Spotted eagle ray** ([`src/ray.js`](src/ray.js)). Mobuliform pectoral-fin flight on a flexible wing mesh: a travelling wing wave from leading edge to rear margin, a curved body axis in turns, outer wing high and inner wing long, soft fluttering rear margins, a 20-link whip tail with water damping, and a shadow that slides out from under each wing as it lifts.

**Koi** ([`src/koi.js`](src/koi.js)). They never glide. A lab stroke runs all the time, and speed picks its place on a ladder of three measured swims, which sets beats, wave size and wave speed together. So the fish always covers about half its length a beat and the tail never slips. No springs and no noise: speed, turning and fins all pass through smooth lags, and the back is one continuous curve. The two tail lobes give a little under water load, and the pectoral fins keep time with the tail and work one-sided in turns. The back is lit as a round barrel, and the sun lines bend over it. Sanke darts, Kohaku cruises, Yamabuki pivots.

**Moods** ([`src/mood.js`](src/mood.js)). Each swimmer has its own energy: calm, cruise or lively, held for 7 to 18 seconds and eased into the next over 2.5 to 4.5. Energy drives speed and beat together, and every animal keeps its own clock and dice, so calm koi can share the water with a prowling shark, and a minute later the other way round. Every visit opens with such a contrast. `world.moods` lists them.

**The lagoon** ([`src/water.js`](src/water.js)). Projected caustics with real ray folding, refraction, depth tint, wakes, bow waves, and fish that shade the fish below them. The seabed is generated in code.

### Measured

Headless Chromium, 1280×720, NVIDIA RTX 3080, 24 Dec 2026:

- 60 FPS, the cap of the 60 Hz test browser, with 16.8 ms frames at the 99th percentile, about 39 draw calls a frame
- 0 draw calls and 0 physics steps while scrolled out of view; a hidden tab stops the same loop
- 0 repeated poses at simulated 60, 120, 144, 165 and 240 Hz (5,274 swimmer-frames at each)
- Seeded by `crypto.getRandomValues`, one stream per animal, so no two visits match

I haven't measured phones or integrated graphics. If the frame rate stays low, the engine lowers its own resolution.

## Quick start

```sh
git clone https://github.com/aleksejlazarevic-source/real-fish-physics
cd real-fish-physics
python3 -m http.server 8000   # any static server will do
```

Open <http://localhost:8000>. Tap the water to beckon the nearest swimmer. It steers there under its own power, so a koi arrives and the ray, which needs a wide circle, often just glides past. Add `?seed=anything` to the address to replay one run exactly.

**Koi Tune**, in the bar below the water, opens four sliders that act on the koi as they swim. Copy Values gives you the numbers. Put them in the address to start there: `?koi=1.05,1.15,1.3,2`, in the order below, or the copied text itself.

| Slider | Name in code | Default | Range | |
|---|---|---|---|---|
| Shoulder / head flex | `headFlex` | 1.05 | 0.75 to 1.75 | bend at the shoulders, times the trout's |
| Tail wave strength | `tailWave` | 1.15 | 0.75 to 1.45 | bend at the tail, times the trout's |
| Swim speed | `speed` | 1.3 | 0.6 to 1.4 | cruising speed; the beat follows by itself |
| Curious curves | `curiosity` | 2 | 0.5 to 2 | short, winding runs or long ones |

**Shark Tune** does the same for both sharks: `?shark=0.8,0.95,1.1`.

| Slider | Name in code | Default | Range | |
|---|---|---|---|---|
| Stroke power / surge speed | `power` | 0.8 | 0.7 to 1.3 | push of a stroke, and the speed it is ridden up to |
| Body wave strength | `wave` | 0.95 | 0.7 to 1.3 | size of the body wave, times the catshark's |
| Glide length | `glide` | 1.1 | 0.5 to 2 | how long a coast lasts |

### Put the lagoon on your page

```html
<div id="tank" style="position:relative; aspect-ratio:16/9"></div>
<script type="module">
  import { createLagoon } from './real-fish-physics/src/engine.js';

  const lagoon = await createLagoon(document.getElementById('tank'), { activity: 'calm' });

  lagoon.follow('ray');              // or leopard, blacktip, sanke, kohaku, yamabuki; null for the whole lagoon
  lagoon.setActivity('lively');      // calm, roam, lively
  lagoon.tuneKoi({ speed: 0.9 });    // any of headFlex, tailWave, speed, curiosity
  lagoon.tuneSharks({ glide: 1.5 }); // any of power, wave, glide
  lagoon.beckon(1200, 675);          // world units: the lagoon is 2400 x 1350
  // also: play, pause, setSlowMotion, showSpines, locate, frame, destroy
</script>
```

### Use only the physics

`src/world.js` touches neither the DOM nor WebGL. Run it in Node, in a worker, or under your own renderer:

```js
import { createWorld } from './src/world.js';

const world = createWorld({ seed: 'demo' });   // leave the seed out for a different run every time
for (let i = 0; i < 120; i++) world.step();    // one second, at 120 Hz

for (const f of world.swimmers) {
  f.species;           // 'ray', 'leopard', 'sanke', 'kohaku', 'yamabuki', 'blacktip'
  f.x; f.y; f.h;       // position and heading
  f.points;            // 33 spine joints, snout to tail
}

world.moods;                                   // mood, energy, speed and beat of all six

world.interpolate(0.5);                        // halfway between the last two steps
world.swimmers[1].view.points;                 // the blended pose
```

The cast is these six; the renderers and the water shader expect all of them. TypeScript declarations live in [`types/index.d.ts`](types/index.d.ts) and [`types/world.d.ts`](types/world.d.ts).

### Top-down vs. 3D or side-view aquariums

- **Full engine (`src/engine.js`):** Built for a top-down overhead lagoon view only. When using a bundler (Vite, webpack, esbuild), copy `assets/` into your static public directory and pass `{ assets: '/fish/' }` (with a trailing slash) or a custom `resolve` function.
- **Headless physics (`src/world.js`) under a custom renderer:** The simulation outputs 33 horizontal 2D spine joints (`f.view.points`), signed roll/bank (`f.view.bank`, scaled per species), koi pectoral channels (`f.view.ribs[188..195]`), blacktip caudal load (`f.view.flare`), and 3D wing vertex heights on the eagle ray (`f.view.ribs`, indexed by `f.mesh.index`). No 3D models are included and swimmers stay on fixed depth layers (`f.z`) without 3D avoidance, so a side-view 3D tank must supply its own meshes and vertical depth/pitch steering on top.

### Layout

```
src/engine.js   display loop, camera, sprites     src/sharks.js  src/ray.js  src/koi.js   motion + shader per animal
src/world.js    the simulation, no DOM            src/water.js   seabed, caustics, refraction, shading
src/course.js   memory and walls                  src/rng.js     per-animal random streams
src/mood.js     each animal's energy cycle       src/tune.js    sliders and ?koi= / ?shark=
src/data/       lab strokes, tracked turns        types/         TypeScript declarations (.d.ts)
examples/       Node, Canvas 2D & React starters  AGENTS.md      contributor rules & commands
llms.txt        API & integration guide for agents test/         node --test
```

`npm test` checks walls, jumps, seeding, repeated poses, that the koi never idle, kink or slip, that the sharks surge, glide and never stall, and that moods stay independent. `npm run build` rewrites `standalone.html`.

## Where the motion comes from

**Data used in the code**

- Shark stroke: Berio F., Morerod C., Di Santo V. (2025). *Speed-dependent locomotor patterns during steady swimming in a demersal shark.* Journal of Fish Biology 107, 394–405. [doi:10.1111/jfb.70043](https://doi.org/10.1111/jfb.70043). Midlines from [fberio/scanicula_steady_swimming](https://github.com/fberio/scanicula_steady_swimming), MIT. The animal in the lab was a small-spotted catshark, so the reef sharks here borrow a relative's stroke.
- Koi stroke: Di Santo V., Goerig E., et al., with G. V. Lauder (2021). *Convergence of undulatory swimming kinematics across a diversity of fishes.* PNAS 118 (49), e2113206118. [doi:10.1073/pnas.2113206118](https://doi.org/10.1073/pnas.2113206118). Midlines from Dryad, [doi:10.5061/dryad.bg79cnp9x](https://doi.org/10.5061/dryad.bg79cnp9x), CC0. The three trials (clips 220, 227 and 88) are brook trout at 0.81, 1.53 and 1.79 body lengths a second, one tail beat each. There are no koi in that data, so the koi here borrow a trout's stroke, with the bend tuned by eye: 1.05 times at the shoulders, easing to 1.15 at the tail. Their turns, fins and choice of course are by eye too.
- Shark turns and ray wingbeat: measured by us from overhead videos. Only numbers were kept; there is no footage in this repository. The ray clips are linked at the top of its source file.
- The size of the sharks' surges, the length of their glides and all moods are by eye.
- Some values were tuned by eye until they moved like the videos. The comments say which. This is animation informed by measurement, not a validated biomechanical model.

**Good reading on how fish do it**

- Wu G., Yang Y., Zeng L. (2007). *Kinematics, hydrodynamics and energetic advantages of burst-and-coast swimming of koi carps.* J. Exp. Biol. 210, 2181–2191. [doi:10.1242/jeb.001842](https://doi.org/10.1242/jeb.001842)
- Wu G., Yang Y., Zeng L. (2007). *Routine turning maneuvers of koi carp: effects of turning rate on kinematics and hydrodynamics.* J. Exp. Biol. 210, 4379–4389. [doi:10.1242/jeb.009787](https://doi.org/10.1242/jeb.009787)
- Rosenberger L. J. (2001). *Pectoral fin locomotion in batoid fishes: undulation versus oscillation.* J. Exp. Biol. 204, 379–394. [doi:10.1242/jeb.204.2.379](https://doi.org/10.1242/jeb.204.2.379)
- Blevins E. L., Lauder G. V. (2012). *Rajiform locomotion: three-dimensional kinematics of the pectoral fin surface during swimming by freshwater stingray.* J. Exp. Biol. [doi:10.1242/jeb.068981](https://doi.org/10.1242/jeb.068981)

## Licence

[MIT](LICENSE) © 2026 Aleksej Lazarevic. The catshark midlines are MIT © 2024 Fidji Berio and the trout midlines are CC0; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The animal sprites are AI-generated for this project and shared under the same terms.
