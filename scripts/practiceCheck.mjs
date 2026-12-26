import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright-core';

const root = resolve('dist');
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  try {
    const data = await readFile(file);
    res.setHeader('Content-Type', ({ '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml' })[extname(file)] ?? 'application/octet-stream');
    res.end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => window.cubeDebug?.cubetimer.state.get().ready);
  const seedSnapshot = () => page.evaluate(() => {
    const controller = window.cubeDebug.cubetimer;
    const sessionId = controller.sessions.get().sessionId;
    const session = controller.sessions.get().sessions.find(item => item.id === sessionId);
    const steps = (slow) => [
      { name: 'Cross', timeMs: 1000, recognitionMs: 0, executionMs: 1000, sliceTurns: 3, tps: 3, skipped: false, fromMove: 0, toMove: 3, case: null },
      { name: 'F2L Slot 1', timeMs: slow ? 2200 : 700, recognitionMs: 400, executionMs: slow ? 1800 : 300, sliceTurns: 4, tps: 4, skipped: false, fromMove: 3, toMove: 7, case: slow ? 'F2L 12' : 'F2L 2', slot: 'FR' },
      { name: 'F2L Slot 2', timeMs: slow ? 700 : 2200, recognitionMs: 150, executionMs: slow ? 550 : 2050, sliceTurns: 4, tps: 4, skipped: false, fromMove: 7, toMove: 11, case: slow ? 'F2L 2' : 'F2L 12', slot: 'FL' },
      ...[3, 4].map(index => ({ name: `F2L Slot ${index}`, timeMs: 0, recognitionMs: 0, executionMs: 0, sliceTurns: 0, tps: 0, skipped: true, fromMove: 11, toMove: 11, case: null, slot: null })),
      { name: 'OLL', timeMs: 1000, recognitionMs: 200, executionMs: 800, sliceTurns: 8, tps: 10, skipped: false, fromMove: 11, toMove: 19, case: '27' },
      { name: 'PLL', timeMs: 1200, recognitionMs: 200, executionMs: 1000, sliceTurns: 12, tps: 12, skipped: false, fromMove: 19, toMove: 31, case: 'T' },
    ];
    const solves = Array.from({ length: 3 }, (_, index) => ({
      id: `practice-check-${index}`, sessionId, createdAt: Date.now() - (3 - index) * 1000,
      rawMs: 6100, penalty: 'none', scramble: '', source: 'smartcube', moves: [],
      analysis: { method: 'CFOP', analysisVersion: 6, quality: { status: 'trusted', issues: [] }, sliceTurns: 31,
        solvingMs: 6100, totalRecognitionMs: 950, totalExecutionMs: 5150, pauses: [], steps: steps(index % 2 === 0) },
    }));
    controller.loadStatisticsSnapshot = async () => ({ sessions: session ? [session] : [], solves });
  });
  await seedSnapshot();
  await page.getByRole('button', { name: 'Statistics', exact: true }).click();
  await page.getByRole('heading', { name: 'Practice plan' }).waitFor();
  const budget = page.getByRole('group', { name: 'Practice time budget' });
  await budget.getByRole('button', { name: '10 min' }).click();
  assert.equal(await budget.getByRole('button', { name: '10 min' }).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.getByLabel('10 minute practice schedule').count(), 1);

  const goalInput = page.locator('#solve-goal-seconds');
  await goalInput.fill('17.5');
  await page.getByRole('button', { name: 'Set goal', exact: true }).click();
  await page.getByText(/Active target is under 17\.5/i).waitFor();
  await page.reload();
  await page.waitForFunction(() => window.cubeDebug?.cubetimer.state.get().ready);
  await seedSnapshot();
  await page.getByRole('button', { name: 'Statistics', exact: true }).click();
  await page.getByRole('heading', { name: 'Practice plan' }).waitFor();
  assert.equal(await page.locator('#solve-goal-seconds').inputValue(), '17.5', 'goal should survive reload');

  assert.ok(await page.getByRole('button', { name: 'Train case' }).count(), 'seeded practice plan should provide a case action');
  const loadDrill = page.getByRole('button', { name: 'Load weighted drill', exact: true });
  assert.equal(await loadDrill.count(), 1, 'seeded practice plan should provide a weighted drill');

  await page.setViewportSize({ width: 360, height: 780 });
  const dimensions = await page.evaluate(() => {
    const page = document.querySelector('.statistics-page');
    return { client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth, statistics: page?.scrollWidth ?? 0 };
  });
  assert.ok(dimensions.scroll <= dimensions.client + 1, `Overview overflows horizontally (${dimensions.scroll}px > ${dimensions.client}px)`);
  assert.ok(dimensions.statistics <= dimensions.client + 1, `Statistics page overflows horizontally (${dimensions.statistics}px > ${dimensions.client}px)`);

  await page.setViewportSize({ width: 1280, height: 850 });
  await loadDrill.click();
  await page.waitForFunction(() => window.cubeDebug.cubetimer.training.state.get().activity === 'drill');
  const training = await page.evaluate(() => ({ state: window.cubeDebug.cubetimer.training.state.get(), context: window.cubeDebug.cubetimer.training.drillConfigurationContext }));
  const drill = training.state.drill;
  assert.equal(training.state.family, 'f2l');
  assert.equal(training.context.family, 'f2l');
  assert.equal(drill.task, 'execution');
  assert.equal(drill.strategy, 'weighted');
  assert.deepEqual(drill.selectedCaseIds, ['F2L 12']);
  assert.equal(drill.status, 'configuring');
  assert.equal(drill.running, false, 'loading practice must not start the drill');
  assert.deepEqual(errors, [], 'page should not report runtime errors');
  console.log('Practice plan and goal checks passed.');
} finally {
  await browser?.close();
  await new Promise(done => server.close(done));
}
