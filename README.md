# Deudas · Examen final

[Plan y guion de exposición](ESTO%20SON%20LOS%20REQUISITOS%20Y%20FUNCIONALIDADES%20QUE%20MI.md) · [Correo, Stripe y publicación](DESPLIEGUE.md)

Con Node.js 24, abre una terminal en la carpeta que contiene `package.json`. En una copia nueva instala las dependencias con `npm ci`. Para compilar y abrir el servidor local en un solo paso, ejecuta

```powershell
npm run server:exam
```

Entra en [Deudas local](http://127.0.0.1:3001). Las cuentas de demostración solo se usan en local mientras no definas contraseñas propias.

| Rol | Contraseña local |
|---|---|
| Gerente | `admin-demo-2026` |
| Asistente | `usuario-demo-2026` |

1. Como gerente abre **Configuración**, guarda el correo de destino, activa la tarjeta de prueba y agrega un proveedor como **BCP**.
2. Como asistente crea una deuda con **BCP**, **10** y **hoy**. Pulsa **Pagar**. Para un nombre sin configurar como **Vladimir**, adjunta un voucher y marca la deuda como pagada.
3. Usa **Exportar PDF**. Por defecto corresponde al mes actual. **Ver por mes** sirve para elegir otro periodo y **Volver al inicio** recupera todas las pendientes hasta fin de mes.
4. Activa **Avisos** en cada dispositivo. Consulta el **Gráfico** como gerente y elige una barra.

**El arranque local usa pagos simulados.** El servidor local importa únicamente el correo desde `despliegue/.env` si falta un transporte propio. Exportar necesita un proveedor activo y siempre implica un envío real. En Windows local los avisos se activan por defecto mientras el servidor esté abierto. En HTTPS se autoriza Web Push en cada navegador.

Los datos de esta versión se guardan en `data/deudas-final.sqlite` y `data/vouchers-final`. Las deudas anteriores permanecen separadas. Para hacer otro ensayo desde cero usa otro archivo mediante `LOCAL_DB`. Para ejecutar las pruebas y compilar, usa `npm run check`.
