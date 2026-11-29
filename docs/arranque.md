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

## Diagnosticar el arranque

- **Snap! o jslogo incompletos.** Completa la instalación en las carpetas indicadas o especifica `SNAP_DIR` y `JSLOGO_DIR`. Las rutas relativas se interpretan desde la raíz del clon.
- **Node sin SQLite.** Comprueba con `node -e 'require("node:sqlite")'` que el `node` de tu terminal incluye el módulo.
- **Puerto ocupado.** Elige otro con `PORT` y usa el mismo valor en el lanzador y en el generador de la demo.
- **Dependencias npm.** El lanzador instala las versiones del lockfile cuando faltan o cambian. En un equipo nuevo, permite a npm acceder al registro durante esa primera instalación.

En el espacio de trabajo de HackEPS, el arranque también puede usar las dos dependencias de la carpeta hermana `web/`.
