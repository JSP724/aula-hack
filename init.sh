#!/usr/bin/env bash
set -euo pipefail

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

use_ngrok=false
case "${1:-}" in
  --ngrok) use_ngrok=true; shift ;;
  --help|-h) printf 'Uso: %s [--ngrok]\n' "$0"; exit ;;
esac
[[ $# -eq 0 ]] || fail "Uso: $0 [--ngrok]"
if $use_ngrok; then
  command -v ngrok >/dev/null || fail 'Instala y autentica ngrok para usar --ngrok. Consulta docs/arranque.md.'
fi

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
node -e 'require("node:sqlite")' >/dev/null 2>&1 || fail 'Aula Hack necesita Node.js con node:sqlite (22.13 o posterior en la rama 22).'

snap_dir=${SNAP_DIR:-Snap-12.4.0}
jslogo_dir=${JSLOGO_DIR:-jslogo-main}
if [[ -z "${SNAP_DIR:-}" && ! -d "$snap_dir" && -d "../web/$snap_dir" ]]; then snap_dir="../web/$snap_dir"; fi
if [[ -z "${JSLOGO_DIR:-}" && ! -d "$jslogo_dir" && -d "../web/$jslogo_dir" ]]; then jslogo_dir="../web/$jslogo_dir"; fi
[[ -f "$snap_dir/src/gui.js" && -f "$snap_dir/src/morphic.js" ]] || fail "Snap! falta o está incompleto en $snap_dir. Instala Snap! 12.4.0 según docs/arranque.md o indica SNAP_DIR."
[[ -f "$jslogo_dir/logo.js" && -f "$jslogo_dir/cm/logo.js" ]] || fail "jslogo falta o está incompleto en $jslogo_dir. Instala la revisión de docs/arranque.md o indica JSLOGO_DIR."

SNAP_DIR=$(cd -- "$snap_dir" && pwd)
JSLOGO_DIR=$(cd -- "$jslogo_dir" && pwd)
export SNAP_DIR JSLOGO_DIR

cd snapdojo
if [[ ! -f node_modules/express/package.json || ! -f node_modules/.package-lock.json || package-lock.json -nt node_modules/.package-lock.json ]]; then
  command -v npm >/dev/null || fail 'Instala npm para preparar las dependencias de Aula Hack.'
  npm ci --prefer-offline --no-audit --no-fund || fail 'No se pudieron instalar las dependencias npm. Revisa el acceso al registro y repite. Consulta docs/arranque.md.'
fi

if $use_ngrok; then
  exec node start-ngrok.js
fi
exec node server.js
