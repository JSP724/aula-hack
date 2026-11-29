# Ensayo de la demo integrada

Ensayo del 29/11/2026 sobre `main` en `1bf6e75` (AH-01, AH-02, AH-03 y AH-04). Windows 11, Node v26.13.1, Snap! 12.4.0 y jslogo `26dfcac`.

## Qué se ejecutó

| Comprobación | Cómo | Resultado |
| --- | --- | --- |
| Arranque desde un clon nuevo de GitHub | `./init.sh` con `SNAP_DIR` y `JSLOGO_DIR` hacia copias ya descargadas, `DATA_DIR` vacío y `PORT=3195` | Instaló 68 paquetes y arrancó |
| Clase ficticia | `npm --prefix snapdojo run demo` | Docente, Nora, Pol y enlaces |
| Regresiones | `node --test snapdojo/test/*.test.js` | 17 pasan, 4 `todo` (defectos de AH-07) |
| Recorrido en navegador | Navegador integrado, editor Snap! real, **modelo simulado** | Completo, sin errores en consola |

El recorrido en navegador se hizo antes de fusionar, sobre una combinación local con el mismo árbol de ficheros que `1bf6e75` (`855d259`).

## Recorrido en navegador

1. **Nora** entra por el enlace del ejercicio, con el foco en el campo del código. Ejecuta las pruebas: **1/3**.
2. Pide una pista. Llega una de nivel **Nudge**, en forma de pregunta, y la siguiente queda bloqueada hasta cambiar el programa.
3. **Pol** repite sin cambiar nada: 1/3.
4. **Docente.** **Class pulse** muestra a los dos en **Working** y dos fallos en cada caso público. **Find shared misconceptions** los agrupa en un solo error de límite del bucle, con una pregunta para la clase y una opción para la siguiente sesión. El docente marca **Accurate**: la intervención la decide él.
5. Nora cambia el número del bloque, obtiene **3/3** y entrega.
6. El docente abre la entrega, escribe un comentario y la devuelve. Queda como revisada.

## Qué falta repetir

- **Modelo real.** No había `OPENAI_API_KEY`. Las respuestas de pista y diagnóstico fueron fijas, así que este ensayo verifica el recorrido y las pantallas, no la calidad de la IA. Arrancar con la clave, repetir los pasos 2 y 4 y comprobar que ninguna pista da la solución.
- **Entregas versionadas.** AH-06 (PR #7) cambia la pantalla de revisión. Al fusionarla, repetir el paso 6.
- **Segunda persona** siguiendo el guion del README en otro ordenador.

## Ensayo con IA real

29/11/2026, clon nuevo de `main` en `e831acf`, Windows 11, Node v26.13.1, Snap! 12.4.0 y jslogo ya descargados, `DATA_DIR` vacío, `PORT=3198`, modelo `gpt-4.1-mini`. La clave se pasó con `node --env-file`. Clase creada con `npm --prefix snapdojo run demo` y recorrida en el navegador integrado.

| Paso | Resultado |
| --- | --- |
| Nora ejecuta las pruebas | 1/3 |
| Pista para Nora | Nivel 1 en 4,5 s. **Señalaba la operación a quitar** (ver abajo) |
| Pol ejecuta las pruebas | 1/3 |
| Class pulse con análisis | 8,6 s. Un grupo con los dos alumnos (límite del bucle), observaciones, preguntas para la clase y opciones |
| Docente | Marca el grupo como acertado |
| Nora corrige | 3/3, entrega la versión 1 |
| Docente devuelve | Tres estrellas y comentario; Nora lo ve como revisada |

Sin errores en consola.

**Hallazgos.**

- La pista de nivel 1 preguntaba qué pasa al restar 1, es decir, daba la solución. En 4 de 4 muestras más ocurrió lo mismo. La [PR #19](https://github.com/JSP724/aula-hack/pull/19) cambia la instrucción: 6 de 6 muestras preguntan por lo que imprime el programa sin señalar la resta. Muestra pequeña, de un solo ejercicio.
- El análisis de grupo habla de `range`, que el alumno no ve en sus bloques. El texto es para el docente.

**Sin verificar.** Segunda persona en otro ordenador. Calidad de la IA en otros ejercicios y en los niveles 2 y 3.

## JetBrains Air

En este ensayo y en el desarrollo hecho por Claude (AH-02, AH-05, AH-06 y esta ficha) **no** se usó JetBrains Air: se trabajó con Claude Code. No consta trabajo revisado en Air. El reto lo valora, así que conviene hacer allí al menos una tarea real y registrarla. La prueba del agente ACP (AH-13) es una comprobación distinta.

## Cercanía

- **Demo.** El recorrido funciona de principio a fin con IA real. Conviene fusionar la PR #19 antes de enseñarla.
- **Piloto.** Faltan AH-05 en un segundo ordenador, AH-07 y AH-09.
