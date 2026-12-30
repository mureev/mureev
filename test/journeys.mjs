import { readFileSync } from 'node:fs';
export default class Journeys {
  onBegin(config, suite) {
    this.tests = suite.allTests();
  }
  onEnd(result) {
    const ids = new Set([...readFileSync('README.md', 'utf8').matchAll(/\bF\d+\b/g)].map((match) => match[0]));
    const required = ['F1', 'F2', 'F3'];
    const missing = required.filter((id) => !ids.has(id));
    for (const tag of [...ids, '404', '50x']) {
      if (!this.tests.some((t) => t.tags.includes('@' + tag) && t.results.some((r) => r.status === 'passed')))
        missing.push(tag);
    }
    const incomplete = this.tests.filter((t) => t.outcome() !== 'expected' || t.expectedStatus !== 'passed');
    if (missing.length || incomplete.length) {
      console.error(
        'Missing journeys',
        missing,
        'Incomplete tests',
        incomplete.map((t) => t.title),
      );
      return { status: 'failed' };
    }
    return { status: result.status };
  }
}
