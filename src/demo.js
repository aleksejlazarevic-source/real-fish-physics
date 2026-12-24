// The buttons on the demo page. Everything it does goes through the public API in engine.js.
import { createLagoon } from './engine.js';
import { KOI_DEFAULT, KOI_RANGE, koiFromURL } from './koi.js';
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
    koi: koiFromURL(),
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
  // Koi Tune drawer. It only calls lagoon.tuneKoi(), and nothing is remembered between visits.
  const dials = Array.from($('koi-tune').querySelectorAll('input'));
  let told = 0;
  function tune(values) {
    const now = lagoon.tuneKoi(values);
    for (const dial of dials) {
      dial.value = now[dial.name];
      dial.parentNode.querySelector('output').textContent = now[dial.name].toFixed(2) + '×';
    }
    $('koi-values').textContent = JSON.stringify(now).replaceAll(',', ', ');
  }
  for (const dial of dials) {
    [dial.min, dial.max] = KOI_RANGE[dial.name];
    dial.oninput = () => tune({ [dial.name]: dial.value });
  }
  tune();
  $('tune').onclick = () => {
    const open = $('koi-tune').hidden;
    $('koi-tune').hidden = !open;
    press($('tune'), open);
    $('tune').setAttribute('aria-expanded', open);
  };
  $('koi-reset').onclick = () => tune(KOI_DEFAULT);
  $('koi-copy').onclick = async () => {
    let copied = true;
    try {
      await navigator.clipboard.writeText($('koi-values').textContent);
    } catch {
      // Plain http has no clipboard API.
      getSelection().selectAllChildren($('koi-values'));
      copied = document.execCommand('copy');
    }
    $('koi-copy').textContent = copied ? 'Copied' : 'Press Ctrl+C';
    clearTimeout(told);
    told = setTimeout(() => ($('koi-copy').textContent = 'Copy Values'), 1600);
  };
  stage.onpointerdown = (event) => {
    if (!event.button) lagoon.beckon(...lagoon.locate(event));
  };
} catch (error) {
  stage.innerHTML = '<p></p>';
  stage.firstChild.textContent = error.message;
  throw error;
}
