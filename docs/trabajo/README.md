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
