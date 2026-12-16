# Deudas · Examen final

[Plan y guion de exposición](ESTO%20SON%20LOS%20REQUISITOS%20Y%20FUNCIONALIDADES%20QUE%20MI.md) · [Correo, Stripe y publicación](DESPLIEGUE.md)

Capturas con datos de prueba · [Calendario](docs/evidencias/gerencia/calendario.png) · [Gráfico y detalle](docs/evidencias/gerencia/grafico.png) · [Vista móvil](docs/evidencias/gerencia/grafico-movil.png)

Con Node.js 24, abre una terminal en la carpeta que contiene `package.json`. En una copia nueva instala las dependencias con `npm ci`. Para compilar y abrir el servidor local en un solo paso, ejecuta

```powershell
npm run server:exam
```

Entra en [Deudas local](http://127.0.0.1:3001). Los correos de acceso se configuran con `ADMIN_EMAIL` y `ASSISTANT_EMAIL`. Para una copia sin configuración están disponibles estos accesos de demostración.

| Rol | Usuario de demostración | Contraseña de demostración |
|---|---|---|
| Gerente | `admin` | `admin-demo-2026` |
| Asistente | `asistente` | `usuario-demo-2026` |

1. Como asistente, registra el nombre desde **Acreedores** o **Nueva deuda**. En **Configuración**, el gerente guarda su tarjeta y, en **Pago a proveedores**, selecciona al acreedor y pulsa **Marcar como proveedor**. La clasificación se aplica a las deudas pendientes y futuras de ese acreedor.
2. Como asistente, pulsa **Nueva deuda**, escribe un nombre nuevo o elige uno existente e introduce el monto y la fecha de vencimiento. Puedes adjuntar un sustento de hasta 5 MB. Las nuevas deudas quedan a cargo del asistente.
3. En **Pendientes** aparecen las deudas de hoy, las vencidas y las que vencen hasta fin de mes. El gerente ve las que le corresponden. Para consultar un día concreto, el asistente abre el calendario de la izquierda. El botón **×** quita el filtro. El responsable abre **Pagar** y adjunta un voucher JPG, PNG o PDF de hasta 5 MB. Para proveedores habilitados, **Pagar con tarjeta** registra el pago en un clic y **Adjuntar voucher** permite registrar un pago manual.
4. En **Gráfico**, el gerente ve el total, el saldo pendiente y el importe pagado por vencimiento del año elegido. El calendario filtra un día concreto y **×** recupera el año completo. Al elegir una barra se abre el detalle del mes con las deudas pendientes por día, acreedor, responsable e importe.
5. Selecciona el mes y pulsa **Enviar PDF** para enviar al gerente el reporte de las deudas pagadas en ese mes, por fecha de pago en Lima. El envío es manual. Activa **Avisos** en cada dispositivo.

**El arranque local usa pagos simulados.** El servidor local importa únicamente el correo desde `despliegue/.env` si falta un transporte propio. **Enviar PDF** requiere un proveedor de correo activo y realiza un envío real. En Windows local los avisos se activan por defecto mientras el servidor esté abierto. En HTTPS se autoriza Web Push en cada navegador.

Los datos de esta versión se guardan en `data/deudas-final.sqlite` y `data/vouchers-final`. Las deudas anteriores permanecen separadas. Para hacer otro ensayo desde cero usa otro archivo mediante `LOCAL_DB`. Para ejecutar las pruebas y compilar, usa `npm run check`.
