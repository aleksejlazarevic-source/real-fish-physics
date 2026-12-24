// The buttons on the demo page. Everything it does goes through the public API in engine.js.
import { createLagoon } from './engine.js';
import { X, Y } from './math.js';
import { seedFromURL } from './rng.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const KOI = ['sanke', 'kohaku', 'yamabuki'];
// standalone.html carries its sprites inside the page, keyed by file name.
const inlined = globalThis.REAL_FISH_SPRITES;

try {
  const lagoon = await createLagoon(stage, {
    seed: seedFromURL(),
    resolve: inlined && ((file) => inlined[file]),
    onRate: (fps) => ($('rate').textContent = fps + ' FPS'),
  });
  globalThis.lagoon = lagoon; // handy in the console

  let watching = null,
    slow = false,
    spines = false;
  const press = (button, on) => button.setAttribute('aria-pressed', on);

  function watch(species) {
    watching = species;
    lagoon.follow(species);
    press($('close'), species === 'ray');
    press($('koi'), KOI.includes(species));
    $('koi').textContent = 'Koi Close-Up' + (KOI.includes(species) ? ' · ' + species[0].toUpperCase() + species.slice(1) : '');
  }

  for (const button of $('modes').children)
    button.onclick = () => {
      lagoon.setActivity(button.dataset.activity);
      for (const other of $('modes').children) press(other, other === button);
    };
  $('close').onclick = () => watch(watching === 'ray' ? null : 'ray');
  $('koi').onclick = () => watch(KOI[KOI.indexOf(watching) + 1] ?? null);
  $('beckon').onclick = () => lagoon.beckon(X * (0.22 + 0.56 * Math.random()), Y * (0.22 + 0.56 * Math.random()));
  $('slow').onclick = () => {
    lagoon.setSlowMotion((slow = !slow));
    press($('slow'), slow);
  };
  $('spine').onclick = () => {
    lagoon.showSpines((spines = !spines));
    press($('spine'), spines);
  };
  $('play').onclick = () => {
    lagoon.playing ? lagoon.pause() : lagoon.play();
    $('play').textContent = lagoon.playing ? 'Ⅱ  Pause' : '▶  Play';
    $('rate').textContent = lagoon.playing ? '– FPS' : 'Paused';
  };
  stage.onpointerdown = (event) => {
    if (!event.button) lagoon.beckon(...lagoon.locate(event));
  };
} catch (error) {
  stage.innerHTML = '<p></p>';
  stage.firstChild.textContent = error.message;
  throw error;
}
