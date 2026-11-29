// AH-04: every class route against the wrong accounts, plus the confirmed defects.
// Run from the repository root: node --test snapdojo/test/permisos-rutas.test.js
// The last tests cover the four defects fixed by AH-07 and the pilot rules.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aula-permisos-'));
let server, provider, base;
const pilots = [];

function client() {
  let cookie = '';
  return async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
}
async function ok(as, method, url, body) {
  const r = await as(method, url, body);
  assert.equal(r.status, 200, `${method} ${url}: ${r.body.error}`);
  return r.body;
}
async function studentLogin(code) {
  const as = client();
  await ok(as, 'POST', '/api/auth/student', { code });
  return as;
}

// a simulated model, so that hints and a class analysis exist to be protected
const MODEL = {
  hint: { hint: 'Count the repetitions.', experiment: '', concept: 'loops' },
  diagnosis: { misconception: 'm', concept: 'c', explanation: 'e', evidence: '', trajectory: '', confidence: 'low' },
  class_pulse: { observations: [], groups: [{ title: 't', concept: 'c', summary: 's', students: ['S1'], helpers: [],
    example: '', questions: ['q'], options: ['o'] }] },
};

const TESTS = [{ input: '1', expected: 'step', public: true }, { input: '2', expected: 'SECRET-OUTPUT', public: false }];

// teacher + class + two students + one of everything a class can own
async function classroom(label) {
  const teacher = client();
  await ok(teacher, 'POST', '/api/auth/register', { name: `Teacher ${label}`, email: `${label}@example.test`, password: 'test-password' });
  const c = (await ok(teacher, 'POST', '/api/classes', { name: `Class ${label}` })).id;
  const { students } = await ok(teacher, 'POST', `/api/classes/${c}/students`, { names: [`${label} one`, `${label} two`] });
  const [one, two] = await Promise.all(students.map(s => studentLogin(s.login_code)));
  const aid = (await ok(teacher, 'POST', `/api/classes/${c}/assignments`,
    { title: 'Loop', mode: 'terminal', tests: TESTS, hint_level: 2 })).id;
  const py = (await ok(teacher, 'POST', `/api/classes/${c}/assignments`, { title: 'Bugs', mode: 'python', tests: TESTS })).id;
  await ok(teacher, 'PUT', `/api/assignments/${py}/bugs`, { solution: 'SECRET-SOLUTION', variants: [{ title: 'b', code: 'print()' }] });

  await ok(one, 'PUT', `/api/assignments/${aid}/submission`, { xml: `<draft owner="${label} one"/>`, submit: true });
  await ok(one, 'POST', `/api/assignments/${aid}/check`, { code: 'code', results: [{ id: 0, output: '' }, { id: 1, output: '' }] });
  const hintId = (await ok(one, 'POST', `/api/assignments/${aid}/hint`)).hint.id;
  const insightId = (await ok(teacher, 'POST', `/api/assignments/${aid}/pulse/analyze`)).insight.id;
  const sid = (await ok(teacher, 'GET', `/api/assignments/${aid}`)).submissions.find(s => s.id).id;
  await ok(teacher, 'POST', `/api/submissions/${sid}/review`, { stars: 2, feedback: `feedback ${label}`, share: true });

  const cls = await ok(teacher, 'GET', `/api/classes/${c}`);
  const posts = (await ok(teacher, 'GET', `/api/classes/${c}/posts`)).posts;
  const attempt = (await ok(teacher, 'GET', `/api/assignments/${aid}/attempts`)).attempts[0].id;
  const point = (await ok(teacher, 'GET', `/api/classes/${c}/points`)).points[0].id;
  return { teacher, one, two, c, aid, py, sid, hintId, insightId, attempt, point, students,
    behavior: cls.behaviors[0].id, post: posts.find(p => p.submission_id).id };
}

// everything the owner teacher can see: a rejected request must leave it untouched
async function snapshot(r) {
  const urls = [`/api/classes/${r.c}`, `/api/classes/${r.c}/posts`, `/api/classes/${r.c}/points`, `/api/assignments/${r.aid}`,
    `/api/assignments/${r.aid}/attempts`, `/api/assignments/${r.aid}/hints`, `/api/assignments/${r.aid}/pulse`,
    `/api/assignments/${r.py}/bugs`, `/api/submissions/${r.sid}`];
  return Promise.all(urls.map(u => ok(r.teacher, 'GET', u)));
}

// every route that touches something owned by a class
function classRoutes(r) {
  const c = `/api/classes/${r.c}`, a = `/api/assignments/${r.aid}`, py = `/api/assignments/${r.py}`, s = `/api/submissions/${r.sid}`;
  const teacherOnly = [
    ['PATCH', c, { name: 'taken' }], ['DELETE', c],
    ['POST', `${c}/students`, { names: ['intruder'] }],
    ['PATCH', `${c}/students/${r.students[0].id}`, { resetCode: true, name: 'taken' }],
    ['DELETE', `${c}/students/${r.students[0].id}`],
    ['POST', `${c}/behaviors`, { name: 'x', points: 5 }], ['DELETE', `${c}/behaviors/${r.behavior}`],
    ['POST', `${c}/points`, { behaviorId: r.behavior, studentIds: [r.students[0].id] }], ['DELETE', `${c}/points/${r.point}`],
    ['POST', `${c}/posts`, { text: 'spam' }], ['DELETE', `${c}/posts/${r.post}`],
    ['POST', `${c}/assignments`, { title: 'intruder' }],
    ['PUT', a, { title: 'taken', hint_level: 0 }], ['DELETE', a],
    ['GET', `${a}/attempts`], ['GET', `/api/attempts/${r.attempt}`],
    ['GET', `${a}/pulse`], ['POST', `${a}/pulse/analyze`], ['POST', `/api/insights/${r.insightId}/verdict`, { group: 0, verdict: 'agree' }],
    ['GET', `${py}/bugs`], ['POST', `${py}/bugs/propose`, { solution: 'x' }], ['POST', `${py}/bugs/check`, { code: 'print()' }],
    ['PUT', `${py}/bugs`, { solution: 'x', variants: [] }],
    ['POST', `${s}/sync`], ['POST', `${s}/review`, { stars: 0, feedback: 'taken' }],
  ];
  const members = [
    ['GET', c], ['GET', `${c}/points`], ['GET', `${c}/posts`], ['GET', `/api/posts/${r.post}`],
    ['GET', a], ['GET', `${a}/project`], ['GET', `${a}/sync`], ['GET', `${a}/hints`], ['POST', `${a}/hint`],
    ['PUT', `${a}/submission`, { xml: '<intruder/>', submit: true }],
    ['POST', `${a}/check`, { results: [{ id: 0, output: 'step' }] }],
  ];
  return { teacherOnly, members, ownWork: [['GET', s]] };
}

async function assertAll(as, who, routes, status) {
  for (const [method, url, body] of routes) {
    const r = await as(method, url, body);
    assert.equal(r.status, status, `${who}: ${method} ${url} -> ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  }
}

let A, B;
before(async () => {
  provider = http.createServer((req, res) => {
    let raw = '';
    req.on('data', d => { raw += d; });
    req.on('end', () => {
      const name = JSON.parse(raw).response_format.json_schema.name;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(MODEL[name]) } }] }));
    });
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  // the server only checks that these files exist; no editor is needed to exercise the API
  for (const f of ['snap/src/gui.js', 'jslogo/logo.js']) {
    fs.mkdirSync(path.dirname(path.join(tmp, f)), { recursive: true });
    fs.writeFileSync(path.join(tmp, f), '');
  }
  server = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: '0', SNAPDOJO_HOST: '127.0.0.1', DATA_DIR: path.join(tmp, 'data'), SNAP_DIR: path.join(tmp, 'snap'),
      JSLOGO_DIR: path.join(tmp, 'jslogo'), OPENAI_API_KEY: 'test-key', OPENAI_BASE_URL: `http://127.0.0.1:${provider.address().port}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  base = await new Promise((resolve, reject) => {
    const read = d => { log += d; const m = /running at (http:\S+)/.exec(log); if (m) resolve(m[1]); };
    server.stdout.on('data', read);
    server.stderr.on('data', read);
    server.on('exit', () => reject(new Error(`server did not start:\n${log}`)));
  });
  A = await classroom('a');
  B = await classroom('b');
});
after(() => {
  server?.kill();
  pilots.forEach(p => p.kill());
  provider?.close();
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (_) {} // Windows may still hold the db
});

test('anonymous visitors are rejected from every class route', async () => {
  const before = await snapshot(A);
  const r = classRoutes(A);
  await assertAll(client(), 'anonymous', [...r.teacherOnly, ...r.members, ...r.ownWork, ['GET', '/api/classes'],
    ['POST', '/api/classes', { name: 'x' }], ['POST', `/api/hints/${A.hintId}/rate`, { helpful: true }]], 401);
  assert.deepEqual(await snapshot(A), before);
});

test('the other teacher and the other students cannot read or change a class', async () => {
  const before = await snapshot(A);
  const r = classRoutes(A);
  const all = [...r.teacherOnly, ...r.members, ...r.ownWork];
  await assertAll(B.teacher, 'other teacher', all, 403);
  await assertAll(B.one, 'other student', all, 403);
  await assertAll(B.teacher, 'other teacher', [['POST', `/api/hints/${A.hintId}/rate`, { helpful: false }]], 403);
  await assertAll(B.one, 'other student', [['POST', `/api/hints/${A.hintId}/rate`, { helpful: false }]], 404);
  assert.deepEqual(await snapshot(A), before);
});

test('ids from another class do nothing when sent through your own class', async () => {
  const before = await snapshot(A);
  const own = `/api/classes/${B.c}`, sid = A.students[0].id;
  await assertAll(B.teacher, 'teacher B', [
    ['PATCH', `${own}/students/${sid}`, { resetCode: true }], ['DELETE', `${own}/students/${sid}`],
    ['POST', `${own}/points`, { behaviorId: B.behavior, studentIds: [sid] }],
    ['POST', `${own}/points`, { behaviorId: A.behavior, studentIds: [B.students[0].id] }],
  ], 404);
  // these answer 200 because the delete is scoped to the class in the url: nothing of class A may disappear
  for (const url of [`${own}/behaviors/${A.behavior}`, `${own}/points/${A.point}`, `${own}/posts/${A.post}`]) await B.teacher('DELETE', url);
  assert.deepEqual(await snapshot(A), before);
  assert.deepEqual((await ok(B.teacher, 'GET', '/api/classes')).classes.map(c => c.id), [B.c]);
  assert.deepEqual((await ok(B.one, 'GET', '/api/classes')).classes.map(c => c.id), [B.c]);
});

test('a student cannot use teacher routes or see a classmate\'s work', async () => {
  const before = await snapshot(A);
  const r = classRoutes(A);
  await assertAll(A.two, 'classmate', [...r.teacherOnly, ...r.ownWork, ['POST', '/api/classes', { name: 'x' }]], 403);
  await assertAll(A.two, 'classmate', [['POST', `/api/hints/${A.hintId}/rate`, { helpful: false }]], 404);
  assert.deepEqual(await snapshot(A), before);

  const assignment = await ok(A.two, 'GET', `/api/assignments/${A.aid}`);
  assert.equal(assignment.submissions, undefined);
  assert.equal(assignment.submission, null);
  assert.deepEqual((await ok(A.two, 'GET', `/api/assignments/${A.aid}/hints`)).hints, []);
  assert.doesNotMatch(JSON.stringify(await ok(A.two, 'GET', `/api/assignments/${A.aid}/project`)), /a one/);
  const points = (await ok(A.two, 'GET', `/api/classes/${A.c}/points?student=${A.students[0].id}`)).points;
  assert.ok(points.every(p => p.student_id === A.students[1].id));
  assert.ok((await ok(A.two, 'GET', `/api/classes/${A.c}`)).students.every(s => s.login_code === undefined));

  // saving a draft only ever writes the caller's own work
  await ok(A.two, 'PUT', `/api/assignments/${A.aid}/submission`, { xml: '<two/>' });
  assert.match((await ok(A.one, 'GET', `/api/assignments/${A.aid}/project`)).xml, /a one/);
});

test('the owners keep access, and students never receive private answers', async () => {
  const own = await ok(A.one, 'GET', `/api/submissions/${A.sid}`);
  assert.equal(own.submission.feedback, 'feedback a');
  for (const url of [`/api/assignments/${A.aid}`, `/api/submissions/${A.sid}`, `/api/assignments/${A.aid}/hints`])
    assert.doesNotMatch(JSON.stringify(await ok(A.one, 'GET', url)), /SECRET-OUTPUT/, url);
  assert.doesNotMatch(JSON.stringify(await ok(A.one, 'GET', `/api/assignments/${A.py}`)), /SECRET-SOLUTION|SECRET-OUTPUT/);
  await snapshot(A); // every teacher view still answers 200
});

// ---------------------------------------------------------------- fixed by AH-07
test('a removed student\'s session does not become someone else\'s', async () => {
  const { students: [gone] } = await ok(A.teacher, 'POST', `/api/classes/${A.c}/students`, { name: 'leaving' });
  const old = await studentLogin(gone.login_code);
  await ok(A.teacher, 'DELETE', `/api/classes/${A.c}/students/${gone.id}`);
  const { students: [arrived] } = await ok(B.teacher, 'POST', `/api/classes/${B.c}/students`, { name: 'arriving' });
  assert.equal(arrived.id, gone.id, 'the id really is reused');
  assert.equal((await ok(old, 'GET', '/api/me')).user, null);
});

test('resetting a login code closes the sessions opened with the old one', async () => {
  const { students: [s] } = await ok(A.teacher, 'POST', `/api/classes/${A.c}/students`, { name: 'shared code' });
  const old = await studentLogin(s.login_code);
  await ok(A.teacher, 'PATCH', `/api/classes/${A.c}/students/${s.id}`, { resetCode: true });
  assert.equal((await old('GET', `/api/classes/${A.c}`)).status, 401);
  const fresh = (await ok(A.teacher, 'GET', `/api/classes/${A.c}`)).students.find(x => x.id === s.id).login_code;
  await ok(await studentLogin(fresh), 'GET', `/api/classes/${A.c}`);
});

test('a rejected points request awards nothing', async () => {
  const before = (await ok(A.teacher, 'GET', `/api/classes/${A.c}/points`)).points.length;
  const r = await A.teacher('POST', `/api/classes/${A.c}/points`, { behaviorId: A.behavior, studentIds: [A.students[0].id, B.students[0].id] });
  assert.equal(r.status, 404);
  assert.equal((await ok(A.teacher, 'GET', `/api/classes/${A.c}/points`)).points.length, before);
});

// a second server with the pilot settings; the main one above behaves like the local demo
async function pilot(env) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: '0', SNAPDOJO_HOST: '127.0.0.1', DATA_DIR: fs.mkdtempSync(path.join(tmp, 'pilot-')),
      SNAP_DIR: path.join(tmp, 'snap'), JSLOGO_DIR: path.join(tmp, 'jslogo'), AULA_PILOT: '1', TEACHER_SIGNUP_CODE: '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  pilots.push(child);
  let log = '';
  const url = await new Promise((resolve, reject) => {
    const read = d => { log += d; const m = /running at (http:\S+)/.exec(log); if (m) resolve(m[1]); };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('exit', () => reject(new Error(`server did not start:\n${log}`)));
  });
  let cookie = '';
  return async (method, route, body) => {
    const res = await fetch(url + route, { method, headers: { 'content-type': 'application/json', cookie },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json(), cookie: set };
  };
}
const teacherForm = { name: 'T', email: 'pilot@example.test', password: 'test-password' };

test('a pilot without an invitation code accepts no new teachers', async () => {
  const as = await pilot();
  assert.equal((await as('GET', '/api/me')).body.signup, 'closed');
  assert.equal((await as('POST', '/api/auth/register', teacherForm)).status, 403);
  assert.equal((await as('POST', '/api/auth/register', { ...teacherForm, code: '' })).status, 403);
});

test('a pilot needs the invitation code, marks cookies Secure and keeps Bug Hunt off', async () => {
  const as = await pilot({ TEACHER_SIGNUP_CODE: 'invite-123' });
  assert.equal((await as('GET', '/api/me')).body.signup, 'code');
  assert.equal((await as('POST', '/api/auth/register', teacherForm)).status, 403);
  assert.equal((await as('POST', '/api/auth/register', { ...teacherForm, code: 'invite-12' })).status, 403);
  const created = await as('POST', '/api/auth/register', { ...teacherForm, code: 'invite-123' });
  assert.equal(created.status, 200);
  assert.match(created.cookie, /; Secure/);

  const c = (await as('POST', '/api/classes', { name: 'Pilot' })).body.id;
  const py = (await as('POST', `/api/classes/${c}/assignments`, { title: 'Bugs', mode: 'python', tests: TESTS })).body.id;
  for (const [method, route, body] of [['GET', 'bugs'], ['POST', 'bugs/check', { code: 'print(1)' }],
    ['POST', 'bugs/propose', { solution: 'print(1)' }], ['PUT', 'bugs', { variants: [] }]])
    assert.equal((await as(method, `/api/assignments/${py}/${route}`, body)).status, 403, `${method} ${route}`);
});
