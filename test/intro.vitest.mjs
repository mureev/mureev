import { readFileSync } from 'node:fs';
import { test, expect, vi } from 'vitest';

test('@F2 the intro draws once per interval and stops on clear', async () => {
  const page = new DOMParser().parseFromString(readFileSync('content/index.html', 'utf8'), 'text/html');
  document.body.replaceChildren(...page.body.childNodes);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  let notify;
  const disconnect = vi.fn();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback) {
        notify = callback;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  vi.stubGlobal('cancelAnimationFrame', () => {
    frames.length = 0;
  });
  vi.spyOn(performance, 'now').mockReturnValue(0);
  const frames = [];
  vi.stubGlobal('requestAnimationFrame', (fn) => frames.push(fn));
  const rect = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillText: vi.fn(), fillRect: rect });
  await import('../.checks/terminal.js');
  const mark = document.querySelector('#out canvas');
  expect(mark.width).toBe(3 * mark.height);
  const paints = () => rect.mock.calls.filter((call) => call[2] === mark.width && call[3] === mark.height).length;
  expect(paints()).toBe(1);
  frames.shift()(30);
  expect(paints()).toBe(1);
  frames.shift()(60);
  expect(paints()).toBe(2);
  notify([{ isIntersecting: false }]);
  expect(frames).toHaveLength(0);
  notify([{ isIntersecting: true }]);
  expect(frames).toHaveLength(1);
  document.getElementById('kbd').dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ctrlKey: true }));
  expect(mark.isConnected).toBe(false);
  expect(disconnect).toHaveBeenCalledOnce();
  expect(frames).toHaveLength(0);
});
