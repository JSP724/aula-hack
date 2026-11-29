# Piloto de Aula Hack en un entorno compartido

Para un equipo servidor con una clase ficticia o de prueba, accesible por HTTPS desde otros ordenadores. Los comandos son de Bash y se ejecutan desde la raíz del clon.

## Condiciones del entorno

- Node.js 22.13 o posterior, npm y Git. Snap! y jslogo instalados como indica la [guía de arranque](arranque.md).
- [Caddy 2](https://caddyserver.com/docs/install) para servir HTTPS. La aplicación sigue escuchando solo en `127.0.0.1`.
- Un nombre que los ordenadores del aula resuelvan hacia el servidor (en los ejemplos, `aula.example.test`).
- Solo datos ficticios. **No abrir el piloto a Internet**: los límites de abajo siguen pendientes.

## Variables del servidor

Guárdalas fuera del repositorio, en un fichero que solo lea la persona que arranca el servidor (`chmod 600`).

```bash
# ~/aula-hack.env
DATA_DIR=/var/lib/aula-hack          # ruta absoluta, fuera del clon
SESSION_SECRET=pega-aqui-el-secreto  # node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))'
PORT=3000
SNAPDOJO_HOST=127.0.0.1              # no cambiar: el acceso externo pasa por Caddy
AULA_PILOT=1                         # cierra el alta abierta y Bug Hunt; cookie Secure
TEACHER_SIGNUP_CODE=                 # código para crear docentes; vacío: no se puede crear ninguno
OPENAI_API_KEY=                      # vacío: sin pistas ni análisis, el resto funciona
```

## Arrancar

```bash
set -a; . ~/aula-hack.env; set +a
./init.sh
```

## Crear las cuentas docentes

Con `AULA_PILOT=1`, crear un docente pide el código de `TEACHER_SIGNUP_CODE`. Elige uno largo, crea las cuentas en el propio servidor (`http://127.0.0.1:3000`, pestaña **New teacher**) y después vacía la variable y reinicia. Para una clase ficticia completa, `npm --prefix snapdojo run demo` con el mismo `PORT` y `TEACHER_SIGNUP_CODE` en el entorno. Abre después el ejercicio con la dirección HTTPS: los enlaces que imprime el comando apuntan a `127.0.0.1`.

## HTTPS y cierre de lo que no debe salir

`Caddyfile`, fuera del repositorio:

```caddyfile
aula.example.test {
	tls internal

	# alta docente y Bug Hunt (ejecuta Python sin aislamiento), cerrados desde la red
	@cerrado path_regexp (?i)^/api/(auth/register|assignments/[^/]+/bugs)(/|$)
	respond @cerrado 403

	header Strict-Transport-Security "max-age=31536000"
	reverse_proxy 127.0.0.1:3000
}
```

```bash
caddy run --config ~/Caddyfile
```

`tls internal` usa una autoridad propia de Caddy: cada ordenador del aula tiene que confiar en su certificado raíz, o mostrará un aviso. Con un dominio público, quita esa línea y Caddy pedirá un certificado válido.

Comprobar desde **otro** ordenador antes de dar acceso. Las dos primeras peticiones deben responder `403`, y la tercera `200`.

```bash
curl -sk -o /dev/null -w '%{http_code}\n' -X POST https://aula.example.test/api/auth/register
curl -sk -o /dev/null -w '%{http_code}\n' -X POST https://aula.example.test/API/Assignments/1/bugs/check/
curl -sk -o /dev/null -w '%{http_code}\n' https://aula.example.test/api/me
```

## Estado esperado de Bug Hunt y límites conocidos

- **Bug Hunt** está apagado en la aplicación con `AULA_PILOT=1`, porque ejecuta Python sin aislamiento. La regla del proxy es una segunda barrera. Lo mismo ocurre si la aplicación escucha fuera de `127.0.0.1`.
- Restablecer el código de un alumno o borrarlo cierra sus sesiones. Al actualizar desde una versión anterior, todos tienen que volver a entrar una vez.
- **Log out** borra la cookie de ese navegador; un token copiado sigue sirviendo hasta que caduca (30 días) o se restablece el código.
- Los códigos de alumno no tienen límite de intentos.

## Copias

Con el servidor en marcha o parado. La copia contiene códigos de acceso y trabajos: guárdala con los mismos permisos que la base.

```bash
DATA_DIR=/var/lib/aula-hack scripts/sqlite-backup.sh ~/copias/aula-$(date +%Y%m%d-%H%M).db
```

`SESSION_SECRET` no está en la base: guárdalo aparte. Copiar solo `snapdojo.db` con `cp` mientras el servidor escribe puede perder cambios recientes; usa el script.

Haz también una copia **antes de actualizar** la aplicación: una versión nueva puede cambiar el esquema al arrancar.

## Restaurar

1. Detén el servidor (`Ctrl+C`). El script se niega a restaurar si la base sigue en uso.
2. Restaura.

```bash
DATA_DIR=/var/lib/aula-hack scripts/sqlite-restore.sh ~/copias/aula-20261129-0900.db
```

3. Arranca de nuevo y comprueba que una cuenta ficticia entra y ve su trabajo.

La base sustituida queda en `DATA_DIR` como `snapdojo.db.antes-<fecha>`. Bórrala cuando la restauración esté comprobada.

## Comprobación del entorno

1. El docente y un alumno entran por HTTPS desde dos ordenadores.
2. Reinicia el servidor: la clase, el trabajo y la devolución siguen ahí.
3. Haz una copia, cambia algo, restaura y verifica que vuelve el estado copiado.
4. Ejecuta las tres peticiones de `curl` de arriba.
