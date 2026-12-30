import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const summary = JSON.parse(readFileSync('.checks/coverage/coverage-summary.json', 'utf8'));
for (const name of ['theme', 'terminal']) {
  const result = summary[resolve('.checks', name + '.js')];
  assert.ok(result?.lines.total > 0 && result.lines.pct >= 70, 'Missing or insufficient coverage: ' + name);
}

const run = JSON.parse(readFileSync('.checks/tests.json', 'utf8'));
assert.ok(run.numTotalTests > 0 && run.numPassedTests === run.numTotalTests, 'Every Vitest case must run and pass');
