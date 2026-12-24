// node --test. Verifies package exports, TypeScript declarations, structured web metadata,
// agent docs, runnable examples, and runtime parity with the documented API contract.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createWorld } from '../src/world.js';
import { KOI_DEFAULT } from '../src/koi.js';
import { SHARK_DEFAULT } from '../src/sharks.js';
import { wrap } from '../src/math.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('package.json exposes types, keywords, exports, assets subpath, and published files', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.types, './types/index.d.ts');
  assert.equal(pkg.exports['.'].types, './types/index.d.ts');
  assert.equal(pkg.exports['.'].default, './src/engine.js');
  assert.equal(pkg.exports['./world'].types, './types/world.d.ts');
  assert.equal(pkg.exports['./world'].default, './src/world.js');
  assert.equal(pkg.exports['./assets/*'], './assets/*');
  assert.ok(Array.isArray(pkg.keywords) && pkg.keywords.length >= 10);
  for (const entry of ['src', 'assets', 'types', 'examples', 'llms.txt', 'THIRD_PARTY_NOTICES.md']) {
    assert.ok(pkg.files.includes(entry), `missing ${entry} in package.json files`);
    assert.ok(existsSync(new URL(entry, root)), `missing path ${entry}`);
  }
  assert.ok(!pkg.files.includes('AGENTS.md'), 'AGENTS.md is contributor-only and should not be in package files');
  assert.ok(existsSync(new URL('types/index.d.ts', root)));
  assert.ok(existsSync(new URL('types/world.d.ts', root)));
  assert.match(read('.gitattributes'), /standalone\.html\s+linguist-generated/);
});

test('index.html carries canonical, OpenGraph, Twitter, absolute llms.txt link, and valid JSON-LD', () => {
  const html = read('index.html');
  assert.match(html, /<link rel="canonical" href="https:\/\/aleksejlazarevic-source\.github\.io\/real-fish-physics\/">/);
  assert.match(
    html,
    /<link rel="alternate" type="text\/plain" href="https:\/\/aleksejlazarevic-source\.github\.io\/real-fish-physics\/llms\.txt"/,
  );
  assert.match(html, /property="og:title"/);
  assert.match(
    html,
    /property="og:image" content="https:\/\/aleksejlazarevic-source\.github\.io\/real-fish-physics\/media\/preview\.jpg"/,
  );
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(match, 'missing JSON-LD script block');
  const jsonld = JSON.parse(match[1]);
  assert.equal(jsonld['@context'], 'https://schema.org');
  const types = jsonld['@graph'].map((n) => n['@type']);
  assert.ok(types.includes('SoftwareSourceCode'));
  assert.ok(types.includes('WebApplication'));
});

test('llms.txt, AGENTS.md, and sitemap.xml are present, concise, and headless snippet executes cleanly', () => {
  const llms = read('llms.txt');
  assert.match(llms, /^# real-fish-physics/m);
  assert.match(llms, /npm install github:aleksejlazarevic-source\/real-fish-physics/);
  assert.match(llms, /Math\.atan2\(p\[0\]\.y - p\[1\]\.y, p\[0\]\.x - p\[1\]\.x\)/);
  assert.doesNotMatch(llms, /customization map/i);
  assert.match(llms, /createWorld/);
  assert.match(llms, /createLagoon/);
  assert.match(llms, /tuneKoi/);
  assert.match(llms, /tuneSharks/);
  assert.match(llms, /world\.moods/);

  // Extract the headless JS code block from llms.txt and run its body against createWorld.
  const jsBlock = llms.match(/## Headless physics API[\s\S]*?```js\n([\s\S]*?)```/);
  assert.ok(jsBlock, 'missing headless JS snippet in llms.txt');
  const body = jsBlock[1].replace(/^\s*import[^\n]*\n/, '');
  new Function('createWorld', body)(createWorld);

  const agents = read('AGENTS.md');
  assert.ok(Buffer.byteLength(agents, 'utf8') < 2000, 'AGENTS.md should stay a concise contributor guide (< 2 KB)');
  assert.match(agents, /llms\.txt/);
  assert.match(agents, /npm test/);
  assert.match(agents, /npm run build/);

  const sitemap = read('sitemap.xml');
  assert.match(sitemap, /<loc>https:\/\/aleksejlazarevic-source\.github\.io\/real-fish-physics\/<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/aleksejlazarevic-source\.github\.io\/real-fish-physics\/llms\.txt<\/loc>/);
  assert.doesNotMatch(sitemap, /AGENTS\.md/);
  assert.doesNotMatch(sitemap, /standalone\.html/);
});

test('examples exist, node-headless runs cleanly, and both tune defaults stay synced across README, llms.txt, and types', () => {
  for (const ex of ['examples/node-headless.mjs', 'examples/canvas2d-headless.html', 'examples/react-lagoon.tsx']) {
    assert.ok(existsSync(new URL(ex, root)), `missing ${ex}`);
  }
  assert.doesNotMatch(read('examples/canvas2d-headless.html'), /src\/math\.js/);

  const out = execFileSync(process.execPath, [fileURLToPath(new URL('examples/node-headless.mjs', root))], {
    encoding: 'utf8',
  });
  for (const species of ['ray', 'leopard', 'blacktip', 'sanke', 'kohaku', 'yamabuki']) {
    assert.match(out, new RegExp(`^${species}\\b`, 'm'), `node-headless output missing ${species}`);
  }

  const worldDts = read('types/world.d.ts');
  const readme = read('README.md');
  const llms = read('llms.txt');
  for (const [name, tune] of [['koi', KOI_DEFAULT], ['shark', SHARK_DEFAULT]]) {
    const link = `?${name}=${Object.values(tune).join(',')}`;
    assert.ok(readme.includes(link), `README.md missing ${link}`);
    assert.ok(llms.includes(link), `llms.txt missing ${link}`);
  }
  for (const [k, v] of Object.entries({ ...KOI_DEFAULT, ...SHARK_DEFAULT })) {
    const val = String(v).replace('.', '\\.');
    assert.match(worldDts, new RegExp(`default ${val}[\\s\\S]{0,80}${k}:`), `types/world.d.ts default for ${k}`);
    assert.match(readme, new RegExp(`\`${k}\`\\s*\\|\\s*${val}\\s*\\|`), `README.md table default for ${k}`);
    assert.match(llms, new RegExp(`${k}:\\s*${val}\\b`), `llms.txt default for ${k}`);
  }
});

test('documented runtime contract matches swimmer shapes, buffers, ray.mesh.at(), and forward heading vector', () => {
  const world = createWorld({ seed: 'contract' });
  for (let i = 0; i < 600; i++) world.step();
  world.interpolate(0.5);

  const bySpecies = Object.fromEntries(world.swimmers.map((f) => [f.species, f]));

  // Documented smoothed forward heading vector atan2(p[0].y - p[1].y, p[0].x - p[1].x) agrees with f.h
  for (const f of world.swimmers) {
    const p = f.view.points;
    const forward = Math.atan2(p[0].y - p[1].y, p[0].x - p[1].x);
    const err = Math.abs(wrap(forward - f.h));
    assert.ok(err < 0.45, `${f.species} forward vector differed from f.h by ${err.toFixed(3)} rad`);
  }

  // Ray mesh.at(s) takes 1 arg and returns { x, y, a, z }
  const sample = bySpecies.ray.mesh.at(0.5);
  for (const key of ['x', 'y', 'a', 'z']) assert.equal(typeof sample[key], 'number', `ray.mesh.at().${key}`);
  assert.equal(bySpecies.ray.mesh.verts.length, 9848);
  assert.equal(bySpecies.ray.view.ribs.length, 9848);
  assert.equal(new Set(bySpecies.ray.mesh.index).size, 593);
  assert.equal(bySpecies.ray.flare, undefined);

  // Sharks: 132-float ribs; flare exists on sharks, only nonzero on blacktip
  assert.equal(bySpecies.leopard.ribs.length, 132);
  assert.equal(bySpecies.blacktip.ribs.length, 132);
  assert.equal(bySpecies.leopard.view.ribs.length, 132);
  assert.equal(bySpecies.blacktip.view.ribs.length, 132);
  assert.equal(bySpecies.leopard.flare, 0);
  assert.equal(typeof bySpecies.blacktip.flare, 'number');

  // Koi: 200-float ribs (including pectoral fins at 188..195), no flare
  for (const k of ['sanke', 'kohaku', 'yamabuki']) {
    assert.equal(bySpecies[k].ribs.length, 200);
    assert.equal(bySpecies[k].view.ribs.length, 200);
    assert.equal(bySpecies[k].flare, undefined);
  }

  // Every swimmer reports its beat rate and mood; only sharks report whether they are pushing or gliding.
  for (const f of world.swimmers) {
    assert.equal(typeof f.view.hz, 'number');
    assert.ok(['calm', 'cruise', 'lively'].includes(f.mood.name));
    assert.equal(typeof f.pushing, ['leopard', 'blacktip'].includes(f.species) ? 'boolean' : 'undefined');
  }
});
