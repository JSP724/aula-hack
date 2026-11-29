const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createInterface } = require('node:readline');

const temporary = mkdtempSync(join(tmpdir(), 'aula-ngrok-'));
process.once('exit', () => rmSync(temporary, { recursive: true, force: true }));

const password = randomBytes(18).toString('base64url');
const policyFile = join(temporary, 'policy.json');
const policy = {
  on_http_request: [{ actions: [{ type: 'basic-auth', config: { credentials: [`aula:${password}`] } }] }],
};
writeFileSync(policyFile, JSON.stringify(policy), { mode: 0o600 });

const server = spawn(process.execPath, [join(__dirname, 'server.js')], {
  env: { ...process.env, SNAPDOJO_HOST: '127.0.0.1', AULA_PILOT: '1' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let tunnel;
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  server.kill();
  tunnel?.kill();
}

function watch(child, label) {
  child.once('error', error => {
    console.error(`${label}: ${error.message}`);
    stop(1);
  });
  child.once('exit', (code, signal) => {
    if (stopping) return;
    console.error(`${label} se cerró (${signal || code}).`);
    stop(code || 1);
  });
}

process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));
watch(server, 'Aula Hack');

createInterface({ input: server.stdout }).on('line', line => {
  console.log(line);
  const address = /^Aula Hack running at (http:\/\/127\.0\.0\.1:\d+)$/.exec(line)?.[1];
  if (!address || stopping || tunnel) return;

  const env = { ...process.env };
  delete env.OPENAI_API_KEY;
  delete env.SESSION_SECRET;
  delete env.TEACHER_SIGNUP_CODE;

  console.log('Acceso al túnel (ngrok muestra la URL HTTPS):');
  console.log(`Usuario: aula\nContraseña temporal: ${password}`);
  tunnel = spawn('ngrok', ['http', address, '--traffic-policy-file', policyFile,
    '--inspect=false', '--log=stdout', '--log-format=logfmt'], { env, stdio: ['ignore', 'inherit', 'inherit'] });
  watch(tunnel, 'ngrok');
});
