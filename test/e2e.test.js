#!/usr/bin/env node
/* =========================================================================
   End-to-end suite for mureev.com — the terminal in a real browser.

   The unit suite (unit.test.js) proves the core logic; this file proves
   the *experience*: boot, typing, history, completion, themes, keyboard
   and screen-reader access, mobile, and the no-JS fallback — in actual
   Chromium via Playwright — and, pointed at a server, what the server sends.

   We do not mock the DOM. The DOM is the product.
   ========================================================================= */
'use strict';

const { chromium, request } = require('playwright');
const path = require('path');
const tls = require('tls');

/* The page under test: the file itself, or — with E2E_URL — a served copy
   (CI aims it at the built image: same suite, plus what only a server can
   get wrong — headers, types, caching, errors). Over https it is
   production, with the TLS proxy in front. */
const SITE = process.env.E2E_URL || 'file://' + path.resolve(__dirname, '..', 'content', 'index.html');
const SERVED = /^https?:/.test(SITE),
  LIVE = SITE.startsWith('https:');

const DESKTOP = { viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] };
const PHONE = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15',
};

/* ---------- the runner (hand-rolled, like the unit suite's) ---------- */
let passed = 0;
const failures = [];
const check = (name, cond, extra = '') => {
  if (cond) {
    passed++;
    console.log('  \x1b[32m✓\x1b[0m ' + name);
  } else {
    failures.push(name);
    console.log('  \x1b[31m✗ ' + name + '\x1b[0m' + (extra ? '\n      ' + extra : ''));
  }
};

/* Each section runs in a browser context of its own — storage, permissions,
   pages — opened with its options and closed after it, in the order below.
   A section with no options needs no browser. */
const sections = [];
const section = (title, options, body) => sections.push({ title, options, body });

/* Every page of the session reports here. CSP and Trusted Types violations
   are console errors, so a stale hash in a page's policy surfaces as one —
   and so does anything a page tries to fetch from a host it shouldn't. */
const errors = [],
  fetched = [];
const watch = (page) => {
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => {
    if (!r.isNavigationRequest()) fetched.push(r.url());
  });
  return page;
};

/* What the sections keep asking a page: what the prompt holds, what has
   focus, how often the output has said something — and a key, pressed and
   given a moment to land. */
const probes = (page) => ({
  prompt: () => page.locator('#kbd').inputValue(),
  focused: () =>
    page.evaluate(() => {
      const a = document.activeElement;
      return a.id || (a.matches('a') ? 'link:' : a.matches('.cmd') ? 'cmd:' : a.tagName + ':') + a.textContent.trim();
    }),
  tally: (s) => page.evaluate((s) => document.querySelector('#out').innerText.split(s).length - 1, s),
  press: async (k) => {
    await page.keyboard.press(k);
    await page.waitForTimeout(60);
  },
});

/* Links get followed; nothing leaves the machine. */
const offline = (context) =>
  context.route(
    (u) => /^https?:$/.test(u.protocol) && u.origin !== new URL(SITE).origin,
    (r) => r.fulfill({ body: '' }),
  );

/* ---------- desktop ---------- */
section('desktop (1440×900)', DESKTOP, async (context) => {
  const page = watch(await context.newPage());
  await page.goto(SITE);

  const term = () => page.locator('#term').innerText();
  const theme = () => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  const run = async (cmd) => {
    await page.keyboard.type(cmd, { delay: 5 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(120);
    return term();
  };

  check('boot greeting rendered', (await term()).includes("G'day, I'm Constantine Mureev."));
  check("the motd is today's, from the pool", (await term()).includes(await page.evaluate(() => csh.motd(new Date()))));

  let t = await run('help');
  check('help lists the full registry', t.includes('thisistheway') && t.includes('neofetch') && t.includes('theme'));
  t = await run('about');
  check('about', t.includes('building teams, fintech, and great coffee'));
  t = await run('whoami');
  check('whoami', t.includes('uid=2009(constantine)'));
  t = await run('uptime');
  check('uptime computes live', /up \d+ years \d+ months/.test(t));
  await run('contacts');
  check(
    'contacts renders real links',
    (await page.locator('#out a[href="https://www.linkedin.com/in/mureev/"]').count()) >= 1,
  );
  await run('cv');
  check('cv links the PDFs', (await page.locator('#out a[href*="Constantine%20Mureev.pdf"]').count()) >= 1);
  t = await run('social');
  check('social one-liner', t.includes('Telegram: @mureev'));
  t = await run('neofetch');
  check(
    'neofetch spec sheet',
    t.includes('Renmoney') &&
      t.includes('csh — the Constantine shell') &&
      (await page.locator('#out .neo .sw').count()) === 6,
  );

  /* themes */
  const warnings = [];
  const recordWarning = (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
  };
  const snapshot = (tab) =>
    tab.evaluate(() => {
      const applied = document.documentElement.getAttribute('data-theme');
      try {
        return { applied, stored: localStorage.getItem('mureev:theme') };
      } catch (error) {
        return { applied, storageError: error.name };
      }
    });
  const amber = ({ applied, stored }) => applied === 'amber' && stored === 'amber';

  page.on('console', recordWarning);
  await run('theme amber');
  const saved = await snapshot(page);
  check('theme amber applies and is stored', amber(saved), JSON.stringify({ saved, warnings }));
  await page.reload();
  const restored = await snapshot(page);
  check('theme survives a reload (localStorage)', amber(restored), JSON.stringify({ saved, restored, warnings }));
  page.off('console', recordWarning);

  // Keep the first reload isolated. A second page can keep the storage area alive.
  const second = watch(await context.newPage());
  second.on('console', recordWarning);
  await second.goto(SITE);
  const reopened = await snapshot(second);
  check('a new tab restores the saved theme', amber(reopened), JSON.stringify({ restored, reopened, warnings }));
  await second.close();
  await page.bringToFront();
  await run('theme crt');
  check('theme crt applies', (await theme()) === 'crt');
  await page.evaluate(() => localStorage.setItem('mureev:theme', 'flat'));
  await page.reload();
  check('a theme that no longer exists reads as green', (await run('theme')).includes('(current: green)'));
  await run('theme green');

  /* the shell around the commands */
  t = await run('sudo');
  check(
    'sudo answers like sudo',
    t.includes('constantine is not in the sudoers file.  This incident will be reported.'),
  );
  t = await run('rm -rf /');
  check('unknown command → csh error', t.includes('csh: command not found: rm'));
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(60);
  check('history ↑ recalls', (await page.locator('#row').innerText()).includes('rm -rf /'));
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(60);
  check('history ↑↑ walks back', (await page.locator('#row').innerText()).includes('sudo'));
  await page.keyboard.press('Control+c');
  await page.keyboard.type('neo', { delay: 5 });
  await page.keyboard.press('Tab');
  await page.waitForTimeout(60);
  check('tab completion', (await page.locator('#row').innerText()).includes('neofetch'));
  await page.keyboard.press('Control+c');

  const before = (await term()).split('this list').length;
  await page.locator('#out .cmd', { hasText: 'help' }).first().click();
  await page.waitForTimeout(120);
  check('clickable commands execute', (await term()).split('this list').length > before);

  /* the one thing loaded from elsewhere: the CSP must let the gif in. giphy
       itself is stubbed — this tests our policy, not their CDN */
  const giphy = (body) =>
    page.route('https://media1.giphy.com/**', (r) => r.fulfill({ contentType: 'image/gif', body }));
  await giphy(''); // the gif that never comes
  await run('thisistheway');
  check(
    "a gif that can't load leaves its words in its place",
    await page
      .waitForFunction(
        () => {
          const last = document.querySelector('#out').lastElementChild;
          return (
            !last.querySelector('img') &&
            last.textContent === 'This is the way.' &&
            last.previousElementSibling.textContent.endsWith('thisistheway')
          );
        },
        null,
        { timeout: 3000 },
      )
      .then(
        () => true,
        () => false,
      ),
  );
  await giphy(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'));
  await run('thisistheway');
  check(
    'thisistheway: the gif gets through the CSP, sending no referrer',
    await page
      .waitForFunction(
        () => {
          const img = document.querySelector('#out img');
          return img && img.complete && img.naturalWidth > 0 && img.referrerPolicy === 'no-referrer';
        },
        null,
        { timeout: 3000 },
      )
      .then(
        () => true,
        () => false,
      ),
  );

  await run('clear');
  check('clear wipes the scrollback', !(await page.locator('#out').innerText()).trim());

  /* the hooks: one name on window, on purpose — the engine is a module,
       so everything else it declares stays its own */
  const api = await page.evaluate(() => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const native = new Set(Object.getOwnPropertyNames(frame.contentWindow)); // a fresh window, same origin
    frame.remove();
    return {
      exposed: typeof window.csh === 'object',
      frozen: Object.isFrozen(window.csh),
      version: window.csh?.VERSION,
      added: Object.getOwnPropertyNames(window).filter((n) => !native.has(n)),
      kept:
        typeof VERSION === 'undefined' &&
        typeof Hist === 'undefined' &&
        Function.prototype.toString.call(window.scroll).includes('[native code]'),
    };
  });
  check(
    'window.csh exposed for tests and console explorers',
    api.exposed && api.frozen && api.version === require('../package.json').version,
  );
  check(
    "…and it is the only name the page adds: the rest stays in the engine, and window.scroll is still the browser's",
    JSON.stringify(api.added) === '["csh"]' && api.kept,
    JSON.stringify(api.added),
  );

  await page.keyboard.type('whoami');
  const beforeComposition = await term();
  await page.locator('#kbd').dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  check(
    'confirming an IME candidate does not submit the command',
    (await term()) === beforeComposition && (await page.locator('#kbd').inputValue()) === 'whoami',
  );
  await page.keyboard.press('Control+u');

  await run('help');
  /* the way out of any shell */
  await page.keyboard.type('about');
  await page.keyboard.press('Control+d');
  await page.waitForTimeout(60);
  check(
    '^D with a line half-typed does nothing',
    (await page.locator('#kbd').inputValue()) === 'about' && (await page.locator('#row').count()) === 1,
  );
  await page.keyboard.press('Control+u');
  await page.keyboard.press('Control+d');
  await page.waitForTimeout(60);
  t = await term();
  check(
    '^D on an empty line logs out, and the prompt is gone',
    /logout\nConnection to mureev\.com closed\.\s*$/.test(t) &&
      (await page.locator('#row').count()) === 0 &&
      (await page.locator('#kbd').count()) === 0,
  );
  const oldCommand = page.locator('#out .cmd').first();
  await oldCommand.click();
  await oldCommand.press('Enter');
  check('a closed session ignores old command shortcuts', (await term()) === t);
});

/* ---------- keyboard & screen readers ---------- */
section('keyboard & screen readers', DESKTOP, async (context) => {
  await offline(context);
  const page = watch(await context.newPage());
  await page.goto(SITE);
  const { renmoney, themes } = await page.evaluate(() => ({ renmoney: csh.LINKS.renmoney, themes: [...csh.THEMES] }));

  /* what a screen reader can reach once the boot is over: the greeting,
       its link and its command — and nothing hidden but the ASCII logo */
  const readable = async (pg) => {
    const tree = await pg.locator('#out').ariaSnapshot();
    const hidden = await pg.evaluate(() =>
      [...document.querySelectorAll('#out [aria-hidden="true"]')].map((n) => n.className),
    );
    return {
      ok:
        tree.includes("G'day, I'm Constantine Mureev.") &&
        tree.includes('link "Renmoney"') &&
        tree.includes('button "help"') &&
        JSON.stringify(hidden) === '["logo"]',
      hidden,
    };
  };
  const skipped = await readable(page);
  check(
    'the first screen exposes the whole greeting to screen readers — only the logo is hidden',
    skipped.ok,
    JSON.stringify(skipped.hidden),
  );

  const { focused, tally, prompt, press } = probes(page);

  const cursorLook = () =>
    page.evaluate(() => {
      const s = getComputedStyle(document.getElementById('cursor'));
      return s.animationName === 'call' && s.boxShadow.includes('inset') && s.backgroundColor === 'rgba(0, 0, 0, 0)'
        ? 'hollow'
        : s.animationName;
    });
  const solid = await cursorLook();
  await press('Shift+Tab');
  check('Shift+Tab leaves the prompt for the newest command', (await focused()) === 'cmd:help');
  const hollow = await cursorLook();
  check(
    "…and the blinking block goes hollow: it is the prompt's focus indicator",
    solid === 'blink' && hollow === 'hollow',
    solid + ' → ' + hollow,
  );
  const order = [
    'motion',
    'link:Renmoney',
    'link:Email',
    'link:LinkedIn',
    'link:Telegram',
    'link:GitHub',
    'link:CV · EN (PDF)',
    'link:CV · RU (PDF)',
    'cmd:help',
    'kbd',
  ];
  const reverse = [];
  for (let i = 0; i < order.length - 2; i++) {
    await press('Shift+Tab');
    reverse.unshift(await focused());
  }
  check('Shift+Tab reaches every link', reverse.join() === order.slice(0, -2).join());
  const walk = [await focused()];
  for (let i = 1; i < order.length; i++) {
    await press('Tab');
    walk.push(await focused());
  }
  check('Tab walks every link, help and the prompt', walk.join() === order.join(), walk.join(' → '));

  for (const key of ['Enter', ' ']) {
    await page.locator('#out .cmd', { hasText: 'help' }).first().focus();
    const n = await tally('this list');
    await press(key);
    check(
      `${key === ' ' ? 'Space' : 'Enter'} on a focused command runs it once, back to an empty prompt`,
      (await tally('this list')) === n + 1 && (await prompt()) === '' && (await focused()) === 'kbd',
      JSON.stringify({ runs: (await tally('this list')) - n, prompt: await prompt() }),
    );
  }

  await page.keyboard.type('about'); // half-typed, not executed
  const echoes = await tally('~$');
  await page.locator('#out a', { hasText: 'Renmoney' }).first().focus();
  const popup = page.waitForEvent('popup', { timeout: 5000 });
  await press('Enter');
  const opened = await popup;
  await opened.waitForLoadState();
  await press(' ');
  check(
    'Enter on a focused link follows it — the prompt is neither typed into nor run',
    opened && opened.url().startsWith(renmoney) && (await prompt()) === 'about' && (await tally('~$')) === echoes,
    JSON.stringify({ popup: opened && opened.url(), prompt: await prompt() }),
  );
  if (opened) await opened.close();
  await page.keyboard.type('x');
  check(
    'typing on a focused link still lands in the prompt',
    (await prompt()) === 'aboutx' && (await focused()) === 'kbd',
  );
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.type('y');
  check('…and so does typing with nothing focused', (await prompt()) === 'aboutxy');
  await press('Control+u');

  await page.keyboard.type('neofetch');
  await press('Enter');
  await page.keyboard.type('xyzzy');
  const tree = await page.locator('body').ariaSnapshot();
  check(
    'the terminal is a main landmark holding a log and the input — not an application',
    /^- main "Interactive terminal[^"]*":\n {2}- log:/.test(tree) &&
      tree.includes('- textbox "Terminal input"') &&
      !tree.includes('application'),
    tree.slice(0, 120),
  );
  check(
    'the ASCII logo and box-drawing rules stay out of the accessibility tree',
    (await page.locator('#out pre.logo').count()) === 2 && !/[█╗╔║╚╝═─]/.test(tree),
  );
  check('the mirrored prompt row is not read twice', !tree.includes('~$ xyzzy'));
  await press('Control+u');

  for (const theme of themes) {
    await page.locator('#kbd').focus();
    await page.keyboard.type('theme ' + theme);
    await press('Enter');
    const rings = [];
    for (const el of ['#out a', '#out .cmd']) {
      await press('Shift'); // keyboard modality, as after a Tab
      await page.locator(el).last().focus();
      rings.push(
        await page.evaluate(() => {
          const s = getComputedStyle(document.activeElement);
          return (
            document.activeElement.matches(':focus-visible') &&
            s.outlineStyle === 'solid' &&
            parseFloat(s.outlineWidth) >= 2 &&
            s.outlineColor === s.color
          ); // both are drawn in --fg-hi
        }),
      );
    }
    check(`keyboard focus on a link and a command: 2px --fg-hi outline (${theme})`, rings.every(Boolean));
  }
  await page.locator('#kbd').focus();
  await page.keyboard.type('theme green');
  await press('Enter');

  await page.emulateMedia({ forcedColors: 'active' });
  const cell = () =>
    page.evaluate(() => {
      const s = getComputedStyle(document.getElementById('cursor'));
      return s.backgroundColor + ' / ' + s.outlineStyle;
    });
  await page.locator('#kbd').focus();
  const focusedCell = await cell();
  await press('Shift+Tab');
  const blurredCell = await cell();
  check(
    'forced colors: the cursor still tells focus apart — a solid block, then an outline',
    focusedCell !== blurredCell && !focusedCell.endsWith('solid') && blurredCell.endsWith('solid'),
    focusedCell + ' → ' + blurredCell,
  );
  await page.locator('#kbd').focus();
  await page.emulateMedia({ forcedColors: 'none', contrast: 'more' });
  check(
    'prefers-contrast: more drops the glow and the glass',
    await page.evaluate(
      () =>
        getComputedStyle(document.body).textShadow === 'none' &&
        getComputedStyle(document.getElementById('fx')).display === 'none',
    ),
  );
  await page.emulateMedia({ contrast: 'no-preference' });

  const reader = watch(await context.newPage());
  await reader.goto(SITE);
  const firstScreen = await reader.locator('#out').ariaSnapshot();
  check(
    'the greeting is a heading at load and the transcript is a polite log',
    firstScreen.includes(`heading "G'day, I'm Constantine Mureev." [level=1]`) &&
      (await reader.getByRole('log').getAttribute('aria-live')) === 'polite',
  );
  const help = reader.getByRole('button', { name: 'help', exact: true }).first();
  await help.evaluate((button) => button.click());
  check(
    'native activation exposes one help response',
    (await probes(reader).tally('this list')) === 1 &&
      (await reader.getByRole('log').ariaSnapshot()).includes('this list'),
  );

  const reduced = watch(await context.newPage());
  await reduced.emulateMedia({ reducedMotion: 'reduce' });
  await reduced.goto(SITE);
  const first = await reduced.locator('#out').innerText();
  check(
    'reduced motion: the whole greeting is there at load, no typing',
    first.includes("G'day, I'm Constantine Mureev.") &&
      first.includes('Type help for commands.') &&
      first.includes('motd'),
  );
});

/* ---------- mouse & selection ---------- */
section('mouse & selection', DESKTOP, async (context) => {
  await offline(context);
  const page = watch(await context.newPage());
  await page.goto(SITE);
  const { focused, tally, prompt, press } = probes(page);

  await page.keyboard.type('whoami');
  await press('Enter');
  const popup = page.waitForEvent('popup', { timeout: 5000 });
  await page.locator('#out a', { hasText: 'Renmoney' }).first().click();
  const opened = await popup;
  if (opened) await opened.close();
  await press('ArrowUp');
  check(
    'after a mouse click on a link, the prompt has the keys again (↑ recalls history)',
    opened && (await focused()) === 'kbd' && (await prompt()) === 'whoami',
    JSON.stringify({ focus: await focused(), prompt: await prompt() }),
  );
  await press('Control+u');
  const helps = await tally('this list');
  await page.locator('#out .cmd', { hasText: 'help' }).first().click({ button: 'right' });
  await page.waitForTimeout(100);
  check(
    "a right-click on a command runs nothing: the context menu is the browser's",
    (await tally('this list')) === helps,
  );
  await page.locator('#kbd').focus();

  await page.keyboard.type('whoami');
  await press('Enter');
  const tabs = context.pages().length;
  await page.locator('#out a', { hasText: 'Renmoney' }).first().click({ button: 'middle' });
  await page.waitForTimeout(150);
  for (const extra of context.pages().slice(tabs)) await extra.close();
  await press('ArrowUp');
  check(
    '…a middle-click (a background tab) hands the keys back too',
    (await focused()) === 'kbd' && (await prompt()) === 'whoami',
    JSON.stringify({ focus: await focused(), prompt: await prompt() }),
  );
  await press('Control+u');

  /* a drag that ends on a link or a command is a selection: it is kept for
       copying, and nothing opens or runs */
  const drag = async (target) => {
    await target.scrollIntoViewIfNeeded();
    const to = await target.boundingBox(),
      from = await target.locator('xpath=..').boundingBox();
    await page.mouse.move(from.x + 2, to.y + to.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width - 2, to.y + to.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    return page.evaluate(() => String(getSelection()));
  };
  await page.keyboard.type('contacts');
  await press('Enter');
  const picked = await drag(page.locator('#out a[href^="mailto:"]').last());
  await press('ControlOrMeta+c');
  check(
    'a drag-selection that ends on a link stays selected, and copies',
    picked.startsWith('Email me at') &&
      picked.endsWith('constantine@mureev.com') &&
      (await page.evaluate(() => navigator.clipboard.readText())) === picked,
    JSON.stringify(picked),
  );
  const ranHelp = await tally('this list');
  const dragged = await drag(page.locator('#out .cmd', { hasText: 'help' }).first());
  check(
    '…and one that ends on a command runs nothing',
    dragged.endsWith('help') && (await tally('this list')) === ranHelp,
    JSON.stringify(dragged),
  );
  await page.evaluate(() => getSelection().removeAllRanges());
  await page.locator('#kbd').focus();

  await page.evaluate(() => {
    document.activeElement.blur();
    getSelection().selectAllChildren(
      [...document.querySelectorAll('#out .ln')].find((l) => l.textContent === 'Ready to chat?'),
    );
  });
  const carets = await tally('^C');
  await press('ControlOrMeta+c');
  check(
    'copying selected output copies it (no stray ^C, selection kept)',
    (await page.evaluate(() => navigator.clipboard.readText())) === 'Ready to chat?' &&
      (await tally('^C')) === carets &&
      (await page.evaluate(() => String(getSelection()))) === 'Ready to chat?',
  );
});

/* ---------- input edge cases ---------- */
section('input edge cases', DESKTOP, async (context) => {
  const page = watch(await context.newPage());
  await page.goto(SITE);
  const row = page.locator('#row');
  check(
    'HTML indentation leaves the empty prompt on one line',
    await row.evaluate(
      (node) =>
        node.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(node).lineHeight)) && !node.innerText.includes('\n'),
    ),
  );
  await page.keyboard.type('a  b');
  await page.keyboard.press('ArrowLeft');
  await page.waitForFunction(() => document.getElementById('cursor').textContent === 'b');
  check(
    'the prompt preserves adjacent spaces across cursor movement',
    await row.evaluate((node) => node.innerText === csh.PS1 + 'a  b'),
  );
  await page.keyboard.press('Control+u');
  const typed = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('#out .ln')]
        .map((l) => l.textContent)
        .filter((l) => l.startsWith(csh.PS1))
        .map((l) => l.slice(csh.PS1.length)),
    );
  const { prompt } = probes(page);

  await page.evaluate(() => navigator.clipboard.writeText('whoami\r\nuptime\nabo'));
  await page.locator('#kbd').focus();
  await page.keyboard.press('ControlOrMeta+v');
  await page.waitForTimeout(150);
  check(
    'a multi-line paste runs line by line; the unfinished last line waits at the prompt',
    JSON.stringify((await typed()).slice(-2)) === '["whoami","uptime"]' &&
      (await prompt()) === 'abo' &&
      (await page.locator('#out').innerText()).includes('uid=2009(constantine)'),
    JSON.stringify({ ran: await typed(), prompt: await prompt() }),
  );
  await page.locator('#kbd').evaluate((k) => {
    // what some Android keyboards send for "go"
    k.value = 'who\nami';
    k.dispatchEvent(new InputEvent('input', { inputType: 'insertLineBreak' }));
  });
  check(
    'a newline typed mid-line (a mobile "go" key) runs the whole line',
    (await typed()).at(-1) === 'whoami' && (await prompt()) === '',
    JSON.stringify((await typed()).slice(-2)),
  );
  const ranBefore = (await typed()).length;
  await page.evaluate(() => navigator.clipboard.writeText('whoami\n'.repeat(150) + 'tail'));
  await page.keyboard.press('ControlOrMeta+v');
  await page.waitForTimeout(300);
  const ranNow = (await typed()).length - ranBefore;
  check(
    'a huge paste runs its first 100 lines and says so, rather than freeze the tab; the unfinished line waits',
    ranNow === 100 &&
      (await page.locator('#out').innerText()).includes('csh: paste: ran 100 of 150 lines') &&
      (await prompt()) === 'tail',
    ranNow + ' lines ran; prompt ' + JSON.stringify(await prompt()),
  );
  await page.keyboard.press('Control+u');
  await page.keyboard.type('hi \u{1F44B}\u{1F3FD} there');
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(100); // the mirror follows on selectionchange
  const cells = await page.evaluate(() => ['pre', 'cursor', 'post'].map((i) => document.getElementById(i).textContent));
  check(
    'the cursor sits on a whole emoji, never half of one',
    JSON.stringify(cells) === JSON.stringify(['hi ', '\u{1F44B}\u{1F3FD}', ' there']),
    JSON.stringify(cells),
  );
  check(
    'mobile keyboards are asked to leave commands alone: no autocorrect, capitals or spellcheck',
    await page
      .locator('#kbd')
      .evaluate(
        (k) => k.getAttribute('autocorrect') === 'off' && k.getAttribute('autocapitalize') === 'off' && !k.spellcheck,
      ),
  );
  await page.keyboard.press('Control+u');
  await page.keyboard.type('hello');
  const ends = [];
  for (const key of ['Home', 'End']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(100);
    ends.push(await page.evaluate(() => document.getElementById('pre').textContent));
  }
  check(
    'Home and End go to the ends of the line, not one character',
    JSON.stringify(ends) === '["","hello"]',
    JSON.stringify(ends),
  );
});

/* ---------- mobile ---------- */
section('@F2 switching input methods', PHONE, async (context) => {
  const page = watch(await context.newPage());
  await page.addInitScript(() => {
    const media = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      if (query === '(pointer: fine)') return { matches: true };
      if (query === '(pointer: coarse)') return { matches: false };
      return media(query);
    };
  });
  await page.goto(SITE);
  const help = page.getByRole('button', { name: 'help', exact: true }).first();
  const { focused, tally } = probes(page);
  await help.tap();
  check(
    'touch on a hybrid device leaves the keyboard down',
    (await focused()) !== 'kbd' && (await tally('this list')) === 1,
  );
  await help.press('Enter');
  check('Enter after touch restores the prompt', (await focused()) === 'kbd' && (await tally('this list')) === 2);
  await help.press('Space');
  check('Space after touch runs help once', (await focused()) === 'kbd' && (await tally('this list')) === 3);
  await help.click();
  check('mouse activation restores input', (await focused()) === 'kbd' && (await tally('this list')) === 4);
});

section('mobile (390×844, touch)', PHONE, async (context) => {
  const page = watch(await context.newPage());
  await page.addInitScript(() => {
    // note every mouse listener the page adds
    window.__mouse = [];
    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (type, ...rest) {
      if (/^(mouse(down|up|move|over|out)|click|auxclick|dblclick)$/.test(type))
        window.__mouse.push(type + ' on ' + (this.id || this.nodeName || 'window'));
      return add.call(this, type, ...rest);
    };
  });
  await page.goto(SITE);
  const mice = await page.evaluate(() => window.__mouse); // the page's own: Playwright adds its listeners later
  const mt = await page.locator('#term').innerText();
  check('boot completes untouched', mt.includes('Type help for commands.'));
  check('coarse pointers get the tap hint', mt.includes('[tap anywhere to type]'));
  await page.evaluate(() => {
    // count every time the prompt takes focus
    window.__focus = 0;
    document.getElementById('kbd').addEventListener('focus', () => window.__focus++);
  });
  const control = page.locator('#motion');
  await control.tap();
  check(
    'touch pauses the wave without opening the keyboard',
    (await control.getAttribute('aria-label')) === 'Resume animation' &&
      (await page.evaluate(() => window.__focus)) === 0,
  );
  await control.tap();
  check('touch resumes the wave', (await control.getAttribute('aria-label')) === 'Pause animation');
  await page.locator('#out .cmd', { hasText: 'help' }).first().tap();
  await page.waitForTimeout(150);
  check(
    'a tapped command runs, and no keyboard rises over its output',
    (await page.locator('#out').innerText()).includes('this list') && (await page.evaluate(() => window.__focus)) === 0,
  );
  await page.locator('#out pre.logo').first().tap();
  await page.waitForTimeout(100);
  check(
    'a tap anywhere else focuses the prompt, and it stays focused',
    (await page.evaluate(() => document.activeElement.id)) === 'kbd',
  );
  const under = await page.evaluate(() => {
    const r = document.getElementById('row').getBoundingClientRect(),
      k = document.getElementById('kbd').getBoundingClientRect();
    return Math.abs(k.top - r.bottom) <= 2 && Math.abs(k.left - r.left) <= 2;
  });
  check('the hidden input sits under the prompt, so a phone revealing it reveals the prompt', under);
  const swipe = await context.newCDPSession(page);
  await page.evaluate(() => document.activeElement.blur());
  const focusedSoFar = await page.evaluate(() => window.__focus);
  await swipe.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 400 }] });
  for (const dy of [15, 45, 90])
    await swipe.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: 400 - dy }] });
  await swipe.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(150);
  check(
    'a swipe is not a tap: no keyboard',
    (await page.evaluate(() => window.__focus)) === focusedSoFar &&
      (await page.evaluate(() => document.activeElement.id)) !== 'kbd',
  );
  /* WebKit treats a page with any mousedown/mouseup/click/mousemove
       listener as clickable everywhere: every tap becomes a click, whose
       mousedown blurs the prompt — on iPhones the keyboard rose and fell.
       Chromium can't show that, so hold the cause instead. */
  check(
    'no mouse listeners anywhere — on iOS one would make every tap take the keyboard away',
    mice.length === 0,
    mice.join(', '),
  );
});

/* ---------- the keyboard's share of the screen ---------- */
/* A phone keyboard shrinks the visual viewport; on iOS the page keeps its
   size and the scroll range grows by the keyboard's height (WebKit:
   adjustedContentInset). Chromium has no such keyboard, so this one is
   drawn by hand: a visualViewport that shrinks, and the extra range. */
section('the keyboard (simulated)', PHONE, async (context) => {
  const page = watch(await context.newPage());
  await page.addInitScript(() => {
    let keys = 0,
      pan = 0; // keyboard height; iOS's offset of what's seen
    const vv = Object.defineProperties(new EventTarget(), {
      offsetLeft: { get: () => 0 },
      offsetTop: { get: () => pan },
      scale: { get: () => 1 },
      width: { get: () => innerWidth },
      height: { get: () => innerHeight - keys },
    });
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    window.__keyboard = (h, panned = 0) => {
      keys = h;
      pan = panned;
      document.body.style.paddingBottom = (h && h + 60) + 'px'; // the scroll range iOS adds, and some slack: its bars come and go
      vv.dispatchEvent(new Event('resize'));
    };
  });
  await page.goto(SITE);
  await page.locator('#out pre.logo').first().tap();
  await page.waitForFunction(() => document.querySelector('#out').innerText.includes('motd'));
  check(
    'the first tap focuses input and removes the hint',
    (await page.evaluate(() => document.activeElement.id)) === 'kbd' &&
      !(await page.locator('#out').innerText()).includes('[tap anywhere'),
  );
  for (let i = 0; i < 4; i++) {
    await page.keyboard.type('help');
    await page.keyboard.press('Enter');
  }
  const where = () =>
    page.evaluate(() => {
      const vv = window.visualViewport,
        r = document.getElementById('row').getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), seen: vv.offsetTop + vv.height, y: scrollY };
    });
  const sitsAbove = (p) => p.bottom <= p.seen && p.bottom >= p.seen - 60;
  await page.evaluate(() => window.__keyboard(320));
  const up = await where();
  check('the keyboard comes up: the prompt sits right above it', sitsAbove(up), JSON.stringify(up));
  /* iOS then scrolls on its own after every key, to keep the caret in view
       with a margin — a little higher than the page put it. The page must not
       argue: typing is no reason to move a prompt that can be seen. */
  await page.evaluate(() => window.scrollBy(0, 24));
  await page.keyboard.type('abc');
  await page.waitForTimeout(100);
  const typed = await where();
  check(
    'typing moves nothing: a prompt in sight stays where the phone put it',
    typed.y === up.y + 24 && typed.bottom <= typed.seen,
    JSON.stringify({ before: up.y + 24, after: typed.y }),
  );
  await page.evaluate(() => window.__keyboard(320, 140));
  const panned = await where();
  check(
    '…and so it does when iOS pans the visible part of the page',
    panned.y === typed.y && panned.bottom <= panned.seen && panned.top >= 140,
    JSON.stringify(panned),
  );
  await page.evaluate(() => window.__keyboard(320));
  await page.evaluate(() => window.scrollTo(0, 0)); // scrolled up to read, then a key
  await page.keyboard.type('d');
  await page.waitForTimeout(100);
  const back = await where();
  check(
    'a key after scrolling up to read brings the prompt back above the keyboard',
    sitsAbove(back),
    JSON.stringify(back),
  );
  await page.keyboard.press('Control+u');
  await page.keyboard.type('clear');
  await page.keyboard.press('Enter');
  const cleared = await where();
  check(
    'clear after a long session: back to the top, the prompt in view',
    cleared.y === 0 && cleared.top >= 0 && cleared.bottom <= cleared.seen,
    JSON.stringify(cleared),
  );
});

/* ---------- no JavaScript ---------- */
section('no-JS fallback', { javaScriptEnabled: false }, async (context) => {
  const page = watch(await context.newPage());
  await page.goto(SITE);
  check('fallback visible', await page.locator('#fallback').isVisible());
  check('terminal hidden', !(await page.locator('#term').isVisible()));
  check('name still served', (await page.locator('#fallback h1').innerText()) === 'Constantine Mureev');
  check('CV still reachable', (await page.locator('#fallback a[href*=".pdf"]').count()) === 2);
  check(
    "no dead input: the terminal's textarea hides with the terminal",
    !(await page.locator('#kbd').isVisible()) && !(await page.locator('body').ariaSnapshot()).includes('textbox'),
  );
});

section(
  '@F1 contact and CV on a narrow phone',
  { ...PHONE, viewport: { width: 320, height: 568 } },
  async (context) => {
    const page = watch(await context.newPage());
    await page.goto(SITE);
    check(
      'the cursor fits on the first screen',
      await page.locator('#cursor').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight && scrollY === 0),
    );
    const targets = await page.evaluate(() => {
      const { email, linkedin, telegram, github, cvEn, cvRu } = csh.LINKS;
      document.addEventListener('click', (event) => {
        event.preventDefault();
        document.body.dataset.followed = event.target.closest('a')?.href;
      });
      return [email, linkedin, telegram, github, cvEn, cvRu];
    });
    const links = page.locator('#out .reach a');
    check(
      'six direct links fit without horizontal scrolling',
      (await links.count()) === targets.length && (await page.evaluate(() => document.body.scrollWidth <= innerWidth)),
    );
    for (const [i, href] of targets.entries()) {
      const link = links.nth(i);
      await link.tap();
      check(
        'tap ' + (await link.innerText()) + ' without opening the keyboard',
        await page.evaluate(
          (url) => document.body.dataset.followed === url && document.activeElement.id !== 'kbd',
          href,
        ),
      );
    }
  },
);

if (!SERVED)
  section('@F1 startup failure', DESKTOP, async (context) => {
    const html = require('node:fs').readFileSync(new URL(SITE), 'utf8');
    const page = await context.newPage();
    await page.route('https://preview.invalid/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: html.replace('<script type="module">', '<script type="disabled">'),
      }),
    );
    await page.goto('https://preview.invalid/');
    check(
      'a missing module leaves the name and all links visible',
      (await page.locator('#fallback h1').isVisible()) &&
        (await page.locator('#fallback a:visible').count()) === 7 &&
        !(await page.locator('#term').isVisible()),
    );
  });

if (!SERVED)
  section('@F1 initial render failure', DESKTOP, async (context) => {
    const page = await context.newPage();
    await page.addInitScript(() => {
      Object.defineProperty(HTMLTextAreaElement.prototype, 'selectionStart', {
        get() {
          throw new Error('render unavailable');
        },
      });
    });
    const error = page.waitForEvent('pageerror', { timeout: 5000 });
    await page.goto(SITE);
    check('render fault reached', (await error).message === 'render unavailable');
    await page.keyboard.press('Space');
    check(
      'static links and browser keys survive render failure',
      (await page.locator('#fallback a:visible').count()) === 7 && (await page.locator('#kbd').inputValue()) === '',
    );
  });

section('@F2 short desktop', { viewport: { width: 720, height: 360 } }, async (context) => {
  const page = watch(await context.newPage());
  await page.goto(SITE);
  check('no hidden autofocus', await page.evaluate(() => scrollY === 0 && document.activeElement.id !== 'kbd'));
  await page.keyboard.type('h');
  check(
    'first key reveals the prompt and survives focus transfer',
    await page.evaluate(
      () =>
        document.activeElement.id === 'kbd' &&
        document.activeElement.value === 'h' &&
        document.querySelector('#row').getBoundingClientRect().bottom <= innerHeight,
    ),
  );
});

/* ---------- error pages ---------- */
section('error pages', {}, async (context) => {
  const page = watch(await context.newPage());
  for (const name of ['404', '50x']) {
    await page.goto(new URL(name + '.html', SITE).href);
    check(
      `${name}.html renders styled, inside its own CSP`,
      await page.evaluate(
        () =>
          getComputedStyle(document.body).backgroundColor === 'rgb(10, 14, 11)' &&
          document.body.innerText.includes('mureev.com'),
      ),
    );
  }
});

/* ---------- served like production (E2E_URL only) ---------- */
/* every value a response sent for one header, repeats and all */
const sent = (r, name) =>
  r
    .headersArray()
    .filter((h) => h.name.toLowerCase() === name)
    .map((h) => h.value);

if (SERVED)
  section('served like production  (' + SITE + ')', null, async () => {
    const http = await request.newContext({ baseURL: SITE, maxRedirects: 0 });
    const PAGES = ['/', '/no-such-page', '/assets/'];
    const FILES = ['/assets/og.png', '/llms.txt', '/.well-known/security.txt'];
    const heads = [];
    for (const p of [...PAGES, ...FILES]) heads.push([p, await http.get(p)]);
    heads.push(['HEAD /', await http.head('/')]);
    for (const [p, r] of heads) {
      const page = !FILES.includes(p);
      const want = {
        'x-content-type-options': ['nosniff'],
        'x-clacks-overhead': ['GNU Terry Pratchett'],
        'content-security-policy': page ? ["frame-ancestors 'none'"] : [],
      };
      if (!LIVE) want['strict-transport-security'] = []; // HSTS is the proxy's to send, never ours
      const got = Object.fromEntries(Object.keys(want).map((k) => [k, sent(r, k)]));
      check(
        `${p}: its headers, each exactly once${page ? '' : ' (no framing rule: not a page)'}`,
        JSON.stringify(got) === JSON.stringify(want) && r.headers().server === 'nginx',
        JSON.stringify(got),
      );
    }
    const at = (p) => heads.find(([q]) => q === p)[1];
    check(
      'pages revalidate on every visit; images keep for a day',
      at('/').headers()['cache-control'] === 'no-cache' &&
        at('/assets/og.png').headers()['cache-control'] === 'max-age=86400',
    );
    const again = await http.get('/assets/og.png', {
      headers: { 'if-none-match': at('/assets/og.png').headers().etag },
    });
    check(
      '…and keep it when revalidated: a 304 sends no cache headers to overrule the day',
      again.status() === 304 && !again.headers()['cache-control'] && !again.headers().expires,
      again.status() + ' ' + JSON.stringify(again.headers()['cache-control']),
    );
    check(
      'text says it is utf-8 (llms.txt has em dashes and Cyrillic; RFC 9116 requires it of security.txt)',
      ['/llms.txt', '/.well-known/security.txt'].every(
        (p) => at(p).headers()['content-type'] === 'text/plain; charset=utf-8',
      ),
    );
    check(
      'gzip, and Vary says so',
      at('/').headers()['content-encoding'] === 'gzip' && /accept-encoding/i.test(at('/').headers().vary),
    );
    check(
      'a missing page or a bare directory: the terminal 404, status 404',
      (
        await Promise.all(
          ['/no-such-page', '/assets/'].map(
            async (p) => at(p).status() === 404 && (await at(p).text()).includes('csh: 404:'),
          ),
        )
      ).every(Boolean),
    );
    const slash = await http.get('/assets');
    check(
      'the trailing-slash redirect stays relative (so on https behind the proxy)',
      slash.status() === 301 && slash.headers().location === '/assets/',
      slash.status() + ' → ' + slash.headers().location,
    );
    const shell = await http.get('/', { headers: { 'user-agent': 'curl/8.7.1' } });
    check(
      "a shell asking gets a shell's answer: curl sees the session as text, with the same headers",
      shell.headers()['content-type'] === 'text/plain; charset=utf-8' &&
        (await shell.text()).includes("G'day, I'm Constantine Mureev.") &&
        JSON.stringify(sent(shell, 'x-clacks-overhead')) === '["GNU Terry Pratchett"]' &&
        !sent(shell, 'content-security-policy').length,
      shell.headers()['content-type'],
    );
    await http.dispose();
  });

/* ---------- production only (an https E2E_URL) ---------- */
/* what only production can get wrong: the proxy, the certificates,
   the CVs the server mounts. The daily check (production.yml) is this. */
if (LIVE)
  section('production only', {}, async (context) => {
    const http = await request.newContext({ baseURL: SITE, maxRedirects: 0 });
    const hsts = sent(await http.get('/'), 'strict-transport-security');
    check(
      'HSTS from the proxy: https only, for a year',
      JSON.stringify(hsts) === '["max-age=31536000"]',
      JSON.stringify(hsts),
    );
    const domain = new URL(SITE).hostname;
    const hosts = domain === 'mureev.com' ? ['mureev.com', 'www.mureev.com', 'mureev.ru', 'www.mureev.ru'] : [domain];
    const remaining = await Promise.all(hosts.map((host) => certificateDays(host)));
    check(
      'every hostname has a valid certificate for at least 21 days',
      validCertificates(remaining),
      hosts.map((h, i) => h + ': ' + remaining[i] + ' days').join(', '),
    );
    const expires = /^Expires: *(.+)$/m.exec(await (await http.get('/.well-known/security.txt')).text());
    const left = expires ? Math.floor((Date.parse(expires[1]) - Date.now()) / 864e5) : NaN;
    check(
      'security.txt is good for another month at least (RFC 9116: Expires)',
      left > 30,
      `${left} days left: set Expires to just under a year from today`,
    );
    const page = watch(await context.newPage());
    await page.goto(SITE);
    const LINKS = await page.evaluate(() => csh.LINKS);
    const cvs = await Promise.all([LINKS.cvEn, LINKS.cvRu].map((u) => http.head(u)));
    check(
      'both CVs are served (the server mounts them; the image never has them)',
      cvs.every((r) => r.status() === 200 && r.headers()['content-type'] === 'application/pdf'),
      cvs.map((r) => r.status() + ' ' + r.headers()['content-type']).join(', '),
    );
    await http.dispose();
  });

function validCertificates(days) {
  return days.length > 0 && days.every((value) => Number.isFinite(value) && value >= 21);
}

function certificateDays(host, connect = tls.connect, now = Date.now) {
  return new Promise((resolve) => {
    const socket = connect({ host, port: 443, servername: host, timeout: 10000 });
    socket.once('secureConnect', () => {
      const expiration = Date.parse(socket.getPeerCertificate().valid_to);
      resolve(socket.authorized ? Math.floor((expiration - now()) / 86400000) : -1);
      socket.end();
    });
    socket.once('error', (error) => {
      socket.destroy();
      console.warn(host, error.message);
      resolve(-1);
    });
    socket.once('timeout', () => {
      socket.destroy();
      resolve(-1);
    });
  });
}

section('certificate policy', null, async () => {
  const { EventEmitter } = require('node:events');
  const now = Date.UTC(2026, 0, 1);
  const boundary = now + 21 * 86400000;
  async function simulate(event, expires = boundary, authorized = true) {
    const socket = new EventEmitter();
    socket.authorized = authorized;
    socket.getPeerCertificate = () => ({ valid_to: new Date(expires).toUTCString() });
    socket.end = socket.destroy = () => {
      socket.closed = true;
    };
    const result = certificateDays(
      'example.invalid',
      () => socket,
      () => now,
    );
    socket.emit(event, new Error('simulated TLS failure'));
    if (!socket.closed) throw new Error('test socket left open');
    return result;
  }
  const good = await simulate('secureConnect');
  const short = await simulate('secureConnect', boundary - 1000);
  check(
    'exactly 21 days passes and one second less fails',
    validCertificates([good]) && !validCertificates([good, good, short, good]),
  );
  check('a missing certificate set fails', !validCertificates([]));
  check('a TLS connection error fails', !validCertificates([await simulate('error')]));
  check('a timeout fails', !validCertificates([await simulate('timeout')]));
  check('an invalid expiration fails', !validCertificates([await simulate('secureConnect', NaN)]));
  check('an unauthorized certificate fails', !validCertificates([await simulate('secureConnect', boundary, false)]));
});

/* ---------- the whole session ---------- */
section('the whole session', null, async () => {
  check(
    'zero console errors on any page — no CSP or Trusted Types violation among them',
    errors.length === 0,
    errors.join(' | ').slice(0, 300),
  );
  const home = (u) => ['file:', 'data:'].includes(u.protocol) || u.origin === new URL(SITE).origin;
  const elsewhere = [
    ...new Set(
      fetched
        .map((u) => new URL(u))
        .filter((u) => !home(u))
        .map((u) => u.host),
    ),
  ];
  check('nothing is fetched from elsewhere but the gif', elsewhere.join() === 'media1.giphy.com', elsewhere.join(', '));
});

/* ---------- run them ---------- */
(async () => {
  const browser = await chromium.launch();
  for (const { title, options, body } of sections) {
    console.log('\n' + title);
    const context = options && (await browser.newContext(options));
    /* a section that throws is one failure, not the end of the run: the
           rest still report, and the console errors of "the whole session"
           usually say why (a script the CSP blocked surfaces as a timeout) */
    try {
      await body(context);
    } catch (e) {
      check('…and the section ran to its end', false, String(e.message || e).split('\n')[0]);
    } finally {
      await context?.close();
    }
  }
  await browser.close();

  console.log(
    '\n' +
      passed +
      '/' +
      (passed + failures.length) +
      ' e2e tests passed' +
      (failures.length ? '  \x1b[31m(' + failures.length + ' failed)\x1b[0m' : ''),
  );
  process.exit(failures.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
