#!/usr/bin/env bash
# Put a backup back in place. Stop the server first; the previous database is kept next to the restored one.
#   DATA_DIR=/absolute/data scripts/sqlite-restore.sh /absolute/copies/aula-2026-11-29.db
set -euo pipefail

[[ $# -eq 1 && -f "$1" ]] || { echo 'Uso: scripts/sqlite-restore.sh COPIA.db (que exista)' >&2; exit 1; }
data_dir=${DATA_DIR:-$(dirname -- "${BASH_SOURCE[0]}")/../snapdojo/data}
umask 077
mkdir -p -- "$data_dir"

node --no-warnings - "$1" "$data_dir/snapdojo.db" <<'JS'
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const [copy, target] = process.argv.slice(2);
const stop = message => { console.error(message); process.exit(1); };

let source;
try {
  source = new DatabaseSync(copy, { readOnly: true });
  if (source.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') stop(`La copia está dañada: ${copy}`);
  source.prepare('SELECT COUNT(*) FROM users').get();
  source.close();
} catch (e) { stop(`No es una copia válida de Aula Hack: ${e.message}`); }

// write the new file first: if the disk fills up, the current database is still in its place
const incoming = `${target}.nueva`;
fs.copyFileSync(copy, incoming);

let previous = '';
if (fs.existsSync(target)) {
  try {
    // an exclusive lock is refused while a server still has the database open
    const live = new DatabaseSync(target);
    live.exec('PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT; PRAGMA wal_checkpoint(TRUNCATE);');
    live.close();
  } catch (e) {
    fs.rmSync(incoming, { force: true });
    stop(`La base está en uso o no se puede abrir. Detén el servidor y repite. (${e.message})`);
  }
  previous = `${target}.antes-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  fs.renameSync(target, previous);
}
for (const extra of ['-wal', '-shm']) fs.rmSync(target + extra, { force: true });
fs.renameSync(incoming, target);
console.log(`Restaurada ${copy} en ${target}`);
if (previous) console.log(`La base anterior queda en ${previous}`);
JS
