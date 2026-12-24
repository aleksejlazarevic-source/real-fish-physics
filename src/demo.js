// The buttons on the demo page. Everything it does goes through the public API in engine.js.
import { createLagoon } from './engine.js';
import { KOI_DEFAULT, KOI_RANGE, koiFromURL } from './koi.js';
import { SHARK_DEFAULT, SHARK_RANGE, sharksFromURL } from './sharks.js';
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
    sharkTune: sharksFromURL(),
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
  // The two tune drawers. Each only calls lagoon.tuneKoi() or tuneSharks(); nothing is remembered between visits. One is open at a time.
  const drawers = [];
  function drawer(name, apply, range, first) {
    const box = $(name + '-tune'),
      button = $('tune-' + name),
      code = $(name + '-values'),
      copy = $(name + '-copy'),
      dials = box.querySelectorAll('input');
    let told = 0;
    function tune(values) {
      const now = apply(values);
      for (const dial of dials) {
        dial.value = now[dial.name];
        dial.parentNode.querySelector('output').textContent = now[dial.name].toFixed(2) + '×';
      }
      code.textContent = JSON.stringify(now).replaceAll(',', ', ');
    }
    for (const dial of dials) {
      [dial.min, dial.max] = range[dial.name];
      dial.oninput = () => tune({ [dial.name]: dial.value });
    }
    tune();
    const show = (open) => {
      box.hidden = !open;
      press(button, open);
      button.setAttribute('aria-expanded', open);
    };
    drawers.push(show);
    button.onclick = () => {
      const open = box.hidden;
      for (const other of drawers) other(other === show && open);
    };
    $(name + '-reset').onclick = () => tune(first);
    copy.onclick = async () => {
      let copied = true;
      try {
        await navigator.clipboard.writeText(code.textContent);
      } catch {
        // Plain http has no clipboard API.
        getSelection().selectAllChildren(code);
        copied = document.execCommand('copy');
      }
      copy.textContent = copied ? 'Copied' : 'Press Ctrl+C';
      clearTimeout(told);
      told = setTimeout(() => (copy.textContent = 'Copy Values'), 1600);
    };
  }
  drawer('koi', lagoon.tuneKoi, KOI_RANGE, KOI_DEFAULT);
  drawer('shark', lagoon.tuneSharks, SHARK_RANGE, SHARK_DEFAULT);
  stage.onpointerdown = (event) => {
    if (!event.button) lagoon.beckon(...lagoon.locate(event));
  };
} catch (error) {
  stage.innerHTML = '<p></p>';
  stage.firstChild.textContent = error.message;
  throw error;
}
