# Evidencia de verificación de esta entrega

Entorno de ejecución: Node.js v24.24.0; comprobación realizada con datos exclusivamente de prueba.

| Comprobación | Resultado observado |
|---|---|
| npm test | 13 pruebas, 13 aprobadas, 0 fallidas. |
| npm run build | Vite compiló los módulos y generó dist/index.html y assets. |
| Wrangler deploy --dry-run | Validó el Worker, leyó archivos estáticos y reconoció binding ASSETS. No publicó en ninguna cuenta. |
| npm audit --omit=dev | 0 vulnerabilidades reportadas para dependencias de producción en esa consulta. |
| Prueba en navegador Chromium | Login admin, crear deuda, listado visible, adjuntar voucher de prueba, confirmar pago, desaparición del listado, reporte con estado Pagada, gráfico con 12 meses y clic al detalle. Sin errores de JavaScript. |
| Diseño móvil | Se detectó y corrigió desbordamiento global; verificado a 390 x 844 sin desplazamiento horizontal de la página (tabla y navegación conservan scroll interno). |
| SMTP local | Receptor SMTP de prueba recibió el adjunto PDF como MIME application/pdf. |
| API de correo HTTPS / pasarelas | Contratos verificados con respuestas simuladas; no se realizaron transacciones externas. |
| Persistencia | Base local SQLite en disco cerrada y reabierta, conservando registros. |
| Supabase / Render / Cloudflare reales / correo externo / push real | Pendientes de cuentas, credenciales, despliegue y prueba de extremo a extremo. |

## Capturas obtenidas de pruebas reales de interfaz

- evidencias/01-listado.png — deuda de prueba registrada.
- evidencias/02-grafico.png — total de la deuda de prueba por mes.
- evidencias/03-reporte-movil.png — vista del reporte con deuda pagada.

Las capturas muestran modo de pruebas y datos de ejemplo, no un despliegue de producción.
