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

test('ACP reads the classroom and updates hints only with permission on an active turn', { timeout: 30000 }, async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'aula-hack-acp-'));
  const root = join(__dirname, '../..');
  // The server only checks that these files exist. Spawning it directly lets kill() stop it on Windows too.
  for (const file of ['snap/src/gui.js', 'jslogo/logo.js']) {
    mkdirSync(dirname(join(dataDir, file)), { recursive: true });
    writeFileSync(join(dataDir, file), '');
  }
  const app = spawn(process.execPath, ['server.js'], {
    cwd: join(__dirname, '..'), env: { ...process.env, PORT: '0', SNAPDOJO_HOST: '127.0.0.1', DATA_DIR: dataDir, OPENAI_API_KEY: '',
      SNAP_DIR: join(dataDir, 'snap'), JSLOGO_DIR: join(dataDir, 'jslogo') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let agent, model;
  t.after(async () => {
    // Windows keeps the database locked until the processes have really exited
    await Promise.all([agent, app].filter(p => p && p.exitCode === null && p.signalCode === null)
      .map(p => { const closed = once(p, 'close'); p.kill(); return closed; }));
    model?.close();
    model?.closeAllConnections();
    rmSync(dataDir, { recursive: true, force: true });
  });

  const appLines = createInterface({ input: app.stdout });
  let base;
  for await (const line of appLines) {
    const match = line.match(/Aula Hack running at (http:\/\/127\.0\.0\.1:\d+)/);
    if (match) { base = match[1]; break; }
  }
  assert.ok(base, 'Aula Hack did not start');

  const credentials = { email: 'acp@example.test', password: 'test-only-password' };
  let token;
  async function api(method, path, data) {
    const response = await fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: data ? JSON.stringify(data) : undefined,
    });
    assert.ok(response.ok, `${method} ${path} returned ${response.status}`);
    return response.json();
  }
  await api('POST', '/api/auth/register', { name: 'Demo Teacher', ...credentials });
  ({ token } = await api('POST', '/api/auth/login', { ...credentials, wantToken: true }));
  const classroom = await api('POST', '/api/classes', { name: 'ACP Test Lab' });
  const { students: [student] } = await api('POST', `/api/classes/${classroom.id}/students`, { names: ['Nora'] });
  const assignment = await api('POST', `/api/classes/${classroom.id}/assignments`, { title: 'Loops', mode: 'terminal', hint_level: 2 });
  const level = async () => (await api('GET', `/api/assignments/${assignment.id}`)).assignment.hint_level;

  const modelMessages = [];
  model = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const { messages } = JSON.parse(raw);
    const last = messages.at(-1);
    modelMessages.push(last);
    const overview = last.content === `Show Student_${student.id}'s class`;
    const toolName = overview ? 'overview' : 'set_hint_level';
    const message = last.role === 'tool'
      ? { role: 'assistant', content: `Finished for Student_${student.id}` }
      : { role: 'assistant', tool_calls: [{
        id: `call-${modelMessages.length}`, type: 'function',
        function: { name: toolName, arguments: JSON.stringify(overview ? {} : { assignment_id: assignment.id, level: 3 }) },
      }] };
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message }] }));
  });
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');

  agent = spawn(process.execPath, [join(__dirname, 'snapdojo-agent.js')], {
    env: {
      ...process.env, SNAPDOJO_HOME: dataDir, SNAPDOJO_URL: base,
      SNAPDOJO_EMAIL: credentials.email, SNAPDOJO_PASSWORD: credentials.password,
      OPENAI_BASE_URL: `http://127.0.0.1:${model.address().port}/v1`, OPENAI_API_KEY: 'simulated-model',
    },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const output = createInterface({ input: agent.stdout })[Symbol.asyncIterator]();
  const send = message => agent.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  async function until(predicate) {
    for (;;) {
      const line = await output.next();
      assert.ok(!line.done, 'Agent closed its output before responding');
      const message = JSON.parse(line.value);
      if (predicate(message)) return message;
    }
  }
  const reply = id => until(m => m.id === id);
  send({ id: 1, method: 'initialize', params: { protocolVersion: 1 } });
  assert.equal((await reply(1)).result.protocolVersion, 1);
  send({ id: 2, method: 'session/new', params: { cwd: root, mcpServers: [] } });
  const { sessionId } = (await reply(2)).result;
  const prompt = (id, text) => send({ id, method: 'session/prompt', params: { sessionId, prompt: [{ type: 'text', text }] } });

  prompt(3, "Show Nora's class");
  const overview = await until(m => m.params?.update?.sessionUpdate === 'agent_message_chunk');
  assert.match(overview.params.update.content.text, /Nora/);
  assert.equal((await reply(3)).result.stopReason, 'end_turn');
  assert.equal(modelMessages[0].content, `Show Student_${student.id}'s class`);
  const result = JSON.parse(modelMessages[1].content).classes[0];
  assert.equal(result.class, 'ACP Test Lab');
  assert.deepEqual(result.students, [`Student_${student.id}`]);
  assert.equal(result.projects[0].id, assignment.id);

  for (const [id, optionId, cancelled, expected] of [[4, 'reject', false, 2], [5, 'allow', true, 2], [6, 'allow', false, 3]]) {
    prompt(id, 'Set hints to Explain');
    const permission = await until(m => m.method === 'session/request_permission');
    assert.equal(permission.params.sessionId, sessionId);
    assert.equal(await level(), 2);
    if (cancelled) {
      send({ method: 'session/cancel', params: { sessionId } });
      const response = await Promise.race([
        reply(id),
        once(AbortSignal.timeout(1500), 'abort').then(() => assert.fail('ACP waited for a permission reply after cancellation')),
      ]);
      assert.equal(response.result.stopReason, 'cancelled');
    }
    // A stale approval can arrive after the turn has already ended.
    send({ id: permission.id, result: { outcome: { outcome: 'selected', optionId } } });
    if (!cancelled) assert.equal((await reply(id)).result.stopReason, 'end_turn');
    assert.equal(await level(), expected);
  }
});
