import { readFileSync } from 'node:fs';
import { beforeAll, expect, test, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/dom';

beforeAll(async () => {
  const html = readFileSync('content/index.html', 'utf8');
  const page = new DOMParser().parseFromString(html, 'text/html');
  document.body.replaceChildren(...page.body.childNodes);
  const scripts = [...page.head.querySelectorAll('script:not([type])'), document.querySelector('script[type=module]')];
  for (const [i, name] of ['theme', 'terminal'].entries()) {
    expect(readFileSync('.checks/' + name + '.js', 'utf8')).toBe(scripts[i].textContent);
  }
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  localStorage.setItem('mureev:theme', 'amber');
  await import('../.checks/theme.js');
  await import('../.checks/terminal.js');
});

test('@F1 the first screen exposes the original greeting and both CVs', () => {
  const log = within(screen.getByRole('log'));
  expect(document.querySelector('#out pre.logo').textContent).toBe(window.csh.LOGO);
  expect(log.getByRole('link', { name: 'GitHub' }).href).toBe('https://github.com/mureev');
  expect(log.getByRole('heading').textContent).toBe("G'day, I'm Constantine Mureev.");
  expect(log.getAllByRole('link', { name: /CV/ }).map((a) => a.href)).toEqual([
    window.csh.LINKS.cvEn,
    window.csh.LINKS.cvRu,
  ]);
});

test('@F2 commands update the transcript, history and theme', () => {
  const input = screen.getByRole('textbox');
  const log = screen.getByRole('log');
  const key = (key) => fireEvent.keyDown(input, { key });
  const type = (value) => fireEvent.input(input, { target: { value } });
  const run = (value) => {
    type(value);
    key('Enter');
  };
  expect(document.documentElement.dataset.theme).toBe('amber');
  fireEvent.click(screen.getByRole('button', { name: 'help' }));
  expect(log.textContent).toContain('this list');
  const answers = [
    ['about', 'great coffee'],
    ['whoami', 'uid=2009'],
    ['contacts', 'Email me at'],
    ['cv', 'version in Russian'],
    ['social', 'Telegram: @mureev'],
    ['uptime', 'load averages:'],
    ['neofetch', 'Head of Engineering'],
    ['theme', 'usage: theme'],
    ['theme mono', 'theme set to mono'],
    ['theme missing', 'unknown theme: missing'],
    ['links', 'command not found: links'],
    ['nope', 'command not found: nope'],
  ];
  for (const [command, expected] of answers) {
    const start = log.children.length;
    run(command);
    expect(log.children[start].textContent).toBe(window.csh.PS1 + command);
    const response = [...log.children]
      .slice(start + 1)
      .map((node) => node.textContent)
      .join('\n');
    expect(response).toContain(expected);
  }
  const retry = within(log.lastElementChild).getByRole('button', { name: 'help' });
  const before = log.children.length;
  fireEvent.click(retry);
  expect(log.children[before + 1].textContent).toContain('this list');
  expect(localStorage.getItem('mureev:theme')).toBe('mono');
  expect(log.textContent).toContain('unknown theme');
  type('wh');
  key('Tab');
  expect(input.value).toBe('whoami ');
  key('ArrowUp');
  expect(input.value).toBe('help');
  key('ArrowDown');
  expect(input.value).toBe('whoami ');
  key('Home');
  expect(input.selectionStart).toBe(0);
  key('End');
  expect(input.selectionStart).toBe(input.value.length);
  fireEvent.input(input, { target: { value: 'contacts\ncv\npartial' }, inputType: 'insertFromPaste' });
  expect(input.value).toBe('partial');
  run('clear');
  expect(log.textContent).toBe('');
});
