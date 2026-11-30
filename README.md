# Aula Hack

Un aula web para aprender programación corrigiendo programas que ya existen. El alumnado prueba sus hipótesis con bloques de Snap! y recibe pistas graduadas. El docente sigue los intentos, detecta dónde se atasca la clase y decide cómo intervenir.

## Arranque local

Requiere Node.js 22.13 o posterior con `node:sqlite` y npm. Python 3 se usa al validar las variantes de **Bug Hunt** en actividades Python.

```bash
./init.sh
```

Abre [Aula Hack](http://127.0.0.1:3000). El script instala las dependencias JavaScript fijadas en el lockfile. El servidor escucha en la interfaz local y guarda el estado SQLite en `snapdojo/data/`. Puedes cambiar el puerto con `PORT` y usar un directorio de datos aparte con `DATA_DIR`.

Si has clonado el repositorio fuera del espacio de trabajo de HackEPS, extrae [Snap! 12.4.0](https://github.com/jmoenig/Snap/releases/tag/v12.4.0) en `Snap-12.4.0/` y descarga jslogo en la revisión usada por el proyecto.

```bash
git clone https://github.com/inexorabletash/jslogo.git jslogo-main
git -C jslogo-main checkout --detach 26dfcac41daa4477182ce7c1a00acbd913ab5fd5
```

También puedes indicar `SNAP_DIR` y `JSLOGO_DIR`. En el espacio de trabajo original, el lanzador encuentra las dos dependencias en `../web/`.

Para compartir un entorno de prueba mediante HTTPS, ejecuta `./init.sh --ngrok`. Consulta el [arranque con ngrok](docs/arranque.md#acceso-desde-otro-equipo-con-ngrok).

## Demostración

Con el servidor en marcha, prepara una clase de prueba con cuentas ficticias. Usa el mismo `PORT` si lo has cambiado.

```bash
npm --prefix snapdojo run demo
```

1. Abre el enlace **Teacher panel** en una ventana normal y **Student exercise** en una privada. El comando imprime el acceso docente y los códigos de Nora y Pol. Cada enlace abre su pantalla tras iniciar sesión.
2. Entra como **Nora**. En **The missing repetition**, predice qué ocurre con una repetición y pulsa **Open tests → Run all tests**. El programa inicial obtiene **1/3**. Cierra su sesión, vuelve a abrir **Student exercise**, entra como **Pol** y repite la prueba sin editar los bloques.
3. Como docente, abre **Class pulse**. Los dos alumnos deben figurar como **Working** y los casos públicos con una y tres repeticiones deben mostrar dos fallos cada uno. Pregunta qué imprime el programa cuando solo se pide un paso.
4. Vuelve a Nora desde **Student exercise**. Corrige el límite del bloque **repeat**, ejecuta las pruebas hasta obtener **3/3** y pulsa **Turn in**. El panel docente debe mostrar a Nora como **Solved** y a Pol como **Working**. Puedes recargar **Class pulse** para ver el cambio de inmediato.
5. Desde la actividad, el docente abre la entrega de Nora, escribe un comentario y pulsa **Send feedback**. Nora puede leerlo al volver a abrir el ejercicio.

Para habilitar las pistas y el análisis de errores compartidos, inicia el servidor con `OPENAI_API_KEY` en el entorno o en un fichero `.env` en la raíz (ignorado por Git; una variable de entorno tiene preferencia). Las pistas usan el historial y el nivel que fija el docente. El análisis diagnostica intentos individuales y después agrupa patrones del aula. Las pruebas, la entrega y el panel de progreso funcionan sin clave.

## Reto de JetBrains

| Criterio en orden de prioridad | Cómo se muestra en Aula Hack |
| --- | --- |
| Implementación y prueba de concepto | Actividad completa sobre límites de un bucle, desde la predicción hasta la devolución docente. |
| Experiencia e interfaz | Accesos por rol, edición visual por bloques y resultados de pruebas en el propio editor. |
| Innovación | El alumno cambia una hipótesis entre intentos. El docente recibe patrones y preguntas para guiar la puesta en común. |
| Características técnicas | Historial persistente, pistas graduadas, evolución por alumno y diagnóstico grupal en dos pasos. |
| Desarrollo con agentes | El reto recomienda JetBrains Air y valora el trabajo real revisado allí. El agente docente ACP heredado se documenta en el [manual técnico](snapdojo/README.md#-teacher-agent-in-the-ide-acp-for-jetbrains-air--ai-assistant). |
| Presentación | La demo sigue dos intentos del mismo ejercicio y muestra qué puede hacer el docente con esa información. |

## Código y contribuciones

Aula Hack parte de SnapDojo, la versión web aportada por Marc. Conserva Express, SQLite, el editor de bloques y las integraciones existentes. La [guía de arquitectura](docs/arquitectura.md) explica cómo funciona una actividad de principio a fin y dónde está cada parte del código. El [manual técnico](snapdojo/README.md) detalla los modos y la API.

Para contribuir, crea un fork o una rama y abre una pull request contra `main`. Explica qué flujo cambia y cómo lo has probado. El repositorio guarda código y ejemplos ficticios. Mantén fuera de Git las claves, los datos de aula y los artefactos locales.

Snap! y jslogo se instalan desde sus fuentes originales con sus licencias [AGPL-3.0](https://github.com/jmoenig/Snap/blob/v12.4.0/LICENSE) y [Apache-2.0](https://github.com/inexorabletash/jslogo/blob/26dfcac41daa4477182ce7c1a00acbd913ab5fd5/LICENSE.md).

El arranque documentado es local. Antes de alojar el servicio para usuarios externos hay que aislar la ejecución Python de **Bug Hunt** y controlar el alta de docentes.

## Desarrollo en equipo

Consulta el [tablero de trabajo](docs/trabajo/README.md) para elegir una tarea y [AGENTS.md](AGENTS.md) para coordinar ramas, PR y evidencias.
