#!/usr/bin/env bash
# Coherent copy of the Aula Hack database. Safe while the server is running.
#   DATA_DIR=/absolute/data scripts/sqlite-backup.sh /absolute/copies/aula-2026-11-29.db
set -euo pipefail

[[ $# -eq 1 ]] || { echo 'Uso: scripts/sqlite-backup.sh COPIA.db' >&2; exit 1; }
data_dir=${DATA_DIR:-$(dirname -- "${BASH_SOURCE[0]}")/../snapdojo/data}
[[ -f "$data_dir/snapdojo.db" ]] || { echo "No hay base de datos en $data_dir. Indica DATA_DIR." >&2; exit 1; }
[[ ! -e "$1" ]] || { echo "Ya existe $1. Elige otro nombre." >&2; exit 1; }

umask 077 # the copy holds login codes and student work
mkdir -p -- "$(dirname -- "$1")"
# VACUUM INTO reads one consistent snapshot, including what is still in the write-ahead log
node --no-warnings - "$data_dir/snapdojo.db" "$1" <<'JS'
const { DatabaseSync } = require('node:sqlite');
const [source, copy] = process.argv.slice(2);
const db = new DatabaseSync(source);
db.prepare('VACUUM INTO ?').run(copy);
db.close();
const check = new DatabaseSync(copy, { readOnly: true });
const result = check.prepare('PRAGMA integrity_check').get().integrity_check;
check.close();
if (result !== 'ok') { console.error(`La copia está dañada: ${result}`); process.exit(1); }
console.log(`Copia verificada: ${copy}`);
JS
