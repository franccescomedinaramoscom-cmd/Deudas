# Deudas · Plan del examen final

**Objetivo** · Registrar una deuda en segundos, pagarla y demostrar los cuatro requisitos. La versión del 15/12/2026 incorpora las últimas indicaciones del profesor.

## Dos roles y tres campos

El asistente y el gerente pueden registrar, pagar y exportar. Solo el gerente ve el gráfico y configura el correo, la tarjeta y los proveedores. Ambos pueden activar avisos en su equipo.

**Nueva deuda** pide nombre, monto en soles y vencimiento. Acepta personas, empresas y entidades, fechas pasadas o futuras e importes desde S/ 0,01. Al guardar queda pendiente de inmediato. Se omiten DNI, RUC, facturas, OCR, aprobación, Excel y comprobación de titularidad. El sistema conserva el formato del importe y la fecha, los permisos y la protección contra un segundo pago.

Las deudas, los proveedores y la tarjeta carecen de opciones para editar o eliminar. El gerente puede actualizar su correo.

## Las cuatro pruebas del profesor

| Puntos | Acción durante la exposición | Resultado que debe verse |
|---|---|---|
| 5 · Pendientes y PDF | Registrar una deuda del mes pasado, otra para fin de mes y una del mes siguiente. Volver al inicio. Después de pagar, pulsar **Exportar PDF** como asistente y como gerente. | En inicio aparecen las impagas anteriores y de todo el mes actual. Las pagadas desaparecen. El gerente recibe en su correo el PDF solo con los pagos del mes seleccionado. |
| 5 · Dos formas de pago | Para Vladimir por S/ 50, adjuntar un voucher JPG, PNG o PDF y marcar como pagada. Para BCP ya configurado, crear una deuda de S/ 10 y pulsar **Pagar**. Repetir con otra deuda de BCP. | El primer pago guarda su comprobante. El segundo usa la misma tarjeta sin pedir datos, código por deuda ni otra página. |
| 5 · Aviso en el dispositivo | Activar **Avisos** en un equipo y cerrar la página. Desde otro navegador o equipo, crear una deuda con vencimiento hoy en Lima y dejarla pendiente. | Windows muestra el aviso con nombre, monto y fecha sin entrar al sistema o al correo. El botón de prueba local solo comprueba la presentación del aviso. |
| 5 · Gráfico del gerente | Abrir **Gráfico** y elegir dos meses diferentes. | Hay doce barras verticales consecutivas, incluidos meses en cero. El detalle cambia al seleccionar una barra y muestra total, pagado, pendiente y deudas pendientes individuales. |

**Cómo leer las fechas.** El gráfico agrupa todas las deudas por vencimiento. El PDF identifica las pagadas por fecha de pago en Lima. Si Vladimir venció en noviembre y se le pagó en diciembre, suma en noviembre y aparece por nombre en el PDF de diciembre. Así se respeta que el detalle de las pagadas solo se vea en el reporte.

## Preparación antes de exponer

1. [Iniciar la aplicación y preparar integraciones](README.md). En **Configuración**, el gerente guarda su correo, activa la tarjeta de prueba y agrega BCP una sola vez. Si ya hay deudas pendientes de BCP, se vinculan por nombre. Un nombre sin configurar admite voucher.
2. Llevar un voucher ficticio y dos sesiones. Ensayar la recepción del correo y del aviso en el equipo que se usará. Distinguir un pago simulado de una operación confirmada en Stripe de prueba. Ninguno transfiere dinero real.
3. Para la entrega, un integrante sube un Word con los nombres de 2 a 6 integrantes y la URL pública comprobada. El enunciado indica un intento y cierre el 14/12/2026 a las 23:59. Verificar si la plataforma sigue habilitada.

## Qué se comprobó

Se probaron las rutas y los roles con SQLite, el esquema con PostgreSQL local y el recorrido de ambos usuarios en Chrome. Se verificó la recepción en Gmail de un PDF enviado por el asistente con datos ficticios. Windows confirmó en su historial el aviso de una deuda creada por la API sin abrir la web. Las notificaciones requieren otra prueba en la computadora de la universidad. Stripe sigue pendiente. La versión de clase acepta datos ficticios y no acredita la titularidad ni el pago externo de forma independiente.
