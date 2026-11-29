# Trabajar en Aula Hack

Aula Hack es la web del reto de JetBrains. El alumno corrige programas existentes en Snap!, prueba sus hipótesis y recibe pistas. El docente ve el progreso de la clase y decide cómo intervenir. La IA orienta con preguntas y experimentos.

## Elegir y cerrar una tarea

1. Consulta el [tablero de trabajo](docs/trabajo/README.md), las fichas y las [PR abiertas](https://github.com/JSP724/aula-hack/pulls). Parte de `main` actualizado. Elige una tarea con dependencias cumplidas y ficheros libres. La persona indicada en la ficha es la primera candidata. Otra persona puede continuarla cuando se libere.
2. Usa la rama de la ficha y abre una PR en borrador con el ID en el título, por ejemplo `[AH-03] Arranque desde un clon limpio`. La PR reserva la tarea y los ficheros asignados. Si dos personas empiezan a la vez, continúa quien reservó primero y la otra elige una ficha distinta.
3. Si necesitas un fichero de otra tarea activa, apunta el cambio en tu PR y acuerda quién lo integra. Reutiliza los contratos y dependencias actuales. Cada persona trabaja con una base SQLite ficticia y, en una máquina compartida, con `PORT` y `DATA_DIR` propios.
4. Antes de pedir revisión, actualiza **solo la ficha de tu tarea**. Añade el resultado, los ficheros o contratos afectados, las pruebas con su resultado y lo pendiente. Señala qué se probó en navegador, con respuestas simuladas o contra un servicio real. Marca `Hecha` en la PR cuando cumpla la aceptación. La tarea cuenta como hecha cuando esa ficha llega a `main`.
5. Si te bloqueas, deja en la PR el motivo y los pasos para continuar. Si cedes la tarea, coordina el traspaso de la rama o cierra la PR para liberarla. Quien la retome puede reutilizar la rama con el permiso del autor o abrir una rama nueva conservando el ID en el título. Tras fusionar o ceder una tarea, vuelve al tablero y toma otra disponible.
6. Para añadir un ajuste, crea una ficha con un ID nuevo, rama, responsable inicial, dependencias, ficheros, dificultad y aceptación. Un enlace en el tablero basta. Para cerrar tareas existentes, el tablero se consulta y la ficha se edita.

## Arranque y evidencias

Lee el [README](README.md) y el [manual técnico](snapdojo/README.md). En un clon nuevo prepara Snap! 12.4.0 y jslogo según el README. Arranca con `./init.sh` y ejecuta `npm --prefix snapdojo run demo` con el mismo puerto.

`OPENAI_API_KEY` se configura en el entorno del servidor. Usa cuentas ficticias y conserva claves, códigos de acceso, bases SQLite y artefactos del IDE fuera de Git y de las PR. Al cerrar un hito, registra la cercanía a la demo y al piloto por separado. Si el equipo trabaja en JetBrains Air, indica la tarea realizada allí y qué se revisó.
