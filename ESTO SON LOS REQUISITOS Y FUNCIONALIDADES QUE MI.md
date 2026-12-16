# Deudas · Plan del examen final

**Objetivo** · Registrar una deuda en segundos, pagarla y demostrar los cuatro requisitos. La versión del 15/12/2026 incorpora las últimas indicaciones del profesor.

## Responsabilidades

El asistente registra acreedores por nombre. El gerente configura sus datos bancarios, el correo y la tarjeta. Ve sus deudas pendientes hasta el fin del mes actual, incluidas las vencidas de meses anteriores. El asistente registra las deudas, elige el acreedor, monto, vencimiento y responsable y adjunta el sustento de cualquier formato hasta 5 MB. Se admiten fechas anteriores. Cada deuda conserva a su responsable aunque venza. Ambos pueden consultar el sustento al adjuntar el voucher y enviar el PDF al gerente.

Las deudas, los acreedores y la tarjeta carecen de opciones para editar o eliminar. El gerente puede actualizar su correo.

## Las cuatro pruebas del profesor

| Puntos | Acción durante la exposición | Resultado que debe verse |
|---|---|---|
| 5 · Pendientes y PDF | Registrar deudas para el mes anterior, hoy, fin del mes actual y el próximo mes. Elegir un día del calendario y quitar el filtro con **×**. Después de pagar, elegir el mes de pago y pulsar **Enviar PDF**. | La vista inicial incluye las impagas hasta fin de mes. Las del próximo mes se consultan con el calendario. Las pagadas desaparecen. El gerente recibe por correo el PDF solo con los pagos del mes seleccionado. |
| 5 · Dos formas de pago | Para Vladimir por S/ 50, adjuntar un voucher JPG, PNG o PDF y marcar como pagada. Para BCP ya configurado, crear una deuda de S/ 10 y pulsar **Pagar**. Repetir con otra deuda de BCP. | El primer pago guarda su comprobante. El segundo usa la misma tarjeta sin pedir datos, código por deuda ni otra página. |
| 5 · Aviso en el dispositivo | Activar **Avisos** en un equipo y cerrar la página. Desde otro navegador o equipo, crear una deuda con vencimiento hoy en Lima y dejarla pendiente. | Windows muestra el aviso con nombre, monto y fecha sin entrar al sistema o al correo. El botón de prueba local solo comprueba la presentación del aviso. |
| 5 · Gráfico del gerente | Abrir **Gráfico** y elegir dos meses diferentes. | Los doce meses consecutivos incluyen los meses en cero. Cada barra vertical separa el importe pendiente del pagado. El detalle del mes presenta los totales y cada deuda pendiente por vencimiento, acreedor, responsable e importe. |

**Cómo leer las fechas.** El gráfico agrupa todas las deudas por vencimiento. El PDF identifica las pagadas por fecha de pago en Lima. Si Vladimir venció en noviembre y se le pagó en diciembre, suma en noviembre y aparece por nombre en el PDF de diciembre. Así se respeta que el detalle de las pagadas solo se vea en el reporte.

## Preparación antes de exponer

1. [Iniciar la aplicación y preparar integraciones](README.md). El asistente registra BCP y Vladimir. En **Configuración**, el gerente guarda su correo, activa la tarjeta de prueba y registra los datos bancarios de BCP. Llevar un archivo de sustento.
2. Llevar un voucher ficticio y dos sesiones. Ensayar la recepción del correo y del aviso en el equipo que se usará. Distinguir un pago simulado de una operación confirmada en Stripe de prueba. Ninguno transfiere dinero real.
3. Para la entrega, un integrante sube un Word con los nombres de 2 a 6 integrantes y la URL pública comprobada. El enunciado indica un intento y cierre el 14/12/2026 a las 23:59. Verificar si la plataforma sigue habilitada.

## Qué se comprobó

Se probaron las rutas y los roles con SQLite y el recorrido de ambos usuarios en Chrome. En una prueba previa se verificó la recepción en Gmail de un PDF enviado por el asistente con datos ficticios. Windows confirmó en su historial el aviso de una deuda creada por la API sin abrir la web. Las notificaciones requieren otra prueba en la computadora de la universidad. Stripe sigue pendiente. La versión de clase acepta datos ficticios y no acredita la titularidad ni el pago externo de forma independiente.
