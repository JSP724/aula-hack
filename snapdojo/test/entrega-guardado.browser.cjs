// Browser regression for AH-15. Setup and run commands are in docs/trabajo/AH-15.md.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, dirname, resolve } = require('node:path');
const { chromium } = require('playwright');

const tmp = mkdtempSync(join(tmpdir(), 'aula-browser-turn-in-'));
const root = resolve(process.env.AULA_TEST_ROOT || join(__dirname, '../..'));
let server, browser, base;
let profile = 0;

before(async () => {
  // These cases use the web textarea editor. The server needs the editor entry points present to start.
  for (const file of ['snap/src/gui.js', 'jslogo/logo.js']) {
    const target = join(tmp, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, '');
  }
  server = spawn(process.execPath, [join(root, 'snapdojo/server.js')], {
    env: { ...process.env, PORT: '0', SNAPDOJO_HOST: '127.0.0.1', DATA_DIR: join(tmp, 'data'),
      SNAP_DIR: join(tmp, 'snap'), JSLOGO_DIR: join(tmp, 'jslogo'), AULA_PILOT: '0', OPENAI_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  base = await new Promise((resolve, reject) => {
    let log = '';
    function read(chunk) {
      log += chunk;
      const url = /running at (http:\S+)/.exec(log);
      if (url) resolve(url[1]);
    }
    server.stdout.on('data', read);
    server.stderr.on('data', read);
    server.on('error', reject);
    server.on('exit', code => reject(Error(`Server exited with code ${code}\n${log}`)));
  });
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME || undefined });
});

after(async () => {
  await browser?.close();
  if (server && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, 'close');
    server.kill();
    await stopped;
  }
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const deferred = () => Promise.withResolvers();
async function json(response) {
  assert.ok(response.ok(), `${response.status()} ${response.url()}`);
  return response.json();
}
async function classroom(t) {
  const teacher = await browser.newContext({ baseURL: base });
  const student = await browser.newContext({ baseURL: base });
  t.after(async () => {
    for (const page of student.pages()) await page.unrouteAll({ behavior: 'ignoreErrors' });
    await Promise.all([teacher.close(), student.close()]);
  });
  await json(await teacher.request.post('/api/auth/register', { data: {
    email: `teacher-${++profile}@example.test`, name: 'Teacher', password: 'fictitious-password',
  } }));
  const { id: cid } = await json(await teacher.request.post('/api/classes', { data: { name: 'Test class' } }));
  const { students: [pupil] } = await json(await teacher.request.post(`/api/classes/${cid}/students`, { data: { names: ['Student'] } }));
  const { id: aid } = await json(await teacher.request.post(`/api/classes/${cid}/assignments`, { data: { title: 'Browser writing', mode: 'python' } }));
  await json(await student.request.post('/api/auth/student', { data: { code: pupil.login_code } }));
  const page = await student.newPage();
  const path = `/api/assignments/${aid}`;
  return { aid, teacher, student, page, path };
}

for (const source of ['manual', 'automatic']) {
  test(`turn-in during ${source} save retains the clicked snapshot and the later draft`, { timeout: 20000 }, async t => {
    const { aid, teacher, student, page, path } = await classroom(t);
    const saveStarted = deferred(), releaseSave = deferred();
    const finishedDraft = deferred();
    const deliveries = [];
    await page.route(`${base}${path}/submission`, async route => {
      const body = route.request().postDataJSON();
      if (body.xml === 'draft A' && !body.submit) {
        saveStarted.resolve();
        await releaseSave.promise;
      }
      if (body.submit) deliveries.push(body);
      const response = await route.fetch();
      await route.fulfill({ response });
      if (body.xml === 'draft C') finishedDraft.resolve();
    });
    if (source === 'automatic') await page.clock.install();
    await page.goto(`/#/work/${aid}`);
    const editor = page.locator('.py-code');
    await editor.fill('draft A');
    if (source === 'manual') await page.getByRole('button', { name: /Save/ }).click();
    else await page.clock.fastForward(46000);
    await saveStarted.promise;
    try {
      await editor.fill('delivered B');
      // Dispatch two clicks in one frame to test the guard. The app disables the button on the first click.
      await page.getByRole('button', { name: /Turn in/ }).evaluate(button => { button.click(); button.click(); });
      assert.equal(await page.locator('#submit').isEnabled(), false, 'turn-in should be queued and disabled immediately');
      assert.equal(deliveries.length, 0, 'the current save has to finish first');
      await editor.fill('draft C');
    } finally {
      releaseSave.resolve();
    }
    await finishedDraft.promise;
    await page.getByRole('button', { name: /Turn in again/ }).waitFor();
    assert.deepEqual(deliveries.map(({ xml }) => xml), ['delivered B']);
    const { submission } = await json(await student.request.get(path));
    assert.equal(submission.versions.length, 1);

    const teacherPage = await teacher.newPage();
    await teacherPage.goto(`/#/review/${submission.id}`);
    const version = teacherPage.getByRole('combobox', { name: 'Version on screen' });
    assert.equal(await version.inputValue(), '1');
    const reviewedProject = teacherPage.locator('.py-code');
    await reviewedProject.waitFor();
    assert.equal(await reviewedProject.inputValue(), 'delivered B');
    await version.selectOption('draft');
    await teacherPage.waitForFunction(() => document.querySelector('.py-code')?.value === 'draft C');
  });
}

test('a lost turn-in response retries the original payload and keeps the newer edit', { timeout: 20000 }, async t => {
  const { aid, student, teacher, page, path } = await classroom(t);
  const deliveries = [];
  const committed = deferred(), dropResponse = deferred(), draftSaved = deferred();
  await page.route(`${base}${path}/submission`, async route => {
    const body = route.request().postDataJSON();
    if (body.submit) deliveries.push(body);
    const response = await route.fetch();
    if (body.submit && deliveries.length === 1) {
      committed.resolve();
      await dropResponse.promise;
      await route.abort('failed');
    } else {
      await route.fulfill({ response });
      if (!body.submit && body.xml === 'draft after the click') draftSaved.resolve();
    }
  });
  await page.goto(`/#/work/${aid}`);
  const editor = page.locator('.py-code');
  await editor.fill('first delivery');
  await page.getByRole('button', { name: /Turn in/ }).click();
  await committed.promise;
  try {
    await editor.fill('draft after the click');
  } finally {
    dropResponse.resolve();
  }
  await page.getByText('⚠️ Turn-in failed', { exact: true }).waitFor();
  await page.getByRole('button', { name: /Retry turn-in/ }).click();
  await page.getByText('Version 1 is already turned in.').waitFor();
  await draftSaved.promise;
  assert.equal(deliveries.length, 2);
  assert.ok(deliveries[0].request_id);
  assert.deepEqual(deliveries[1], deliveries[0]);
  const { submission } = await json(await student.request.get(path));
  const review = await json(await teacher.request.get(`/api/submissions/${submission.id}`));
  assert.equal(review.versions.length, 1);
  assert.equal(review.version.xml, 'first delivery');
  assert.equal(review.submission.xml, 'draft after the click');
});
