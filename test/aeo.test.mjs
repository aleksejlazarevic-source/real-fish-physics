// node --test. Verifies package exports, TypeScript declarations, structured web metadata,
// agent docs, runnable examples, and runtime parity with the documented API contract.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createWorld } from '../src/world.js';
import { KOI_DEFAULT } from '../src/koi.js';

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
  for (const entry of ['src', 'assets', 'types', 'examples', 'AGENTS.md', 'llms.txt', 'THIRD_PARTY_NOTICES.md']) {
    assert.ok(pkg.files.includes(entry), `missing ${entry} in package.json files`);
    assert.ok(existsSync(new URL(entry, root)), `missing path ${entry}`);
  }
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

test('llms.txt, AGENTS.md, and sitemap.xml are present, consistent, and headless snippet executes cleanly', () => {
  const llms = read('llms.txt');
  assert.match(llms, /^# real-fish-physics/m);
  assert.match(llms, /npm install github:aleksejlazarevic-source\/real-fish-physics/);
  assert.match(llms, /AGENTS\.md/);
  assert.match(llms, /createWorld/);
  assert.match(llms, /createLagoon/);
  assert.match(llms, /tuneKoi/);

  // Extract the headless JS code block from llms.txt and run its body against createWorld.
  const jsBlock = llms.match(/## Headless physics API[\s\S]*?```js\n([\s\S]*?)```/);
  assert.ok(jsBlock, 'missing headless JS snippet in llms.txt');
  const body = jsBlock[1].replace(/^\s*import[^\n]*\n/, '');
  new Function('createWorld', body)(createWorld);

  const agents = read('AGENTS.md');
  assert.match(agents, /npm install github:aleksejlazarevic-source\/real-fish-physics/);
  assert.match(agents, /f\.view\.points/);
  assert.match(agents, /f\.view\.ribs/);
  assert.match(agents, /examples\/node-headless\.mjs/);
  assert.match(agents, /examples\/canvas2d-headless\.html/);
  assert.match(agents, /examples\/react-lagoon\.tsx/);

  const sitemap = read('sitemap.xml');
  assert.match(sitemap, /<loc>https:\/\/aleksejlazarevic-source\.github\.io\/real-fish-physics\/<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/aleksejlazarevic-source\.github\.io\/real-fish-physics\/llms\.txt<\/loc>/);
  assert.match(sitemap, /<loc>https:\/\/aleksejlazarevic-source\.github\.io\/real-fish-physics\/AGENTS\.md<\/loc>/);
  assert.doesNotMatch(sitemap, /standalone\.html/);
});

test('examples exist, node-headless runs cleanly, and KOI_DEFAULT stays synced in docs/types', () => {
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
  const agentsMd = read('AGENTS.md');
  for (const [k, v] of Object.entries(KOI_DEFAULT)) {
    assert.match(worldDts, new RegExp(`default ${String(v).replace('.', '\\.')}[\\s\\S]{0,80}${k}:`), `types/world.d.ts default for ${k}`);
    assert.match(agentsMd, new RegExp(`${k}: ${String(v).replace('.', '\\.')}`), `AGENTS.md default for ${k}`);
  }
});

test('documented runtime contract matches actual swimmer shapes, buffers, and ray.mesh.at()', () => {
  const world = createWorld({ seed: 'contract' });
  for (let i = 0; i < 600; i++) world.step();
  world.interpolate(0.5);

  const bySpecies = Object.fromEntries(world.swimmers.map((f) => [f.species, f]));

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
    assert.equal(typeof bySpecies[k].view.hz, 'number');
  }
});
