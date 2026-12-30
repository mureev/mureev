import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import assert from 'node:assert/strict';

const html = readFileSync('content/index.html', 'utf8');
const { document } = new JSDOM(html).window;
const scripts = [...document.scripts].filter((script) => script.type !== 'application/ld+json');
assert.deepEqual(
  scripts.map((script) => script.type),
  ['', 'module'],
);
mkdirSync('.checks', { recursive: true });
for (const [index, name] of ['theme', 'terminal'].entries()) {
  const script = scripts[index];
  assert.ok(!script.src && script.textContent.trim(), 'Expected inline ' + name);
  writeFileSync('.checks/' + name + '.js', script.textContent);
}
