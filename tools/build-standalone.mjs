// Writes standalone.html: index.html with the modules and sprites folded in, so it opens from disk by double-click.
// Uses esbuild through npx, only while building. The library itself has no dependencies.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const code = execFileSync('npx', ['--yes', 'esbuild@0.24.2', 'src/demo.js', '--bundle', '--format=esm', '--charset=utf8', '--legal-comments=inline'], {
  cwd: root, encoding: 'utf8', maxBuffer: 1 << 26,
});
const sprites = Object.fromEntries(
  readdirSync(new URL('assets/', root)).filter((f) => f.endsWith('.webp')).sort()
    .map((f) => [f, 'data:image/webp;base64,' + readFileSync(new URL('assets/' + f, root)).toString('base64')]),
);
const notice = `<!--\nreal-fish-physics. Built by tools/build-standalone.mjs from /src; edit that, not this file.\n\n${read('LICENSE')}\n${read('THIRD_PARTY_NOTICES.md')}-->\n`;
const tag = '<script type="module" src="src/demo.js"></script>';
const page = read('index.html');
if (!page.includes(tag)) throw new Error('index.html no longer loads src/demo.js');
const html = page
  .replace('<!doctype html>\n', () => '<!doctype html>\n' + notice)
  .replace(tag, () => `<script>globalThis.REAL_FISH_SPRITES = ${JSON.stringify(sprites)};</script>\n<script type="module">\n${code.replaceAll('</script', '<\\/script')}</script>`);
writeFileSync(new URL('standalone.html', root), html);
console.log(`standalone.html ${(html.length / 1024).toFixed(0)} KB`);
