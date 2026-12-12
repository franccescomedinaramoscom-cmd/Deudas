# Validación y trazabilidad

## Requerimientos y criterios de aceptación

| ID | Historia | Criterio |
|---|---|---|
| HU-01 / RF1 | Como usuario consulto deudas pendientes y recibo el reporte mensual PDF | Únicamente pendientes/no pagadas del mes actual o anterior en vista principal; pagadas en reporte; PDF mensual con envío al correo. |
| HU-02 / RF2 | Como usuario registro un pago con voucher y pago proveedores con medios configurados | Voucher exigido; pago exitoso cambia estado; no se duplica pago; admin habilita tarjeta/billetera por proveedor; confirmación del proveedor antes de marcar pagada. |
| HU-03 / RF3 | Como usuario recibo alerta cuando una deuda no pagada vence hoy | Envío push real fuera de la página, permiso de dispositivo, fecha Perú, deduplicación por deuda/dispositivo/día. |
| HU-04 / RF4 | Como administrador visualizo total mensual y navego al detalle | 12 meses móviles, ceros si no hay datos, sumas exactas en céntimos, clic abre reporte de ese mes, solo admin. |

## Matriz de pruebas — ejecutadas localmente

| Caso | Prueba automatizada | Resultado esperado |
|---|---|---|
| CP01/02/03/04 | core.test: filtro temporal | Actual y anteriores sin pagar; futuras y pagadas excluidas |
| CP05 | core.test + integrations.test: PDF, SMTP local | PDF válido, adjunto MIME application/pdf recibido por servidor SMTP local |
| CP06/07 | core.test: HTTP multipart | Voucher válido, rechazo de omisión/formato inválido, pago desaparece |
| CP08 | core.test: roles + configuración | Usuario no configura; administrador activa canales |
| CP09/10/11/12 | core.test: demo + integrations.test: API mock | Aprobación/rechazo, referencia, monto y moneda; evita duplicidad |
| CP13/15/16 | core.test: notificaciones mock | Solo deuda no pagada del día, no repetida, reintento en fallo |
| CP14 | Prueba manual pendiente | Recibir notificación real con pestaña cerrada |
| CP17/18/19/20/21 | core.test: gráfico, reporte, meses y año | 12 períodos, cambios, totales, ceros, detalle igual a suma |
| CP22 | core.test: SQLite en disco | Persistencia al cerrar/reabrir |
| CP23 | core.test: concurrencia | Un intento activo por deuda |
| CP24 | integrations.test: proxy y cron | Token cron privado, proxy de API, solicitud programada |

Las pruebas mock verifican las reglas y el contrato esperado, no certifican que Stripe o Mercado Pago acepten las credenciales ni que se haya realizado un cobro. El SMTP se prueba mediante un receptor TCP local, no un correo externo.

## Verificación manual de aceptación de exposición
- [ ] Abrir enlace Production desde incógnito.
- [ ] Crear deudas general y proveedor de meses pasados, presente, futuro.
- [ ] Pagar con voucher, verificar ausencia del listado; encontrarla en el reporte (descargar voucher).
- [ ] Enviar reporte PDF y abrirlo desde un buzón real.
- [ ] Admin habilita medios sandbox del proveedor; usuario no accede a configurar.
- [ ] Probar tarjeta y billetera con credenciales de prueba reales, estados aprobado/rechazado.
- [ ] Activar Web Push; cerrar aplicación; alertar deuda existente que vence hoy.
- [ ] Verificar que pagadas no disparen alertas.
- [ ] Consultar 12 meses y detalle; comparar importes del gráfico con reporte.
- [ ] Crear dato de prueba, redeploy, verificar dato en Supabase.
- [ ] Documento Word: integrantes (2–6), enlace público. No se incluyen integrantes inventados.

## Límites y supuestos
- Reporte bajo demanda; no se especificó un envío mensual automático. Agrupación según vencimiento.
- Registro compartido de grupo único; dos roles. Sin registro público de usuarios ni funcionalidades ajenas.
- Las credenciales locales por defecto NO funcionan por diseño en producción sin variables propias.
- No se usaron cuentas reales de Supabase, Render, Cloudflare, correo, Stripe, Mercado Pago; su despliegue y validación externa los debe realizar el titular.
- Web Push requiere HTTPS/localhost, permiso, navegador compatible y VAPID; el código implementa recepción sin página abierta, pero falta prueba real en el dispositivo.
- Stripe test requiere cuenta conectada y un método asociado; Mercado Pago test requiere vendedor sandbox por proveedor y autorización de billetera. No se registra PAN/CVV ni se garantiza disponibilidad regional. Billetera previamente vinculada para débito sin autorización no está implementada. Si no se obtienen cuentas, las simulaciones no equivalen a transacciones reales.
- Datos no pagados en estado "en proceso" se mantienen visibles; no se liberan operaciones ambiguas que pudieran haber cobrado.
- El informe de validación no declara superadas pruebas no ejecutadas.

## Definition of Done
Pruebas automatizadas verdes, compilación, despliegue, validación manual de los servicios externos, evidencia del resultado, revisión de alcance del profesor. No afirmar terminado hasta cumplir los puntos pendientes.
