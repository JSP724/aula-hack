'use strict';

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');
const { createInterface } = require('node:readline');
const test = require('node:test');

test('classroom permissions isolate work, review and diagnosis', { timeout: 30000 }, async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'aula-hack-permissions-'));
  let app;
  const modelRequests = [];
  const model = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const name = JSON.parse(body).response_format?.json_schema?.name;
    modelRequests.push(name);
    const diagnosis = {
      misconception: 'One repetition too few', concept: 'loop bounds', explanation: 'One step is missing.',
      evidence: 'repeat input - 1', trajectory: '', confidence: 'high',
    };
    const cluster = {
      observations: ['Check the loop boundary.'],
      groups: [{ title: 'Missing step', concept: 'loop bounds', summary: 'The first case fails.', students: ['S1'], helpers: [],
        example: 'repeat input - 1', questions: ['What happens with one step?'], options: ['Predict before running.'] }],
    };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(name === 'class_pulse' ? cluster : diagnosis) } }] }));
  });
  t.after(async () => {
    model.close();
    model.closeAllConnections();
    if (app && app.exitCode === null && app.signalCode === null) {
      const closed = once(app, 'close');
      app.kill();
      await closed;
    }
    rmSync(dataDir, { recursive: true, force: true });
  });
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');

  // The server only checks that these files exist. Spawning it directly lets kill() stop it on Windows too.
  for (const file of ['snap/src/gui.js', 'jslogo/logo.js']) {
    mkdirSync(dirname(join(dataDir, file)), { recursive: true });
    writeFileSync(join(dataDir, file), '');
  }
  app = spawn(process.execPath, ['server.js'], {
    cwd: join(__dirname, '..'),
    env: { ...process.env, PORT: '0', DATA_DIR: dataDir, SNAPDOJO_HOST: '127.0.0.1',
      SNAP_DIR: join(dataDir, 'snap'), JSLOGO_DIR: join(dataDir, 'jslogo'),
      OPENAI_API_KEY: 'simulated-model', OPENAI_BASE_URL: `http://127.0.0.1:${model.address().port}/v1` },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let base;
  for await (const line of createInterface({ input: app.stdout })) {
    const match = line.match(/Aula Hack running at (http:\/\/127\.0\.0\.1:\d+)/);
    if (match) { base = match[1]; break; }
  }
  assert.ok(base, 'Aula Hack did not start');

  async function request(method, path, body, cookie, expected = 200) {
    const response = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    const data = await response.json();
    assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(data)}`);
    return { data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
  }
  const as = cookie => async (method, path, body, expected) => (await request(method, path, body, cookie, expected)).data;

  async function classroom(name, names) {
    const credentials = { name, email: `${name}@example.test`, password: 'test-only-password' };
    const session = await request('POST', '/api/auth/register', credentials);
    assert.ok(session.cookie);
    const teacher = as(session.cookie);
    const { id } = await teacher('POST', '/api/classes', { name });
    const { students } = await teacher('POST', `/api/classes/${id}/students`, { names });
    const signIn = async student => {
      const login = await request('POST', '/api/auth/student', { code: student.login_code });
      assert.ok(login.cookie);
      return as(login.cookie);
    };
    return { id, teacher, students: await Promise.all(students.map(signIn)), studentIds: students.map(s => s.id) };
  }

  const a = await classroom('Class-A', ['Nora', 'Peer']);
  const b = await classroom('Class-B', ['Pol']);
  const [nora, peer] = a.students;
  const [pol] = b.students;
  const title = 'Loop tests';
  const privateExpected = 'private-expected-output';
  const activity = { title, mode: 'terminal', starter_xml: '<project name="starter"/>',
    tests: [{ input: '1', expected: 'step', public: true }, { input: '3', expected: privateExpected, public: false }] };
  const { id: assignmentId } = await a.teacher('POST', `/api/classes/${a.id}/assignments`, activity);
  const assignment = `/api/assignments/${assignmentId}`;

  await t.test('only the owner edits activities and only members can read them', async () => {
    assert.deepEqual((await a.teacher('GET', '/api/classes')).classes.map(c => c.id), [a.id]);
    assert.deepEqual((await pol('GET', '/api/classes')).classes.map(c => c.id), [b.id]);
    const { assignment: teacherView } = await a.teacher('GET', assignment);
    assert.equal(teacherView.tests[1].expected, privateExpected);
    const { assignment: studentView } = await nora('GET', assignment);
    assert.deepEqual(studentView.tests[1], { id: 1, input: '3', public: false });
    for (const outsider of [b.teacher, pol]) {
      await outsider('GET', `/api/classes/${a.id}`, undefined, 403);
      await outsider('GET', assignment, undefined, 403);
      await outsider('GET', `${assignment}/project`, undefined, 403);
      await outsider('POST', `/api/classes/${a.id}/assignments`, activity, 403);
    }
    for (const unauthorized of [nora, b.teacher, pol]) {
      await unauthorized('PUT', assignment, { title: 'Rejected change' }, 403);
    }
    assert.equal((await a.teacher('GET', assignment)).assignment.title, title);
    await request('GET', assignment, undefined, undefined, 401);
    await a.teacher('PUT', assignment, { title: 'Loop boundaries' });
    assert.equal((await nora('GET', assignment)).assignment.title, 'Loop boundaries');
  });

  const draft = '<project name="Nora draft"/>';
  await nora('PUT', `${assignment}/submission`, { xml: draft });
  const { submission: { id: submissionId } } = await nora('GET', assignment);
  const submission = `/api/submissions/${submissionId}`;

  await t.test('drafts, submissions and feedback stay visible to the owner and author', async () => {
    assert.equal((await nora('GET', `${assignment}/project`)).xml, draft);
    assert.equal((await peer('GET', `${assignment}/project`)).xml, activity.starter_xml);
    for (const outsider of [b.teacher, pol]) {
      await outsider('PUT', `${assignment}/submission`, { xml: draft, submit: true }, 403);
    }
    for (const unauthorized of [peer, b.teacher, pol]) await unauthorized('GET', submission, undefined, 403);
    const handedIn = await nora('PUT', `${assignment}/submission`, { xml: draft, submit: true });
    assert.equal(handedIn.status, 'submitted');
    assert.equal((await a.teacher('GET', submission)).submission.xml, draft);
    for (const unauthorized of [nora, peer, b.teacher, pol]) {
      await unauthorized('POST', `${submission}/review`, { feedback: 'Rejected feedback' }, 403);
    }
    assert.equal((await nora('GET', submission)).submission.status, 'submitted');
    await a.teacher('POST', `${submission}/review`, { feedback: 'Review from the class owner' });
    const reviewed = (await nora('GET', submission)).submission;
    assert.equal(reviewed.status, 'reviewed');
    assert.equal(reviewed.feedback, 'Review from the class owner');
    await peer('GET', submission, undefined, 403);
  });

  await t.test('only the class owner accesses attempts and controls group diagnosis', async () => {
    const run = { results: [{ id: 0, output: '' }, { id: 1, output: '' }], code: 'repeat input - 1' };
    await pol('POST', `${assignment}/check`, run, 403);
    await nora('POST', `${assignment}/check`, run);
    const { attempts } = await a.teacher('GET', `${assignment}/attempts`);
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].student_id, a.studentIds[0]);
    const attempt = `/api/attempts/${attempts[0].id}`;
    assert.equal((await a.teacher('GET', attempt)).code, run.code);
    for (const unauthorized of [nora, peer, b.teacher, pol]) {
      await unauthorized('GET', `${assignment}/attempts`, undefined, 403);
      await unauthorized('GET', attempt, undefined, 403);
      await unauthorized('GET', `${assignment}/pulse`, undefined, 403);
      await unauthorized('POST', `${assignment}/pulse/analyze`, {}, 403);
    }
    assert.deepEqual(modelRequests, []);
    const { insight } = await a.teacher('POST', `${assignment}/pulse/analyze`, {});
    assert.deepEqual(modelRequests, ['diagnosis', 'class_pulse']);
    assert.deepEqual(insight.groups[0].students, [a.studentIds[0]]);
    const verdict = `/api/insights/${insight.id}/verdict`;
    for (const unauthorized of [nora, peer, b.teacher, pol]) {
      await unauthorized('POST', verdict, { group: 0, verdict: 'disagree' }, 403);
    }
    assert.equal((await a.teacher('GET', `${assignment}/pulse`)).insight.groups[0].verdict, null);
    await a.teacher('POST', verdict, { group: 0, verdict: 'agree' });
    assert.equal((await a.teacher('GET', `${assignment}/pulse`)).insight.groups[0].verdict, 'agree');
  });
});
