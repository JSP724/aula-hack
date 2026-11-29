// SQLite persistence using Node's built-in driver (no native deps).
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'snapdojo.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY,
  role        TEXT NOT NULL CHECK (role IN ('teacher','student')),
  name        TEXT NOT NULL,
  email       TEXT UNIQUE,
  pass_hash   TEXT,
  login_code  TEXT UNIQUE,
  avatar      TEXT NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS classes (
  id          INTEGER PRIMARY KEY,
  teacher_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  color       TEXT NOT NULL DEFAULT '#1d7a5f',
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS enrollments (
  class_id    INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (class_id, student_id)
);
CREATE TABLE IF NOT EXISTS behaviors (
  id          INTEGER PRIMARY KEY,
  class_id    INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  points      INTEGER NOT NULL,
  icon        TEXT NOT NULL DEFAULT '⭐'
);
CREATE TABLE IF NOT EXISTS points (
  id          INTEGER PRIMARY KEY,
  class_id    INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label       TEXT NOT NULL,
  icon        TEXT NOT NULL DEFAULT '⭐',
  points      INTEGER NOT NULL,
  source      TEXT NOT NULL DEFAULT 'behavior',
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS assignments (
  id           INTEGER PRIMARY KEY,
  class_id     INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  starter_xml  TEXT,
  reward       INTEGER NOT NULL DEFAULT 2,
  due_date     TEXT,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS submissions (
  id             INTEGER PRIMARY KEY,
  assignment_id  INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  xml            TEXT,
  thumbnail      TEXT,
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','reviewed')),
  feedback       TEXT,
  stars          INTEGER,
  updated_at     INTEGER NOT NULL DEFAULT (unixepoch()),
  submitted_at   INTEGER,
  UNIQUE (assignment_id, student_id)
);
CREATE TABLE IF NOT EXISTS posts (
  id          INTEGER PRIMARY KEY,
  class_id    INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  author_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text        TEXT NOT NULL,
  submission_id INTEGER REFERENCES submissions(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_points_class ON points(class_id, student_id);
CREATE INDEX IF NOT EXISTS idx_sub_assignment ON submissions(assignment_id);
`);

// migrations for databases created by earlier versions
const cols = table => db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
if (!cols('assignments').includes('mode')) {
  db.exec("ALTER TABLE assignments ADD COLUMN mode TEXT NOT NULL DEFAULT 'game'");
}

if (!cols('assignments').includes('tests')) {
  db.exec("ALTER TABLE assignments ADD COLUMN tests TEXT"); // JSON: [{input, expected, public}]
}
if (!cols('submissions').includes('tests_passed')) {
  db.exec('ALTER TABLE submissions ADD COLUMN tests_passed INTEGER');
  db.exec('ALTER TABLE submissions ADD COLUMN tests_total INTEGER');
}

// every test run by a student, kept as history (submissions only hold the latest score).
// Code is stored once per distinct version in code_snapshots and referenced by hash.
db.exec(`
CREATE TABLE IF NOT EXISTS code_snapshots (
  hash        TEXT PRIMARY KEY,           -- sha256 of code
  code        TEXT NOT NULL,              -- readable source: Python / Logo text, or the Python-style view of Snap! blocks
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS attempts (
  id             INTEGER PRIMARY KEY,
  assignment_id  INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash      TEXT REFERENCES code_snapshots(hash),
  passed         INTEGER NOT NULL,
  total          INTEGER NOT NULL,          -- tests run in this attempt
  full_run       INTEGER NOT NULL,          -- 1 when every test of the assignment was run
  results        TEXT NOT NULL,             -- JSON: [{id, pass, output, error}]
  created_at     INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_attempts_assignment ON attempts(assignment_id, student_id, created_at);
`);

// tests_rev counts changes to the inputs or expected outputs: a run, and the score from it, belongs to one revision
if (!cols('assignments').includes('tests_rev')) db.exec('ALTER TABLE assignments ADD COLUMN tests_rev INTEGER NOT NULL DEFAULT 0');
if (!cols('attempts').includes('tests_rev')) db.exec('ALTER TABLE attempts ADD COLUMN tests_rev INTEGER NOT NULL DEFAULT 0');

// submissions holds the student's editable draft. Every turn-in is copied to versions and never changes afterwards
// (only the teacher's review of that copy is added).
if (!cols('submissions').includes('tests_xml_hash')) db.exec('ALTER TABLE submissions ADD COLUMN tests_xml_hash TEXT'); // code the score belongs to
const hadVersions = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'versions'").get();
db.exec('BEGIN');
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS versions (
      id             INTEGER PRIMARY KEY,
      submission_id  INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
      number         INTEGER NOT NULL,
      xml            TEXT NOT NULL,
      thumbnail      TEXT,
      tests_passed   INTEGER,
      tests_total    INTEGER,
      stars          INTEGER,
      feedback       TEXT,
      submitted_at   INTEGER NOT NULL DEFAULT (unixepoch()),
      reviewed_at    INTEGER,
      rebuilt        INTEGER NOT NULL DEFAULT 0,  -- migrated from work saved again after turn-in: may not be what was sent
      UNIQUE (submission_id, number)
    )`);
  db.exec(`CREATE TABLE IF NOT EXISTS turn_in_requests (
    submission_id INTEGER NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
    PRIMARY KEY (submission_id, request_id)
  )`);
  if (!cols('posts').includes('version_id')) db.exec('ALTER TABLE posts ADD COLUMN version_id INTEGER REFERENCES versions(id) ON DELETE SET NULL');
  // databases from before versions kept no copy of what was turned in, so the work as it is now becomes version 1.
  // If it was saved again afterwards it is flagged, and its test score (which may be about other code) is left out.
  if (!hadVersions) db.exec(`
    INSERT INTO versions (submission_id, number, xml, thumbnail, tests_passed, tests_total, stars, feedback, submitted_at, reviewed_at, rebuilt)
    SELECT id, 1, xml, thumbnail, CASE WHEN updated_at <= submitted_at THEN tests_passed END,
      CASE WHEN updated_at <= submitted_at THEN tests_total END, stars, feedback, submitted_at,
      CASE WHEN status = 'reviewed' THEN updated_at END, updated_at > submitted_at
    FROM submissions WHERE status != 'draft' AND submitted_at IS NOT NULL AND xml IS NOT NULL;
    UPDATE posts SET version_id = (SELECT v.id FROM versions v WHERE v.submission_id = posts.submission_id)`);
  db.exec('COMMIT');
} catch (e) { db.exec('ROLLBACK'); throw e; }

// the teacher's reference solution (hidden from students until published) and what each student says they fixed
if (!cols('assignments').includes('reference_xml')) db.exec('ALTER TABLE assignments ADD COLUMN reference_xml TEXT');
if (!cols('assignments').includes('reference_published_at')) db.exec('ALTER TABLE assignments ADD COLUMN reference_published_at INTEGER');
if (!cols('versions').includes('reflection')) db.exec('ALTER TABLE versions ADD COLUMN reflection TEXT');
if (!cols('assignments').includes('reference_code')) db.exec('ALTER TABLE assignments ADD COLUMN reference_code TEXT'); // readable view, for the tutor

// private teacher-student messages: one thread per student and class
db.exec(`
CREATE TABLE IF NOT EXISTS messages (
  id          INTEGER PRIMARY KEY,
  class_id    INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text        TEXT NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON messages(class_id, student_id, id);
`);

module.exports = db;
