# Ensayo del piloto de Aula Hack

## Ensayo local en Linux

29 de noviembre de 2026. Un ordenador, dos clientes HTTP con cookies independientes, Caddy 2.11.2, Node 26.8.1, Snap! 12.4.0 y jslogo `26dfcac`. Base temporal con un docente y un alumno ficticios. El proveedor de IA estaba desactivado.

La revisión probada combina la rama de acceso `fd0c5ec` ([PR #9](https://github.com/JSP724/aula-hack/pull/9)), el ajuste de entregas `ce33d44` y la validación de respuestas de IA `4da9aa1` ([PR #10](https://github.com/JSP724/aula-hack/pull/10)). Huella del árbol de ficheros `c700336b16614240e88d30c87fc97634501cf17d`.

| Comprobación | Resultado |
| --- | --- |
| HTTPS y alcance del proxy | `curl` validó el certificado raíz indicado con `--cacert`. `/api/me`, la portada y `/embed.html` dieron 200. La respuesta incluyó `Strict-Transport-Security`. El alta docente y la ruta de Bug Hunt devolvieron 403 a través de Caddy. |
| Docente y alumno | Dos almacenes de cookies. Ambos iniciaron sesión con el rol esperado y el docente recibió una cookie `Secure`. El alta docente se hizo por HTTP local con una invitación ficticia, que se retiró antes del ensayo. |
| Actividad y panel | El alumno guardó A y envió una ejecución 1/1 por API. El panel docente mostró `solved`. Snap! 12.4.0 estaba disponible y se sirvió su página de integración. |
| Versiones y devolución | El alumno entregó A y después B. El reintento tardío de A devolvió la versión 1. El docente comentó A después de recibir B. El alumno vio el comentario en A y B quedó pendiente. |
| Reinicio y restauración | Se copió SQLite con la aplicación en marcha. Una devolución modificada tras la copia sobrevivió al reinicio. Tras restaurar la copia, la cuenta conservó B y volvió a ver el comentario anterior sobre A. |

## Reproducción

En un clon de ensayo sin datos reales, preparar los recursos según la [guía de arranque](arranque.md). La combinación se puede reconstruir mientras las PR sigan abiertas.

```bash
git fetch origin
git switch --detach fd0c5ec
git cherry-pick ce33d44 4da9aa1
git rev-parse 'HEAD^{tree}'
```

1. Seguir [la guía del piloto](piloto.md) con datos de prueba, un puerto exclusivo para la web y otro para Caddy. En un ensayo local usar `aula.example.test` con `curl --resolve aula.example.test:8443:127.0.0.1` y `--cacert /ruta/al/root.crt`. Verificar la respuesta HTTPS con la autoridad de Caddy antes de introducir las credenciales ficticias.
2. Dar de alta al docente en el servidor con `TEACHER_SIGNUP_CODE`. Retirar la invitación y reiniciar. Iniciar sesión como docente y alumno por HTTPS en dos perfiles o almacenes de cookies. Crear una actividad con una prueba pública y comprobar que el panel refleja su ejecución.
3. Entregar A y abrir la revisión como docente. Enviar B como alumno. Volver a enviar la operación de A con su mismo `request_id` mediante `PUT /api/assignments/:aid/submission`. Confirmar que conserva A y B. Publicar una devolución para A desde la revisión abierta antes de B y comprobar a qué versión la vincula la página del alumno.
4. Hacer una copia con `scripts/sqlite-backup.sh` y luego editar la devolución. Reiniciar y comprobar que la edición se conserva. Parar el servidor, ejecutar `scripts/sqlite-restore.sh` y volver a entrar. Comprobar que reaparece el comentario de la copia y que siguen disponibles las dos entregas.

## Pendiente para cerrar AH-09

- Integrar AH-05, AH-06, AH-07 y AH-08 en `main` y registrar el commit que se vaya a probar.
- Ejecutar el ejercicio completo en Snap! desde el navegador del alumno en un segundo ordenador físico. Verificar resolución del nombre, confianza en el certificado, panel docente, persistencia y restauración en ese entorno. El ensayo local cubrió la API y dos sesiones del mismo ordenador.
