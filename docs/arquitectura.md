# Arquitectura de Aula Hack

Aula Hack permite al docente preparar una actividad, seguir los intentos y comentar una versión concreta del trabajo. El alumno abre el programa en el navegador, prueba su hipótesis y decide cuándo entregar. SQLite conserva ese recorrido y el docente puede usar un diagnóstico grupal para decidir cómo intervenir.

## Procesos y dependencias

```mermaid
flowchart LR
    Browser["Navegador docente o alumno"] -->|"Páginas y API /api"| Server["Node.js y Express"]
    Browser -->|"Editores embebidos"| Assets["Snap! y jslogo"]
    Server -->|"Sirve los recursos"| Assets
    Server -->|"Lee y escribe"| DB[("SQLite")]
    Server -->|"Pistas y diagnóstico opcionales"| Model["Proveedor de IA"]
    IDE["IntelliJ Air"] -->|"ACP por entrada y salida estándar"| Agent["Agente docente Node.js"]
    Agent -->|"API docente"| Server
    Agent -->|"Generación de respuestas"| Model
```

[init.sh](../init.sh) localiza Snap! y jslogo, instala las dependencias de Node y arranca [server.js](../snapdojo/server.js). El servidor lee la configuración de `.env` en la raíz. Las variables exportadas tienen prioridad. Express sirve la página, el JavaScript del navegador y los dos editores desde el mismo origen. El cliente es JavaScript sin proceso de compilación. El servidor ejecuta las migraciones al arrancar y almacena los datos en `DATA_DIR/snapdojo.db`. En el piloto, Caddy termina HTTPS y reenvía al proceso local. [Arranque](arranque.md) · [Operación del piloto](piloto.md)

## Una actividad de principio a fin

1. **Acceso y programa inicial.** El docente entra con correo y contraseña, crea la actividad y reparte un código a cada alumno. Express comprueba la sesión y la pertenencia a la clase. La ruta `#/work/:aid` pide `GET /api/assignments/:aid` y carga el borrador o el programa inicial desde `GET /api/assignments/:aid/project`. El navegador conserva la sesión en una cookie y los clientes de IDE pueden enviar un token `Bearer`.
2. **Edición y pruebas.** En modo Terminal, [snap-terminal.js](../snapdojo/public/snap-terminal.js) ejecuta los bloques en el navegador. `viewWork()` guarda una copia del trabajo y envía las salidas y los identificadores de los casos a `POST /api/assignments/:aid/check`. El servidor compara las salidas esperadas y registra el intento. La API de alumno omite las salidas esperadas de los casos privados. La revisión `tests_rev` identifica el conjunto de casos y `project_hash` vincula la puntuación al programa guardado.
3. **Pistas y panel.** [hints.js](../snapdojo/hints.js) usa los intentos y el nivel que fijó el docente. [insights.js](../snapdojo/insights.js) calcula el progreso y las estadísticas del panel a partir de los intentos vigentes. Si se habilita un proveedor, también diagnostica intentos individuales y agrupa patrones para la puesta en común. Pruebas, entregas, devoluciones y progreso siguen disponibles sin proveedor.
4. **Entrega.** `viewWork()` captura el programa al pulsar **Turn in** y lo envía después del guardado en curso. `PUT /api/assignments/:aid/submission` guarda el borrador o, con `submit`, crea una versión de entrega. Ante una respuesta perdida, el botón de reintento envía la misma carga con su `request_id`. El servidor devuelve la versión original si ya aceptó esa operación. Ante un rechazo del servidor, un nuevo clic puede entregar el programa corregido.
5. **Devolución.** En `#/review/:sid`, el docente puede abrir una versión entregada o consultar el borrador actual. **Sync** pide al editor del alumno que guarde su borrador si está conectado. Al comentar una entrega, `POST /api/submissions/:sid/review` recibe su `version_id`, por lo que el comentario llega a esa versión aunque el alumno haya enviado otra entretanto.

## Referencia, chat y tutor

- **Referencia docente.** `GET /api/assignments/:aid/reference` carga el ejemplo y `PUT` guarda los cambios y su estado de publicación. Una vez publicado, el alumno puede compararlo con una entrega propia. `PUT /api/assignments/:aid/reflection` guarda su explicación en la versión elegida. [Ficha AH-10](trabajo/AH-10.md)
- **Chat privado.** `openChat()` usa `/api/classes/:id/messages/:sid`. El servidor limita el hilo al docente de esa clase y al alumno indicado. La pantalla pide mensajes posteriores al último recibido. [Ficha AH-11](trabajo/AH-11.md)
- **Tutor contextual.** `studentTutor()` envía preguntas a `/api/assignments/:aid/tutor`. [hints.js](../snapdojo/hints.js) vincula cada turno a un intento y aplica el nivel de ayuda docente. El tutor puede usar una referencia legible ya publicada si el alumno ha entregado su trabajo. El docente puede consultar el historial del aula. [Ficha AH-12](trabajo/AH-12.md)

## Qué conserva SQLite

| Concepto | Datos | Cuándo cambian |
| --- | --- | --- |
| Clase y actividad | `users`, `classes`, `enrollments`, `assignments` | El docente gestiona la clase, instrucciones, programa inicial, referencia y casos. Cambiar entradas, salidas esperadas u orden de los casos incrementa `tests_rev`. Con trabajo existente, se conserva el modo de la actividad. |
| Borrador | `submissions` | Una fila por alumno y actividad. Conserva el proyecto editable y la puntuación vigente. Un conjunto nuevo de casos deja esa puntuación pendiente de otra ejecución. |
| Intento | `attempts`, `code_snapshots` | Cada ejecución aceptada registra su revisión de pruebas y resultados. El historial docente mantiene disponibles los intentos anteriores al cambio de pruebas. |
| Entrega y devolución | `versions`, `turn_in_requests` | Cada entrega conserva su copia y puntuación histórica. Estrellas, comentario y explicación del alumno se guardan en la versión correspondiente. Los identificadores de operación permiten reconocer reintentos. |
| Ayuda y actividad del aula | `hints`, `diagnoses`, `insights`, `posts`, `points` | Se añaden al pedir ayuda, analizar la clase, compartir trabajo o registrar puntos. |
| Conversaciones | `messages`, `tutor_turns` | El chat guarda mensajes por clase y alumno. El tutor guarda preguntas y respuestas por alumno, actividad e intento. |

El esquema principal y las migraciones están en [db.js](../snapdojo/db.js). Los módulos de pistas y diagnóstico crean sus propias tablas. Las copias y restauraciones se gestionan con los [scripts SQLite](../scripts/) descritos en la [guía del piloto](piloto.md).

## Dónde tocar el código

| Si cambias… | Empieza por… | Comprueba… |
| --- | --- | --- |
| Acceso, pantallas y navegación | [index.html](../snapdojo/public/index.html) y [app.js](../snapdojo/public/app.js), `route()`, `api()` y las funciones `view*` | Los accesos docente y alumno y su vista inicial. |
| Estilos o integración de los editores | [styles.css](../snapdojo/public/styles.css), [embed.html](../snapdojo/public/embed.html), [snap-theme.js](../snapdojo/public/snap-theme.js) y `mountSnap()`, `mountLogo()`, `mountPython()` en [app.js](../snapdojo/public/app.js) | El modo de la actividad y la carga de un proyecto guardado. |
| Clases, actividades y permisos | [server.js](../snapdojo/server.js), `classFor()`, `assignmentFor()` y `submissionFor()` | [Pruebas de permisos](../snapdojo/test/permisos-rutas.test.js) y [aislamiento entre clases](../snapdojo/test/permisos.test.js). |
| Borradores, entregas y devoluciones | `viewWork()` y `viewReview()` en [app.js](../snapdojo/public/app.js), las rutas de trabajo en [server.js](../snapdojo/server.js) y la persistencia en [db.js](../snapdojo/db.js) | [Regresiones de entregas](../snapdojo/test/entregas.test.js) y [guardado y reintento en navegador](../snapdojo/test/entrega-guardado.browser.cjs). |
| Referencias y chat | `viewReference()` y `openChat()` en [app.js](../snapdojo/public/app.js) y sus rutas en [server.js](../snapdojo/server.js) | La visibilidad de la referencia, la explicación por versión y el acceso privado al hilo. [Regresiones de entregas y chat](../snapdojo/test/entregas.test.js) |
| Ejecución de pruebas, diagnóstico y tutor | [snap-terminal.js](../snapdojo/public/snap-terminal.js), `/check` en [server.js](../snapdojo/server.js), [hints.js](../snapdojo/hints.js) e [insights.js](../snapdojo/insights.js) | [Pruebas con proveedor simulado](../snapdojo/test/ia.test.js) y los resultados después de editar casos. |
| Agente docente | [acp/snapdojo-agent.js](../snapdojo/acp/snapdojo-agent.js) y [acp/install.js](../snapdojo/acp/install.js) | La consulta del aula y la confirmación del docente al cambiar el nivel de pistas. [Configuración del agente](../snapdojo/README.md#-teacher-agent-in-the-ide-acp-for-jetbrains-air--ai-assistant) |
| Bug Hunt para Python | [bugs.js](../snapdojo/bugs.js) y [py/test_runner.py](../snapdojo/py/test_runner.py) | La guía del piloto. Este modo ejecuta Python en el servidor local y se desactiva en el piloto. |

## Comprobar un cambio

Desde la raíz del repositorio, con las dependencias instaladas:

```bash
node --test snapdojo/test/*.test.js
```

La suite usa cuentas ficticias, servidores locales y bases temporales. Las pruebas del proveedor simulan sus respuestas. Para el flujo real de interfaz, usa la [demostración con Snap!](../README.md#demostración) y la [prueba de Chrome de AH-15](trabajo/AH-15.md). Para repartir cambios entre agentes, consulta el [tablero](trabajo/README.md) y las [instrucciones del repositorio](../AGENTS.md).
