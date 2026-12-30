#!/usr/bin/env node
/* =========================================================================
   Unit suite for csh — the engine inside content/index.html.

   The core runs in a bare VM. Only markup checks need a DOM.
   Tests are the documentation that bites back.

   How this works: index.html brackets its pure logic between
   `@core-start` / `@core-end` markers. We slice that text out and run it
   in a bare `node:vm` context — no DOM, no browser, no mocks. If the core
   ever grows a `document.` in it, evaluation fails and this suite goes
   red. That's the architecture *enforced*, not just described.
   ========================================================================= */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const { createHash } = require('crypto');

const ROOT = path.join(__dirname, '..');
const CONTENT = path.join(ROOT, 'content');
const html = fs.readFileSync(path.join(CONTENT, 'index.html'), 'utf8');
const BYTES = Buffer.byteLength(html),
  GZ = zlib.gzipSync(html).length;

/* ---------- the runner (hand-rolled, on principle) ---------------------- */
let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  \x1b[32m✓\x1b[0m ' + name);
  } catch (e) {
    failures.push(name);
    console.log('  \x1b[31m✗ ' + name + '\x1b[0m\n      ' + e.message);
  }
}
function ok(cond, msg) {
  if (!cond) throw new Error(msg || 'expected truthy');
}
function eq(got, want, msg) {
  const g = JSON.stringify(got),
    w = JSON.stringify(want);
  if (g !== w) throw new Error((msg || 'not equal') + '\n      got:  ' + g + '\n      want: ' + w);
}

/* ---------- extract & evaluate the core --------------------------------- */
const MARK_A = '/* @core-start */',
  MARK_B = '/* @core-end */';
const a = html.indexOf(MARK_A),
  b = html.indexOf(MARK_B);

console.log('\ncore extraction');
test('both @core markers present, in order, exactly once', () => {
  ok(a !== -1 && b !== -1 && a < b, 'markers missing or out of order');
  ok(html.indexOf(MARK_A, a + 1) === -1 && html.indexOf(MARK_B, b + 1) === -1, 'duplicate markers');
});

const core = html.slice(a + MARK_A.length, b);

test('core is DOM-free (no document/window/navigator/localStorage/matchMedia)', () => {
  ok(!/\b(document|window|localStorage|matchMedia|navigator)\b/.test(core), 'core references a browser global');
});

const csh = vm.runInNewContext(core + '\n;csh', {}, { filename: 'csh-core.vm.js' });

test('core evaluates headless and exports the API', () => {
  eq(csh.VERSION, require('../package.json').version, 'index.html VERSION ≠ package.json');
  eq(typeof csh.dispatch, 'function');
});

/* ---------- helpers ------------------------------------------------------ */
const textOf = (parts) => parts.map((p) => (typeof p === 'string' ? p : p.t)).join('');
const lnText = (block) => textOf(block.ln);
const allText = (blocks) =>
  blocks
    .filter((x) => x.ln)
    .map(lnText)
    .join('\n');
const CTX = (iso = '2026-08-16T14:32:00', theme = 'green') => ({ now: () => new Date(iso), theme: () => theme });

/* ---------- parse -------------------------------------------------------- */
console.log('\nparse');
test('splits on whitespace and trims', () => eq(csh.parse('  theme   amber '), ['theme', 'amber']));
test('whitespace-only input yields empty argv', () => eq(csh.parse('   '), []));

/* ---------- tenure & clock ----------------------------------------------- */
console.log('\ntenure & clock  (career anchored to Sep 2009)');
test('Aug 2026 → 16y 11m', () => eq(csh.tenure(new Date(2026, 7, 16)), { y: 16, m: 11 }));
test('Sep 2026 rolls over → 17y 0m', () => eq(csh.tenure(new Date(2026, 8, 1)), { y: 17, m: 0 }));
test('Aug 2027 → 17y 11m', () => eq(csh.tenure(new Date(2027, 7, 31)), { y: 17, m: 11 }));
test('clock zero-pads', () => eq(csh.clock(new Date(2026, 0, 1, 9, 5)), '09:05'));

/* ---------- history ------------------------------------------------------- */
console.log('\nhistory  (the readline contract)');
test('walks back through entries, newest first', () => {
  const h = new csh.Hist();
  h.push('help');
  h.push('about');
  eq(h.prev(''), 'about');
  eq(h.prev('about'), 'help');
});
test('oldest entry repeats at the top of the walk', () => {
  const h = new csh.Hist();
  h.push('help');
  eq(h.prev(''), 'help');
  eq(h.prev('help'), 'help');
});
test('stashes the live line and restores it walking forward', () => {
  const h = new csh.Hist();
  h.push('help');
  eq(h.prev('half-typed'), 'help');
  eq(h.next(), 'half-typed');
});
test('next() past the live line is a no-op (null)', () => {
  const h = new csh.Hist();
  h.push('help');
  eq(h.next(), null);
});
test('consecutive duplicates collapse', () => {
  const h = new csh.Hist();
  h.push('help');
  h.push('help');
  h.push('help');
  eq(h.items, ['help']);
});
test('capacity is bounded', () => {
  const h = new csh.Hist(50);
  for (let i = 0; i < 60; i++) h.push('cmd' + i);
  eq(h.items.length, 50);
  eq(h.items[0], 'cmd10');
});
test('empty push records nothing but resets the walk', () => {
  const h = new csh.Hist();
  h.push('help');
  h.prev('');
  h.push('   ');
  eq(h.items, ['help']);
  eq(h.idx, 1);
});

/* ---------- completion ---------------------------------------------------- */
console.log('\ncompletion');
const NAMES = Object.keys(csh.COMMANDS);
test('unique prefix completes with a trailing space', () => eq(csh.complete('neo'), { set: 'neofetch ' }));
test('ambiguous prefix lists the candidates', () => {
  const r = csh.complete('c');
  ok(r && r.list && r.list.includes('cv') && r.list.includes('contacts') && r.list.includes('clear'));
});
test('no match, no action', () => eq(csh.complete('zz'), null));
test('empty line, no action', () => eq(csh.complete(''), null));
test('theme arguments complete too', () => eq(csh.complete('theme a'), { set: 'theme amber ' }));
test('arguments of other commands do not', () => eq(csh.complete('cv x'), null));

/* ---------- the cursor cell ------------------------------------------------ */
console.log('\nthe cursor cell  (one whole character, however many code units)');
test('plain text: the next character; end of line: nothing', () => {
  eq(csh.glyphAt('help', 1), 'e');
  eq(csh.glyphAt('help', 4), '');
});
const CLUSTERS = {
  rocket: '\u{1F680}',
  family: '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}',
  flag: '\u{1F1F3}\u{1F1FF}',
  'skin tone': '\u{1F44B}\u{1F3FD}',
  accent: 'e\u0301',
};
test('an emoji, a family, a flag, a skin tone, an accent: each is one cell', () => {
  for (const [what, g] of Object.entries(CLUSTERS)) eq(csh.glyphAt('x' + g + 'y', 1), g, what);
});
test('without Intl.Segmenter (older browsers) an emoji is still never split', () => {
  const old = vm.runInNewContext('delete Intl.Segmenter;' + core + '\n;glyphAt', {});
  eq(old(CLUSTERS.rocket + 'y', 0), CLUSTERS.rocket);
  eq(old('help', 4), '');
});

/* ---------- commands ------------------------------------------------------- */
console.log('\ncommands  (pure: Blocks in, no DOM anywhere)');
test('help covers every registered command, each clickable', () => {
  const blocks = csh.dispatch('help', CTX());
  eq(blocks.length, NAMES.length);
  blocks.forEach((bl, i) => {
    eq(bl.ln[0].cmd, NAMES[i], 'row ' + i + ' not clickable or misordered');
  });
});
test("about keeps the owner's line intact", () => {
  ok(allText(csh.dispatch('about', CTX())).includes('building teams, fintech, and great coffee'));
});
test('contacts carries all four channels as links', () => {
  const parts = csh.dispatch('contacts', CTX())[0].ln.filter((p) => p.a);
  eq(
    parts.map((p) => p.a),
    [csh.LINKS.email, csh.LINKS.linkedin, csh.LINKS.telegram, csh.LINKS.github],
  );
});
test('cv links both PDFs', () => {
  const hrefs = csh
    .dispatch('cv', CTX())[0]
    .ln.filter((p) => p.a)
    .map((p) => p.a);
  eq(hrefs, [csh.LINKS.cvEn, csh.LINKS.cvRu]);
});
test('social is the one-liner with @mureev', () => {
  ok(csh.dispatch('social', CTX())[0].ln.some((p) => p.a === csh.LINKS.github));
  ok(allText(csh.dispatch('social', CTX())).includes('Telegram: @mureev'));
});
test('whoami answers in id(1) format', () => {
  const t = allText(csh.dispatch('whoami', CTX()));
  ok(t.startsWith('constantine'));
  ok(t.includes('uid=2009(constantine) gid=42(engineering)'));
});
test('uptime uses the injected clock, not its own', () => {
  const t = allText(csh.dispatch('uptime', CTX('2026-08-16T14:32:00')));
  ok(t.includes('14:32'), 'clock not injected');
  ok(t.includes('up 16 years 11 months'), 'tenure wrong: ' + t);
});
test('uptime credits the fuel', () => {
  ok(allText(csh.dispatch('uptime', CTX())).includes('powered by good people & coffee'));
});
test('neofetch emits a data-only spec sheet', () => {
  const [blk] = csh.dispatch('neofetch', CTX('2026-08-16T14:32:00'));
  ok(blk.neo, 'no neo block');
  eq(blk.neo.fields.length, 9);
  eq(blk.neo.fields[4], ['Uptime', '16y 11m in software']);
});
test('theme with no argument lists all five and the current one', () => {
  const t = allText(csh.dispatch('theme', CTX('2026-08-16', 'amber')));
  csh.THEMES.forEach((th) => ok(t.includes(th), th + ' missing'));
  ok(t.includes('(current: amber)'));
});
test('theme <name> confirms and emits the switch effect', () => {
  const blocks = csh.dispatch('theme amber', CTX());
  ok(allText(blocks).includes('theme set to amber'));
  eq(blocks[blocks.length - 1], { theme: 'amber' });
});
test('unknown theme is an error, not an effect', () => {
  const blocks = csh.dispatch('theme neon', CTX());
  ok(allText(blocks).includes('unknown theme: neon'));
  ok(!blocks.some((b) => b.theme));
});
test('clear is a single effect block', () => eq(csh.dispatch('clear', CTX()), [{ clear: true }]));
test('thisistheway ships the gif with a spoken fallback', () => {
  const [blk] = csh.dispatch('thisistheway', CTX());
  eq(blk.gif.alt, 'This is the way.');
  eq(blk.gif.w, 200);
});
test('unknown commands fail politely, help one click away', () => {
  const blocks = csh.dispatch('rm -rf /', CTX());
  ok(allText(blocks).includes('csh: command not found: rm'));
  ok(blocks[0].ln.some((p) => p.cmd === 'help'));
});
test('sudo answers like sudo, and is not a command', () => {
  const blocks = csh.dispatch('sudo make me a sandwich', CTX());
  eq(blocks, [{ ln: [{ t: 'constantine is not in the sudoers file.  This incident will be reported.', c: 'err' }] }]);
  ok(!('sudo' in csh.COMMANDS));
});
test('the motd is one line a day, each from the pool, the pool walked day by day', () => {
  const day = (n) => new Date(Date.UTC(2026, 9, 3 + n, 12));
  eq(csh.motd(day(0)), csh.motd(new Date(Date.UTC(2026, 9, 3, 23, 59))), 'changed within the day');
  const seen = new Set();
  for (let n = 0; n < csh.MOTD.length; n++) seen.add(csh.motd(day(n)));
  eq([...seen].sort(), csh.MOTD.map((l) => 'motd: ' + l).sort(), 'the pool is not walked in full');
  for (const l of csh.MOTD)
    ok(l.length > 0 && l.length <= 72 && l === l.trim(), 'a motd line is empty, padded, or too long for a phone: ' + l);
});
test('prototype names are not commands (constructor, __proto__)', () => {
  for (const n of ['constructor', '__proto__', 'CONSTRUCTOR'])
    ok(allText(csh.dispatch(n, CTX())).includes('command not found'), n);
});
test('empty line dispatches to nothing', () => eq(csh.dispatch('   ', CTX()), []));
test('dispatch is case-insensitive', () => {
  ok(allText(csh.dispatch('HELP', CTX())).includes('thisistheway'));
});

/* ---------- the output vocabulary, checked ----------------------------------- */
/* The core documents the only shapes a command may produce ("Output
   vocabulary" in index.html) and the renderer trusts that list blindly.
   Here the list stops being a comment and becomes a contract.             */
console.log('\nvocabulary  (every Block is one the renderer knows)');
const PART_KEYS = ['c', 'a', 'cmd'];
const isPart = (p) =>
  typeof p === 'string' ||
  (p !== null &&
    typeof p === 'object' &&
    typeof p.t === 'string' &&
    Object.keys(p).every((k) => k === 't' || PART_KEYS.includes(k)) &&
    PART_KEYS.filter((k) => k in p).length <= 1);
function vocabularyError(b) {
  if (b === null || typeof b !== 'object') return 'not an object';
  const keys = Object.keys(b);
  const only = (...allowed) => keys.every((k) => allowed.includes(k));
  if ('ln' in b) return only('ln') && Array.isArray(b.ln) && b.ln.every(isPart) ? null : 'malformed ln';
  if ('neo' in b) return only('neo') && Array.isArray(b.neo?.fields) ? null : 'malformed neo';
  if ('gif' in b)
    return only('gif') && typeof b.gif?.src === 'string' && typeof b.gif?.alt === 'string' ? null : 'malformed gif';
  if ('clear' in b) return only('clear') && b.clear === true ? null : 'malformed clear';
  if ('theme' in b) return only('theme') && csh.THEMES.includes(b.theme) ? null : 'malformed theme';
  return 'unknown Block shape {' + keys.join(', ') + '}';
}
test('every command, with or without an argument, speaks only the vocabulary', () => {
  for (const name of NAMES) {
    for (const arg of ['', ' amber', ' nope', ' constructor']) {
      for (const blk of csh.dispatch(name + arg, CTX())) {
        const err = vocabularyError(blk);
        ok(!err, `${name}${arg}: ${err}`);
      }
    }
  }
});

/* ---------- hostile input: the core never throws ------------------------------ */
/* What a visitor types is input from strangers. Every hostile atom is tried
   against every command name, in both orders, in both cases — a fixed table,
   so a red build names its input. Then a seeded generator (same lines every
   run) strings atoms together, because bugs like company. The 2026
   'constructor' crash — a prototype name typed into a terminal — is why
   this section exists. Invisible characters are written as escapes on
   purpose: this file must stay readable, and free of bidi surprises.       */
console.log('\nhostile input  (a fixed table, then seeded combinations)');
const ATOMS = [
  'constructor',
  '__proto__',
  'prototype',
  'toString',
  'hasOwnProperty',
  'valueOf',
  '__defineGetter__',
  'isPrototypeOf',
  'Object',
  'null',
  'undefined',
  'NaN',
  '-1',
  '1e309',
  '',
  ' ',
  '\t',
  '\n',
  '\r\n',
  '\u00a0',
  '\u2028',
  '\u3000',
  '\u0000',
  '\u202e',
  '\ufeff',
  '\u200d',
  '\ud83d\ude80',
  '\ud83d\udc69\u200d\ud83d\udcbb',
  '\u00e9',
  '\u0130',
  '\u00df',
  '\ufb03',
  '\u041a\u043e\u043d\u0441\u0442\u0430\u043d\u0442\u0438\u043d',
  '"',
  "'",
  '\\',
  '`',
  '$(rm -rf /)',
  '<script>alert(1)</script>',
  '&amp;',
  '%00',
  '../..',
  'javascript:',
  'x'.repeat(4096),
];
const WORDS = [...NAMES, ...csh.THEMES];
const show = (s) => JSON.stringify(s).slice(0, 80);
function survives(raw) {
  let blocks;
  try {
    blocks = csh.dispatch(raw, CTX());
  } catch (e) {
    throw new Error(`dispatch threw on ${show(raw)}: ${e.message}`, { cause: e });
  }
  ok(Array.isArray(blocks), 'not a Block[] for ' + show(raw));
  for (const blk of blocks) {
    const err = vocabularyError(blk);
    ok(!err, `${err} for ${show(raw)}`);
  }
  ok(
    csh.parse(raw).every((w) => w && !/\s/.test(w)),
    'parse leaked whitespace for ' + show(raw),
  );
  const fx = blocks.filter((blk) => blk.theme);
  if (fx.length) {
    const argv = csh.parse(raw);
    ok(
      argv[0].toLowerCase() === 'theme' && csh.THEMES.includes(argv[1].toLowerCase()),
      'a theme switch from ' + show(raw),
    );
  }
  let r;
  try {
    r = csh.complete(raw);
  } catch (e) {
    throw new Error(`complete threw on ${show(raw)}: ${e.message}`, { cause: e });
  }
  ok(
    r === null ||
      (typeof r.set === 'string' ? r.set.endsWith(' ') && !('list' in r) : Array.isArray(r.list) && r.list.length > 1),
    'malformed completion for ' + show(raw),
  );
}
const TABLE = [];
for (const atom of ATOMS) {
  TABLE.push(atom);
  for (const w of [...WORDS, 'theme']) {
    TABLE.push(w + ' ' + atom, atom + ' ' + w, w.toUpperCase() + '\t' + atom, ' ' + w + atom + ' ');
  }
}
test(`the table: ${TABLE.length} lines — every hostile atom against every command and theme`, () =>
  TABLE.forEach(survives));
test('the cursor walks any pair of hostile atoms glyph by glyph and rebuilds it exactly', () => {
  const short = ATOMS.filter((s) => s.length < 64);
  for (const x of short)
    for (const y of short) {
      const line = x + y;
      let rebuilt = '';
      for (let i = 0; i < line.length;) {
        const g = csh.glyphAt(line, i);
        ok(g.length > 0, 'an empty cell inside ' + show(line));
        rebuilt += g;
        i += g.length;
      }
      ok(rebuilt === line, 'rebuilt ' + show(rebuilt) + ' from ' + show(line));
    }
});

function mulberry32(seed) {
  // tiny, deterministic, good enough for this job
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20090901); // the career's first day, as a seed
const pick = (xs) => xs[Math.floor(rand() * xs.length)];
const SEPS = [' ', '  ', '\t', '', '\u3000'];
const fuzzLine = () =>
  Array.from({ length: 1 + Math.floor(rand() * 4) }, () => pick(rand() < 0.5 ? ATOMS : WORDS)).join(pick(SEPS));
const N = 5000;
test(`seeded combinations: ${N} lines of up to four atoms`, () => {
  for (let i = 0; i < N; i++) survives(fuzzLine());
});
test('history: 10,000 seeded operations on a 5-slot history, invariants after each', () => {
  const h = new csh.Hist(5); // small, so the walk keeps hitting both ends
  for (let i = 0; i < 10000; i++) {
    const op = rand();
    if (op < 0.35) h.push(fuzzLine());
    else if (op < 0.7) h.prev(fuzzLine());
    else if (op < 0.95) h.next();
    else h.reset();
    ok(h.items.length <= 5, 'over capacity');
    ok(h.idx >= 0 && h.idx <= h.items.length, 'walk out of bounds: ' + h.idx);
    ok(
      h.items.every((v, j) => v && v === v.trim() && v !== h.items[j - 1]),
      'stored an empty, untrimmed or repeated entry',
    );
  }
});

/* ---------- content guards -------------------------------------------------- */
console.log('\ncontent guards');
test('the greeting typo stays fixed ("hard work." — no stray ?)', () => {
  const flat = csh.GREETING.map(textOf).join('\n');
  ok(flat.includes('I believe in good people, curiosity & hard work.'));
  ok(!flat.includes('hard work.?'));
});
test('the greeting links Renmoney', () => {
  ok(csh.GREETING.some((l) => l.some?.((p) => p.a === csh.LINKS.renmoney)));
});
test('the command set is the approved eleven (AGENTS.md, Before editing — change only with sign-off)', () =>
  eq(NAMES, [
    'help',
    'about',
    'contacts',
    'cv',
    'social',
    'whoami',
    'uptime',
    'neofetch',
    'theme',
    'clear',
    'thisistheway',
  ]));
test('the themes are the approved five', () => eq(csh.THEMES, ['green', 'amber', 'mono', 'crt', 'dracula']));
test("security.txt: the site's email, and an Expires date at most a year out (RFC 9116)", () => {
  const txt = fs.readFileSync(path.join(CONTENT, '.well-known', 'security.txt'), 'utf8');
  const field = (name) => (new RegExp('^' + name + ': *(.+)$', 'm').exec(txt) || [])[1];
  eq(field('Contact'), csh.LINKS.email);
  /* Only an upper bound here: time can't break it, so it never blocks a
       deploy. The month's warning before Expires comes from the daily check
       of the live site (production.yml). */
  const days = (Date.parse(field('Expires')) - Date.now()) / 864e5;
  ok(days <= 365, `Expires is ${Math.round(days)} days away: RFC 9116 wants under a year`);
});
test('JSON-LD parses and says what the terminal says', () => {
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  ok(m, 'no JSON-LD block');
  const ld = JSON.parse(m[1]);
  const role = csh.specsheet(CTX()).fields.find(([k]) => k === 'Role')[1];
  eq(ld.name, 'Constantine Mureev');
  eq(ld.email, csh.LINKS.email);
  eq(ld.jobTitle, role, 'jobTitle ≠ the spec sheet Role');
  eq(ld.worksFor.url, csh.LINKS.renmoney);
  for (const k of ['linkedin', 'telegram', 'github']) ok(ld.sameAs.includes(csh.LINKS[k]), k + ' missing from sameAs');
});

test('the share card matches the published Open Graph metadata', () => {
  const { document } = new (require('jsdom').JSDOM)(html).window;
  const meta = (name) => document.querySelector(`meta[property="og:image${name}"]`).content;
  const image = new URL(meta(''));
  eq(image.origin, 'https://mureev.com');
  eq(image.pathname, '/assets/og.png');
  const png = fs.readFileSync(path.join(CONTENT, image.pathname));
  eq(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const dimensions = [png.readUInt32BE(16), png.readUInt32BE(20)];
  eq(dimensions, [1200, 630]);
  eq(dimensions, [Number(meta(':width')), Number(meta(':height'))]);
  ok(meta(':alt').includes('Constantine Mureev'));
});

/* ---------- legibility ---------------------------------------------------------
   WCAG 2 AA: text this size needs 4.5:1 against its background, in every
   theme — read from the CSS tokens themselves, so a palette tweak can't
   quietly undo it. Dim text is translucent phosphor: composite it over the
   background first, rounding down to 8 bits (dimmer: the worst case). The
   CRT glass above — scanlines, vignette — dims text and background alike;
   it is decoration, and `prefers-contrast: more` takes it away. */
console.log('\nlegibility  (WCAG 2 AA, measured from the CSS tokens)');
const { JSDOM } = require('jsdom');
const themePage = new JSDOM(html).window;
function palette(theme) {
  const root = themePage.document.documentElement;
  root.dataset.theme = theme;
  const style = themePage.getComputedStyle(root);
  return Object.fromEntries(
    ['--bg', '--fg', '--fg-dim', '--fg-hi'].map((name) => [name, style.getPropertyValue(name).trim()]),
  );
}
test('every theme resolves to a distinct palette', () => {
  const values = csh.THEMES.map((theme) => JSON.stringify(palette(theme)));
  eq(new Set(values).size, csh.THEMES.length);
});
const rgbOf = (value, under) => {
  const h = /^#([0-9a-f]{6})$/i.exec(value);
  if (h) return [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16));
  const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value);
  return m && under ? under.map((u, i) => Math.floor(m[i + 1] * m[4] + u * (1 - m[4]))) : null;
};
const luminance = (rgb) =>
  rgb
    .map((c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (x, y) => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};
for (const theme of csh.THEMES) {
  const t = palette(theme);
  const bg = rgbOf(t['--bg']);
  const ratios = ['--fg', '--fg-dim', '--fg-hi'].map((k) => {
    const fg = bg && rgbOf(t[k], bg);
    return [k, fg ? contrast(fg, bg) : NaN];
  });
  test(`${theme}: ` + ratios.map(([k, r]) => `${k.slice(2)} ${r.toFixed(2)}`).join(', ') + ' — each ≥ 4.5:1', () => {
    for (const [k, r] of ratios) ok(r >= 4.5, `${k} = ${t[k]} on ${t['--bg']} is ${r.toFixed(2)}:1`);
  });
}

/* ---------- the CSP keeps up with the code -------------------------------------
   Every page carries its own Content-Security-Policy in a <meta>, ahead of
   anything it governs. Each inline <script> and <style> is allowed by its
   sha256 and nothing else is, so an edit to one changes its hash and this
   section goes red, printing the policy to paste. The e2e suite is the
   second opinion: a stale hash there is a blocked script and a console
   error. A <script> typed as data (the JSON-LD) never runs, so needs none. */
console.log("\nCSP  (each page's <meta> policy vs. its own inline blocks)");
const BLOCKS = /<!--[\s\S]*?-->|<(script|style)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi;
const JS_TYPE = /^(module|(text|application)\/(x-)?(java|ecma)script)$/i;
const sha256 = (s) => `'sha256-${createHash('sha256').update(s.replace(/\r\n?/g, '\n')).digest('base64')}'`;
const policies = (page) => {
  const dom = new JSDOM(page, { includeNodeLocations: true });
  const tags = dom.window.document.querySelectorAll('meta[http-equiv="Content-Security-Policy" i]');
  return [...tags].map((tag) => ({ content: tag.content, index: dom.nodeLocation(tag).startOffset }));
};
const policyOf = (content) =>
  new Map(
    content
      .split(';')
      .map((d) => d.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...sources]) => [name, sources]),
  );
/* Everything but the hashes, pinned per page: loosening a policy is a
   decision, so it has to be made here too. */
const GIF_ORIGIN = new URL(csh.LINKS.gif).origin;
const DENIED = "base-uri 'none'; form-action 'none'";
const REST = {
  'index.html': `img-src 'self' ${GIF_ORIGIN}; ${DENIED}; require-trusted-types-for 'script'; trusted-types 'none'`,
  '404.html': `img-src 'self'; ${DENIED}`,
  '50x.html': `img-src 'self'; ${DENIED}`,
};
for (const f of fs
  .readdirSync(CONTENT)
  .filter((n) => n.endsWith('.html'))
  .sort()) {
  const page = fs.readFileSync(path.join(CONTENT, f), 'utf8');
  const metas = policies(page);
  const want = { 'script-src': [], 'style-src': [] };
  let firstBlock = page.length;
  for (const m of page.matchAll(BLOCKS)) {
    const [, tag, attrs, body] = m;
    if (!tag) continue; // a comment
    firstBlock = Math.min(firstBlock, m.index);
    const type = (/\btype\s*=\s*["']?([^"'\s>]*)/i.exec(attrs) || [])[1];
    if (tag.toLowerCase() === 'script' && type && !JS_TYPE.test(type)) continue; // data, not code
    want[tag.toLowerCase() === 'script' ? 'script-src' : 'style-src'].push(sha256(body));
  }
  test(`${f}: exactly one CSP <meta>, ahead of every <script> and <style>`, () =>
    ok(
      metas.length === 1 && metas[0].index < firstBlock,
      metas.length === 1
        ? 'the CSP <meta> must come before the first <script> or <style>'
        : `${metas.length} CSP <meta> tags`,
    ));
  if (metas.length !== 1) continue;
  test(`${f}: the policy is its inline code, by hash, and nothing else — every other door shut`, () => {
    ok(REST[f], `a new page: give it a policy in REST, in this file`);
    const line = [
      "default-src 'none'",
      ...Object.entries(want)
        .filter(([, hashes]) => hashes.length)
        .map(([dir, hashes]) => [dir, ...hashes].join(' ')),
      REST[f],
    ].join('; ');
    ok(metas[0].content === line, `paste this as the CSP <meta> content in ${f}:\n      ${line}`);
  });
}
const INDEX_POLICY = policyOf(policies(html)[0]?.content || '');
test('index.html: Trusted Types on, no policies — no string can become markup', () => {
  eq(INDEX_POLICY.get('require-trusted-types-for'), ["'script'"]);
  eq(INDEX_POLICY.get('trusted-types'), ["'none'"]);
});
test('index.html: img-src admits the gif, and nothing else from elsewhere', () =>
  eq(INDEX_POLICY.get('img-src'), ["'self'", new URL(csh.LINKS.gif).origin]));
test('the gif link carries no tracking parameters', () => ok(!new URL(csh.LINKS.gif).search, csh.LINKS.gif));

/* ---------- whole-file invariants: the soul of the project ------------------ */
console.log('\ninvariants  (regression tests for the soul of the project)');
test('zero external scripts — the whole point', () =>
  ok(!/<script[^>]*\ssrc=/i.test(html), 'found a <script src=...>'));
test('jQuery survives only in the eulogy (comments), never in code', () =>
  ok(!/jquery/i.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'jquery referenced outside an HTML comment'));
test('no page loads anything from elsewhere (every content/*.html)', () => {
  for (const f of fs.readdirSync(CONTENT).filter((f) => f.endsWith('.html'))) {
    const page = fs.readFileSync(path.join(CONTENT, f), 'utf8');
    ok(!/<script[^>]*\ssrc=|<link[^>]*rel=["']?stylesheet/i.test(page), f + ' loads an external script or stylesheet');
  }
});
test('contact facts agree: LINKS = no-JS fallback = llms.txt = index.txt (what curl gets)', () => {
  const llms = fs.readFileSync(path.join(CONTENT, 'llms.txt'), 'utf8');
  const text = fs.readFileSync(path.join(CONTENT, 'index.txt'), 'utf8');
  const fallback = html.slice(html.indexOf('<main id="fallback">'), html.indexOf('</main>'));
  for (const k of ['email', 'linkedin', 'telegram', 'github', 'cvEn', 'cvRu']) {
    ok(fallback.includes(csh.LINKS[k]), k + ' missing from #fallback');
    ok(llms.includes(csh.LINKS[k].replace(/^mailto:/, '')), k + ' missing from llms.txt');
    ok(text.includes(csh.LINKS[k].replace(/^mailto:/, '')), k + ' missing from index.txt');
  }
  const prose = text.replace(/ <https?:[^>]+>/g, ''); // links are written as `name <url>`
  for (const l of csh.GREETING.map(textOf).filter((l) => l && !l.startsWith('Type ')))
    ok(prose.includes(l), 'index.txt lacks the greeting line: ' + l);
  ok(text.includes(csh.LOGO) && text.includes(csh.PS1), 'index.txt is not the session: logo and prompt');
});
const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
function currentReview(source, now) {
  source = source.replaceAll('\r\n', '\n');
  const match = /^\x3c!-- last_reviewed: (\d{4}-\d{2}-\d{2}) -->\n\n/.exec(source);
  if (!match || source.split('last_reviewed').length !== 2) return false;
  const reviewed = Date.parse(match[1]);
  if (!Number.isFinite(reviewed) || new Date(reviewed).toISOString().slice(0, 10) !== match[1]) return false;
  const ageDays = Math.floor((now - reviewed) / 86400000);
  return ageDays >= 0 && ageDays <= 180;
}
test('profile review date is unique, valid and no older than 180 days', () => {
  ok(currentReview(readme, Date.now()));
  const marker = '<!-- last_reviewed: 2026-01-01 -->\n\n';
  const day = Date.parse('2026-01-01');
  ok(currentReview(marker.replaceAll('\n', '\r\n'), day));
  ok(currentReview(marker, day + 180 * 86400000));
  ok(!currentReview(marker, day + 181 * 86400000));
  ok(!currentReview(marker, day - 1));
  ok(!currentReview(marker.replace('01-01', '02-30'), Date.parse('2026-03-04')));
  ok(!currentReview(marker + marker, day));
  ok(!currentReview('', day));
});
function profileIntro(source) {
  source = source.replaceAll('\r\n', '\n');
  const divider = source.indexOf('\n---\n');
  return divider < 0 ? '' : source.slice(source.indexOf('\n\n') + 2, divider);
}
test('the GitHub profile starts with the greeting and names its links', () => {
  const intro = profileIntro(readme);
  eq(profileIntro(readme.replaceAll(/\r?\n/g, '\r\n')), intro);
  ok(intro.startsWith("### Hey, I'm Constantine.\n"));
  ok(intro.includes('[mureev.com](https://mureev.com/)'));
  const linked = csh.GREETING.flat()
    .filter((p) => p && p.a)
    .map((p) => p.t);
  ok(linked.length > 0);
  for (const name of linked) ok(intro.includes(name), name + ' missing from the README profile intro');
  ok(!profileIntro('metadata\n\nIntro\n---\nRenmoney').includes('Renmoney'));
});
test('local documentation links and section anchors resolve in a checkout', () => {
  for (const file of ['README.md', 'AGENTS.md', 'GUIDE.md', 'docs/architecture.md', 'docs/user-guide.md']) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const [, url] of source.matchAll(/\]\(([^)]+)\)/g)) {
      if (url.startsWith('https://')) continue;
      const [name, anchor] = url.split('#');
      const target = path.resolve(ROOT, path.dirname(file), name);
      ok(target.startsWith(ROOT + path.sep) && fs.existsSync(target), file + ': ' + url);
      if (!anchor) continue;
      const headings = [...fs.readFileSync(target, 'utf8').matchAll(/^#+ (.+)$/gm)];
      ok(
        headings.some(([, title]) => title.toLowerCase().replaceAll(' ', '-') === anchor),
        file + ': ' + url,
      );
    }
  }
});
test('no Trojan Source: no bidi controls or invisible characters in any text file', () => {
  // every format character (bidi controls, zero-widths, the BOM, soft hyphens…) and everything
  // Unicode says renders as nothing (variation selectors, Hangul fillers, the grapheme joiner…)
  const hidden = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/u;
  const TEXT = /\.(html|txt|md|m?js|py|ya?ml|conf|inc|json|svg)$|^(Dockerfile|LICENSE|\.[a-z]+ignore)$/;
  const walk = (dir) =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((e) =>
        e.name === '.git' || e.name === 'node_modules'
          ? []
          : e.isDirectory()
            ? walk(path.join(dir, e.name))
            : TEXT.test(e.name)
              ? [path.join(dir, e.name)]
              : [],
      );
  for (const f of walk(ROOT)) {
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    const i = lines.findIndex((l) => hidden.test(l));
    ok(i === -1, path.relative(ROOT, f) + ':' + (i + 1) + ' hides a character (write it as an escape)');
  }
});
test('the dead analytics snippet stays dead', () => ok(!html.includes('UA-111817231')));
test(`size budget: raw ≤ 48 KB (now ${(BYTES / 1024).toFixed(1)} KB)`, () =>
  ok(BYTES <= 48 * 1024, 'index.html got fat — features pay rent in bytes'));
test(`size budget: gzipped ≤ 16 KB (now ${(GZ / 1024).toFixed(1)} KB, ${16 * 1024 - GZ} bytes to spare)`, () =>
  ok(GZ <= 16 * 1024, 'gzipped budget blown'));

/* ---------- summary ---------------------------------------------------------- */
console.log(
  '\n' +
    passed +
    '/' +
    (passed + failures.length) +
    ' unit tests passed' +
    (failures.length ? '  \x1b[31m(' + failures.length + ' failed)\x1b[0m' : ''),
);
process.exit(failures.length ? 1 : 0);
