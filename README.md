# DEUDAS — Agile Development

Proyecto académico centrado exclusivamente en los cuatro requerimientos solicitados.
React + Vite, Node.js + Express, PostgreSQL y Storage de Supabase, Render, Cloudflare Workers y GitHub Actions.

**Estado de entrega:** código implementado y verificado en local; servicios externos reales aún requieren configuración y prueba de extremo a extremo con cuentas sandbox. No hay cargos reales habilitados. Consulta `docs/VALIDACION.md`.

## 1. Abrir desde tu repositorio existente

El ZIP tiene sus archivos en la raíz. Extrae su contenido en la carpeta `C:\Users\FRANCCESCO\Desktop\Deudas` que ya clonaste. Conserva la carpeta oculta `.git`. No utilices git init ni crees otro repositorio.
Verifica que npm y Node.js 24 estén instalados (`node -v`, `npm -v`).

En PowerShell, dentro de Deudas:

```powershell
git remote -v
git status
npm ci
npm run check
```

## 2. Probar localmente (sin cuentas externas)

Abre dos terminales en VS Code:

```powershell
npm run server
```

```powershell
npm run dev
```

Abre la dirección que imprime Vite (normalmente http://localhost:5173).
Datos iniciales vacíos; crea deudas con fechas de cualquier mes y año válidos.

| Rol | Usuario | Contraseña SOLO local |
| --- | --- | --- |
| Administrador | admin | admin-demo-2026 |
| Usuario | usuario | usuario-demo-2026 |

Sin configurar servicios externos, los datos se guardan en `data/deudas.sqlite` y los vouchers en `data/vouchers`; se conservan al reiniciar. Los PDF enviados sin SMTP se guardan en `data/outbox`, explícitamente como simulación local.
Para pagos de proveedor, entra como admin, crea una deuda de proveedor, visita Métodos de pago, activa tarjeta y billetera, vuelve al listado. Puedes simular aprobación o rechazo sin dinero.

El administrador y usuario comparten el mismo registro de deudas (caso académico de un solo grupo); el usuario no puede configurar métodos ni acceder al gráfico. Para producción se exigen contraseñas y secretos propios. No uses datos personales ni bancarios reales para la exposición.

## 3. Primer envío a GitHub

Confirma que el remoto sea `https://github.com/franccescomedinaramoscom-cmd/Deudas.git` y que no estés en Biblioteca UPAO.

```powershell
git status
git add .
git diff --cached --stat
git commit -m "feat: implementar gestion de deudas y pruebas iniciales"
git push -u origin main
```

Después de completar el despliegue, utiliza commits acotados y descriptivos en español. GitHub Actions prueba cada push y PR. No hay commits ni push realizados por el creador de este ZIP; los realizará el dueño del repositorio.

## 4. Obtener enlace y conectar todos los servicios

Sigue **docs/DESPLIEGUE.md**, en el orden indicado. Puedes publicar primero el frontend en el Worker `deudas`, pero no lo presentes como una solución terminada hasta superar las pruebas externas. El enlace de producción se conserva al desplegar actualizaciones si mantienes el nombre y subdominio.

## 5. Documentación

- `docs/DESPLIEGUE.md`: configuración de Cloudflare, Render, Supabase, SMTP, Web Push y pasarelas.
- `docs/VALIDACION.md`: historias de usuario, alcance, criterios, pruebas y limitaciones.
- `docs/RESULTADOS.md`: resultados de verificación y capturas reales de pruebas locales.
- `supabase/schema-postgres.sql`: esquema de Supabase con RLS; `supabase/schema.sql`: esquema común local; el servidor crea tablas no existentes y aplica seguridad RLS en PostgreSQL.
- `tests/`: pruebas automatizadas ejecutables con `npm test`.

## Decisiones de negocio

Mes de la deuda = mes de vencimiento, zona America/Lima. Último año = últimos 12 meses incluyendo el actual. El gráfico agrega todos los importes; el clic lleva al reporte mensual (único lugar con detalle de pagadas). El envío del PDF se realiza bajo demanda porque no se indicó una fecha automática. Se exige un voucher adjunto (tipo de archivo y máximo 5 MB). Las deudas futuras pueden registrarse sin verse hasta el mes que corresponde. No hay intereses, cuotas, chats ni módulos ajenos al enunciado.

## Estado real de pagos

Modo demo explícito: simulación local o académica, **no** evidencia de una transacción externa. Modo sandbox: tarjeta Stripe test previamente asociada a un cliente y destinatario de Stripe Connect; billetera Mercado Pago Checkout Pro de prueba del proveedor y aprobación del usuario en el checkout. No almacena tarjetas, CVV, claves de billetera ni usa dinero real.

La billetera se configura habilitando el canal de pago del proveedor; la autorización del titular se realiza en el checkout. Si el profesor exige una billetera previamente vinculada para débitos automáticos sin autorización posterior, esa interpretación no está implementada. Los proveedores reales y cuentas de prueba necesitan ser compatibles y proporcionar sus credenciales; no se garantiza disponibilidad de tarjetas o billeteras en una cuenta o país concreto. Ningún flujo externo se ha certificado con credenciales reales.
