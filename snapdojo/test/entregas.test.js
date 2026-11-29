// AH-06: the draft stays editable, every turn-in is kept, and reviews stay with the version they were written about.
// Run from the repository root: node --test snapdojo/test/entregas.test.js
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aula-entregas-'));
// the server only checks that these files exist; no editor is needed to exercise the API
for (const f of ['snap/src/gui.js', 'jslogo/logo.js']) {
  fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
  fs.writeFileSync(path.join(tmp, f), '');
}
const servers = new Set();
async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child, 'close');
  child.kill();
  await closed;
}
after(async () => {
  await Promise.all([...servers].map(stop));
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function startApp(dataDir = fs.mkdtempSync(path.join(tmp, 'data-'))) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: '0', SNAPDOJO_HOST: '127.0.0.1', DATA_DIR: dataDir, OPENAI_API_KEY: '',
      SNAP_DIR: path.join(tmp, 'snap'), JSLOGO_DIR: path.join(tmp, 'jslogo') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  servers.add(child);
  let log = '';
  const base = await new Promise((resolve, reject) => {
    const read = d => { log += d; const m = /running at (http:\S+)/.exec(log); if (m) resolve(m[1]); };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('exit', () => reject(new Error(`server did not start:\n${log}`)));
  });
  const client = () => {
    let cookie = '';
    return async (method, url, body, status = 200) => {
      const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie },
        body: body === undefined ? undefined : JSON.stringify(body) });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const data = await res.json();
      assert.equal(res.status, status, `${method} ${url}: ${JSON.stringify(data)}`);
      return data;
    };
  };
  return { client, stop: () => stop(child), dataDir };
}

let seq = 0;
async function classroom(app) {
  const teacher = app.client();
  await teacher('POST', '/api/auth/register', { name: 'Teacher', email: `t${++seq}@example.test`, password: 'test-password' });
  const { id: classId } = await teacher('POST', '/api/classes', { name: 'Lab' });
  const { students } = await teacher('POST', `/api/classes/${classId}/students`, { names: ['Nora', 'Pol'] });
  const { id: aid } = await teacher('POST', `/api/classes/${classId}/assignments`, { title: 'Loops', mode: 'terminal', reward: 2,
    tests: [{ input: '1', expected: 'step', public: true }, { input: '2', expected: 'step\nstep', public: false }] });
  const [nora, pol] = await Promise.all(students.map(async s => {
    const as = app.client();
    await as('POST', '/api/auth/student', { code: s.login_code });
    return as;
  }));
  const send = (who, xml, submit) => who('PUT', `/api/assignments/${aid}/submission`, { xml, submit });
  const mine = async who => (await who('GET', `/api/assignments/${aid}`)).submission;
  const points = async () => (await teacher('GET', `/api/classes/${classId}/points`)).points
    .filter(p => p.source === 'review').reduce((n, p) => n + p.points, 0);
  return { teacher, nora, pol, classId, aid, send, mine, points };
}

const project = (blocks, picture = 'one') => `<project><thumbnail>${picture}</thumbnail><blocks>${blocks}</blocks><pentrails>${picture}</pentrails></project>`;
const A = project('A'), B = project('B');

test('a later draft or delivery never moves what was reviewed', async () => {
  const app = await startApp();
  const { teacher, nora, send, mine, points, classId } = await classroom(app);

  assert.deepEqual(await send(nora, A, true), { ok: true, status: 'submitted', awarded: 2, version: 1, repeated: false });
  const sid = (await mine(nora)).id;
  const opened = (await teacher('GET', `/api/submissions/${sid}`)).version; // the teacher has version 1 on screen

  await send(nora, B, false);
  let view = await teacher('GET', `/api/submissions/${sid}`);
  assert.equal(view.version.xml, A, 'the review is still about A');
  assert.equal(view.submission.xml, B, 'the draft moved on');

  assert.equal((await send(nora, B, true)).version, 2);
  // late review of version 1, after version 2 arrived
  const late = await teacher('POST', `/api/submissions/${sid}/review`, { version_id: opened.id, stars: 2, feedback: 'About A', share: true });
  assert.equal(late.status, 'submitted', 'version 2 still waits for review');
  assert.equal((await teacher('GET', `/api/submissions/${sid}?version=1`)).version.feedback, 'About A');
  assert.equal((await teacher('GET', `/api/submissions/${sid}`)).version.feedback, null);

  const latest = (await teacher('GET', `/api/submissions/${sid}?version=2`)).version;
  assert.equal((await teacher('POST', `/api/submissions/${sid}/review`, { version_id: latest.id, stars: 3, feedback: 'About B' })).status, 'reviewed');
  view = await teacher('GET', `/api/submissions/${sid}?version=1`);
  assert.equal(view.version.xml, A);
  assert.equal(view.version.feedback, 'About A', 'A keeps its comment');
  assert.deepEqual((await mine(nora)).versions.map(v => v.feedback), ['About A', 'About B']);
  assert.equal(await points(), 3, 'points follow the best version, they do not add up');
  assert.equal((await teacher('POST', `/api/submissions/${sid}/review`, { version_id: opened.id, stars: 1, feedback: 'About A' })).awarded, 0);

  // the class story keeps showing what was shared
  await send(nora, project('C'), false);
  const post = (await teacher('GET', `/api/classes/${classId}/posts`)).posts[0];
  assert.equal((await nora('GET', `/api/posts/${post.id}`)).xml, A);
});

test('retrying the same turn-in keeps a single delivery', async () => {
  const app = await startApp();
  const { teacher, nora, send, mine } = await classroom(app);
  await send(nora, A, true);
  assert.deepEqual(await send(nora, A, true), { ok: true, status: 'submitted', awarded: 0, version: 1, repeated: true });
  // Snap! redraws its pictures inside the project: same blocks, same delivery
  assert.equal((await send(nora, project('A', 'two'), true)).repeated, true);
  const sid = (await mine(nora)).id;
  await teacher('POST', `/api/submissions/${sid}/review`, { stars: 1, feedback: 'Seen' });
  assert.equal((await send(nora, A, true)).status, 'reviewed', 'nothing new to review');
  assert.equal((await mine(nora)).versions.length, 1);
});

test('a late retry leaves the latest delivery and draft intact', async () => {
  const { teacher, nora, pol, classId, aid, mine } = await classroom(await startApp());
  const path = `/api/assignments/${aid}/submission`;
  const turnIn = (xml, request_id, status = 200) => nora('PUT', path, { xml, submit: true, request_id }, status);
  const draft = project('C');
  assert.equal((await turnIn(A, 'operation-a')).version, 1);
  assert.equal((await turnIn(A, 'another-operation')).repeated, true);
  assert.equal((await turnIn(B, 'operation-b')).version, 2);
  await nora('PUT', path, { xml: draft });

  for (const key of ['operation-a', 'another-operation']) {
    assert.deepEqual(await turnIn(project('A', 'redrawn'), key), {
      ok: true, status: 'submitted', awarded: 0, version: 1, repeated: true,
    });
  }
  await turnIn(B, 'operation-a', 409);
  await turnIn(A, {}, 400);
  const review = await teacher('GET', `/api/submissions/${(await mine(nora)).id}`);
  assert.equal(review.versions.length, 2);
  assert.equal(review.version.xml, B);
  assert.equal(review.submission.xml, draft);
  const { points } = await teacher('GET', `/api/classes/${classId}/points`);
  assert.deepEqual(points.filter(p => p.source === 'submission').map(p => p.points), [2]);
  assert.equal((await pol('PUT', path, { xml: B, submit: true, request_id: 'operation-a' })).version, 1);
});

test('a score travels only with the code it was measured on', async () => {
  const app = await startApp();
  const { nora, aid, send, mine } = await classroom(app);
  const check = outputs => nora('POST', `/api/assignments/${aid}/check`, { results: outputs.map((output, id) => ({ id, output })), code: 'x' });

  await send(nora, A, false);
  await check(['step', 'step\nstep']);
  await send(nora, project('A', 'redrawn'), true); // tested, then turned in
  await send(nora, B, true);                       // turned in without testing
  let [v1, v2] = (await mine(nora)).versions;
  assert.deepEqual([v1.tests_passed, v1.tests_total], [2, 2]);
  assert.equal(v2.tests_total, null);

  await check(['step', 'nothing']);                // turned in, tested afterwards
  [v1, v2] = (await mine(nora)).versions;
  assert.deepEqual([v2.tests_passed, v2.tests_total], [1, 2]);
  assert.deepEqual([v1.tests_passed, v1.tests_total], [2, 2], 'version 1 keeps its own score');
});

test('variable values changed by running the program do not lose its score', async () => {
  const { nora, aid, send, mine } = await classroom(await startApp());
  const withValues = (count, items, blocks = 'A') => project(`${blocks}<variables><variable name="count"><l>${count}</l></variable>`
    + `<variable name="f"><context><variables><variable name="n"><l>${count}</l></variable></variables></context></variable>`
    + `<variable name="items">${items}</variable><variable name="empty"/></variables>`);
  const before = withValues(0, '<l>0</l>'), after = withValues(2, '<list id="9"><item><l>2</l></item></list>');
  const saved = await send(nora, before, false);
  await nora('POST', `/api/assignments/${aid}/check`, {
    results: [{ id: 0, output: 'step' }, { id: 1, output: 'step\nstep' }], project_hash: saved.project_hash,
  });
  await send(nora, after, true);
  await send(nora, withValues(2, '<l>0</l>', 'B'), true); // different blocks: no score travels
  const [v1, v2] = (await mine(nora)).versions;
  assert.equal(v1.tests_passed, 2);
  assert.equal(v2.tests_total, null);
});

test('outputs from an older draft do not score the current delivery', async () => {
  const { nora, aid, send, mine } = await classroom(await startApp());
  const savedA = await send(nora, A, false);
  assert.match(savedA.project_hash, /^[a-f0-9]{64}$/);
  const savedB = await send(nora, B, false);
  await send(nora, B, true);
  const check = project_hash => nora('POST', `/api/assignments/${aid}/check`, {
    results: [{ id: 0, output: 'step' }, { id: 1, output: 'step\nstep' }], project_hash,
  });
  assert.equal((await check(savedA.project_hash)).results.length, 2);
  assert.equal((await mine(nora)).versions[0].tests_total, null);
  await check(savedB.project_hash);
  assert.equal((await mine(nora)).versions[0].tests_passed, 2);
});

test('the type of a project only changes while it is empty', async () => {
  const { teacher, nora, classId, aid, send } = await classroom(await startApp());
  const put = (id, body, status) => teacher('PUT', `/api/assignments/${id}`, body, status);
  const modeOf = async id => (await teacher('GET', `/api/assignments/${id}`)).assignment.mode;

  await put(aid, { mode: 'python' });
  await put(aid, { mode: 'terminal' });
  await send(nora, A, false); // a draft is enough
  const { error } = await put(aid, { mode: 'python', description: 'Not saved either' }, 409);
  assert.match(error, /type cannot change/);
  assert.equal(await modeOf(aid), 'terminal');
  await put(aid, { mode: 'terminal', description: 'Read carefully', due_date: '2026-12-01' });

  const { id } = await teacher('POST', `/api/classes/${classId}/assignments`, { title: 'With starter', mode: 'terminal', starter_xml: A });
  await put(id, { mode: 'python' }, 409);
  await put(id, { mode: 'python', starter_xml: '' }, 409);
  assert.equal(await modeOf(id), 'terminal');
});

test('a version belongs to its own work, and drafts can still be commented', async () => {
  const app = await startApp();
  const { teacher, nora, pol, send, mine } = await classroom(app);
  await send(nora, A, true);
  await send(pol, B, false);
  const noraSid = (await mine(nora)).id, polSid = (await mine(pol)).id;
  const noraVersion = (await teacher('GET', `/api/submissions/${noraSid}`)).version.id;

  await teacher('POST', `/api/submissions/${polSid}/review`, { version_id: noraVersion, stars: 1 }, 404);
  await teacher('GET', `/api/submissions/${noraSid}?version=9`, undefined, 404);
  // written about a draft, but turned in meanwhile: rejected instead of landing on the delivery
  await teacher('POST', `/api/submissions/${noraSid}/review`, { draft: true, feedback: 'About the draft' }, 409);
  await pol('GET', `/api/submissions/${noraSid}?version=1`, undefined, 403);

  await teacher('POST', `/api/submissions/${polSid}/review`, { feedback: 'Keep going' });
  const draft = await mine(pol);
  assert.equal(draft.feedback, 'Keep going');
  assert.deepEqual(draft.versions, []);
});

test('a database from before versions keeps what had been turned in', async () => {
  const dataDir = fs.mkdtempSync(path.join(tmp, 'old-'));
  const old = new DatabaseSync(path.join(dataDir, 'snapdojo.db'));
  const salt = 'ab'.repeat(16);
  old.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, role TEXT NOT NULL, name TEXT NOT NULL, email TEXT UNIQUE, pass_hash TEXT,
      login_code TEXT UNIQUE, avatar TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch()));
    CREATE TABLE classes (id INTEGER PRIMARY KEY, teacher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#1d7a5f', created_at INTEGER NOT NULL DEFAULT (unixepoch()));
    CREATE TABLE enrollments (class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (class_id, student_id));
    CREATE TABLE assignments (id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', starter_xml TEXT, reward INTEGER NOT NULL DEFAULT 2,
      due_date TEXT, created_at INTEGER NOT NULL DEFAULT (unixepoch()));
    CREATE TABLE submissions (id INTEGER PRIMARY KEY, assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, xml TEXT, thumbnail TEXT,
      status TEXT NOT NULL DEFAULT 'draft', feedback TEXT, stars INTEGER, updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
      submitted_at INTEGER, UNIQUE (assignment_id, student_id));
    CREATE TABLE posts (id INTEGER PRIMARY KEY, class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, text TEXT NOT NULL,
      submission_id INTEGER REFERENCES submissions(id) ON DELETE SET NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch()));
    INSERT INTO users (id, role, name, email, pass_hash, avatar) VALUES (1, 'teacher', 'T', 'old@example.test',
      '${salt}:${crypto.scryptSync('test-password', salt, 64).toString('hex')}', '1');
    INSERT INTO users (id, role, name, login_code, avatar) VALUES (2, 'student', 'Nora', 'ABCDEF', '2'), (3, 'student', 'Pol', 'GHJKLM', '3'),
      (4, 'student', 'Mar', 'MNPQRS', '4');
    INSERT INTO classes (id, teacher_id, name) VALUES (1, 1, 'Old class');
    INSERT INTO enrollments VALUES (1, 2), (1, 3), (1, 4);
    INSERT INTO assignments (id, class_id, title) VALUES (1, 1, 'Old project');
    INSERT INTO submissions (id, assignment_id, student_id, xml, status, feedback, stars, updated_at, submitted_at)
      VALUES (1, 1, 2, '<old-turned-in/>', 'reviewed', 'Old comment', 2, 1000, 1000), (2, 1, 3, '<old-draft/>', 'draft', NULL, NULL, 1000, NULL),
        (3, 1, 4, '<edited-after-turn-in/>', 'submitted', NULL, NULL, 2000, 1000);
    INSERT INTO posts (class_id, author_id, text, submission_id) VALUES (1, 1, 'Look', 1);
  `);
  old.close();

  for (let start = 0; start < 2; start++) { // the second start must not migrate again
    const app = await startApp(dataDir);
    const teacher = app.client();
    await teacher('POST', '/api/auth/login', { email: 'old@example.test', password: 'test-password' });
    const view = await teacher('GET', '/api/submissions/1');
    assert.equal(view.versions.length, 1);
    assert.equal(view.version.xml, '<old-turned-in/>');
    assert.equal(view.version.feedback, 'Old comment');
    assert.equal(view.version.stars, 2);
    assert.ok(view.version.reviewed_at);
    assert.equal(view.version.rebuilt, 0);
    assert.equal((await teacher('GET', '/api/submissions/3')).version.rebuilt, 1, 'flagged: maybe not what was sent');
    assert.deepEqual((await teacher('GET', '/api/submissions/2')).versions, []);
    const post = (await teacher('GET', '/api/classes/1/posts')).posts[0];
    assert.equal((await teacher('GET', `/api/posts/${post.id}`)).xml, '<old-turned-in/>');
    await app.stop();
  }
});

test('the reference stays with the teacher until published, then sits next to a delivery', async () => {
  const app = await startApp();
  const { teacher, nora, pol, classId, aid, send, mine } = await classroom(app);
  const path = `/api/assignments/${aid}/reference`;
  const REF = project('REFERENCE');
  await send(nora, A, true);

  await teacher('PUT', path, { published: true }, 400);
  await teacher('PUT', path, { xml: REF });
  assert.deepEqual(await teacher('GET', path), { xml: REF, published: false });
  await nora('GET', path, undefined, 404);
  await nora('PUT', path, { published: true }, 403);
  const hidden = await nora('GET', `/api/assignments/${aid}`);
  assert.ok(!JSON.stringify(hidden).includes('REFERENCE'));
  assert.equal(hidden.assignment.reference_published, false);
  const versionId = (await teacher('GET', `/api/submissions/${hidden.submission.id}`)).version.id;
  await nora('PUT', `/api/assignments/${aid}/reflection`, { version_id: versionId, text: 'too soon' }, 404);

  await teacher('PUT', path, { published: true });
  assert.ok(!JSON.stringify(await nora('GET', `/api/assignments/${aid}`)).includes('REFERENCE'), 'only the reference route sends it');
  await pol('GET', path, undefined, 409); // nothing turned in yet
  await send(nora, B, true);
  const seen = await nora('GET', path);
  assert.deepEqual([seen.xml, seen.versions, seen.version.xml], [REF, [1, 2], B]);
  assert.equal((await nora('GET', `${path}?version=1`)).version.xml, A);
  await nora('PUT', `/api/assignments/${aid}/reflection`, { version_id: versionId, text: 'The loop ran one time less' });
  assert.equal((await teacher('GET', `/api/submissions/${(await mine(nora)).id}?version=1`)).version.reflection, 'The loop ran one time less');
  await send(pol, B, true);
  await pol('PUT', `/api/assignments/${aid}/reflection`, { version_id: versionId, text: 'not mine' }, 404);

  const outsider = app.client();
  await outsider('POST', '/api/auth/register', { name: 'Other', email: 'other-ref@example.test', password: 'test-password' });
  await outsider('GET', path, undefined, 403);
  await outsider('PUT', path, { xml: B }, 403);
  await teacher('PUT', `/api/assignments/${aid}`, { mode: 'python' }, 409);

  await teacher('PUT', path, { published: false });
  await nora('GET', path, undefined, 404);
});

test('a private thread belongs to one student and the class teacher, and survives a restart', async () => {
  const app = await startApp();
  const { teacher, nora, pol, classId } = await classroom(app);
  const { students } = await teacher('GET', `/api/classes/${classId}`);
  const noraId = students.find(s => s.name === 'Nora').id;
  const thread = `/api/classes/${classId}/messages/${noraId}`;

  await nora('POST', thread, { text: '   ' }, 400);
  await nora('POST', thread, { text: 'I do not get test 2' });
  assert.equal((await teacher('GET', `/api/classes/${classId}`)).students.find(s => s.id === noraId).wrote, true);
  await teacher('POST', thread, { text: 'Predict it first' });
  const mine = await nora('GET', `/api/classes/${classId}`);
  assert.equal(mine.teacher_wrote, true);
  assert.ok(!mine.students.some(s => 'wrote' in s), 'students learn nothing about other threads');
  assert.equal((await pol('GET', `/api/classes/${classId}`)).teacher_wrote, false);

  const { messages } = await nora('GET', thread);
  assert.deepEqual(messages.map(m => m.text), ['I do not get test 2', 'Predict it first']);
  assert.deepEqual((await teacher('GET', `${thread}?after=${messages[0].id}`)).messages.map(m => m.text), ['Predict it first']);

  await pol('GET', thread, undefined, 403);
  await pol('POST', thread, { text: 'hi' }, 403);
  const other = app.client();
  await other('POST', '/api/auth/register', { name: 'Other', email: 'other-chat@example.test', password: 'test-password' });
  await other('GET', thread, undefined, 403);
  await other('POST', thread, { text: 'hi' }, 403);
  await app.client()('GET', thread, undefined, 401);
  // the id of a student from somewhere else does not open a thread in this class
  const { id: otherClass } = await other('POST', '/api/classes', { name: 'Other' });
  await other('GET', `/api/classes/${otherClass}/messages/${noraId}`, undefined, 404);

  await app.stop();
  const restarted = await startApp(app.dataDir);
  const again = restarted.client();
  await again('POST', '/api/auth/login', { email: (await teacherEmail(restarted.dataDir)), password: 'test-password' });
  assert.equal((await again('GET', thread)).messages.length, 2);
});

function teacherEmail(dataDir) {
  const db = new DatabaseSync(path.join(dataDir, 'snapdojo.db'), { readOnly: true });
  try { return db.prepare("SELECT email FROM users WHERE id = (SELECT MIN(id) FROM users WHERE role = 'teacher')").get().email; }
  finally { db.close(); }
}
