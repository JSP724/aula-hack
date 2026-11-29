// AH-02: graded hints and the class pulse, driven through the public routes with a simulated model provider.
// Run from the repository root: node --test snapdojo/test/ia.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aula-ia-'));
const servers = [];
let provider;      // fake OpenAI
let reply;         // (schemaName, userPrompt) -> {status, body} for the next provider calls
const calls = [];  // every prompt the server sent to the model

// ---------------------------------------------------------------- fake provider
const content = value => ({ status: 200, body: { choices: [{ message: { content: JSON.stringify(value) } }] } });
const HINT = { hint: 'What do you see when only one step is requested?', experiment: 'Predict the count, then run it.', concept: 'loop bounds' };
const DIAGNOSIS = { misconception: 'The loop runs one time fewer than asked', concept: 'loop bounds',
  explanation: 'Believes the count excludes the last step.', evidence: 'repeat (steps - 1)', trajectory: '', confidence: 'high' };
function wellBehaved(name, user) {
  if (name === 'hint') return content(HINT);
  if (name === 'diagnosis') return content(DIAGNOSIS);
  const labels = [...user.matchAll(/^(S\d+) \[(?!SOLVED)/gm)].map(m => m[1]);
  return content({ observations: ['Most of the class stops one step early.'], groups: [{ title: 'The last step is left out',
    concept: 'loop bounds', summary: 'They repeat one time fewer.', students: labels, helpers: [], example: 'repeat (n - 1)',
    questions: ['How many times does it repeat for 1?'], options: ['Predict-the-output warm up'] }] });
}

// ---------------------------------------------------------------- app under test
async function startApp(env = {}) {
  const dir = fs.mkdtempSync(path.join(tmp, 'run-'));
  // the server only checks that these files exist; no editor is needed to exercise the API
  for (const f of ['snap/src/gui.js', 'jslogo/logo.js']) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), '');
  }
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: '0', SNAPDOJO_HOST: '127.0.0.1', DATA_DIR: path.join(dir, 'data'),
      SNAP_DIR: path.join(dir, 'snap'), JSLOGO_DIR: path.join(dir, 'jslogo'), OPENAI_API_KEY: '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  servers.push(child);
  let log = '';
  const base = await new Promise((resolve, reject) => {
    const read = d => { log += d; const m = /running at (http:\S+)/.exec(log); if (m) resolve(m[1]); };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('exit', () => reject(new Error(`server did not start:\n${log}`)));
  });
  const client = () => {
    let cookie = '';
    return async (method, url, body) => {
      const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie },
        body: body === undefined ? undefined : JSON.stringify(body) });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: res.status, body: await res.json() };
    };
  };
  return { client };
}

// a teacher, the demo loop exercise (one hidden test) and two students with fictional names
const TESTS = [
  { input: '1', expected: 'step', public: true },
  { input: '3', expected: 'step\nstep\nstep', public: true },
  { input: '4', expected: 'HIDDEN-ANSWER-42', public: false },
];
const OFF_BY_ONE = 'repeat (steps - 1):\n    print("step")';
let seq = 0;
async function classroom(app, { hintLevel = 2 } = {}) {
  const teacher = app.client();
  await teacher('POST', '/api/auth/register', { name: 'Teacher', email: `t${++seq}@example.test`, password: 'test-password' });
  const { body: { id: classId } } = await teacher('POST', '/api/classes', { name: 'Lab' });
  const { body: { students } } = await teacher('POST', `/api/classes/${classId}/students`, { names: ['Noraquist', 'Polwarth'] });
  const { body: { id: aid } } = await teacher('POST', `/api/classes/${classId}/assignments`,
    { title: 'The missing repetition', description: 'Print step once per step.', mode: 'terminal', tests: TESTS, hint_level: hintLevel });
  const [nora, pol] = await Promise.all(students.map(async s => {
    const as = app.client();
    await as('POST', '/api/auth/student', { code: s.login_code });
    as.id = s.id;
    return as;
  }));
  return { teacher, nora, pol, aid };
}
// what the student's editor does: save the project, then send the outputs to be checked
async function run(student, aid, code, outputs = ['', 'step\nstep', 'nothing']) {
  await student('PUT', `/api/assignments/${aid}/submission`, { xml: `<project>${code}</project>` });
  const results = outputs.map((output, id) => ({ id, output })).filter(r => r.output !== null);
  return student('POST', `/api/assignments/${aid}/check`, { code, results });
}
const askHint = (student, aid) => student('POST', `/api/assignments/${aid}/hint`);

before(async () => {
  provider = http.createServer((req, res) => {
    let raw = '';
    req.on('data', d => { raw += d; });
    req.on('end', () => {
      const sent = JSON.parse(raw);
      const name = sent.response_format.json_schema.name;
      const [system, user] = sent.messages.map(m => m.content);
      calls.push({ name, system, user });
      const out = reply(name, user);
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out.body));
    });
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
});
after(() => {
  for (const child of servers) child.kill();
  provider.close();
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (_) {} // Windows may still hold the db
});
const withProvider = () => startApp({ OPENAI_API_KEY: 'test-key', OPENAI_BASE_URL: `http://127.0.0.1:${provider.address().port}` });

// ---------------------------------------------------------------- tests
test('hints follow the teacher ceiling and the history, and never carry names or hidden answers', async () => {
  const app = await withProvider();
  const { teacher, nora, aid } = await classroom(app, { hintLevel: 2 });
  reply = wellBehaved; calls.length = 0;

  assert.equal((await askHint(nora, aid)).status, 409, 'needs a run first');
  await run(nora, aid, OFF_BY_ONE);
  const first = await askHint(nora, aid);
  assert.equal(first.status, 200);
  assert.equal(first.body.hint.level, 1);
  assert.equal(first.body.hint.experiment, '', 'a nudge carries no experiment');

  assert.equal((await askHint(nora, aid)).status, 409, 'same run');
  await run(nora, aid, OFF_BY_ONE);
  assert.equal((await askHint(nora, aid)).status, 409, 'new run, same code');
  await run(nora, aid, OFF_BY_ONE + '\n# changed');
  const second = await askHint(nora, aid);
  assert.equal(second.body.hint.level, 2);
  assert.match(calls.at(-1).user, /Hints already given[\s\S]*only one step is requested/);
  assert.match(calls.at(-1).user, /# changed/, 'uses the latest attempt');

  await run(nora, aid, OFF_BY_ONE + '\n# again');
  assert.equal((await askHint(nora, aid)).body.hint.level, 2, 'never above the teacher ceiling');
  await teacher('PUT', `/api/assignments/${aid}`, { hint_level: 0 });
  await run(nora, aid, OFF_BY_ONE + '\n# off');
  assert.equal((await askHint(nora, aid)).status, 409, 'teacher turned hints off');

  for (const c of calls) {
    assert.doesNotMatch(c.user, /Noraquist|Polwarth/);
    assert.doesNotMatch(c.user, /HIDDEN-ANSWER-42/);
  }
});

test('the hint level only goes back to 1 when a full run improves', async () => {
  const app = await withProvider();
  const { nora, aid } = await classroom(app, { hintLevel: 3 });
  reply = wellBehaved;

  await run(nora, aid, OFF_BY_ONE, ['step', 'x', 'x']);                 // full run 1/3
  await run(nora, aid, OFF_BY_ONE + '\n# a', [null, 'wrong', null]);    // single failing test 0/1
  assert.equal((await askHint(nora, aid)).body.hint.level, 1);
  await run(nora, aid, OFF_BY_ONE + '\n# b', ['step', 'x', 'x']);       // full run still 1/3: no progress
  assert.equal((await askHint(nora, aid)).body.hint.level, 2);
  await run(nora, aid, OFF_BY_ONE + '\n# c', ['step', null, null]);     // the run tests pass, not a full run
  assert.equal((await askHint(nora, aid)).status, 409, 'asked to run every test');
  await run(nora, aid, OFF_BY_ONE + '\n# d', ['step', 'step\nstep\nstep', 'x']); // full run 2/3: progress
  assert.equal((await askHint(nora, aid)).body.hint.level, 1);
});

test('a hint that states a hidden expected output is not shown or stored', async () => {
  const app = await withProvider();
  const { nora, aid } = await classroom(app);
  await run(nora, aid, OFF_BY_ONE);
  reply = (name, user) => name === 'hint' ? content({ ...HINT, hint: 'Your program should print hidden-answer-42 here.' }) : wellBehaved(name, user);
  const blocked = await askHint(nora, aid);
  assert.equal(blocked.status, 502);
  assert.doesNotMatch(JSON.stringify(blocked.body), /hidden-answer-42/i);
  assert.equal((await nora('GET', `/api/assignments/${aid}/hints`)).body.hints.length, 0);

  // a longer word on the student's screen does not make the answer public
  await run(nora, aid, OFF_BY_ONE + '\n# hidden-answer-420');
  assert.equal((await askHint(nora, aid)).status, 502);

  // naming what the student can already see is fine
  reply = (name, user) => name === 'hint' ? content({ ...HINT, hint: 'Count how many times step appears.' }) : wellBehaved(name, user);
  assert.equal((await askHint(nora, aid)).status, 200);
});

test('provider failures give a clear 502 and leave the activity working', async () => {
  const app = await withProvider();
  const { teacher, nora, pol, aid } = await classroom(app);
  await run(nora, aid, OFF_BY_ONE);
  await run(pol, aid, OFF_BY_ONE);
  const failures = {
    'server error': () => ({ status: 500, body: { error: { message: 'boom' } } }),
    'refusal without content': () => ({ status: 200, body: { choices: [{ message: { content: null, refusal: 'no' } }] } }),
    'text that is not JSON': () => ({ status: 200, body: { choices: [{ message: { content: 'sorry' } }] } }),
    'JSON missing the fields': () => content({}),
    'null body': () => ({ status: 200, body: null }),
  };
  for (const [kind, answer] of Object.entries(failures)) {
    reply = answer;
    assert.equal((await askHint(nora, aid)).status, 502, `hint: ${kind}`);
    assert.equal((await teacher('POST', `/api/assignments/${aid}/pulse/analyze`)).status, 502, `analysis: ${kind}`);
  }
  // nothing broken was cached: the same runs are diagnosed once the provider recovers
  reply = wellBehaved; calls.length = 0;
  const ok = await teacher('POST', `/api/assignments/${aid}/pulse/analyze`);
  assert.equal(ok.status, 200);
  assert.equal(calls.filter(c => c.name === 'diagnosis').length, 2);
  assert.equal(ok.body.insight.diagnosed, 2);

  assert.equal((await run(nora, aid, OFF_BY_ONE)).status, 200);
  assert.equal((await nora('PUT', `/api/assignments/${aid}/submission`, { xml: '<p/>', submit: true })).body.status, 'submitted');
  assert.equal((await teacher('GET', `/api/assignments/${aid}/attempts`)).status, 200);
});

test('an unreachable provider is a 502, not a server error', async () => {
  const closed = http.createServer();
  await new Promise(resolve => closed.listen(0, '127.0.0.1', resolve));
  const { port } = closed.address();
  await new Promise(resolve => closed.close(resolve));
  const app = await startApp({ OPENAI_API_KEY: 'test-key', OPENAI_BASE_URL: `http://127.0.0.1:${port}` });
  const { teacher, nora, aid } = await classroom(app);
  await run(nora, aid, OFF_BY_ONE);
  assert.equal((await askHint(nora, aid)).status, 502);
  assert.equal((await teacher('POST', `/api/assignments/${aid}/pulse/analyze`)).status, 502);
});

test('invalid field types and nested values are rejected before they reach the classroom', async () => {
  const { teacher, nora, pol, aid } = await classroom(await withProvider());
  await run(nora, aid, OFF_BY_ONE);
  await run(pol, aid, OFF_BY_ONE);
  const pulse = `/api/assignments/${aid}/pulse`;

  reply = (name, user) => name === 'hint' ? content({ ...HINT, hint: { text: HINT.hint } }) : wellBehaved(name, user);
  assert.equal((await askHint(nora, aid)).status, 502);
  assert.deepEqual((await nora('GET', `/api/assignments/${aid}/hints`)).body.hints, []);

  reply = (name, user) => name === 'diagnosis' ? content({ ...DIAGNOSIS, confidence: 'certain' }) : wellBehaved(name, user);
  assert.equal((await teacher('POST', `${pulse}/analyze`)).status, 502);

  for (const groups of [{}, [null], [{ title: 'Missing required fields' }]]) {
    reply = (name, user) => name === 'class_pulse' ? content({ observations: [], groups }) : wellBehaved(name, user);
    assert.equal((await teacher('POST', `${pulse}/analyze`)).status, 502);
    assert.equal((await teacher('GET', pulse)).body.insight, null);
  }

  assert.equal((await run(nora, aid, OFF_BY_ONE)).status, 200);
  assert.equal((await nora('PUT', `/api/assignments/${aid}/submission`, { xml: '<p/>', submit: true })).body.status, 'submitted');
  assert.equal((await teacher('GET', `/api/assignments/${aid}/attempts`)).status, 200);

  reply = wellBehaved;
  assert.equal((await askHint(nora, aid)).status, 200);
  const recovered = await teacher('POST', `${pulse}/analyze`);
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.insight.groups.length, 1);
  assert.deepEqual(recovered.body.insight.groups[0].students.toSorted(), [nora.id, pol.id].toSorted());
});

test('the pulse groups the shared loop mistake and the teacher decides', async () => {
  const app = await withProvider();
  const { teacher, nora, pol, aid } = await classroom(app);
  await run(nora, aid, OFF_BY_ONE);
  await run(pol, aid, OFF_BY_ONE);
  reply = wellBehaved; calls.length = 0;

  const { body: { insight } } = await teacher('POST', `/api/assignments/${aid}/pulse/analyze`);
  assert.equal(insight.groups.length, 1);
  assert.deepEqual([...insight.groups[0].students].sort(), [nora.id, pol.id].sort());
  assert.equal(insight.groups[0].verdict, null, 'no decision taken for the teacher');
  assert.deepEqual(insight.observations, ['Most of the class stops one step early.']);
  for (const c of calls) assert.doesNotMatch(c.user, /Noraquist|Polwarth/);

  assert.equal((await teacher('POST', `/api/insights/${insight.id}/verdict`, { group: 0, verdict: 'disagree' })).status, 200);
  assert.equal((await teacher('GET', `/api/assignments/${aid}/pulse`)).body.insight.groups[0].verdict, 'disagree');
});

test('struggling students the analysis leaves out are still named to the teacher', async () => {
  const app = await withProvider();
  const { teacher, nora, pol, aid } = await classroom(app);
  await run(nora, aid, OFF_BY_ONE);
  await run(pol, aid, OFF_BY_ONE + '\n# pol');
  // the diagnosis of one student fails, the other is grouped
  reply = (name, user) => name === 'diagnosis' && user.includes('# pol') ? { status: 500, body: {} } : wellBehaved(name, user);
  const { body: { insight } } = await teacher('POST', `/api/assignments/${aid}/pulse/analyze`);
  assert.deepEqual(insight.groups[0].students, [nora.id]);
  const note = insight.observations.at(-1);
  const label = /\bS\d+\b/.exec(note)?.[0];
  assert.equal(insight.labels[label], pol.id, note);
});

test('without a key, tests, history, turning in and review still work', async () => {
  const app = await startApp();
  const { teacher, nora, aid } = await classroom(app);
  assert.equal((await run(nora, aid, OFF_BY_ONE)).status, 200);
  assert.equal((await nora('GET', `/api/assignments/${aid}/hints`)).body.status.available, false);
  assert.equal((await askHint(nora, aid)).status, 409);
  assert.equal((await teacher('POST', `/api/assignments/${aid}/pulse/analyze`)).status, 503);
  assert.equal((await teacher('GET', `/api/assignments/${aid}/pulse`)).body.students.length, 2);
  assert.equal((await teacher('GET', `/api/assignments/${aid}/attempts`)).body.attempts.length, 1);
  assert.equal((await nora('PUT', `/api/assignments/${aid}/submission`, { xml: '<p/>', submit: true })).body.status, 'submitted');
  const sid = (await teacher('GET', `/api/assignments/${aid}`)).body.submissions.find(s => s.id).id;
  assert.equal((await teacher('POST', `/api/submissions/${sid}/review`, { stars: 2, feedback: 'Look at the count.' })).status, 200);
});

test('editing the tests makes current progress wait for a new run', async () => {
  const app = await withProvider();
  const { teacher, nora, pol, aid } = await classroom(app);
  const solving = ['step', 'step\nstep\nstep', 'HIDDEN-ANSWER-42'];
  const current = async () => (await nora('GET', `/api/assignments/${aid}`)).body;
  const pulseOf = async () => (await teacher('GET', `/api/assignments/${aid}/pulse`)).body;
  const statusOf = async s => (await pulseOf()).students.find(x => x.id === s.id).status;

  await run(nora, aid, OFF_BY_ONE, solving);
  await nora('PUT', `/api/assignments/${aid}/submission`, { xml: `<project>${OFF_BY_ONE}</project>`, submit: true });
  await run(pol, aid, OFF_BY_ONE);
  await askHint(pol, aid);
  assert.equal((await teacher('POST', `/api/assignments/${aid}/pulse/analyze`)).status, 200);
  const stale = (await current()).assignment.tests_rev;

  // title, instructions and visibility leave the results alone
  await teacher('PUT', `/api/assignments/${aid}`, { title: 'Renamed', description: 'New words', tests: TESTS.map(t => ({ ...t, public: true })) });
  assert.equal((await current()).submission.tests_passed, 3);
  assert.equal(await statusOf(nora), 'solved');

  // same number of cases, other order
  await teacher('PUT', `/api/assignments/${aid}`, { tests: [TESTS[1], TESTS[0], TESTS[2]] });
  const after = await current();
  assert.equal(after.submission.tests_passed, null);
  assert.equal(after.submission.versions[0].tests_passed, 3, 'the delivery keeps its score');
  assert.equal(await statusOf(nora), 'not_started');
  assert.deepEqual((await pulseOf()).tests.map(t => t.tried), [0, 0, 0]);
  assert.equal((await pulseOf()).insight, null);
  assert.equal((await pol('GET', `/api/assignments/${aid}/hints`)).body.status.available, false);
  const history = (await teacher('GET', `/api/assignments/${aid}/attempts`)).body;
  assert.deepEqual([history.attempts.length, history.earlier_attempts.length], [0, 2]);

  // a tab opened before the edit is turned away; running the current tests counts again
  const send = tests_rev => nora('POST', `/api/assignments/${aid}/check`, { tests_rev, code: OFF_BY_ONE,
    results: [solving[1], solving[0], solving[2]].map((output, id) => ({ id, output })) });
  assert.equal((await send(stale)).status, 409);
  assert.equal((await current()).submission.tests_passed, null);
  assert.equal((await send(after.assignment.tests_rev)).status, 200);
  assert.equal((await current()).submission.tests_passed, 3);
  assert.equal(await statusOf(nora), 'solved');

  // the next hint after the edit does not jump a level
  await run(pol, aid, OFF_BY_ONE + ' ');
  assert.equal((await pol('GET', `/api/assignments/${aid}/hints`)).body.status.level, 1);
});

test('the tutor answers about one run, within the teacher limit, and the reference only once published', async () => {
  const app = await withProvider();
  const { teacher, nora, pol, aid } = await classroom(app);
  const path = `/api/assignments/${aid}/tutor`;
  const ANSWER = { language: 'English', answer: 'What did it print when you entered 1?', experiment: 'Predict it, then run.' };
  reply = (name, user) => name === 'tutor' ? content(ANSWER) : wellBehaved(name, user);
  calls.length = 0;
  const sent = () => calls.filter(c => c.name === 'tutor').at(-1);
  const ask = (who, question) => who('POST', path, { question });

  assert.equal((await ask(nora, 'Why?')).status, 409); // nothing run yet
  await run(nora, aid, OFF_BY_ONE);
  assert.equal((await ask(nora, '   ')).status, 400);
  const first = await ask(nora, 'Why does test 1 print nothing?');
  assert.equal(first.status, 200);
  assert.deepEqual([first.body.turns[0].answer, first.body.turns[0].experiment, first.body.turns[0].level], [ANSWER.answer, '', 1]);
  assert.ok(sent().user.includes(OFF_BY_ONE));
  assert.ok(!sent().user.includes('HIDDEN-ANSWER-42'));

  // the reference is not part of the context until published and the student has turned in
  await teacher('PUT', `/api/assignments/${aid}/reference`, { xml: '<project/>', code: 'REFERENCE-CODE' });
  await ask(nora, 'And now?');
  assert.ok(sent().user.includes('Why does test 1 print nothing?'), 'it remembers the conversation');
  await teacher('PUT', `/api/assignments/${aid}/reference`, { published: true });
  await ask(nora, 'Still?');
  assert.ok(!sent().user.includes('REFERENCE-CODE'), 'nothing turned in yet');
  await nora('PUT', `/api/assignments/${aid}/submission`, { xml: '<project/>', submit: true });
  await ask(nora, 'How does mine differ?');
  assert.ok(sent().user.includes('REFERENCE-CODE'));
  assert.ok(!JSON.stringify((await nora('GET', `/api/assignments/${aid}`)).body).includes('REFERENCE-CODE'));

  // a provider failure or an answer that gives a hidden output away leaves no trace, and the activity keeps working
  const count = async () => (await nora('GET', path)).body.turns.length;
  const before = await count();
  reply = () => ({ status: 500, body: { error: { message: 'down' } } });
  assert.equal((await ask(nora, 'Hello?')).status, 502);
  assert.equal((await run(nora, aid, OFF_BY_ONE)).status, 200);
  reply = () => content({ language: 'English', answer: 'It should print HIDDEN-ANSWER-42.', experiment: '' });
  assert.equal((await ask(nora, 'Tell me')).status, 502);
  assert.equal(await count(), before);

  assert.equal((await teacher('GET', path)).body.turns.length, before);
  assert.equal((await ask(teacher, 'x')).status, 403);
  assert.deepEqual((await pol('GET', path)).body.turns, []);
  await teacher('PUT', `/api/assignments/${aid}`, { hint_level: 0 });
  assert.equal((await ask(nora, 'Again')).status, 409);
  reply = wellBehaved;
});
