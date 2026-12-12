# Despliegue de DEUDAS — sin cambiar el enlace

## A. Crear el enlace primero (Cloudflare)
1. Subir archivos al repositorio público Deudas mediante los pasos del README.
2. Cloudflare > Workers & Pages > Create application > GitHub > seleccionar Deudas.
3. Nombre de Worker: **deudas**. Rama producción: main. Root directory: raíz del repo.
4. Build command: `npm run check` (instalación automática de dependencias de Workers Builds; si no se produce, usar `npm ci && npm run check`).
5. Deploy command: `npx wrangler deploy`.
6. Save and Deploy; revisar Build logs; Domains > Production: habilitar workers.dev. Mantener ese nombre y el subdominio. No entregar URL de preview. URL prevista según la cuenta del alumno: https://deudas.franccescomedinaramos-com.workers.dev (no creada/verificada por este ZIP).
7. Abrir en incógnito. Antes de configurar Render, la vista inicial existe pero no puede iniciar sesión; informa "Backend aún no conectado". Este estado no equivale a solución completa.

## B. Supabase independiente
1. Crear proyecto exclusivo deudas; no reutilizar ni modificar Biblioteca.
2. En SQL Editor puedes ejecutar supabase/schema-postgres.sql. El backend también lo ejecutará de forma idempotente; al arrancar en Supabase habilita RLS y revoca acceso de anon/authenticated a las tablas. No existen políticas públicas para estas tablas.
3. Storage > New bucket: **vouchers**, privado; establecer límite 5 MB y MIME PDF/PNG/JPEG si se desea. No habilitar public bucket.
4. En Connect, copiar URL de PostgreSQL **Session pooler** (recomendado para Render IPv4). Reemplazar contraseña, codificar caracteres reservados. Usar conexión TLS, por ejemplo añadiendo sslmode=require a la URL, respetando el formato de Supabase; no deshabilitar validación de certificados para resolver errores.
5. Obtener SUPABASE_URL y la clave de backend service_role legacy (JWT, no anon). Solo en Render. Nunca VITE_ ni commit. No compartir capturas con secretos.
6. La persistencia de producción usa PostgreSQL + Storage, no disco de Render. RLS no sustituye la autenticación del backend.

## C. Render
1. New > Web Service (o Blueprint desde render.yaml). Conectar el mismo repositorio Deudas y rama main.
2. Runtime Node, nombre deudas-api, root directorio raíz, build `npm ci`, start `npm start`, health check `/api/health`. Node 24. Si una versión exacta deja de estar disponible, seleccionar una versión 24 LTS compatible.
3. Variables obligatorias:
   - NODE_ENV=production, DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
   - SESSION_SECRET (aleatorio 32+), CRON_SECRET (aleatorio 32+)
   - ADMIN_PASSWORD y USER_PASSWORD (distintas, mín. 10 caracteres)
   - APP_URL = URL pública de producción de Cloudflare, sin slash final
   - PAYMENT_MODE=sandbox (o demo si solo necesitas ensayos simulados, claramente etiquetados).
4. Generar dos secretos distintos con `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
5. Desplegar; verificar https://TU-SERVICIO.onrender.com/api/health. Debe devolver storage=supabase.
6. El plan Free puede suspenderse por inactividad y tardar en arrancar. El scheduler llama al backend cada 15 minutos. No se garantiza entrega instantánea si hay caída o suspensión. No usar el filesystem de Render para persistencia.

## D. Conectar Cloudflare con Render
En el Worker deudas > Settings > Variables and Secrets:
- BACKEND_URL: URL HTTPS del servicio Render.
- CRON_SECRET: **secret** idéntico al de Render.

Las solicitudes /api se envían por un proxy same-origin al backend. No hay clave Supabase ni contraseña en el bundle de React. El cron de Cloudflare (cada 15 min UTC) llama una ruta interna autenticada; el backend calcula la fecha en Perú. Las variables se conservan gracias a keep_vars; las credenciales deben configurarse en el dashboard.

Verificar login con usuario y admin definidos en Render y crear una deuda. Cambiar una línea de texto, hacer commit/push, comprobar despliegue Cloudflare y que los datos continúen. Habilitar en Render el despliegue después de los checks CI si está disponible en tu configuración.

## E. Correo electrónico (RF1)
Para Render Free, usa Resend por HTTPS: configura RESEND_API_KEY y RESEND_FROM en Render, con remitente verificado. Para pruebas con remitente de onboarding, revisa las restricciones de destinatario de Resend; para otros destinatarios verifica un dominio. Render Free bloquea SMTP en puertos 25, 465 y 587. En un plan compatible puedes usar alternativamente SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM. El código prioriza Resend si está configurado. No entregar el reporte como enviado si solo se generó un archivo. En Reporte mensual elige mes, correo de prueba y pulsa Enviar PDF. Comprobar recepción real, archivo, totalidad y fechas.

## F. Web Push (RF3)
1. En terminal local (después de npm ci), `npx web-push generate-vapid-keys --json`.
2. Definir VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT (mailto de contacto válido) en Render. Conservar las claves al actualizar.
3. Abrir enlace HTTPS en Chrome/Edge u otro navegador compatible. En iOS compatible, instalar en pantalla de inicio y activar desde la web instalada.
4. Iniciar sesión, pulsar Activar notificaciones, autorizar permiso y crear deuda con fecha de hoy Perú.
5. Cerrar pestaña, conservar habilitadas las notificaciones del navegador/OS. Esperar próxima ejecución (hasta aprox. 15 min más latencia del servicio). Verificar alerta de dispositivo. Si el usuario revoca permisos, desactiva el navegador/OS o el dispositivo no es compatible, no se puede garantizar la recepción. No depende de email.
6. Revisar Workers > Observability y logs de Render. No exponer CRON_SECRET. Para una comprobación manual autorizada, el administrador técnico puede llamar POST /api/jobs/due al backend Render con x-cron-secret desde su terminal privada. No habilitar un botón público para el job.

## G. Pagos directos (RF2)

No habilitar dinero real. El ZIP contiene dos integraciones sandbox activadas con identidades de prueba. Los nombres deben coincidir exactamente con el nombre del proveedor registrado en la app.

**Tarjeta Stripe test**
- Crear y consultar en la cuenta Stripe de prueba una tarjeta/PaymentMethod test adjunta a un Customer (configuración mediante Stripe en su entorno de prueba).
- Contar con cuenta conectada de destino Stripe Connect de prueba, apta para transferencias en PEN en tu configuración.
- STRIPE_SECRET_KEY = sk_test_... . No se admiten claves live.
- El servidor confirma PaymentIntent off_session con monto en céntimos, método de pago y destino configurados; solo acepta status succeeded con moneda y monto correctos y livemode=false.
- Si requiere autenticación, queda en proceso; congela el pago hasta conciliación. El sistema no implementa un formulario para almacenar PAN ni enrolar tarjetas reales.

**Billetera Mercado Pago Checkout Pro test**
- Para cada proveedor, utilizar su cuenta de vendedor de prueba y credenciales de pruebas TEST-...; el pagador utiliza una cuenta de comprador de prueba separada. Verificar saldo/compatibilidad de billetera en su entorno.
- El servidor crea una preferencia en PEN excluyendo otros tipos y obtiene sandbox_init_point; el usuario autoriza el pago en el checkout.
- Al volver, el backend consulta el pago por ID y exige importe, moneda, referencia de intento, modo no-live, tipo de billetera y estado aprobado. También puede verificarse manualmente con el ID en la interfaz si no regresa el navegador.
- Si el proveedor no ofrece esa modalidad sandbox, no debe declararse aprobada. No se ha realizado un cobro externo desde este ZIP.

Variable privada de Render PAYMENT_SUPPLIERS_JSON (ejemplo sin secretos reales):
```json
{"Proveedor de prueba":{"stripeCustomer":"cus_...","stripePaymentMethod":"pm_...","stripeDestination":"acct_...","mercadoPagoToken":"TEST-..."}}
```

Poner **PAYMENT_MODE=sandbox**. Ingresar como admin, registrar deuda de proveedor, ir a Métodos de pago y habilitar canales disponibles. El UI no permite habilitar uno que carezca de credenciales. Los usuarios no pueden cambiar configuración. Comprobar casos aprobado, rechazado y pago incierto. La modalidad demo habilita simulaciones sin credenciales para todos los proveedores, con etiqueta visible y marca SIMULADO en reporte.

**Límite conocido:** el checkout de billetera implica autorización del pagador cada vez; no se guarda un mandato de débito automático. Una operación incierta permanece en proceso para impedir duplicidad; se requiere conciliación en la consola de la pasarela si no se obtuvo identificador. No reintentar ni resetear una deuda a ciegas. Para exposición es suficiente usar cuentas sandbox adecuadas; si el profesor exige pagar desde una billetera ya vinculada sin checkout, se debe adaptar con el proveedor compatible.

## H. Fuentes oficiales
- https://developers.cloudflare.com/workers/ci-cd/builds/
- https://developers.cloudflare.com/workers/static-assets/binding/
- https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- https://supabase.com/docs/guides/database/connecting-to-postgres
- https://supabase.com/docs/guides/storage/serving/downloads
- https://render.com/docs/free
- https://render.com/articles/can-i-send-email-over-smtp-from-render
- https://resend.com/docs/api-reference/emails/send-email
- https://docs.stripe.com/api/payment_intents/create
- https://docs.stripe.com/connect/destination-charges
- https://www.mercadopago.com.pe/developers/es/reference/online-payments/checkout-pro-preferences/create-preference/post
