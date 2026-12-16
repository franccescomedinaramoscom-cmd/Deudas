# Configuración del final

El [inicio rápido](README.md) funciona en un solo servidor. Para ensayar localmente, guarda las variables necesarias en un archivo privado `.env` junto a `package.json` y reinicia `npm run server:exam`. La [plantilla](.env.example) enumera las opciones. Deja vacías las que no uses. Mantén fuera del repositorio las credenciales, las bases locales y los vouchers.

## Correo al gerente

El destinatario inicial se toma de `MANAGER_EMAIL`. El correo que guarda Gerencia en **Configuración** tiene prioridad. El botón **Enviar PDF** envía el adjunto al gerente desde cualquiera de los dos roles. El envío se inicia con el botón. Elige un solo transporte.

| Transporte | Variables del servidor |
|---|---|
| Mailtrap Email Sending | `MAILTRAP_API_TOKEN` y `MAILTRAP_FROM_EMAIL` de un remitente autorizado |
| Resend | `RESEND_API_KEY` y `RESEND_FROM` |
| SMTP | `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASS` y `SMTP_SECURE` según el servidor |

Sin transporte se desactiva la exportación. En local se reutilizan únicamente las variables de correo de `despliegue/.env` cuando falta un proveedor en el entorno. La aceptación por el servicio de correo requiere comprobar además la llegada del PDF al buzón. Renueva cualquier clave que se haya compartido antes de usarla.

## Tarjeta reutilizable

El asistente registra al acreedor por nombre. Elige el modo antes de registrar la tarjeta. Para un segundo ensayo con otro modo usa una base de pruebas separada. Los proveedores quedan asociados por nombre, ignorando mayúsculas y espacios repetidos.

- Con `PAYMENT_MODE=simulated`, el gerente activa una Visa ficticia y elige al acreedor para configurar la tarjeta de destino. Es una simulación local.
- Con `PAYMENT_MODE=sandbox`, configura una clave de prueba `STRIPE_SECRET_KEY` con prefijo `sk_test_`, un cliente `STRIPE_CUSTOMER_ID` y su [tarjeta de prueba vinculada](https://docs.stripe.com/api/payment_methods/customer) en `STRIPE_PAYMENT_METHOD_ID`. En **Configuración**, el gerente activa esa tarjeta y elige al acreedor y registra su cuenta conectada de prueba. Si ya definiste `STRIPE_DESTINATION`, se puede usar ese destino predeterminado.
- La pasarela de pruebas debe admitir el importe, PEN y el destino. El servidor [confirma la orden](https://docs.stripe.com/api/payment_intents/confirm) sin abrir otra página. Si se pierde la respuesta, **Verificar pago** recupera la orden original. Usa únicamente datos de prueba.

## Avisos de Windows

En Windows local se muestran avisos nativos mediante Windows PowerShell. Deja el servidor abierto. Windows avisa al último usuario que inició sesión en el servidor local o que activó los avisos de Windows. Al cambiar de cuenta en el mismo navegador, abre **Avisos** para comprobar a cuál está vinculado el dispositivo. Si el equipo bloquea PowerShell, desactiva los avisos de Windows dentro de la aplicación y vuelve a abrir Avisos para elegir Web Push. Para una instalación compartida abre la web por HTTPS. En cada dispositivo pulsa **Avisos → Activar avisos** y permite las notificaciones del sitio y del navegador en Windows. Mantén el servidor en marcha, el equipo conectado y el navegador habilitado en segundo plano. Prueba primero el aviso local y luego el vencimiento real desde un segundo equipo o perfil con la página receptora cerrada. La posición del aviso depende de Windows.

El servidor local genera claves en `data/vapid.json`. Para publicar configura un par estable mediante `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y un contacto en `VAPID_SUBJECT` con prefijo `mailto:`. El servidor revisa los vencimientos al registrar una deuda, al suscribirse y periódicamente. Los avisos se deduplican por deuda, dispositivo y fecha de Lima.

## Publicación opcional

1. Usa una base PostgreSQL de Supabase destinada a la aplicación y un contenedor privado `vouchers`. Permite `application/octet-stream` para los sustentos de hasta 5 MB, además de los formatos de voucher. Configura `DATABASE_URL` con TLS, `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` únicamente en el servidor. El arranque aplica el [esquema](supabase/schema-postgres.sql) con [acceso directo restringido](https://supabase.com/docs/guides/api/securing-your-api). Si usas un certificado en la URL, móntalo en la ruta indicada por `sslrootcert`.
2. Configura `NODE_ENV=production`, los correos de acceso en `ADMIN_EMAIL` y `ASSISTANT_EMAIL`, las contraseñas de al menos ocho caracteres en `ADMIN_PASSWORD` y `USER_PASSWORD`, dos secretos independientes de al menos 32 caracteres en `SESSION_SECRET` y `CRON_SECRET`, el correo, las claves de avisos y el modo de pago. El comando `npm run preflight:deploy` comprueba el formato de `despliegue/.env` sin contactar servicios. El servidor publicado usa las variables de su propio entorno.
3. En el servicio Node usa `npm ci && npm run build` y `npm start`. La misma URL sirve la interfaz y la API. Comprueba `/api/health` y ambos accesos por HTTPS. Para avisos con la página cerrada, el servidor debe seguir ejecutándose o recibir una tarea periódica.
4. Si se conserva el Worker de Cloudflare, configura `BACKEND_URL` y el mismo `CRON_SECRET`. El Worker reenvía la API y dispara `/api/jobs/due` cada 15 minutos. El PDF solo se manda al pulsar **Enviar PDF**.
