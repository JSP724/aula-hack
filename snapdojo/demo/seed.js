const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const base = `http://127.0.0.1:${process.env.PORT || 3000}`;
let cookie;

async function post(path, data) {
  const headers = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  const response = await fetch(base + path, {
    method: 'POST', headers, body: JSON.stringify(data), signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  const session = response.headers.get('set-cookie');
  if (session) cookie = session.split(';')[0];
  return response.json();
}

async function main() {
  const starter = readFileSync(join(__dirname, 'last-repetition.xml'), 'utf8');
  const email = `demo-${randomBytes(6).toString('hex')}@example.test`;
  const password = randomBytes(16).toString('base64url');
  const tests = [1, 3, 0].map(input => ({
    input: String(input), expected: Array(input).fill('step').join('\n'), public: input !== 0,
  }));

  await post('/api/auth/register', { name: 'Demo Teacher', email, password, code: process.env.TEACHER_SIGNUP_CODE });
  const { id: classId } = await post('/api/classes', { name: 'Programming Lab' });
  const { students } = await post(`/api/classes/${classId}/students`, { names: ['Nora', 'Pol'] });
  const { id } = await post(`/api/classes/${classId}/assignments`, {
    title: 'The missing repetition',
    description: [
      'A machine should print “step” once for each step requested.',
      'Predict what it will print when the input is 1. Run the tests and compare your prediction with the output.',
      'Inspect the repeat block and change the existing program. Run all tests again before turning it in.',
    ].join('\n\n'),
    mode: 'terminal', starter_xml: starter, tests, hint_level: 2,
  });

  console.log(`Teacher: ${email} / ${password}`);
  for (const student of students) console.log(`${student.name}: ${student.login_code}`);
  console.log(`Student exercise: ${base}/#/work/${id}`);
  console.log(`Teacher panel: ${base}/#/pulse/${id}`);
}

main().catch(error => {
  console.error(`Could not prepare the demo at ${base}. Start Aula Hack first. ${error.message}`);
  process.exitCode = 1;
});
