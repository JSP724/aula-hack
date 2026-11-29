/* SnapDojo — single page app (vanilla JS, hash routing) */
'use strict';

const $app = document.getElementById('app');
const state = { user: null };
let cleanup = null; // called before the next route renders

// ---------------- helpers ----------------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const avatar = (seed, size) => window.avatarHTML(seed, size);
const ago = ts => {
  const s = Math.floor(Date.now() / 1000) - ts;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return new Date(ts * 1000).toLocaleDateString();
};
const ptsClass = p => (p > 0 ? '' : p < 0 ? 'neg' : 'zero');
const signed = n => (n > 0 ? `+${n}` : `${n}`);
const STATUS = { draft: 'In progress', submitted: 'Turned in', reviewed: 'Reviewed' };
const MODES = {
  game: { icon: '🎮', label: 'Game mode', desc: 'Classic Snap! with stage, sprites, motion, looks and sound.' },
  logo: { icon: '🐢', label: 'Logo mode', desc: 'Real Logo (jslogo): type commands like REPEAT 4 [FD 100 RT 90] or write a program with TO … END and draw with the turtle.' },
  terminal: { icon: '💻', label: 'Terminal mode', desc: 'Blocks that read like real code: print, input, variables, loops — output goes to a text console, with a Python-style code view.' },
  python: { icon: '🐍', label: 'Python mode', desc: 'Real Python text programs (print / input). Students code in PyCharm with the SnapDojo plugin: run, test and turn in from the IDE.' },
};
const modeOf = a => MODES[a && a.mode] ? a.mode : 'game';
const modePill = a => `<span class="pill mode-${modeOf(a)}">${MODES[modeOf(a)].icon} ${({ game: 'Game', terminal: 'Terminal', logo: 'Logo', python: 'Python' })[modeOf(a)]}</span>`;
const editorName = a => ({ logo: 'Logo', python: 'Python' })[modeOf(a)] || 'Snap!';
const hasTests = mode => mode === 'terminal' || mode === 'python';
const HINT_LEVELS = { 0: ['Off', 'No hints'], 1: ['Nudge', 'A question that points their attention'],
  2: ['Focus', 'Names the concept and where to look, plus an experiment'], 3: ['Explain', 'Explains the concept on a different example'] };
// Brand-palette shades (Genoa / Sandwisp family) that all keep white text readable on the class band
const CLASS_COLORS = ['#1d7a5f', '#165c48', '#0b3027', '#4f6f65', '#6b6444', '#8a5e17'];

async function api(method, url, body) {
  const res = await fetch(url, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth')) { state.user = null; go('#/login'); }
    throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
  }
  return data;
}

function toast(msg, ms = 2200) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

function modal(html, onMount) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal">${html}</div>`;
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  bg.addEventListener('mousedown', e => { if (e.target === bg) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(bg);
  $$('[data-close]', bg).forEach(b => b.addEventListener('click', close));
  if (onMount) onMount($('.modal', bg), close);
  const first = $('input, textarea', bg); if (first) first.focus();
  return close;
}

let audioCtx;
function chime(positive) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = positive ? [523.25, 659.25, 783.99, 1046.5] : [311.13, 233.08];
    notes.forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = positive ? 'triangle' : 'sine'; o.frequency.value = f;
      const t = audioCtx.currentTime + i * (positive ? 0.08 : 0.16);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t + 0.4);
    });
  } catch (_) { /* audio is optional */ }
}

function burst(icon, pts, label) {
  const b = document.createElement('div');
  b.className = 'burst';
  b.innerHTML = `<div class="inner ${pts < 0 ? 'neg' : ''}"><div class="emoji">${esc(icon)}</div><div class="num">${signed(pts)}</div><div><b>${esc(label)}</b></div></div>`;
  document.body.appendChild(b);
  chime(pts >= 0);
  setTimeout(() => b.remove(), 1500);
}

function formError(root, msg) { const e = $('.error', root); if (e) e.textContent = msg || ''; }

function readFileAsText(file) {
  return new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; r.readAsText(file); });
}

// ---------------- Snap! embedding ----------------
// Snap! runs in a same-origin iframe (/embed.html); we drive its IDE directly.
function mountSnap(container, mode = 'game') {
  if (mode === 'logo') return mountLogo(container);
  if (mode === 'python') return mountPython(container);
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.src = mode === 'game' ? '/embed.html' : `/embed.html?mode=${encodeURIComponent(mode)}`;
    frame.title = 'Snap! editor';
    frame.allow = 'microphone; camera; fullscreen';
    const timer = setTimeout(() => reject(new Error('Snap! took too long to start')), 30000);
    const onMsg = e => {
      if (e.source !== frame.contentWindow || !e.data || e.data.type !== 'snap-ready') return;
      window.removeEventListener('message', onMsg); clearTimeout(timer);
      const w = frame.contentWindow, ide = w.snapIDE;
      resolve({
        frame, ide,
        load(xml, name) {
          if (xml) ide.loadProjectXML(xml);
          else { ide.newProject(); if (name) ide.setProjectName(name); }
          // mark as clean once Snap! has finished opening the project
          setTimeout(() => ide.resetUnsavedChanges(), 800);
        },
        xml: () => ide.getProjectXML(),
        thumbnail() {
          try {
            const term = w.SnapTerminal && w.SnapTerminal.active && w.SnapTerminal.thumbnail(320, 240);
            if (term) return term;
            return ide.stage.thumbnail(new w.Point(320, 240)).toDataURL('image/png');
          } catch (_) { return null; }
        },
        // readable code for the attempt history (terminal mode only)
        code: () => (w.SnapTerminal && w.SnapTerminal.active && w.SnapTerminal.codeText()) || null,
        dirty: () => ide.unsavedChanges(),
        clean: () => ide.resetUnsavedChanges(),
        // Terminal mode: omit the check callback to compare locally.
        setTests(tests, check, teacher, beforeRun) { if (w.SnapTerminal && w.SnapTerminal.active && w.SnapDojoMode === 'terminal') w.SnapTerminal.setTests(tests, check, teacher, beforeRun); },
        openTests() {
          w.SnapTerminal.showTab('tests');
          w.document.querySelector('#sd-term [data-act="runtests"]')?.focus();
        },
        stop: () => { try { ide.stop(); } catch (_) {} },
        focus: () => frame.focus(),
      });
    };
    window.addEventListener('message', onMsg);
    container.appendChild(frame);
  });
}

// Logo mode runs the real jslogo interpreter in /logo.html (same-origin iframe).
// It exposes the same interface as mountSnap; the "xml" is the Logo program text.
function mountLogo(container) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.src = '/logo.html';
    frame.title = 'Logo editor';
    const timer = setTimeout(() => reject(new Error('Logo took too long to start')), 30000);
    const onMsg = e => {
      if (e.source !== frame.contentWindow || !e.data || e.data.type !== 'logo-ready') return;
      window.removeEventListener('message', onMsg); clearTimeout(timer);
      const L = frame.contentWindow.SnapDojoLogo;
      resolve({
        frame,
        load: text => L.load(text || ''),
        xml: () => L.text(),
        thumbnail: () => { try { return L.thumbnail(320, 240); } catch (_) { return null; } },
        dirty: () => L.dirty(),
        clean: () => L.clean(),
        setTests() {}, // Logo mode has no tests
        stop: () => { try { L.stop(); } catch (_) {} },
        focus: () => { frame.focus(); L.focus(); },
      });
    };
    window.addEventListener('message', onMsg);
    container.appendChild(frame);
  });
}

// Python mode: students write the code in PyCharm (SnapDojo plugin). In the browser the code is
// shown in a plain editor (teachers write starters and read submissions here). Same interface as mountSnap.
function mountPython(container) {
  const wrap = document.createElement('div');
  wrap.className = 'py-host';
  wrap.innerHTML = `<div class="py-note">🐍 Students open this project in <b>PyCharm</b> with the <b>SnapDojo</b> plugin
      (tool window → server URL + their login code). Run, tests and turn-in happen in the IDE.</div>
    <textarea class="py-code" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
    <div class="py-tests hidden"></div>`;
  container.appendChild(wrap);
  const ta = $('.py-code', wrap);
  let saved = '';
  ta.addEventListener('keydown', e => { // Tab inserts 4 spaces like an IDE
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const { selectionStart: a, selectionEnd: b } = ta;
    ta.setRangeText('    ', a, b, 'end');
  });
  const lineCount = () => ta.value.split('\n').length;
  return Promise.resolve({
    frame: wrap,
    load(text) { ta.value = text || '# Write your Python program here\n'; saved = ta.value; },
    xml: () => ta.value,
    thumbnail() { // a small picture of the code, for galleries and the class story
      try {
        const c = document.createElement('canvas'); c.width = 320; c.height = 240;
        const g = c.getContext('2d');
        g.fillStyle = '#0b3027'; g.fillRect(0, 0, 320, 240);
        g.font = '11px ui-monospace, Menlo, Consolas, monospace';
        ta.value.split('\n').slice(0, 17).forEach((l, i) => {
          g.fillStyle = /^\s*#/.test(l) ? '#77b09f' : '#ffffff';
          g.fillText(l.replace(/\t/g, '    ').slice(0, 52), 10, 18 + i * 13);
        });
        return c.toDataURL('image/png');
      } catch (_) { return null; }
    },
    dirty: () => ta.value !== saved,
    clean: () => { saved = ta.value; },
    setTests(tests, check, teacher) {
      const box = $('.py-tests', wrap);
      if (!tests || !tests.length) return box.classList.add('hidden');
      box.classList.remove('hidden');
      box.innerHTML = `<b>🧪 ${tests.length} test${tests.length > 1 ? 's' : ''}</b>` + tests.map((t, i) => `<details><summary>Test ${i + 1} ${t.public ? '(public)' : '(hidden)'}</summary>
        <div class="small muted">Input</div><pre>${esc(t.input) || '<i>(none)</i>'}</pre>
        ${'expected' in t ? `<div class="small muted">Expected output</div><pre>${esc(t.expected)}</pre>` : ''}</details>`).join('');
    },
    stop() {},
    focus: () => ta.focus(),
    lines: lineCount,
  });
}

// ---------------- layout ----------------
function topbar(crumbs = []) {
  const u = state.user;
  return `<div class="topbar">
    <a class="logo" href="#/"><span class="mark" aria-hidden="true">🧩</span>Aula Hack</a>
    <div class="crumbs">${crumbs.map(c => `<span>›</span>${c.href ? `<a href="${c.href}">${esc(c.label)}</a>` : `<span>${esc(c.label)}</span>`}`).join('')}</div>
    <div class="spacer"></div>
    ${u ? `<div class="me">${avatar(u.avatar, 32)}<span>${esc(u.name)}</span>
      <span class="pill">${u.role === 'teacher' ? 'Teacher' : 'Student'}</span></div>
      <button class="ghost sm" id="logout">Log out</button>` : ''}
  </div>`;
}
function page(crumbs, inner, full = false) {
  $app.innerHTML = topbar(crumbs) + `<main class="${full ? 'full' : ''}">${inner}</main>`;
  const lo = $('#logout');
  if (lo) lo.onclick = async () => { await api('POST', '/api/auth/logout'); state.user = null; go('#/login'); };
}
const loading = () => page([], '<div class="empty"><div class="big">⏳</div>Loading…</div>');

// ---------------- router ----------------
function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }

async function route() {
  if (cleanup) { const c = cleanup; cleanup = null; try { await c(); } catch (_) {} }
  const hash = location.hash;
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (!state.user) {
    const staffView = ['assignment', 'starter', 'review', 'pulse', 'bugs', 'reference'].includes(parts[0]);
    return viewLogin(parts[0] && parts[0] !== 'login' ? hash : '#/', staffView ? 'login' : 'student');
  }
  try {
    switch (parts[0]) {
      case 'login': return go('#/');
      case undefined: return await viewHome();
      case 'class': return await viewClass(Number(parts[1]), parts[2]);
      case 'assignment': return await viewAssignment(Number(parts[1]));
      case 'work': return await viewWork(Number(parts[1]));
      case 'starter': return await viewStarter(Number(parts[1]));
      case 'reference': return await viewReference(Number(parts[1]));
      case 'compare': return await viewCompare(Number(parts[1]));
      case 'review': return await viewReview(Number(parts[1]));
      case 'pulse': return await viewPulse(Number(parts[1]));
      case 'bugs': return await viewBugs(Number(parts[1]));
      case 'shared': return await viewShared(Number(parts[1]));
      default: return go('#/');
    }
  } catch (e) {
    if (!state.user || location.hash !== hash) return;
    page([], `<div class="empty"><div class="big">😵</div><h2>Something went wrong</h2><p>${esc(e.message)}</p><a class="btn" href="#/">Go home</a></div>`);
  }
}
window.addEventListener('hashchange', route);

// ---------------- login ----------------
function viewLogin(continueTo, initialTab) {
  $app.innerHTML = `<div class="auth-wrap"><main class="auth">
    <div class="auth-intro">
      <div class="logo"><span class="mark" aria-hidden="true">🧩</span>Aula Hack</div>
      <h1>Learn by fixing<br>what’s already there.</h1>
      <p>Explore a program, change its blocks and test your idea. Your teacher can see where the class gets stuck and help you take the next step.</p>
    </div>
    <div class="card auth-card">
      <h2>Enter your classroom</h2>
      <div class="tabs" role="group" aria-label="Choose how to sign in">
        <button data-tab="student">I'm a student</button>
        <button data-tab="login">Teacher login</button>
        <button data-tab="register">New teacher</button>
      </div>
      <form data-form="student">
        <label for="code">Your class code</label>
        <input id="code" class="code-input" minlength="6" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="code-help" placeholder="ABC123" required>
        <p class="small muted" id="code-help">Use the six-character code from your teacher.</p>
        <button class="auth-submit">Join class</button>
      </form>
      <form data-form="login" class="hidden">
        <label for="login-email">Email</label><input id="login-email" name="email" type="email" autocomplete="username" required>
        <label for="login-password">Password</label><input id="login-password" name="password" type="password" autocomplete="current-password" required>
        <button class="auth-submit">Log in</button>
      </form>
      <form data-form="register" class="hidden">
        <label for="register-name">Your name</label><input id="register-name" name="name" autocomplete="name" required>
        <label for="register-email">Email</label><input id="register-email" name="email" type="email" autocomplete="username" required>
        <label for="register-password">Password</label><input id="register-password" name="password" type="password" autocomplete="new-password" minlength="6" required>
        <div id="invite" class="hidden"><label for="register-code">Invitation code</label><input id="register-code" name="code" type="password" autocomplete="off"></div>
        <button class="auth-submit">Create teacher account</button>
      </form>
      <div class="error" role="alert"></div>
    </div>
  </main></div>`;
  const root = $app;
  const tabs = $$('.tabs button', root);
  const selectTab = name => {
    tabs.forEach(b => {
      const active = b.dataset.tab === name;
      b.classList.toggle('on', active);
      b.setAttribute('aria-pressed', active);
    });
    $$('form', root).forEach(f => f.classList.toggle('hidden', f.dataset.form !== name));
    formError(root);
  };
  tabs.forEach(b => b.onclick = () => {
    selectTab(b.dataset.tab);
    $(`form[data-form="${b.dataset.tab}"] input`, root).focus();
  });
  const submit = (name, fn) => $(`form[data-form="${name}"]`, root).onsubmit = async e => {
    e.preventDefault(); formError(root);
    const buttons = $$('button', root);
    buttons.forEach(b => { b.disabled = true; });
    try {
      const { user } = await fn(Object.fromEntries(new FormData(e.target)));
      state.user = user;
      go(continueTo);
    } catch (err) { formError(root, err.message); }
    finally { buttons.forEach(b => { b.disabled = false; }); }
  };
  submit('student', () => api('POST', '/api/auth/student', { code: $('#code').value }));
  submit('login', d => api('POST', '/api/auth/login', d));
  submit('register', d => api('POST', '/api/auth/register', d));
  selectTab(initialTab);
  $(`form[data-form="${initialTab}"] input`, root)?.focus();
  // a pilot server asks for an invitation code, or accepts no new teachers at all
  api('GET', '/api/me').then(({ signup }) => {
    if (signup === 'code' && $('#invite')) { $('#invite').classList.remove('hidden'); $('#register-code').required = true; }
    if (signup === 'closed') {
      $('[data-tab="register"]', root)?.classList.add('hidden');
      if (initialTab === 'register' && $('#invite')) selectTab('login');
    }
  }).catch(() => {});
}

// ---------------- home ----------------
async function viewHome() {
  loading();
  const { classes } = await api('GET', '/api/classes');
  const u = state.user;
  if (u.role === 'teacher') {
    page([], `
      <div class="row" style="margin-bottom:18px"><h1 class="grow">Your classes</h1>
        <button id="new-class">＋ New class</button></div>
      <div class="grid classes">
        ${classes.map(c => `<a class="card class-card" href="#/class/${c.id}/projects">
          <div class="band" style="background:${esc(c.color)}">${esc(c.name)}</div>
          <div class="body muted"><b>${c.student_count}</b> students · <b>${c.assignment_count}</b> projects</div></a>`).join('')}
        <button class="card class-card new" id="new-class-2">＋ Create a class</button>
      </div>
      ${classes.length ? '' : `<div class="empty"><div class="big">👋</div><p>Welcome! Create your first class to get started.</p></div>`}`);
    $('#new-class').onclick = $('#new-class-2').onclick = newClassModal;
  } else {
    page([], `
      <div class="card row" style="margin-bottom:20px;gap:20px">
        <div id="my-avatar" title="Click to get a new monster!" style="cursor:pointer">${avatar(u.avatar, 96)}</div>
        <div class="grow"><h1>Hi, ${esc(u.name)}! 👋</h1><p class="muted" style="margin:0">Click your monster to get a new look.</p></div>
      </div>
      <h2>Your classes</h2>
      <div class="grid classes">
        ${classes.map(c => `<a class="card class-card" href="#/class/${c.id}/projects">
          <div class="band" style="background:${esc(c.color)}">${esc(c.name)}</div>
          <div class="body row"><span class="muted grow">with ${esc(c.teacher_name)}</span>
            <span class="pill" style="background:var(--good);color:white;font-size:1rem">⭐ ${c.my_points}</span></div></a>`).join('')}
      </div>
      ${classes.length ? '' : `<div class="empty"><div class="big">🧐</div><p>You're not in any class yet.</p></div>`}`);
    if (classes.length === 1 && !sessionStorage.sdVisitedHome) { sessionStorage.sdVisitedHome = 1; return go(`#/class/${classes[0].id}`); }
    $('#my-avatar').onclick = async () => {
      const seed = String(Math.floor(Math.random() * 1e9));
      await api('POST', '/api/me/avatar', { avatar: seed });
      state.user.avatar = seed; viewHome();
    };
  }
}

function newClassModal() {
  modal(`<header><h2>New class</h2><button class="ghost sm" data-close>✕</button></header>
    <form><label>Class name</label><input name="name" placeholder="5th grade · Coding club">
    <label>Color</label><div class="swatches">${CLASS_COLORS.map((c, i) => `<button type="button" class="swatch ${i ? '' : 'on'}" data-c="${c}" style="background:${c}"></button>`).join('')}</div>
    <div class="error"></div><div class="row end"><button>Create class</button></div></form>`, (m, close) => {
    let color = CLASS_COLORS[0];
    $$('.swatch', m).forEach(s => s.onclick = () => { color = s.dataset.c; $$('.swatch', m).forEach(x => x.classList.toggle('on', x === s)); });
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      try { const r = await api('POST', '/api/classes', { name: e.target.name.value, color }); close(); go(`#/class/${r.id}/students`); }
      catch (err) { formError(m, err.message); }
    };
  });
}

// ---------------- class ----------------
async function viewClass(id, tab) {
  const data = await api('GET', `/api/classes/${id}`);
  const isTeacher = state.user.role === 'teacher';
  const tabs = isTeacher
    ? [['students', '🧑‍🎓 Students'], ['projects', '🧩 Projects'], ['story', '📣 Class story'], ['codes', '🔑 Student logins'], ['settings', '⚙️ Settings']]
    : [['projects', '🧩 Projects'], ['story', '📣 Class story'], ['points', '⭐ My points'], ['classmates', '👫 Classmates']];
  tab = tabs.some(t => t[0] === tab) ? tab : tabs[0][0];
  const c = data.class;
  const total = data.students.reduce((s, x) => s + x.points, 0);
  const me = !isTeacher && data.students.find(s => s.id === state.user.id);
  const toReview = data.assignments.reduce((s, a) => s + a.to_review, 0);
  page([{ label: c.name }], `
    <div class="class-head" style="background:${esc(c.color)}">
      <div class="grow"><h1>${esc(c.name)}</h1><div style="opacity:.85">with ${esc(data.teacher.name)}</div></div>
      ${isTeacher ? '' : `<button class="sm" id="chat">💬 Message your teacher${data.teacher_wrote ? ' (new reply)' : ''}</button>`}
      <div class="stats">
        ${isTeacher
          ? `<div><b>${data.students.length}</b>students</div><div><b>${total}</b>class points</div><div><b>${toReview}</b>to review</div>`
          : `<div><b>⭐ ${me ? me.points : 0}</b>my points</div><div><b>${data.assignments.filter(a => !a.my_status || a.my_status === 'draft').length}</b>to do</div>`}
      </div>
    </div>
    <nav class="navtabs">${tabs.map(([k, l]) => `<a href="#/class/${id}/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</nav>
    <section id="tab"></section>`);
  if (!isTeacher) $('#chat').onclick = () => openChat(c.id, state.user.id, data.teacher.name);
  const root = $('#tab');
  ({ students: tabStudents, projects: tabProjects, story: tabStory, codes: tabCodes, settings: tabSettings, points: tabMyPoints, classmates: tabClassmates })[tab](root, data);
}

function tabStudents(root, data) {
  const id = data.class.id;
  let selecting = false;
  const selected = new Set();
  root.innerHTML = `
    <div class="toolbar">
      <button id="add-students">＋ Add students</button>
      <button class="ghost" id="select-mode">☑️ Select multiple</button>
      <button class="ghost" id="random">🎲 Random student</button>
      <button class="ghost" id="history">📜 Recent points</button>
      <div class="grow"></div>
      <button id="award-selected" class="good hidden">Give points to selected</button>
    </div>
    ${data.students.length ? '' : `<div class="empty"><div class="big">🐣</div><p>No students yet — add some to start awarding points!</p></div>`}
    <div class="grid students">
      ${data.students.length ? `<div class="student whole" id="whole"><div class="big">🏫</div><div class="name">Whole class</div></div>` : ''}
      ${data.students.map(s => `<div class="student" data-id="${s.id}">
        <span class="pts ${ptsClass(s.points)}">${s.points}</span>
        ${avatar(s.avatar, 72)}<div class="name">${esc(s.name)}</div>${s.wrote ? '<div class="small">💬 Wrote to you</div>' : ''}</div>`).join('')}
    </div>`;
  const awardBtn = $('#award-selected', root);
  const refreshSel = () => {
    $$('.student[data-id]', root).forEach(t => t.classList.toggle('selected', selected.has(Number(t.dataset.id))));
    awardBtn.classList.toggle('hidden', !selecting || !selected.size);
    awardBtn.textContent = `Give points to ${selected.size} selected`;
  };
  $$('.student[data-id]', root).forEach(t => t.onclick = () => {
    const sid = Number(t.dataset.id);
    if (selecting) { selected.has(sid) ? selected.delete(sid) : selected.add(sid); refreshSel(); }
    else awardModal(data, [sid]);
  });
  const whole = $('#whole', root);
  if (whole) whole.onclick = () => awardModal(data, data.students.map(s => s.id));
  $('#select-mode', root).onclick = e => {
    selecting = !selecting; selected.clear();
    e.target.textContent = selecting ? '✖ Cancel selection' : '☑️ Select multiple';
    refreshSel();
  };
  awardBtn.onclick = () => awardModal(data, [...selected]);
  $('#add-students', root).onclick = () => addStudentsModal(id);
  $('#random', root).onclick = () => randomPicker(data);
  $('#history', root).onclick = () => historyModal(id, null, 'Recent points');
}

function awardModal(data, ids) {
  const id = data.class.id;
  const single = ids.length === 1 ? data.students.find(s => s.id === ids[0]) : null;
  const pos = data.behaviors.filter(b => b.points > 0), neg = data.behaviors.filter(b => b.points <= 0);
  const grid = list => `<div class="behaviors">${list.map(b => `<button class="behavior ${b.points <= 0 ? 'neg' : ''}" data-b="${b.id}">
      <span class="icon">${esc(b.icon)}</span><span>${esc(b.name)}</span><span class="val">${signed(b.points)}</span></button>`).join('')}</div>`;
  modal(`<header>${single ? avatar(single.avatar, 54) : '<span style="font-size:2.4rem">🏫</span>'}
      <h2>${single ? esc(single.name) : ids.length === data.students.length ? 'Whole class' : `${ids.length} students`}
        ${single ? `<div class="small muted">⭐ ${single.points} points</div>` : ''}</h2>
      <button class="ghost sm" data-close>✕</button></header>
    <div class="seg"><button class="good" data-seg="pos">Positive</button><button class="ghost" data-seg="neg">Needs work</button></div>
    <div data-pane="pos">${grid(pos)}</div><div data-pane="neg" class="hidden">${grid(neg)}</div>
    ${single ? `<div class="row" style="margin-top:16px"><button class="ghost sm" id="hist">📜 History</button><button class="ghost sm" id="edit">✏️ Edit student</button><button class="ghost sm" id="chat">💬 Message${single.wrote ? ' (new)' : ''}</button></div>` : ''}`,
  (m, close) => {
    $$('[data-seg]', m).forEach(b => b.onclick = () => {
      $$('[data-seg]', m).forEach(x => { x.className = x === b ? (b.dataset.seg === 'pos' ? 'good' : 'bad') : 'ghost'; });
      $$('[data-pane]', m).forEach(p => p.classList.toggle('hidden', p.dataset.pane !== b.dataset.seg));
    });
    $$('[data-b]', m).forEach(btn => btn.onclick = async () => {
      try {
        const r = await api('POST', `/api/classes/${id}/points`, { behaviorId: Number(btn.dataset.b), studentIds: ids });
        close(); burst(r.behavior.icon, r.behavior.points, r.behavior.name);
        setTimeout(() => viewClass(id, 'students'), 350);
      } catch (e) { toast(e.message); }
    });
    if (single) {
      $('#hist', m).onclick = () => { close(); historyModal(id, single.id, `${single.name}'s points`); };
      $('#edit', m).onclick = () => { close(); editStudentModal(id, single); };
      $('#chat', m).onclick = () => { close(); openChat(id, single.id, single.name); };
    }
  });
}

// private teacher-student thread; it refreshes while open, like the rest of the classroom
function openChat(classId, studentId, title) {
  const url = `/api/classes/${classId}/messages/${studentId}`;
  modal(`<header><h2>💬 ${esc(title)}</h2><button class="ghost sm" data-close>✕</button></header>
    <div class="chat-log" role="log" aria-live="polite"><p class="small muted empty-chat">No messages yet. Only the two of you can read this.</p></div>
    <form><textarea rows="2" maxlength="2000" aria-label="Message" placeholder="Write a message"></textarea>
      <div class="error" role="alert"></div><div class="row end"><button>Send</button></div></form>`, m => {
    const log = $('.chat-log', m), form = $('form', m), box = $('textarea', m);
    let last = 0, loading = null;
    const load = () => loading ||= (async () => {
      try {
        const { messages } = await api('GET', `${url}?after=${last}`);
        for (const msg of messages) {
          last = msg.id;
          log.insertAdjacentHTML('beforeend', `<p class="chat-msg ${msg.author_id === state.user.id ? 'mine' : ''}"><span>${esc(msg.text)}</span><small>${ago(msg.created_at)}</small></p>`);
        }
        if (messages.length) { $('.empty-chat', log)?.remove(); log.scrollTop = log.scrollHeight; }
      } catch (e) { formError(m, e.message); }
      finally { loading = null; }
    })();
    load();
    const timer = setInterval(() => (m.isConnected ? load() : clearInterval(timer)), 3000);
    form.onsubmit = async e => {
      e.preventDefault(); formError(m);
      const text = box.value.trim(), button = $('button', form);
      if (!text) return;
      button.disabled = true;
      try { await api('POST', url, { text }); box.value = ''; await loading; await load(); }
      catch (err) { formError(m, err.message); }
      finally { button.disabled = false; box.focus(); }
    };
  });
}

async function historyModal(classId, studentId, title) {
  const { points } = await api('GET', `/api/classes/${classId}/points${studentId ? `?student=${studentId}` : ''}`);
  const isTeacher = state.user.role === 'teacher';
  modal(`<header><h2>${esc(title)}</h2><button class="ghost sm" data-close>✕</button></header>
    ${historyList(points, !studentId, isTeacher)}`, (m) => {
    $$('[data-undo]', m).forEach(b => b.onclick = async () => {
      await api('DELETE', `/api/classes/${classId}/points/${b.dataset.undo}`);
      b.closest('.item').remove(); toast('Point removed');
    });
  });
}
function historyList(points, showName, canUndo) {
  if (!points.length) return `<div class="empty"><div class="big">🌱</div>No points yet.</div>`;
  return `<div class="list history">${points.map(p => `<div class="item">
      <span style="font-size:1.4rem">${esc(p.icon)}</span>
      <div class="grow"><div class="title">${showName ? `${esc(p.student_name)} · ` : ''}${esc(p.label)}</div><div class="small muted">${ago(p.created_at)}</div></div>
      <span class="delta ${p.points >= 0 ? 'pos' : 'neg'}">${signed(p.points)}</span>
      ${canUndo ? `<button class="ghost sm" data-undo="${p.id}" title="Undo">↩</button>` : ''}</div>`).join('')}</div>`;
}

function addStudentsModal(classId) {
  modal(`<header><h2>Add students</h2><button class="ghost sm" data-close>✕</button></header>
    <form><label>Student names — one per line</label><textarea name="names" rows="8" placeholder="Ada\nAlan\nGrace"></textarea>
    <p class="small muted">Each student gets a personal 6-letter code to log in. You'll find them in “Student logins”.</p>
    <div class="error"></div><div class="row end"><button>Add students</button></div></form>`, (m, close) => {
    $('form', m).onsubmit = async e => {
      e.preventDefault();
      const names = e.target.names.value.split('\n').map(s => s.trim()).filter(Boolean);
      try { const r = await api('POST', `/api/classes/${classId}/students`, { names }); close(); toast(`Added ${r.students.length} students 🎉`); viewClass(classId, 'students'); }
      catch (err) { formError(m, err.message); }
    };
  });
}

function editStudentModal(classId, s) {
  modal(`<header>${avatar(s.avatar, 54)}<h2>Edit ${esc(s.name)}</h2><button class="ghost sm" data-close>✕</button></header>
    <form><label>Name</label><input name="name" value="${esc(s.name)}">
    <p class="small">Login code: <b class="code">${esc(s.login_code)}</b></p>
    <div class="error"></div>
    <div class="row"><button type="button" class="bad sm" id="remove">Remove from class</button><button type="button" class="ghost sm" id="reset">New login code</button>
    <div class="grow"></div><button>Save</button></div></form>`, (m, close) => {
    const url = `/api/classes/${classId}/students/${s.id}`;
    $('form', m).onsubmit = async e => { e.preventDefault(); await api('PATCH', url, { name: e.target.name.value }); close(); viewClass(classId, 'students'); };
    $('#reset', m).onclick = async () => { await api('PATCH', url, { resetCode: true }); close(); toast('New code created'); viewClass(classId, 'codes'); };
    const rm = $('#remove', m);
    rm.onclick = async () => {
      if (rm.dataset.sure) { await api('DELETE', url); close(); toast(`${s.name} removed`); viewClass(classId, 'students'); }
      else { rm.dataset.sure = 1; rm.textContent = 'Click again to confirm'; }
    };
  });
}

function randomPicker(data) {
  if (!data.students.length) return toast('Add students first');
  modal(`<header><h2>🎲 Random student</h2><button class="ghost sm" data-close>✕</button></header>
    <div style="text-align:center;padding:10px 0 20px"><div id="pick"></div><h2 id="pick-name" style="margin-top:10px"></h2>
    <div class="row" style="justify-content:center"><button class="ghost" id="again">Pick again</button><button class="good hidden" id="give">Give points</button></div></div>`, (m, close) => {
    let chosen;
    const spin = () => {
      $('#give', m).classList.add('hidden');
      let n = 0; const total = 14 + Math.floor(Math.random() * 6);
      const step = () => {
        chosen = data.students[Math.floor(Math.random() * data.students.length)];
        $('#pick', m).innerHTML = avatar(chosen.avatar, 130); $('#pick-name', m).textContent = chosen.name;
        if (++n < total) setTimeout(step, 50 + n * 12); else { chime(true); $('#give', m).classList.remove('hidden'); }
      };
      step();
    };
    $('#again', m).onclick = spin;
    $('#give', m).onclick = () => { close(); awardModal(data, [chosen.id]); };
    spin();
  });
}

function tabProjects(root, data) {
  const isTeacher = state.user.role === 'teacher';
  const id = data.class.id;
  root.innerHTML = `
    ${isTeacher ? `<div class="toolbar"><button id="new-a">＋ New project</button></div>` : ''}
    ${data.assignments.length ? '' : `<div class="empty"><div class="big">🧩</div><p>${isTeacher ? 'Create a project for your students to build in Snap!' : 'No projects yet. Check back soon!'}</p></div>`}
    <div class="list">${data.assignments.map(a => `<a class="item click project-item" href="#/${isTeacher ? 'assignment' : 'work'}/${a.id}">
      <div class="icon-badge">${MODES[modeOf(a)].icon}</div>
      <div class="grow"><div class="title">${esc(a.title)} ${modePill(a)}</div>
        <div class="small muted">${a.due_date ? `Due ${esc(new Date(a.due_date + 'T00:00').toLocaleDateString())} · ` : ''}${a.reward ? `⭐ ${a.reward} points for turning in` : 'No points for turning in'}</div></div>
      ${isTeacher
        ? `<span class="pill submitted">${a.submitted_count}/${data.students.length} turned in</span>${a.to_review ? `<span class="pill todo">${a.to_review} to review</span>` : ''}`
        : `<span class="pill ${a.my_status || 'todo'}">${a.my_status ? STATUS[a.my_status] : 'To do'}</span>`}
      </a>`).join('')}</div>`;
  if (isTeacher) $('#new-a', root).onclick = () => assignmentModal(id);
}

function assignmentModal(classId, a) {
  const editing = !!a;
  modal(`<header><h2>${editing ? 'Edit project' : 'New project'}</h2><button class="ghost sm" data-close>✕</button></header>
    <form>
      <label>Title</label><input name="title" value="${esc(a?.title)}" placeholder="Make the cat dance 🐱">
      <label>Instructions</label><textarea name="description" rows="5" placeholder="What should students build? Add hints and goals.">${esc(a?.description)}</textarea>
      <div class="row"><div class="grow"><label>Points for turning in</label><input name="reward" type="number" min="0" max="10" value="${a ? a.reward : 2}"></div>
        <div class="grow"><label>Due date (optional)</label><input name="due_date" type="date" value="${esc(a?.due_date)}"></div></div>
      <label>Mode</label>
      <div class="mode-pick">${Object.entries(MODES).map(([k, m]) => `<label class="mode-opt">
        <input type="radio" name="mode" value="${k}" ${modeOf(a) === k ? 'checked' : ''}>
        <span class="mode-card"><span class="mode-icon">${m.icon}</span><b>${m.label}</b><span class="small muted">${m.desc}</span></span></label>`).join('')}</div>
      <div id="tests-box" class="${hasTests(modeOf(a)) ? '' : 'hidden'}">
        <label>🧪 Tests <span class="small muted" style="font-weight:400">— students run them from the “Tests” tab of the terminal (or the PyCharm plugin)</span></label>
        <p class="small muted" style="margin:0 0 8px">Input lines are typed into the program's <code>input</code>/<code>ask</code> blocks, one per line.
          Expected output is everything the program prints (prompts don't count; trailing spaces are ignored).
          <b>Public</b> tests show students the input and expected output; <b>hidden</b> tests only show their own output and whether it matched.</p>
        <div class="tests-ed" id="tests-ed"></div>
        <button type="button" class="ghost sm" id="add-test">＋ Add test</button>
        <label>💡 AI hints for students <span class="small muted" style="font-weight:400">: the most help a student can get. Hints never give the fix.</span></label>
        <select name="hint_level">${[0, 1, 2, 3].map(l => `<option value="${l}" ${(a ? a.hint_level ?? 2 : 2) === l ? 'selected' : ''}>${HINT_LEVELS[l][0]}: ${HINT_LEVELS[l][1]}</option>`).join('')}</select>
      </div>
      ${editing ? '' : `<label>Starter project</label>
        <select name="starter"><option value="build">Build a starter next (students read and fix it)</option><option value="file">Import a file (Snap! .xml, .logo/.txt for Logo, .py for Python)</option><option value="blank">Blank project (students start from nothing)</option></select>
        <input name="file" type="file" accept=".xml,text/xml,.logo,.lgo,.txt,text/plain,.py,text/x-python" class="hidden" style="margin-top:8px">`}
      <div class="error"></div><div class="row end"><button>${editing ? 'Save' : 'Create project'}</button></div>
    </form>`, (m, close) => {
    const f = $('form', m);
    // tests editor (terminal mode only)
    const ed = $('#tests-ed', m);
    const renumber = () => $$('.test-row', ed).forEach((r, i) => {
      $('b', r).textContent = `Test ${i + 1}${$('[data-k=public]', r).checked ? '' : ' · 🔒 hidden'}`;
    });
    const addTest = (t = { input: '', expected: '', public: true }) => {
      const row = document.createElement('div');
      row.className = 'test-row';
      row.innerHTML = `<header><b></b>
          <label class="vis"><input type="checkbox" data-k="public" ${t.public ? 'checked' : ''}> Public</label>
          <button type="button" class="ghost sm" data-rm title="Remove test">✕</button></header>
        <div class="io"><div><label class="small">Input (one line per answer)</label><textarea data-k="input" rows="3" placeholder="Ada">${esc(t.input)}</textarea></div>
          <div><label class="small">Expected output</label><textarea data-k="expected" rows="3" placeholder="Hello, Ada!">${esc(t.expected)}</textarea></div></div>`;
      $('[data-rm]', row).onclick = () => { ed.removeChild(row); renumber(); };
      $('[data-k=public]', row).onchange = renumber;
      ed.appendChild(row); renumber();
      return row;
    };
    (a?.tests || []).forEach(t => addTest(t));
    $('#add-test', m).onclick = () => $('textarea', addTest()).focus();
    const readTests = () => $$('.test-row', ed).map(r => ({
      input: $('[data-k=input]', r).value, expected: $('[data-k=expected]', r).value, public: $('[data-k=public]', r).checked,
    })).filter(t => t.input.trim() || t.expected.trim());
    $$('input[name=mode]', m).forEach(r => r.onchange = () => $('#tests-box', m).classList.toggle('hidden', !hasTests(f.mode.value)));
    if (!editing) f.starter.onchange = () => f.file.classList.toggle('hidden', f.starter.value !== 'file');
    f.onsubmit = async e => {
      e.preventDefault();
      const body = { title: f.title.value, description: f.description.value, reward: f.reward.value, due_date: f.due_date.value, mode: f.mode.value };
      if (hasTests(f.mode.value)) { body.tests = readTests(); body.hint_level = f.hint_level.value; }
      try {
        if (editing) { await api('PUT', `/api/assignments/${a.id}`, body); close(); return viewAssignment(a.id); }
        if (f.starter.value === 'file') {
          const textMode = f.mode.value === 'logo' || f.mode.value === 'python';
          const what = f.mode.value === 'python' ? 'Python program (.py)' : 'Logo program (.logo or .txt)';
          if (!f.file.files[0]) return formError(m, textMode ? `Choose a ${what}` : 'Choose a .xml file exported from Snap!');
          body.starter_xml = await readFileAsText(f.file.files[0]);
          const snapXML = /^\s*<(project|snapdata)/.test(body.starter_xml);
          if (textMode && snapXML) return formError(m, `This mode needs a ${what}, not a Snap! project`);
          if (!textMode && !snapXML) return formError(m, "That file doesn't look like a Snap! project");
        }
        const r = await api('POST', `/api/classes/${classId}/assignments`, body);
        close();
        go(f.starter.value === 'build' ? `#/starter/${r.id}` : `#/assignment/${r.id}`);
      } catch (err) { formError(m, err.message); }
    };
  });
}

async function tabStory(root, data) {
  const isTeacher = state.user.role === 'teacher';
  const id = data.class.id;
  const { posts } = await api('GET', `/api/classes/${id}/posts`);
  root.innerHTML = `<div style="max-width:680px">
    ${isTeacher ? `<form class="card" id="composer" style="margin-bottom:16px"><textarea name="text" rows="3" placeholder="Share news, a challenge of the week, or a shout-out…"></textarea>
      <div class="row end" style="margin-top:10px"><button>Post to class</button></div></form>` : ''}
    <div class="list">${posts.map(p => `<div class="post">
      <div class="head">${avatar(p.author_avatar, 40)}<div class="grow"><b>${esc(p.author_name)}</b><div class="small muted">${ago(p.created_at)}</div></div>
        ${isTeacher ? `<button class="ghost sm" data-del="${p.id}">Delete</button>` : ''}</div>
      <p>${esc(p.text)}</p>
      ${p.submission_id ? `${p.thumbnail ? `<img class="thumb" src="${p.thumbnail}" alt="">` : ''}
        <div class="row" style="margin-top:10px"><span class="pill">🧩 ${esc(p.student_name)} · ${esc(p.assignment_title)}</span><a class="btn sm ghost" href="#/shared/${p.id}">▶ Open project</a></div>` : ''}
    </div>`).join('') || `<div class="empty"><div class="big">📣</div>Nothing posted yet.</div>`}</div></div>`;
  if (isTeacher) {
    $('#composer', root).onsubmit = async e => {
      e.preventDefault();
      try { await api('POST', `/api/classes/${id}/posts`, { text: e.target.text.value }); viewClass(id, 'story'); } catch (err) { toast(err.message); }
    };
    $$('[data-del]', root).forEach(b => b.onclick = async () => { await api('DELETE', `/api/classes/${id}/posts/${b.dataset.del}`); viewClass(id, 'story'); });
  }
}

function tabCodes(root, data) {
  root.innerHTML = `
    <div class="toolbar"><p class="grow muted" style="margin:0">Students log in at <b>${esc(location.origin)}</b> with their personal code.</p>
      <button class="ghost" id="print">🖨️ Print cards</button></div>
    <div class="codes">${data.students.map(s => `<div class="code-card">${avatar(s.avatar, 52)}
      <div><div><b>${esc(s.name)}</b></div><div class="code">${esc(s.login_code)}</div><div class="small muted">${esc(data.class.name)}</div></div></div>`).join('')
      || `<div class="empty"><div class="big">🔑</div>Add students first.</div>`}</div>`;
  $('#print', root).onclick = () => window.print();
}

function tabSettings(root, data) {
  const c = data.class;
  root.innerHTML = `<div class="two-col">
    <div class="card"><h2>Behaviors</h2><p class="muted small">The skills you reward (or nudge). Shown when you click a student.</p>
      <div class="list history">${data.behaviors.map(b => `<div class="item"><span style="font-size:1.4rem">${esc(b.icon)}</span>
        <div class="grow title">${esc(b.name)}</div><span class="delta ${b.points > 0 ? 'pos' : 'neg'}">${signed(b.points)}</span>
        <button class="ghost sm" data-delb="${b.id}">Remove</button></div>`).join('')}</div>
      <form id="addb" class="row" style="margin-top:12px">
        <input name="icon" placeholder="🌟" style="width:70px" maxlength="4">
        <input name="name" placeholder="New behavior" class="grow" style="width:auto">
        <input name="points" type="number" value="1" min="-5" max="5" style="width:80px">
        <button>Add</button></form>
    </div>
    <div class="card"><h2>Class</h2>
      <form id="cls"><label>Name</label><input name="name" value="${esc(c.name)}">
      <label>Color</label><div class="swatches">${CLASS_COLORS.map(col => `<button type="button" class="swatch ${col === c.color ? 'on' : ''}" data-c="${col}" style="background:${col}"></button>`).join('')}</div>
      <div class="row end" style="margin-top:14px"><button>Save</button></div></form>
      <hr style="border:0;border-top:1px solid var(--line);margin:20px 0">
      <button class="bad" id="del-class">Delete class</button>
    </div></div>`;
  let color = c.color;
  $$('.swatch', root).forEach(s => s.onclick = () => { color = s.dataset.c; $$('.swatch', root).forEach(x => x.classList.toggle('on', x === s)); });
  $('#cls', root).onsubmit = async e => { e.preventDefault(); await api('PATCH', `/api/classes/${c.id}`, { name: e.target.name.value, color }); viewClass(c.id, 'settings'); toast('Saved'); };
  $('#addb', root).onsubmit = async e => {
    e.preventDefault();
    try { await api('POST', `/api/classes/${c.id}/behaviors`, Object.fromEntries(new FormData(e.target))); viewClass(c.id, 'settings'); } catch (err) { toast(err.message); }
  };
  $$('[data-delb]', root).forEach(b => b.onclick = async () => { await api('DELETE', `/api/classes/${c.id}/behaviors/${b.dataset.delb}`); viewClass(c.id, 'settings'); });
  const del = $('#del-class', root);
  del.onclick = async () => {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Click again to delete everything in this class'; return; }
    await api('DELETE', `/api/classes/${c.id}`); go('#/');
  };
}

async function tabMyPoints(root, data) {
  const { points } = await api('GET', `/api/classes/${data.class.id}/points`);
  const me = data.students.find(s => s.id === state.user.id);
  const pos = points.filter(p => p.points > 0).reduce((s, p) => s + p.points, 0);
  root.innerHTML = `<div class="two-col"><div>${historyList(points, false, false)}</div>
    <div class="card" style="text-align:center">${avatar(state.user.avatar, 110)}<h2 style="margin-top:10px">⭐ ${me ? me.points : 0} points</h2>
      <p class="muted">${pos} positive points earned so far. Keep coding! 💪</p></div></div>`;
}

function tabClassmates(root, data) {
  root.innerHTML = `<div class="grid students">${data.students.map(s => `<div class="student" style="cursor:default">
    ${avatar(s.avatar, 72)}<div class="name">${esc(s.name)}${s.id === state.user.id ? ' (you)' : ''}</div></div>`).join('')}</div>`;
}

// ---------------- assignment (teacher) ----------------
async function viewAssignment(aid) {
  if (state.user.role !== 'teacher') return go(`#/work/${aid}`);
  const data = await api('GET', `/api/assignments/${aid}`);
  const a = data.assignment, c = data.class;
  const subs = data.submissions;
  const counts = { submitted: 0, reviewed: 0, draft: 0, none: 0 };
  subs.forEach(s => counts[s.status || 'none']++);
  page([{ label: c.name, href: `#/class/${c.id}/projects` }, { label: a.title }], `
    <div class="two-col">
      <div>
        <div class="project-heading">
          <h1>${esc(a.title)} ${modePill(a)}${a.bug_hunt ? ' <span class="pill bug">🐞 Bug hunt</span>' : ''}</h1>
          ${a.test_count ? `<a class="btn" href="#/pulse/${a.id}">📊 Class pulse</a>` : ''}
        </div>
        <div class="row" style="margin-bottom:16px">
          <span class="pill todo">${counts.submitted} to review</span><span class="pill reviewed">${counts.reviewed} reviewed</span>
          <span class="pill draft">${counts.draft} in progress</span><span class="pill">${counts.none} not started</span></div>
        <div class="gallery">${subs.map(s => `${s.id ? `<a class="sub-card" href="#/review/${s.id}">` : '<div class="sub-card none">'}
          <div class="shot" aria-hidden="true">${s.thumbnail ? `<img src="${esc(s.thumbnail)}" alt="">` : s.id ? '🧩' : '💤'}</div>
          <div class="meta">${avatar(s.avatar, 30)}<b class="grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.name)}</b>
            ${s.tests_total ? `<span class="pill ${s.tests_passed === s.tests_total ? 'tests-all' : 'tests-some'}" title="Tests passed in the student's last test run">🧪 ${s.tests_passed}/${s.tests_total}</span>` : ''}
            ${s.id ? `<span class="pill ${s.status}">${s.status === 'reviewed' ? '★'.repeat(s.stars || 0) || 'Reviewed' : STATUS[s.status]}</span>` : '<span class="pill">Not started</span>'}</div>
        ${s.id ? '</a>' : '</div>'}`).join('') || '<div class="empty">No students in this class yet.</div>'}</div>
      </div>
      <div class="card">
        <h3>Instructions</h3><p class="desc">${esc(a.description) || '<span class="muted">No instructions.</span>'}</p>
        <p class="small muted">${a.reward ? `⭐ ${a.reward} points for turning in` : ''}${a.due_date ? ` · Due ${esc(a.due_date)}` : ''}</p>
        ${a.test_count ? `<p class="small muted">🧪 ${a.test_count} test${a.test_count > 1 ? 's' : ''} (${a.public_test_count} public, ${a.test_count - a.public_test_count} hidden)</p>` : ''}
        <p class="small muted">${MODES[modeOf(a)].icon} ${MODES[modeOf(a)].label} · Starter: ${a.has_starter ? '✅ custom starter project' : 'blank project'}</p>
        <div class="list">
          ${modeOf(a) === 'python' && a.test_count ? `<a class="btn ghost" href="#/bugs/${a.id}">🐞 ${a.bug_hunt ? 'Edit bug hunt' : 'Make it a bug hunt'}</a>` : ''}
          <a class="${a.test_count ? 'btn ghost' : 'btn'}" href="#/starter/${a.id}">${MODES[modeOf(a)].icon} ${a.has_starter ? 'Edit' : 'Build'} starter in ${editorName(a)}</a>
          <a class="btn ghost" href="#/reference/${a.id}">📖 ${a.has_reference ? `Reference (${a.reference_published ? 'published' : 'hidden'})` : 'Add a reference'}</a>
          <button class="ghost" id="edit">✏️ Edit details</button>
          <button class="ghost" id="del">🗑️ Delete project</button>
        </div>
      </div>
    </div>`);
  $('#edit').onclick = () => assignmentModal(c.id, a);
  const del = $('#del');
  del.onclick = async () => {
    if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Click again — this deletes all student work'; return; }
    await api('DELETE', `/api/assignments/${a.id}`); go(`#/class/${c.id}/projects`);
  };
}

// ---------------- bug hunt (teacher) ----------------
const BUG_CONCEPTS = ['loop bounds (off-by-one)', 'type conversion (input is text)', 'conditions and comparisons', 'updating a variable in a loop',
  'indentation / what is inside the loop', 'operator precedence', 'string formatting of the output'];

// line diff (LCS) between the solution and a buggy version: [{t:' '|'-'|'+', l}]
function lineDiff(a, b) {
  const x = a.replace(/\s+$/, '').split('\n'), y = b.replace(/\s+$/, '').split('\n');
  const dp = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--)
    dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { out.push({ t: ' ', l: x[i] }); i++; j++; }
    else if (i < x.length && (j >= y.length || dp[i + 1][j] >= dp[i][j + 1])) out.push({ t: '-', l: x[i++] });
    else out.push({ t: '+', l: y[j++] });
  }
  return out;
}
// show only changed lines with 2 lines of context
function diffHTML(a, b) {
  const d = lineDiff(a, b), keep = new Set();
  d.forEach((r, i) => { if (r.t !== ' ') for (let k = i - 2; k <= i + 2; k++) keep.add(k); });
  if (!keep.size) return '<div class="small muted">No change from the solution.</div>';
  let html = '', last = -1;
  d.forEach((r, i) => {
    if (!keep.has(i)) return;
    if (last >= 0 && i > last + 1) html += '<span class="gap">⋯</span>\n';
    html += `<span class="${r.t === '+' ? 'add' : r.t === '-' ? 'del' : ''}">${r.t} ${esc(r.l)}</span>\n`; last = i;
  });
  return `<pre class="diff">${html}</pre>`;
}

async function viewBugs(aid) {
  const [info, data] = await Promise.all([api('GET', `/api/assignments/${aid}/bugs`), api('GET', `/api/assignments/${aid}`)]);
  const a = data.assignment, c = data.class;
  // variants on the page: saved ones (kept) + new proposals; each {title, concept, explanation, symptom, code, check, keep}
  let variants = info.variants.map(v => ({ ...v, keep: true, check: null }));
  let spread = info.spread, busy = false;
  page([{ label: c.name, href: `#/class/${c.id}/projects` }, { label: a.title, href: `#/assignment/${a.id}` }, { label: 'Bug hunt' }], `
    <h1>🐞 Bug hunt</h1>
    <p class="muted" style="max-width:760px">Students get a program with a bug to <b>find and fix</b> instead of writing one from scratch.
      Give the working solution, choose what to practise, and approve the bugs. Each bug is run against your ${a.test_count} tests, so you can see it is detectable.</p>
    <section class="card bug-step"><h2>1. Working solution</h2>
      <p class="small muted">Only you see this. It must pass every test.</p>
      <textarea id="solution" class="code-ta" rows="12" spellcheck="false">${esc(info.solution || info.starter)}</textarea>
      <div class="row"><button class="ghost sm" id="check-sol">▶ Check against the tests</button><span id="sol-res" class="small"></span></div></section>
    <section class="card bug-step"><h2>2. What should students practise?</h2>
      <input id="concept" placeholder="e.g. loop bounds (off-by-one)" value="">
      <div class="chips">${BUG_CONCEPTS.map(k => `<button type="button" class="chip" data-concept="${esc(k)}">${esc(k)}</button>`).join('')}</div>
      <div class="row" style="margin-top:10px">
        <label class="small">Bugs <select id="count">${[1, 2, 3, 4].map(n => `<option ${n === 3 ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label class="small">Difficulty <select id="difficulty"><option value="clear">Clear: spot it by comparing outputs</option><option value="subtle">Subtle: needs careful reading</option></select></label>
        <div class="grow"></div>
        <button class="ghost sm" id="manual">✏️ Write a bug myself</button>
        ${info.ai ? '<button class="sm" id="propose">✨ Propose bugs</button>' : '<span class="small muted">AI is off (no OPENAI_API_KEY): write bugs yourself.</span>'}
      </div></section>
    <section id="variants"></section>
    <section class="card bug-step" id="dist"></section>`);

  const sol = () => $('#solution').value;
  $('#check-sol').onclick = async () => {
    const out = $('#sol-res'); out.textContent = '⏳ Running…';
    try {
      const r = await api('POST', `/api/assignments/${aid}/bugs/check`, { code: sol(), reference: sol() });
      out.innerHTML = r.passed === r.total ? `<span class="ok">✅ Passes all ${r.total} tests</span>`
        : `<span class="bad">❌ Passes ${r.passed}/${r.total}: test ${r.results.find(x => !x.pass).id + 1} fails${r.results.find(x => !x.pass).error ? ` (${esc(r.results.find(x => !x.pass).error.split('\n').filter(Boolean).pop())})` : ''}</span>`;
    } catch (e) { out.textContent = '⚠️ ' + e.message; }
  };
  $$('[data-concept]').forEach(b => b.onclick = () => { $('#concept').value = b.dataset.concept; });

  const verdict = ch => {
    if (!ch) return '<span class="pill">not checked yet</span>';
    const ok = ch.passed < ch.total && !ch.warnings.length;
    return `<span class="pill ${ok ? 'tests-all' : 'tests-some'}">${ok ? '✔ detectable' : '⚠ check this'}: fails ${ch.total - ch.passed}/${ch.total} tests</span>
      ${ch.warnings.map(w => `<div class="small warn">⚠ ${esc(w)}</div>`).join('')}`;
  };
  function renderVariants() {
    const root = $('#variants');
    root.innerHTML = !variants.length ? '' : `<h2 style="margin:24px 0 10px">3. Bugs to use</h2>` + variants.map((v, i) => `
      <article class="card bug-card ${v.keep ? 'kept' : ''}" data-i="${i}">
        <header class="row"><label class="keep"><input type="checkbox" data-k="keep" ${v.keep ? 'checked' : ''}> Use</label>
          <input class="grow title-in" data-k="title" value="${esc(v.title)}" placeholder="Name of the bug (only you see it)">
          <span class="pill">${esc(v.concept || 'bug')}</span>
          <button class="ghost sm" data-act="recheck">↻ Check</button><button class="ghost sm" data-act="rm" title="Remove">🗑</button></header>
        <div class="row" style="margin:6px 0">${verdict(v.check)}</div>
        ${v.explanation ? `<p class="small"><b>What it teaches:</b> ${esc(v.explanation)}</p>` : ''}
        ${v.symptom ? `<p class="small muted"><b>Students will see:</b> ${esc(v.symptom)}</p>` : ''}
        ${diffHTML(sol(), v.code)}
        <details><summary class="small">Edit the code</summary><textarea class="code-ta" data-k="code" rows="10" spellcheck="false">${esc(v.code)}</textarea></details>
      </article>`).join('');
    $$('.bug-card', root).forEach(card => {
      const v = variants[card.dataset.i];
      $('[data-k=keep]', card).onchange = e => { v.keep = e.target.checked; card.classList.toggle('kept', v.keep); renderDist(); };
      $('[data-k=title]', card).oninput = e => { v.title = e.target.value; renderDist(); };
      $('[data-k=code]', card).onchange = e => { v.code = e.target.value; v.check = null; recheck(v); };
      $('[data-act=rm]', card).onclick = () => { variants.splice(card.dataset.i, 1); renderVariants(); renderDist(); };
      $('[data-act=recheck]', card).onclick = () => recheck(v);
    });
  }
  async function recheck(v) {
    try { v.check = await api('POST', `/api/assignments/${aid}/bugs/check`, { code: v.code, reference: sol() }); }
    catch (e) { toast(e.message); }
    renderVariants();
  }
  function renderDist() {
    const kept = variants.filter(v => v.keep);
    const order = [...info.students].sort((x, y) => x.id - y.id);
    const who = k => order.filter((s, i) => (spread ? i % kept.length : 0) === k);
    $('#dist').innerHTML = `<h2>4. Who gets which bug</h2>
      ${kept.length ? `<div class="seg-row">
        <label><input type="radio" name="spread" value="0" ${spread ? '' : 'checked'}> Same bug for everyone <span class="small muted">(the first one)</span></label>
        <label><input type="radio" name="spread" value="1" ${spread ? 'checked' : ''} ${kept.length < 2 ? 'disabled' : ''}> Spread the bugs across the class</label></div>
        <ul class="who-gets">${kept.map((v, k) => who(k).length || !spread ? `<li><b>${k + 1}. ${esc(v.title || 'Bug')}</b>: ${who(k).map(s => esc(s.name)).join(', ') || '<span class="muted">nobody</span>'}</li>` : '').join('')}</ul>
        <p class="small muted">Students who already started this project keep their own code. ${spread ? 'Spreading bugs lets students explain their bug to a classmate who had a different one.' : ''}</p>`
        : '<p class="muted">No bugs selected yet. Saving now turns the bug hunt off and students start from the normal starter.</p>'}
      <div class="row end"><button id="save-bugs">💾 Save bug hunt</button></div>`;
    $$('input[name=spread]').forEach(r => r.onchange = () => { spread = r.value === '1'; renderDist(); });
    $('#save-bugs').onclick = async () => {
      try {
        const r = await api('PUT', `/api/assignments/${aid}/bugs`, { solution: sol(), spread, variants: kept });
        toast(r.variants.length ? `🐞 Bug hunt saved with ${r.variants.length} bug${r.variants.length > 1 ? 's' : ''}` : 'Bug hunt turned off');
        go(`#/assignment/${aid}`);
      } catch (e) { toast(e.message, 4000); }
    };
  }
  $('#manual').onclick = () => {
    variants.push({ title: 'My bug', concept: $('#concept').value.trim(), explanation: '', symptom: '', code: sol(), check: null, keep: true });
    renderVariants(); renderDist();
    const cards = $$('.bug-card'); const last = cards[cards.length - 1];
    $('details', last).open = true; $('textarea', last).focus();
  };
  const pb = $('#propose');
  if (pb) pb.onclick = async () => {
    if (busy) return;
    busy = true; pb.disabled = true; pb.textContent = '⏳ Writing and testing bugs…';
    try {
      const r = await api('POST', `/api/assignments/${aid}/bugs/propose`, { solution: sol(), concept: $('#concept').value, count: $('#count').value, difficulty: $('#difficulty').value });
      variants.push(...r.variants.map(v => ({ ...v, keep: v.check.passed < v.check.total && !v.check.warnings.length })));
      renderVariants(); renderDist();
      if (!r.variants.length) toast('No usable bug came back. Try again or describe the concept differently.', 4000);
    } catch (e) { toast(e.message, 5000); }
    finally { busy = false; pb.disabled = false; pb.textContent = '✨ Propose more bugs'; }
  };
  $('#solution').addEventListener('change', () => renderVariants()); // diffs follow the solution
  renderVariants(); renderDist();
  variants.forEach(v => recheck(v)); // saved bugs: show their current verdict
}

// ---------------- hints (student) ----------------
function studentHints(root, aid) {
  let data = null, asking = false;
  const render = () => {
    if (!data) return;
    const st = data.status;
    if (!st.max) { root.innerHTML = ''; return; }
    root.innerHTML = `<div class="hint-card">
      <h3>💡 Hints</h3>
      ${data.hints.map(h => `<div class="hint lvl${h.level}">
        <div class="row"><span class="pill">${HINT_LEVELS[h.level][0]}</span><span class="small muted grow">${h.level > 1 ? esc(h.concept) : ''}</span>
          <button class="ghost sm ${h.helpful === true ? 'on' : ''}" data-rate="${h.id}" data-v="1" title="This helped">👍</button>
          <button class="ghost sm ${h.helpful === false ? 'on' : ''}" data-rate="${h.id}" data-v="0" title="This didn't help">👎</button></div>
        <p>${esc(h.hint)}</p>${h.experiment ? `<p class="exp">🔬 <b>Try this:</b> ${esc(h.experiment)}</p>` : ''}</div>`).join('')}
      ${st.available
        ? `<button class="sm" id="ask-hint" ${asking ? 'disabled' : ''}>${asking ? '⏳ Thinking…' : data.hints.length ? '💡 Next hint' : '💡 Get a hint'}</button>`
        : `<p class="small muted">${esc(st.reason)}</p>`}
      <p class="small muted">Hints never give you the answer. Your teacher allows up to <b>${HINT_LEVELS[st.max][0].toLowerCase()}</b> hints and can see the ones you get.</p>
    </div>`;
    const ask = $('#ask-hint', root);
    if (ask) ask.onclick = async () => {
      asking = true; render();
      try { const r = await api('POST', `/api/assignments/${aid}/hint`); data = { hints: r.hints, status: r.status }; }
      catch (e) { toast(e.message, 4000); await reload(); }
      finally { asking = false; render(); }
    };
    $$('[data-rate]', root).forEach(b => b.onclick = async () => {
      const h = data.hints.find(x => x.id === Number(b.dataset.rate));
      const v = b.dataset.v === '1';
      const helpful = h.helpful === v ? null : v;
      try { await api('POST', `/api/hints/${h.id}/rate`, { helpful }); h.helpful = helpful; render(); } catch (e) { toast(e.message); }
    });
  };
  const reload = async () => { try { data = await api('GET', `/api/assignments/${aid}/hints`); render(); } catch (_) {} };
  reload();
  return { reload };
}

// ---------------- contextual tutor (student) ----------------
function studentTutor(root, aid) {
  let data = null, asking = false, draft = '';
  const render = () => {
    if (!data || !data.status.max) { root.innerHTML = ''; return; }
    const st = data.status;
    root.innerHTML = `<div class="hint-card">
      <h3>🧑‍🏫 Ask the tutor</h3>
      ${data.turns.map(t => `<p class="chat-msg mine">${esc(t.question)}</p>
        <div class="hint lvl${t.level}"><p>${esc(t.answer)}</p>${t.experiment ? `<p class="exp">🔬 <b>Try this:</b> ${esc(t.experiment)}</p>` : ''}</div>`).join('')}
      ${st.available
        ? `<form><textarea rows="2" maxlength="600" aria-label="Your question" placeholder="What do you want to understand?">${esc(draft)}</textarea>
            <button class="sm" ${asking ? 'disabled' : ''}>${asking ? '⏳ Thinking…' : 'Ask'}</button></form>`
        : `<p class="small muted">${esc(st.reason)}</p>`}
      <p class="small muted">The tutor asks questions and suggests experiments; it does not give the answer. Your teacher can read this conversation.</p>
    </div>`;
    const form = $('form', root);
    if (!form) return;
    $('textarea', form).oninput = e => { draft = e.target.value; };
    form.onsubmit = async e => {
      e.preventDefault();
      const question = draft.trim();
      if (!question || asking) return;
      asking = true; render();
      try { data = await api('POST', `/api/assignments/${aid}/tutor`, { question }); draft = ''; }
      catch (err) { toast(err.message, 4000); } // the question stays written, to try again
      finally { asking = false; render(); }
    };
  };
  const reload = async () => {
    if (asking) return;
    try { data = await api('GET', `/api/assignments/${aid}/tutor`); render(); } catch (_) {}
  };
  reload();
  return { reload };
}

// ---------------- class pulse (teacher) ----------------
const PULSE = {
  stuck: { icon: '🧱', label: 'Stuck', hint: 'Many runs, no better score' },
  working: { icon: '🛠️', label: 'Working', hint: 'Making progress' },
  solved: { icon: '✅', label: 'Solved', hint: 'Latest full run passes' },
  not_started: { icon: '💤', label: 'Not started', hint: 'No test runs yet' },
};

async function viewPulse(aid) {
  if (state.user.role !== 'teacher') return go(`#/work/${aid}`);
  let data = await api('GET', `/api/assignments/${aid}/pulse`);
  const a = data.assignment, c = data.class;
  let busy = false;
  page([{ label: c.name, href: `#/class/${c.id}/projects` }, { label: a.title, href: `#/assignment/${a.id}` }, { label: 'Class pulse' }], `
    <div class="pulse-head">
      <div class="grow"><h1>📊 Class pulse</h1>
        <p class="muted"><b>${esc(a.title)}</b> · Progress and test results refresh every 30 seconds.</p></div>
    </div>
    <section class="pulse-status" id="p-status"></section>
    <div class="two-col pulse-cols">
      <section id="p-ai"></section>
      <div><section class="card" id="p-tests"></section><section class="card hidden" id="p-bugs" style="margin-top:20px"></section><section class="card" id="p-hints" style="margin-top:20px"></section></div>
    </div>`);
  const byId = () => new Map(data.students.map(s => [s.id, s]));

  function renderStatus() {
    const groups = Object.keys(PULSE).map(k => [k, data.students.filter(s => s.status === k)]);
    $('#p-status').innerHTML = groups.map(([k, list]) => `
      <div class="card pulse-col ${k}">
        <header><span class="n">${list.length}</span><b>${PULSE[k].icon} ${PULSE[k].label}</b></header>
        <div class="small muted">${PULSE[k].hint}</div>
        <ul>${list.map(s => `<li title="${esc(s.reason)}">${avatar(s.avatar, 26)}<span class="grow"><b>${esc(s.name)}</b>
          <span class="small muted">${esc(s.reason)}${s.hints ? ` · 💡 ${s.hints}` : ''}${s.last_at ? ` · ${ago(s.last_at)}` : ''}</span></span></li>`).join('') || '<li class="small muted">Nobody</li>'}</ul>
      </div>`).join('');
  }

  function renderBugs() {
    const root = $('#p-bugs'), byBug = new Map();
    data.students.filter(s => s.bug).forEach(s => {
      const b = byBug.get(s.bug_index) || { title: s.bug, list: [] };
      b.list.push(s); byBug.set(s.bug_index, b);
    });
    root.classList.toggle('hidden', !byBug.size);
    root.innerHTML = `<h3>🐞 Planted bugs</h3>${[...byBug].sort((x, y) => x[0] - y[0]).map(([i, b]) => {
      const fixed = b.list.filter(s => s.status === 'solved');
      return `<div class="pulse-test"><div class="row"><b class="grow">${i + 1}. ${esc(b.title)}</b><span class="small"><b>${fixed.length}</b>/${b.list.length} fixed</span></div>
        <div class="bar good"><i style="width:${b.list.length ? Math.round(100 * fixed.length / b.list.length) : 0}%"></i></div>
        <div class="small muted">${b.list.map(s => `${s.status === 'solved' ? '✅ ' : s.status === 'stuck' ? '🧱 ' : ''}${esc(s.name)}`).join(', ')}</div></div>`;
    }).join('')}${byBug.size > 1 ? '<p class="small muted">Idea: pair a student who fixed one bug with someone who has another, and have them explain their bug to each other.</p>' : ''}`;
  }

  function renderTests() {
    $('#p-tests').innerHTML = `<h3>🧪 Where the class fails</h3>
      <p class="small muted">Each student's latest result per test.</p>
      ${data.tests.map(t => {
        const pct = t.tried ? Math.round(100 * t.failing / t.tried) : 0;
        return `<div class="pulse-test"><div class="row"><b class="grow">Test ${t.id + 1} <span class="pill">${t.public ? 'public' : 'hidden'}</span></b>
          <span class="small"><b>${t.failing}</b>/${t.tried} failing</span></div>
          <div class="bar"><i style="width:${pct}%"></i></div>
          <code class="small">${esc(t.input.split('\n').slice(0, 3).join(' ⏎ ') || '(no input)')}</code></div>`;
      }).join('')}`;
  }

  const people = (ids, current) => ids.map(id => byId().get(id)).filter(Boolean).map(s => {
    const moved = current && s.status === 'solved';
    return `<span class="who ${moved ? 'moved' : ''}" title="${esc(s.name)}${moved ? ' (solved since)' : ''}">${avatar(s.avatar, 24)}${esc(s.name)}${moved ? ' ✅' : ''}</span>`;
  }).join('');

  // the AI only saw anonymous labels (S1, S2…); show the teacher names instead
  const named = text => esc(text).replace(/\bS(\d+)\b/g, (m, n) => {
    const s = data.insight && data.insight.labels && byId().get(data.insight.labels['S' + n]);
    return s ? `<b>${esc(s.name)}</b>` : 'another student';
  });

  function renderAI() {
    const root = $('#p-ai'), ins = data.insight;
    const struggling = data.students.filter(s => s.status === 'stuck' || s.status === 'working').length;
    const btn = label => data.ai
      ? `<button id="analyze" ${busy ? 'disabled' : ''}>${busy ? '⏳ Analysing… (≈ 20 s)' : label}</button>`
      : `<p class="small muted">AI analysis is off. Start the server with <code>OPENAI_API_KEY</code> set to enable it.</p>`;
    if (!ins) {
      root.innerHTML = `<div class="card pulse-intro"><h2>🔍 Shared misconceptions</h2>
        <p>The AI reads the code and failing tests of the ${struggling} student${struggling === 1 ? '' : 's'} still working, works out
        <i>why</i> each program fails, then groups students who share the same misunderstanding.</p>
        <p class="small muted">It sees anonymous labels, never names. It won't write fixes: you get questions to ask and options for the next lesson, and you decide.</p>
        ${btn('🔍 Find shared misconceptions')}</div>`;
    } else {
      const fresh = data.new_runs_since_insight;
      root.innerHTML = `
        <div class="row pulse-ai-head"><h2 class="grow">🔍 Shared misconceptions</h2>
          <span class="small muted">Analysed ${ago(ins.created_at)} · ${ins.diagnosed} run${ins.diagnosed === 1 ? '' : 's'} diagnosed${fresh ? ` · <b>${fresh} new run${fresh === 1 ? '' : 's'} since</b>` : ''}</span>
          ${data.ai ? `<button class="${fresh ? '' : 'ghost'} sm" id="analyze" ${busy ? 'disabled' : ''}>${busy ? '⏳ Analysing…' : '↻ Re-analyse'}</button>` : ''}</div>
        ${ins.observations.length ? `<div class="card pulse-obs"><b>What stands out</b><ul>${ins.observations.map(o => `<li>${named(o)}</li>`).join('')}</ul></div>` : ''}
        ${ins.groups.map((g, i) => `
          <article class="card pulse-group ${g.verdict || ''}">
            <header><h3 class="grow">${named(g.title)}</h3><span class="pill">${esc(g.concept)}</span><span class="pill todo">${g.students.length} student${g.students.length === 1 ? '' : 's'}</span></header>
            <p>${named(g.summary)}</p>
            <div class="people">${people(g.students, true)}</div>
            ${g.helpers.length ? `<div class="people helpers"><span class="small"><b>🤝 Had this too and solved it:</b></span>${people(g.helpers)}</div>` : ''}
            ${g.example ? `<details><summary>Anonymous example to discuss</summary><pre class="pulse-code">${esc(g.example)}</pre></details>` : ''}
            <div class="pulse-lists">
              <div><b>💬 Questions to ask</b><ul>${g.questions.map(q => `<li>${named(q)}</li>`).join('')}</ul></div>
              <div><b>🗓️ Options for next lesson</b><ul>${g.options.map(o => `<li>${named(o)}</li>`).join('')}</ul></div>
            </div>
            <footer class="row"><span class="small muted grow">Does this match what you see in class?</span>
              <button class="sm ${g.verdict === 'agree' ? '' : 'ghost'}" data-v="agree" data-g="${i}">👍 Accurate</button>
              <button class="sm ${g.verdict === 'disagree' ? 'bad' : 'ghost'}" data-v="disagree" data-g="${i}">👎 Not accurate</button></footer>
          </article>`).join('') || '<div class="card muted">No shared misconception found.</div>'}`;
      $$('[data-v]', root).forEach(b => b.onclick = async () => {
        const g = ins.groups[b.dataset.g];
        const verdict = g.verdict === b.dataset.v ? null : b.dataset.v;
        try { await api('POST', `/api/insights/${ins.id}/verdict`, { group: Number(b.dataset.g), verdict }); g.verdict = verdict; renderAI(); }
        catch (e) { toast(e.message); }
      });
    }
    const an = $('#analyze', root);
    if (an) an.onclick = async () => {
      busy = true; renderAI();
      try {
        const r = await api('POST', `/api/assignments/${aid}/pulse/analyze`);
        data.insight = r.insight; data.new_runs_since_insight = 0;
      } catch (e) { toast(e.message, 4500); }
      finally { busy = false; renderAI(); }
    };
  }

  let hintData = null;
  async function renderHints() {
    try { hintData = await api('GET', `/api/assignments/${aid}/hints`); } catch (_) { return; }
    const root = $('#p-hints'), hs = hintData.hints;
    const rated = hs.filter(h => h.helpful !== null), up = rated.filter(h => h.helpful).length;
    root.innerHTML = `<h3>💡 Hints given</h3>
      <label class="small">Most help students can get</label>
      <select id="hint-level">${[0, 1, 2, 3].map(l => `<option value="${l}" ${hintData.hint_level === l ? 'selected' : ''}>${HINT_LEVELS[l][0]}: ${HINT_LEVELS[l][1]}</option>`).join('')}</select>
      <p class="small muted">${hs.length} hint${hs.length === 1 ? '' : 's'} so far${rated.length ? ` · students found ${up}/${rated.length} rated hints helpful` : ''}.</p>
      <div class="hint-log">${hs.slice(0, 30).map(h => `<details><summary>${avatar(h.avatar, 20)} <b>${esc(h.name)}</b>
          <span class="pill">${HINT_LEVELS[h.level][0]}</span> <span class="small muted">at ${h.passed}/${h.total} · ${ago(h.created_at)}${h.helpful === true ? ' · 👍' : h.helpful === false ? ' · 👎' : ''}</span></summary>
        <p class="small">${esc(h.hint)}</p>${h.experiment ? `<p class="small">🔬 ${esc(h.experiment)}</p>` : ''}</details>`).join('')}</div>`;
    api('GET', `/api/assignments/${aid}/tutor`).then(({ turns }) => {
      if (!turns.length || !root.isConnected) return;
      root.insertAdjacentHTML('beforeend', `<h3>🧑‍🏫 Questions to the tutor</h3><div class="hint-log">${turns.map(t => `<details><summary>${avatar(t.avatar, 20)} <b>${esc(t.name)}</b>
        <span class="pill">${HINT_LEVELS[t.level][0]}</span> <span class="small muted">${ago(t.created_at)}</span></summary>
        <p class="small"><b>${esc(t.question)}</b></p><p class="small">${esc(t.answer)}</p>${t.experiment ? `<p class="small">🔬 ${esc(t.experiment)}</p>` : ''}</details>`).join('')}</div>`);
    }).catch(() => {});
    $('#hint-level', root).onchange = async e => {
      try { await api('PUT', `/api/assignments/${aid}`, { hint_level: e.target.value }); toast(`Hints: ${HINT_LEVELS[e.target.value][0]}`); }
      catch (err) { toast(err.message); }
    };
  }

  renderStatus(); renderTests(); renderBugs(); renderAI(); renderHints();
  // live during a lesson: refresh statuses and test bars (not the AI analysis) every 30 s
  const timer = setInterval(async () => {
    try {
      const fresh = await api('GET', `/api/assignments/${aid}/pulse`);
      data = { ...fresh, insight: busy ? data.insight : fresh.insight };
      renderStatus(); renderTests(); renderBugs(); if (!busy) renderAI();
      if (!document.activeElement || document.activeElement.id !== 'hint-level') renderHints();
    } catch (_) {}
  }, 30000);
  cleanup = () => clearInterval(timer);
}

// ---------------- editor screens ----------------
function editorShell(crumbs, barHTML, sideHTML, what = 'Snap!') {
  page(crumbs, `<div class="editor">
    <div class="editor-bar">${barHTML}</div>
    <div class="editor-body"><div id="snap-host" style="flex:1;display:flex;min-width:0"><div class="empty" id="snap-loading" style="margin:auto">⏳ Starting ${what}…</div></div>
    ${sideHTML != null ? `<aside class="side" id="side">${sideHTML}</aside>` : ''}</div></div>`, true);
  const toggle = $('#toggle');
  if (toggle) toggle.onclick = () => setEditorSide($('#side').classList.contains('collapsed'));
}
function setEditorSide(open) {
  $('#side').classList.toggle('collapsed', !open);
  $('#toggle').setAttribute('aria-expanded', open);
}
async function startSnap(mode) {
  const host = $('#snap-host');
  const snap = await mountSnap(host, mode);
  $('#snap-loading')?.remove();
  return snap;
}
function guardUnload(snap) {
  const h = e => { if (snap.dirty()) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', h);
  return () => window.removeEventListener('beforeunload', h);
}

// student working on an assignment
async function viewWork(aid) {
  const data = await api('GET', `/api/assignments/${aid}`);
  const a = data.assignment, c = data.class;
  let sub = data.submission;
  const hasTerminalTests = modeOf(a) === 'terminal' && a.test_count > 0;
  const feedbackCard = (f, title) => `<div class="feedback-card"><h3>${title}</h3>
        ${f.stars ? `<div class="stars-show" role="img" aria-label="${f.stars} out of 3 stars">${'★'.repeat(f.stars)}<span>${'★'.repeat(3 - f.stars)}</span></div>` : ''}
        <p class="desc">${esc(f.feedback) || 'Great work!'}</p></div>`;
  // each comment stays with the version it was written about, newest first
  const feedbackHTML = () => {
    const reviewed = (sub?.versions || []).filter(v => v.reviewed_at).reverse();
    if (reviewed.length) return reviewed.map(v => feedbackCard(v, `Feedback on version ${v.number}`)).join('');
    return sub && (sub.feedback || sub.stars) ? feedbackCard(sub, 'Feedback from your teacher') : '';
  };
  editorShell([{ label: c.name, href: `#/class/${c.id}/projects` }, { label: a.title }],
    `<span class="title">${esc(a.title)}</span>${modePill(a)}<span class="pill ${sub?.status || 'todo'}" id="status">${sub ? STATUS[sub.status] : 'To do'}</span>
     <span class="save-state" id="save-state" role="status"></span><div class="grow"></div>
     <button class="ghost sm" id="toggle" aria-controls="side" aria-expanded="true">📋 Instructions</button>
     ${hasTerminalTests ? '<button class="ghost sm" id="open-tests" disabled>🧪 Open tests</button>' : ''}
     <button class="ghost sm" id="chat">💬 Teacher</button>
     <button class="ghost sm" id="save" disabled>💾 Save</button>
     <button class="good sm" id="submit" disabled>📬 ${sub && sub.status !== 'draft' ? 'Turn in again' : 'Turn in'}</button>`,
    `<div id="fb">${feedbackHTML()}</div>${a.bug_hunt ? `<div class="bug-banner"><b>🐞 Bug hunt</b><br>This program has a bug. Run the tests, work out what goes wrong and fix it. Change as little as you can: no need to rewrite it!</div>` : ''}<h3>Instructions</h3><p class="desc">${esc(a.description) || '<span class="muted">Have fun building!</span>'}</p>
     ${modeOf(a) === 'python' ? `<p class="small muted">🐍 Best done in <b>PyCharm</b>: open the <b>SnapDojo</b> tool window, log in with your code and open this project. You can also edit here.</p>` : ''}
     ${a.test_count ? `<p class="small muted">🧪 ${a.test_count} test${a.test_count > 1 ? 's' : ''} · ${modeOf(a) === 'python' ? 'Run them from PyCharm.' : 'Open tests to compare your output with the expected output.'}</p>
       <p id="test-score" class="test-score" role="status">${sub?.tests_total ? `Last run · ${sub.tests_passed}/${sub.tests_total} passed` : 'Run all tests to see your score.'}</p>` : ''}
     ${a.reward ? `<p class="small muted">⭐ Turn it in to earn ${a.reward} points.</p>` : ''}${a.due_date ? `<p class="small muted">📅 Due ${esc(a.due_date)}</p>` : ''}
     <div id="reference-box"></div>
     ${a.test_count ? '<div id="hints"></div><div id="tutor"></div>' : ''}`, editorName(a));
  const referenceBox = turnedIn => {
    $('#reference-box').innerHTML = !a.reference_published ? ''
      : turnedIn ? `<p><a class="btn" href="#/compare/${a.id}">📖 Compare with your teacher's reference</a></p>`
      : '<p class="small muted">📖 Your teacher has published a reference. Turn in your work to compare it.</p>';
  };
  referenceBox(!!sub?.versions?.length);
  const testScore = $('#test-score');
  $('#chat').onclick = () => openChat(c.id, state.user.id, 'Your teacher');
  const narrowEditor = matchMedia('(max-width: 860px)');
  if (sub?.status === 'draft' && !sub.feedback && narrowEditor.matches) setEditorSide(false);

  const [snap, project] = await Promise.all([startSnap(modeOf(a)), api('GET', `/api/assignments/${aid}/project`)]);
  snap.load(project.xml, a.title);
  const saveButton = $('#save'), submitButton = $('#submit');
  const statusPill = $('#status'), stateEl = $('#save-state');
  saveButton.disabled = submitButton.disabled = false;

  let writeQueue = Promise.resolve();
  let pendingWrites = 0;
  let pendingTurnIn;
  let leaving = false;
  const content = xml => xml.replace(/<(thumbnail|pentrails)>[\s\S]*?<\/\1>/g, '');
  function saveError(error, submit) {
    stateEl.textContent = submit ? '⚠️ Turn-in failed' : '⚠️ Not saved';
    toast(error.message);
  }
  function save(submit = false, xml) {
    if (submit && submitButton.disabled) return;
    let body;
    try {
      // Capture the click now, even when another save is still in flight.
      body = submit && pendingTurnIn ? pendingTurnIn : { xml: xml ?? snap.xml(), thumbnail: snap.thumbnail(), submit };
      if (submit && !pendingTurnIn) {
        // getRandomValues also works on the pilot's plain HTTP LAN address.
        body.request_id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
      }
    } catch (error) {
      saveError(error, submit);
      return;
    }
    if (submit) {
      pendingTurnIn = body;
      submitButton.disabled = true;
    }
    pendingWrites++;
    writeQueue = writeQueue.then(() => write(body));
    return writeQueue;
  }
  async function write(body) {
    const { submit } = body;
    stateEl.textContent = submit ? 'Turning in…' : 'Saving…';
    try {
      const r = await api('PUT', `/api/assignments/${aid}/submission`, body);
      if (submit) pendingTurnIn = undefined;
      const sameProject = content(snap.xml()) === content(body.xml);
      if (!r.repeated && sameProject) snap.clean();
      sub = { ...(sub || {}), status: r.status };
      statusPill.className = `pill ${r.status}`;
      statusPill.textContent = STATUS[r.status];
      stateEl.textContent = `Saved ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
      if (submit) {
        submitButton.textContent = '📬 Turn in again';
        if (!leaving) referenceBox(true);
        stateEl.textContent = `Turned in as version ${r.version}`;
        if (r.repeated) toast(`Version ${r.version} is already turned in.`);
        else if (r.awarded) burst('📬', r.awarded, 'Project turned in!'); else { chime(true); toast('Turned in! Your teacher will take a look 👀'); }
        // A newer edit belongs to the draft, even when the older delivery was retried.
        if (!sameProject && !leaving) save(false);
      }
      return r;
    } catch (error) {
      if (submit) {
        // a 4xx means nothing was delivered: send the project as it is at the next click, not this rejected copy
        if (error.status >= 400 && error.status < 500) pendingTurnIn = undefined;
        submitButton.textContent = pendingTurnIn ? '↻ Retry turn-in' : sub && sub.status !== 'draft' ? '📬 Turn in again' : '📬 Turn in';
      }
      saveError(error, submit);
    } finally {
      pendingWrites--;
      if (submit && !leaving) submitButton.disabled = false;
    }
  }
  saveButton.onclick = () => save(false);
  submitButton.onclick = () => save(true);
  // the server judges the outputs, so hidden expected outputs never reach the browser
  snap.setTests(a.tests, async (results, run) => {
    // compare the code, not the XML: running a program changes the variable values saved in it
    if (snap.code() !== run.code) throw new Error('The project changed during the tests. Run them again.');
    const r = (await api('POST', `/api/assignments/${aid}/check`, { results, code: run.code, project_hash: run.hash, tests_rev: a.tests_rev })).results;
    if (testScore && r.length === a.test_count) testScore.textContent = `Last run · ${r.filter(test => test.pass).length}/${a.test_count} passed`;
    hintBox && hintBox.reload(); // a new run may unlock the next hint
    tutorBox && tutorBox.reload();
    return r;
  }, false, async () => {
    const code = snap.code();
    const saved = await save(false, snap.xml());
    if (!saved) throw new Error('Save the project before running tests.');
    if (snap.code() !== code) throw new Error('The project changed while saving. Run the tests again.');
    return { code, hash: saved.project_hash };
  });
  if (hasTerminalTests) {
    const openTests = $('#open-tests');
    openTests.disabled = false;
    openTests.onclick = () => {
      if (narrowEditor.matches) setEditorSide(false);
      snap.openTests();
    };
  }
  const hintBox = a.test_count ? studentHints($('#hints'), aid) : null;
  const tutorBox = a.test_count ? studentTutor($('#tutor'), aid) : null;
  const autosave = setInterval(() => { if (!pendingWrites && snap.dirty()) save(false); }, 45000);
  // the teacher can ask for the latest version (🔄 Sync in their review screen): save now, even without changes
  let syncing = false;
  const syncPoll = setInterval(async () => {
    if (syncing) return;
    syncing = true;
    try {
      const r = await api('GET', `/api/assignments/${aid}/sync`);
      if (!leaving && r.save_request && await save(false)) toast('👀 Your teacher is looking at your project');
    }
    catch (_) {} finally { syncing = false; }
  }, 3000);
  const unguard = guardUnload(snap);
  cleanup = async () => {
    leaving = true;
    saveButton.disabled = submitButton.disabled = true;
    clearInterval(autosave);
    clearInterval(syncPoll);
    unguard();
    await writeQueue;
    if (snap.dirty()) await save(false);
    snap.stop();
  };
}

// teacher editing the starter project
async function viewStarter(aid) {
  const data = await api('GET', `/api/assignments/${aid}`);
  const a = data.assignment, c = data.class;
  editorShell([{ label: c.name, href: `#/class/${c.id}/projects` }, { label: a.title, href: `#/assignment/${a.id}` }, { label: 'Starter project' }],
    `<span class="title">Starter for “${esc(a.title)}”</span>${modePill(a)}<span class="save-state" id="save-state">Students begin from this project.</span><div class="grow"></div>
     <button class="ghost sm" id="clear">Reset to blank</button><button class="good sm" id="save" disabled>💾 Save starter</button>`, null, editorName(a));
  const [snap, project] = await Promise.all([startSnap(modeOf(a)), api('GET', `/api/assignments/${aid}/project`)]);
  snap.load(project.xml, a.title);
  snap.setTests(a.tests, null, true);
  $('#save').disabled = false;
  $('#save').onclick = async () => {
    await api('PUT', `/api/assignments/${aid}`, { starter_xml: snap.xml() });
    snap.clean(); $('#save-state').textContent = '✅ Starter saved'; toast('Starter project saved');
  };
  const clr = $('#clear');
  clr.onclick = async () => {
    if (!clr.dataset.sure) { clr.dataset.sure = 1; clr.textContent = 'Click again to confirm'; return; }
    await api('PUT', `/api/assignments/${aid}`, { starter_xml: null }); snap.load(null, a.title); toast('Starter cleared');
    delete clr.dataset.sure; clr.textContent = 'Reset to blank';
  };
  const unguard = guardUnload(snap);
  cleanup = () => { unguard(); snap.stop(); };
}

// teacher building and publishing the reference solution
async function viewReference(aid) {
  if (state.user.role !== 'teacher') return go(`#/compare/${aid}`);
  const [data, ref] = await Promise.all([api('GET', `/api/assignments/${aid}`), api('GET', `/api/assignments/${aid}/reference`)]);
  const a = data.assignment, c = data.class;
  let saved = !!ref.xml, published = ref.published;
  editorShell([{ label: c.name, href: `#/class/${c.id}/projects` }, { label: a.title, href: `#/assignment/${a.id}` }, { label: 'Reference' }],
    `<span class="title">Reference for “${esc(a.title)}”</span>${modePill(a)}<span class="save-state" id="save-state" role="status"></span><div class="grow"></div>
     <button class="ghost sm" id="save" disabled>💾 Save reference</button><button class="good sm" id="publish" disabled></button>`, null, editorName(a));
  const paint = () => {
    $('#save-state').textContent = published ? 'Published: students can see it next to work they turned in.'
      : saved ? 'Saved. Only you can see it.' : 'Not saved yet. Build the solution, then save it.';
    $('#publish').textContent = published ? '🙈 Hide from students' : '📣 Publish to students';
    $('#publish').disabled = !saved;
  };
  paint();
  // a first reference starts from the starter project, so the teacher only has to correct it
  const [snap, project] = await Promise.all([startSnap(modeOf(a)), ref.xml ? { xml: ref.xml } : api('GET', `/api/assignments/${aid}/project`)]);
  snap.load(project.xml, a.title);
  snap.setTests(a.tests, null, true);
  const put = async (body, done) => {
    try { published = (await api('PUT', `/api/assignments/${aid}/reference`, body)).published; done(); paint(); }
    catch (e) { toast(e.message); }
  };
  $('#save').disabled = false;
  $('#save').onclick = () => put({ xml: snap.xml(), code: snap.code ? snap.code() : null }, () => { saved = true; snap.clean(); toast('Reference saved'); });
  $('#publish').onclick = () => put({ published: !published }, () => toast(published ? 'Students can now compare' : 'Hidden from students'));
  const unguard = guardUnload(snap);
  cleanup = () => { unguard(); snap.stop(); };
}

// student comparing a turned-in version with the published reference
async function viewCompare(aid) {
  const data = await api('GET', `/api/assignments/${aid}`);
  const a = data.assignment, c = data.class;
  let r = await api('GET', `/api/assignments/${aid}/reference`);
  page([{ label: c.name, href: `#/class/${c.id}/projects` }, { label: a.title, href: `#/work/${a.id}` }, { label: 'Compare' }], `<div class="editor">
    <div class="editor-bar"><span class="title">Compare “${esc(a.title)}”</span>
      <select id="version" aria-label="Your version" style="width:auto;margin:0">${r.versions.map(n => `<option value="${n}" ${n === r.version.number ? 'selected' : ''}>Your version ${n}</option>`).join('')}</select>
      <span class="small muted">Changes made here are not saved.</span></div>
    <div class="editor-body compare">
      <section><h3>Your work</h3><div id="mine" class="compare-host"></div></section>
      <section><h3>Teacher's reference</h3><div id="theirs" class="compare-host"></div></section>
      <aside class="side"><label for="reflection-text">What did you fix, and why did it work?</label>
        <textarea id="reflection-text" rows="8" maxlength="2000">${esc(r.version.reflection)}</textarea>
        <p class="small muted">Saved with your version <b id="reflection-version">${r.version.number}</b>. Your teacher can read it.</p>
        <button class="good" id="save-reflection" disabled>Save explanation</button></aside>
    </div></div>`, true);
  const [mine, theirs] = await Promise.all([mountSnap($('#mine'), modeOf(a)), mountSnap($('#theirs'), modeOf(a))]);
  mine.load(r.version.xml, a.title);
  theirs.load(r.xml, `${a.title} (reference)`);
  cleanup = () => { mine.stop(); theirs.stop(); };
  $('#version').onchange = async e => {
    try {
      r = await api('GET', `/api/assignments/${aid}/reference?version=${Number(e.target.value)}`);
      mine.load(r.version.xml, a.title);
      $('#reflection-text').value = r.version.reflection || '';
      $('#reflection-version').textContent = r.version.number;
    } catch (err) { toast(err.message); }
  };
  $('#save-reflection').disabled = false;
  $('#save-reflection').onclick = async () => {
    try { await api('PUT', `/api/assignments/${aid}/reflection`, { version_id: r.version.id, text: $('#reflection-text').value }); toast('Explanation saved'); }
    catch (e) { toast(e.message); }
  };
}

// teacher reviewing a student's submission
async function viewReview(sid) {
  const data = await api('GET', `/api/submissions/${sid}`);
  const s = data.submission, a = data.assignment, c = data.class, st = data.student;
  const versions = data.versions;
  let shown = data.version; // the turned-in copy on screen; null = the current draft
  const list = (await api('GET', `/api/assignments/${a.id}`)).submissions.filter(x => x.id);
  const idx = list.findIndex(x => x.id === s.id);
  const prev = list[idx - 1], next = list[idx + 1];
  // what the form shows: the version's own review; a draft only has one while nothing has been turned in
  const reviewOf = () => shown || (versions.length ? {} : s);
  let stars = reviewOf().stars || 0;
  editorShell([{ label: c.name, href: `#/class/${c.id}/projects` }, { label: a.title, href: `#/assignment/${a.id}` }, { label: st.name }],
    `${avatar(st.avatar, 32)}<span class="title">${esc(st.name)}</span><span class="pill ${s.status}">${STATUS[s.status]}</span>
     <select id="version" aria-label="Version on screen" style="width:auto;margin:0">
       ${versions.map(v => `<option value="${v.number}" ${shown?.number === v.number ? 'selected' : ''}>Version ${v.number}${v.reviewed_at ? ' · reviewed' : ''}${v.rebuilt ? ' · saved again after turn-in' : ''}</option>`).join('')}
       <option value="draft" ${shown ? '' : 'selected'}>Current draft (not turned in)</option></select>
     <span class="save-state" id="save-state" role="status"></span><div class="grow"></div>
     <button class="ghost sm" id="chat">💬 Message</button>
     <button class="ghost sm" id="sync" title="Ask ${esc(st.name)}'s open project to save now, then load the latest version">🔄 Sync</button>
     <button class="ghost sm" id="prev" ${prev ? '' : 'disabled'}>← ${prev ? esc(prev.name) : 'Prev'}</button>
     <button class="ghost sm" id="next" ${next ? '' : 'disabled'}>${next ? esc(next.name) : 'Next'} →</button>
     <button class="ghost sm" id="toggle" aria-controls="side" aria-expanded="true">💬 Feedback</button>`,
    `<h3>Feedback for ${esc(st.name)}</h3>
     <p id="stars-label" class="small muted">Stars (each star adds a point)</p><div class="stars" role="group" aria-labelledby="stars-label">${[1, 2, 3].map(n => `<button type="button" data-star="${n}" aria-label="${n} ${n === 1 ? 'star' : 'stars'}">★</button>`).join('')}</div>
     <div id="reflection"></div>
     <label for="feedback">Comment</label><textarea id="feedback" rows="6" placeholder="What went well? What could they try next?">${esc(reviewOf().feedback)}</textarea>
     <p class="small muted" id="target" role="status"></p>
     <label style="display:flex;gap:8px;align-items:center;font-weight:700"><input type="checkbox" id="share" style="width:auto"> Share to the class story</label>
     <div class="error"></div>
     <button class="good" id="send" style="width:100%;justify-content:center;margin-top:12px">Send feedback</button>
     <hr style="border:0;border-top:1px solid var(--line);margin:18px 0">
     <h3>Instructions</h3><p class="desc small">${esc(a.description) || '<span class="muted">None</span>'}</p>`, editorName(a));
  const paintStars = () => $$('[data-star]').forEach(b => {
    b.classList.toggle('on', Number(b.dataset.star) <= stars);
    b.setAttribute('aria-pressed', Number(b.dataset.star) === stars);
  });
  $$('[data-star]').forEach(b => b.onclick = () => { stars = stars === Number(b.dataset.star) ? 0 : Number(b.dataset.star); paintStars(); });
  paintStars();
  $('#chat').onclick = () => openChat(c.id, st.id, st.name);
  // the draft can only be commented while nothing has been turned in
  const describe = () => {
    $('#reflection').innerHTML = shown?.reflection ? `<p class="small muted">What they say they fixed</p><p class="desc">${esc(shown.reflection)}</p>` : '';
    $('#send').disabled = !shown && versions.length > 0;
    $('#target').textContent = shown ? `This feedback goes with version ${shown.number}.`
      : versions.length ? 'This is the draft. Pick a turned-in version to send feedback.' : 'Nothing turned in yet: this comments on the draft.';
    $('#save-state').textContent = shown
      ? `Turned in ${ago(shown.submitted_at)}${shown.tests_total ? ` · ${shown.tests_passed}/${shown.tests_total} tests` : ''}`
      : `Draft saved ${ago(s.updated_at)}`;
  };
  describe();
  if (prev) $('#prev').onclick = () => go(`#/review/${prev.id}`);
  if (next) $('#next').onclick = () => go(`#/review/${next.id}`);
  $('#send').onclick = async () => {
    const reviewHash = location.hash;
    try {
      const r = await api('POST', `/api/submissions/${sid}/review`, { version_id: shown?.id, draft: !shown, stars, feedback: $('#feedback').value, share: $('#share').checked });
      if (r.awarded > 0) burst('🏅', r.awarded, `Feedback sent to ${st.name}`); else toast('Feedback sent ✅');
      if (location.hash === reviewHash) go(next ? `#/review/${next.id}` : `#/assignment/${a.id}`);
    } catch (e) { formError($('#side'), e.message); }
  };
  const snap = await startSnap(modeOf(a));
  const show = () => {
    snap.load((shown || s).xml, `${st.name} – ${a.title}`);
    snap.setTests(a.tests, null, true);
  };
  show();
  cleanup = () => snap.stop();

  // choosing a version swaps the program and the feedback form together
  const choose = async value => {
    shown = value === 'draft' ? null : (await api('GET', `/api/submissions/${sid}?version=${value}`)).version;
    $('#version').value = value;
    stars = reviewOf().stars || 0;
    paintStars();
    $('#feedback').value = reviewOf().feedback || '';
    describe();
    show();
  };
  $('#version').onchange = e => choose(e.target.value).catch(err => toast(err.message));

  const syncBtn = $('#sync');
  syncBtn.onclick = async () => {
    syncBtn.disabled = true; syncBtn.textContent = `⏳ Asking ${st.name} to save…`;
    try {
      const r = await api('POST', `/api/submissions/${sid}/sync`);
      Object.assign(s, r.submission);
      await choose('draft'); // what was just fetched is the draft, never a turned-in version
      toast(r.synced ? `🔄 Showing ${st.name}'s current draft`
        : r.online ? `${st.name}'s project didn't answer. Showing the last saved draft (${ago(s.updated_at)}).`
        : `${st.name} doesn't have the project open. Showing the last saved draft (${ago(s.updated_at)}).`, 3500);
    } catch (e) { toast(e.message); }
    finally { syncBtn.disabled = false; syncBtn.textContent = '🔄 Sync'; }
  };
}

// anyone in the class opening a project shared on the story
async function viewShared(pid) {
  const data = await api('GET', `/api/posts/${pid}`);
  editorShell([{ label: data.class.name, href: `#/class/${data.class.id}/story` }, { label: `${data.student_name} · ${data.assignment_title}` }],
    `<span class="title">🧩 ${esc(data.student_name)}'s “${esc(data.assignment_title)}”</span>
     <span class="save-state">Explore and remix freely — changes here aren't saved.</span>`, null, editorName(data));
  const snap = await startSnap(modeOf(data));
  snap.load(data.xml, `${data.student_name} – ${data.assignment_title}`);
  cleanup = () => snap.stop();
}

// ---------------- boot ----------------
(async function boot() {
  try { state.user = (await api('GET', '/api/me')).user; } catch (_) {}
  route();
})();
