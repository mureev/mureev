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
  localStorage.setItem('mureev:theme', 'amber');
  await import('../.checks/theme.js');
  await import('../.checks/terminal.js');
});

test('@F1 the first screen exposes the original greeting and both CVs', () => {
  const log = within(screen.getByRole('log'));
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
  for (const name of [
    'about',
    'whoami',
    'contacts',
    'cv',
    'links',
    'uptime',
    'neofetch',
    'theme',
    'theme mono',
    'theme missing',
    'nope',
  ]) {
    run(name);
    expect(log.textContent).toContain(window.csh.PS1 + name);
  }
  expect(localStorage.getItem('mureev:theme')).toBe('mono');
  expect(log.textContent).toContain('unknown theme');
  type('wh');
  key('Tab');
  expect(input.value).toBe('whoami ');
  key('ArrowUp');
  expect(input.value).toBe('nope');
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
