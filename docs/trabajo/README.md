# Tablero de Aula Hack

La demo de bucles ya funciona hasta la entrega y devolución docente. En navegador pasó de 1/3 a 3/3 pruebas. Las pistas y el diagnóstico se verificaron con respuestas simuladas. El piloto necesita entregas versionadas, permisos verificados y un entorno compartido.

## Tres tareas para arrancar en paralelo

| Tarea | Responsable inicial | Archivos de trabajo |
| --- | --- | --- |
| [AH-01 · Recorrido web](AH-01.md) | Codex local | Interfaz, demo y README principal |
| [AH-02 · Pistas y diagnóstico](AH-02.md) | Cloud | Módulos de IA y prueba de regresión |
| [AH-03 · Arranque desde un clon limpio](AH-03.md) | Colaborador disponible | Lanzador y guía de instalación |

## Más tareas para continuar

Las dependencias indican qué fichas deben estar marcadas como hechas en `main`. Si queda libre un agente, puede tomar una fila con sus dependencias cumplidas y los ficheros libres.

| Tarea | Responsable inicial | Depende de |
| --- | --- | --- |
| [AH-04 · Pruebas entre dos clases](AH-04.md) | Cloud o colaborador | Ninguna. Puede empezar con el arranque actual. |
| [AH-05 · Configuración y copias del piloto](AH-05.md) | Colaborador disponible | AH-03 |
| [AH-06 · Entregas versionadas](AH-06.md) | Codex local | AH-01 |
| [AH-07 · Acceso del piloto](AH-07.md) | Cloud | AH-04, AH-05 y AH-06 |
| [AH-08 · Ensayo integrado de la demo](AH-08.md) | Codex local | AH-01, AH-02 y AH-03 |
| [AH-09 · Ensayo en dos ordenadores](AH-09.md) | Codex local y Cloud | AH-05, AH-06, AH-07 y AH-08 |
| [AH-10 · Referencia y comparación](AH-10.md) | Codex local | AH-09 |
| [AH-11 · Chat docente y alumno](AH-11.md) | Cloud | AH-10 |
| [AH-12 · Tutor contextual](AH-12.md) | Cloud | AH-10 y AH-11 |
| [AH-13 · Validación del agente ACP](AH-13.md) | Codex local o colaborador | Herramientas de IDE disponibles. Independiente de la demo web. |
| [AH-14 · Validar la estructura de respuestas de IA](AH-14.md) | Codex local | AH-02 |

**Cierre de la demo.** AH-08 verifica juntas las tres primeras tareas. **Cierre del piloto.** AH-09 verifica acceso, entregas y recuperación de datos en el entorno acordado. AH-10 a AH-12 recuperan funciones del diseño original. AH-13 comprueba la integración opcional con el IDE.

## Cómo se lee el estado

| Estado | Dónde verificarlo |
| --- | --- |
| Disponible | La ficha dice `Pendiente`, sus dependencias están hechas y carece de PR activa. |
| En curso | Hay una PR en borrador con el ID de la ficha. |
| En revisión | La PR con ese ID está lista para revisión. |
| Bloqueada | Falta una dependencia o la PR explica un impedimento. |
| Hecha | La ficha actualizada y su evidencia están en `main`. |

El [procedimiento de trabajo](../../AGENTS.md) indica cómo reservar, ceder y cerrar tareas. Cada ficha conserva el historial y la evidencia de su área.

## Correcciones de la revisión del 29/11/2026

| Prioridad | Tarea | Responsable inicial | Orden de trabajo |
| --- | --- | --- | --- |
| Alta | [AH-06 · Entregas versionadas](AH-06.md) | Codex local | Revisar e incorporar el ajuste de reintentos de la [PR #12](https://github.com/JSP724/aula-hack/pull/12) a la [PR #7](https://github.com/JSP724/aula-hack/pull/7). |
| Alta | [AH-07 · Acceso del piloto](AH-07.md) | Cloud | Continuar la [PR #9](https://github.com/JSP724/aula-hack/pull/9) después de las PR #6 y #7. |
| Alta | [AH-15 · Conservar el clic de entrega durante un guardado](https://github.com/JSP724/aula-hack/pull/11) | Codex local | Lista para revisión sobre AH-06. La combinación con AH-07 pasó las pruebas. Actualizar la base al integrar AH-06. |
| Alta | [AH-16 · Asociar la puntuación a las pruebas vigentes](AH-16.md) | Cloud | Integrar después de AH-07 por el cambio compartido en `server.js`. Coordinar `insights.js` con [AH-14](https://github.com/JSP724/aula-hack/pull/10). |
| Media | [AH-17 · Proteger el trabajo al cambiar de modo](AH-17.md) | Cloud | Integrar después de AH-15 y AH-16 para mantener separados los cambios en `app.js` y `server.js`. |

Los tres fallos nuevos se verificaron con datos ficticios en [`main` (`1bf6e75`)](https://github.com/JSP724/aula-hack/commit/1bf6e753742d253d5dc694b094e3a27e135ce045), [la rama del piloto (`fd0c5ec`)](https://github.com/JSP724/aula-hack/commit/fd0c5ecbec0951385e553326a877a3379fb18543) y [la revisión de AH-06 (`ce33d44`)](https://github.com/JSP724/aula-hack/commit/ce33d44bd1514c66893699792dce8ebafc7c459e).
