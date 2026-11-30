# Arrancar Aula Hack desde un clon limpio

Necesitas Git, npm y Node.js con `node:sqlite` (Node 22.13 o posterior). Ejecuta estos comandos desde el directorio donde quieras crear el clon.

```bash
git clone https://github.com/JSP724/aula-hack.git
cd aula-hack
git clone --depth 1 --branch v12.4.0 https://github.com/jmoenig/Snap.git Snap-12.4.0
git clone https://github.com/inexorabletash/jslogo.git jslogo-main
git -C jslogo-main checkout --detach 26dfcac41daa4477182ce7c1a00acbd913ab5fd5
./init.sh
```

Abre [Aula Hack](http://127.0.0.1:3000). En otra terminal, desde el clon, genera una clase ficticia con `npm --prefix snapdojo run demo`. Verás los accesos para Nora, Pol y el docente.

## Usar un puerto o datos de prueba separados

```bash
PORT=3186 DATA_DIR="$(mktemp -d)" ./init.sh
```

En otra terminal, ejecuta `PORT=3186 npm --prefix snapdojo run demo`. La web queda en [el puerto 3186](http://127.0.0.1:3186). Para recuperar el mismo estado tras un reinicio, vuelve a usar la misma ruta absoluta en `DATA_DIR`. El valor por defecto es `snapdojo/data/` dentro del clon.

## Acceso desde otro equipo con ngrok

Con [ngrok configurado con el token de tu cuenta](https://ngrok.com/docs/gateway/endpoints/agent-cli-quickstart), arranca desde la raíz del clon:

```bash
./init.sh --ngrok
```

Comparte la URL `https://…` que ngrok muestra en la terminal, el usuario `aula` y la contraseña temporal impresa al arrancar. Después de ese acceso, cada persona inicia sesión en Aula Hack con su propia cuenta o código de alumno. `Ctrl+C` cierra el túnel y el servidor. [Autenticación de túneles en ngrok](https://ngrok.com/docs/gateway/traffic-policy/actions/basic-auth)

El servidor escucha en `127.0.0.1` y activa el modo piloto. La cookie de sesión viaja por HTTPS, Bug Hunt se desactiva y el alta docente exige `TEACHER_SIGNUP_CODE`. Para preparar una clase ficticia, usa el [procedimiento del piloto](piloto.md#crear-las-cuentas-docentes). Los enlaces del comando de demo llevan a localhost. Usa la URL de ngrok con el mismo fragmento de ruta para entrar desde fuera.

## Diagnosticar el arranque

- **Snap! o jslogo incompletos.** Completa la instalación en las carpetas indicadas o especifica `SNAP_DIR` y `JSLOGO_DIR`. Las rutas relativas se interpretan desde la raíz del clon.
- **Node sin SQLite.** Comprueba con `node -e 'require("node:sqlite")'` que el `node` de tu terminal incluye el módulo.
- **Puerto ocupado.** Elige otro con `PORT` y usa el mismo valor en el lanzador y en el generador de la demo.
- **Dependencias npm.** El lanzador instala las versiones del lockfile cuando faltan o cambian. En un equipo nuevo, permite a npm acceder al registro durante esa primera instalación.

En el espacio de trabajo de HackEPS, el arranque también puede usar las dos dependencias de la carpeta hermana `web/`.
