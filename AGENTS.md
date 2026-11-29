# Coordinación de Aula Hack

## Punto de partida

Aula Hack es el producto web del reto de JetBrains. El alumnado corrige programas existentes en Snap!, comprueba sus hipótesis y pide pistas. El docente prepara la actividad, ve patrones del aula y decide cómo intervenir. La IA orienta con preguntas y experimentos. La solución sigue en manos del alumno.

La base de SnapDojo incluye Express, SQLite, editor web, pruebas, historial, entregas, revisión y **Class pulse**. En la prueba de navegador, el ejercicio de bucles pasó de 1/3 a 3/3 y el docente devolvió un comentario. La IA se comprobó con respuestas simuladas. La demo está cerca del cierre. El piloto requiere entregas versionadas, permisos verificados y un entorno compartido.

## Arranque y coordinación

1. Lee el [README](README.md) y el [manual técnico](snapdojo/README.md). Actualiza `main`, revisa las PR abiertas y crea la rama de tu tarea desde la revisión indicada. **Codex local** trabaja en el ordenador del equipo. **Cloud** trabaja desde su clon de GitHub.
2. Abre una PR por tarea contra `main`. Respeta los ficheros asignados. Si hace falta cambiar un fichero que trabaja el otro agente, anota en la PR el cambio y el contrato que necesita. Integradlo en la rama que ya tiene ese fichero.
3. Reutiliza los contratos, la interfaz y las dependencias actuales. Prueba con una base SQLite nueva y datos ficticios. En la misma máquina, usa un `PORT` y un `DATA_DIR` distintos por rama.
4. En un clon nuevo, prepara Snap! 12.4.0 y la revisión fijada de jslogo siguiendo el README. Ejecuta `./init.sh` y después `npm --prefix snapdojo run demo` con el mismo `PORT`. `OPENAI_API_KEY` se inyecta en el entorno del servidor. Conserva claves, códigos de acceso, bases de datos y artefactos del IDE fuera de Git y de las PR.
5. Al integrar cada fase, prueba la combinación en `main` antes de abrir ramas que dependan de ella. Codex local mantiene este plan a partir de las PR integradas. Los dos agentes registran su evidencia en sus propias PR.

## Fase 1 · Cerrar la demo

### L1 · Codex local · Pulido del recorrido web

- **Rama y dificultad.** `demo/pulido-web`. Media.
- **Ficheros.** `snapdojo/public/app.js`, `snapdojo/public/styles.css`, `snapdojo/public/index.html`, `snapdojo/demo/` y `README.md`. Si hace falta aclarar los resultados dentro de Snap!, también `snapdojo/public/snap-terminal.js`.
- **Trabajo.** Hacer reconocible el recorrido docente y alumno desde el acceso. Dar prioridad al ejercicio de bloques, sus instrucciones, los resultados y la devolución. Conservar la paleta y las tipografías existentes. Preparar en el README un guion con Nora y Pol, dos cuentas que fallan en el mismo punto y un docente que decide cómo explicarlo.
- **Aceptación.** Desde un arranque limpio, el docente accede al panel y el alumno encuentra, intenta, corrige y entrega el ejercicio. El guion se entiende con la IA desactivada. Los estados y los mensajes se leen bien en una ventana estrecha y con teclado en el acceso y los formularios.

### C1 · Cloud · Pistas y diagnóstico de aula

- **Rama y dificultad.** `ia/validacion-aula`. Media.
- **Ficheros.** `snapdojo/hints.js`, `snapdojo/insights.js` y, para regresiones, `snapdojo/test/ia.test.js`. Mantén las rutas de `server.js` y las respuestas que usa `app.js`.
- **Trabajo.** Comprobar con dos alumnos ficticios que las pistas usan el último intento y el nivel docente, y que **Class pulse** agrupa un error de bucle respaldado por pruebas. Corregir los problemas reproducibles. Ensayar también con respuestas simuladas, y registrar aparte el resultado con el modelo real si Cloud tiene una clave habilitada.
- **Aceptación.** Una pista propone observar o probar algo sin entregar la solución ni la salida esperada de un caso privado. La pista siguiente requiere un cambio y otra ejecución. El análisis agrupa a quienes siguen fallando, conserva el control del docente y deja operativos las pruebas, el historial y la entrega cuando falta la clave o falla el proveedor. Si Cloud carece de clave, entrega el resultado simulado y el guion reproducible. Codex local verifica el modelo real en la integración cuando esté disponible la clave.

**Cierre de fase.** L1 y C1 avanzan en paralelo. Codex local ensaya ambas PR integradas con dos alumnos, comprueba la devolución y registra el estado de la IA real. Si se usa JetBrains Air durante el desarrollo, identifica la tarea realizada allí y qué se revisó. La web es el formato principal del reto. El uso de Air en el desarrollo y la prueba del agente ACP son comprobaciones distintas.

## Fase 2 · Entregas estables y preparación del piloto

### L2 · Codex local · Separar borrador, intento y entrega

- **Rama y dificultad.** `fix/entregas-versionadas`. Media-alta. Empieza con L1 y C1 integradas.
- **Ficheros.** `snapdojo/db.js`, `snapdojo/server.js`, las vistas `viewWork` y `viewReview` de `snapdojo/public/app.js`, y `snapdojo/test/entregas.test.js` si se añade una regresión.
- **Trabajo.** Mantener el borrador editable y congelar el proyecto al entregar. Conservar los resultados de la versión comprobada y vincular la devolución a la entrega revisada. **Sync** debe mostrar el borrador actual como tal. Una nueva entrega debe conservar la anterior y dejar claro cuál se está revisando.
- **Aceptación.** Entrega A, guarda un borrador B y comprueba que la revisión sigue sobre A. Entrega B y conserva A con su devolución. Un reintento de la misma operación evita duplicados. Una devolución tardía queda vinculada a la versión que abrió el docente. Comprueba la migración con una copia ficticia del esquema anterior.

### C2 · Cloud · Arranque reproducible y pruebas entre dos clases

- **Rama y dificultad.** `piloto/arranque-y-permisos`. Media. Puede avanzar junto a L2.
- **Ficheros.** `init.sh`, `docs/piloto.md` y `snapdojo/test/permisos.test.js` si se añade una regresión. En esta fase, `server.js`, `db.js` y `public/app.js` corresponden a L2.
- **Trabajo.** Validar el arranque desde un clon sin la carpeta hermana `web/`. Preparar el procedimiento del piloto con HTTPS, configuración del entorno, copia y restauración de SQLite. Probar con dos docentes, dos clases y alumnos distintos. Registrar cualquier defecto de permisos reproducible en la PR para C3.
- **Aceptación.** Una segunda máquina puede preparar la demo siguiendo el procedimiento. Los datos del piloto sobreviven al reinicio y se recuperan desde una copia de prueba. La evidencia indica qué operaciones entre clases quedaron verificadas y cuáles requieren corrección.

## Fase 3 · Cierre del piloto

### C3 · Cloud · Acceso y ejecución segura

- **Rama y dificultad.** `piloto/endurecer-acceso`. Alta. Empieza con L2 y C2 integradas.
- **Ficheros.** `snapdojo/server.js`, `snapdojo/bugs.js`, `snapdojo/test/permisos.test.js` y `docs/piloto.md`. Si el flujo de acceso requiere un cambio en `public/app.js`, C3 toma esa vista durante esta fase y lo declara en la PR.
- **Trabajo.** Corregir los fallos de permisos confirmados, restringir el alta docente para el piloto y verificar cookies de sesión seguras en HTTPS. Deshabilitar **Bug Hunt** en el piloto mientras la ejecución de Python carezca de aislamiento. Comprobar la configuración efectiva con datos ficticios.
- **Aceptación.** Un usuario ajeno no puede leer ni modificar trabajos, mensajes de devolución ni análisis de otra clase. El alta docente está controlada. La configuración del piloto impide ejecutar Python sin aislamiento. El recorrido Snap! y las sesiones de docente y alumno siguen funcionando.

### L3 · Codex local · Ensayo y cierre

- **Rama y dificultad.** `piloto/ensayo-final`. Media. El ensayo final requiere C3 integrada.
- **Ficheros.** `README.md` y `docs/evidencia.md`. Cada corrección funcional va en una PR del área responsable.
- **Trabajo y aceptación.** Ensayar en dos ordenadores con cuentas ficticias, verificar clase, bloque, pruebas, pista, diagnóstico, entrega y devolución. Registrar el commit, alcance probado, pasos de demo, incidencias abiertas y estado de Air o ACP. El piloto queda listo cuando el recorrido funciona en el entorno acordado y se ha comprobado la restauración de datos ficticios.

## Después del piloto · Ampliaciones del diseño original

Estas tareas amplían el alcance web. Planifica una sola a la vez cuando compartan `server.js`, `db.js` o `public/app.js`.

| Responsable y rama | Alcance, ficheros y aceptación | Dificultad |
| --- | --- | --- |
| Codex local · `aula/referencia` | Publicación docente, explicación escrita y comparación con la versión entregada. `db.js`, `server.js`, `public/app.js`. El alumno ve la referencia solo tras publicarla y puede explicar su corrección. | Media |
| Cloud · `aula/chat-docente` | Hilo privado persistente entre docente y alumno de su clase. `db.js`, `server.js`, `public/app.js`. Ambos leen y escriben, un tercer usuario queda fuera y los mensajes sobreviven al reinicio. | Media |
| Cloud · `ia/tutor-contextual` | Preguntas libres sobre bloques, intentos y referencia ya publicada. `hints.js`, `insights.js`, `server.js` y `public/app.js`. Requiere la referencia integrada. Verificar límites de revelación, seguimiento de contexto y continuidad cuando falla el modelo. | Alta |
| Codex local · `ide/validacion-acp` | Probar el agente existente en un IDE compatible y documentar el resultado. `snapdojo/acp/` y `snapdojo/README.md`. El docente consulta una clase y cualquier cambio de nivel de pistas pide confirmación. La recuperación del cliente PyCharm es una tarea aparte si se consigue su código fuente. | Media |

Los nombres de fichero sin prefijo en esta tabla corresponden a `snapdojo/`.

## Qué debe quedar escrito en cada PR

- Tarea, rama, commit probado y resultado. Resume el cambio visible para el alumno o el docente.
- Ficheros y contratos afectados. Indica cualquier dependencia con otra PR.
- Pasos o comandos ejecutados, resultado de cada comprobación y evidencia visual cuando aporte valor. Distingue ejecución en navegador, prueba simulada y prueba con servicios reales.
- Qué queda pendiente, pasos para reproducirlo y persona que debe continuarlo. Al cerrar una fase, actualiza la cercanía a la **demo** y al **piloto** por separado, con el próximo criterio de cierre.
