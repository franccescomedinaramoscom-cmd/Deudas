import PDFDocument from 'pdfkit';
import nodemailer from 'nodemailer';

const money = cents => 'S/ ' + (cents / 100).toLocaleString('es-PE', { minimumFractionDigits: 2 });
const day = iso => iso.split('-').reverse().join('/');
const error = (statusCode, message) => Object.assign(new Error(message), { statusCode });

function proof(row) {
  if (row.payment_method === 'voucher') return 'Voucher registrado · ' + row.voucher_name;
  const mode = JSON.parse(row.payment_receipt || '{}').mode;
  return (mode === 'sandbox' ? 'Tarjeta de prueba' : 'Tarjeta simulada') + ' · ' + row.payment_ref;
}

function pdf(period, rows, total) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: 'Deudas pagadas en ' + period } });
  const chunks = [];
  const result = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const navy = '#234B7A', ink = '#1E2022', gray = '#4E5359';
  const font = (size, color = ink, face = 'Helvetica') => doc.font(face).fontSize(size).fillColor(color);
  const right = { width: 515, align: 'right' };
  const rule = y => doc.rect(40, y, 515, 0.6).fill('#D6DCE3');
  let y, page = 0;

  function pageHeader() {
    if (page++) doc.addPage();
    font(11, navy, 'Helvetica-Bold').text('DEUDAS', 40, 36);
    font(11, gray).text('Reporte mensual', 40, 36, right);
    rule(57);
    font(26, ink, 'Times-Bold').text('Deudas pagadas', 40, 76);
    font(11, gray).text(period, 40, 108);
    font(22, navy, 'Times-Bold').text(money(total), 40, 79, right);
    const count = rows.length === 1 ? '1 pago' : rows.length + ' pagos';
    font(11, gray).text(count, 40, 108, right);

    doc.rect(40, 142, 515, 28).fill('#EBF1F8');
    font(10, navy, 'Helvetica-Bold')
      .text('Nombre y comprobante', 50, 151)
      .text('Vencimiento', 282, 151)
      .text('Fecha de pago', 366, 151)
      .text('Importe', 445, 151, { width: 100, align: 'right' });
    rule(787);
    font(9, gray).text('El mes corresponde a la fecha de pago en Lima.', 40, 799);
    doc.text('Página ' + page, 40, 799, right);
    y = 170;
  }

  pageHeader();
  if (!rows.length) font(11, gray).text('No se registraron pagos en este mes.', 50, 189);
  for (const row of rows) {
    const name = row.creditor_name.replace(/\s+/g, ' ');
    const detail = proof(row);
    const nameHeight = font(11, ink, 'Helvetica-Bold').heightOfString(name, { width: 220 });
    const height = nameHeight + font(9, gray).heightOfString(detail, { width: 495 }) + 24;
    if (y + height > 773) pageHeader();
    font(11, ink, 'Helvetica-Bold').text(name, 50, y + 10, { width: 220 });
    doc.text(money(row.amount_cents), 445, y + 10, { width: 100, align: 'right' });
    font(10).text(day(row.due_date), 282, y + 11).text(day(row.effective_paid_date), 366, y + 11);
    font(9, gray).text(detail, 50, y + 14 + nameHeight, { width: 495 });
    y += height;
    rule(y);
  }
  doc.end();
  return result;
}

export function mailConfigured(env) {
  return Boolean((env.MAILTRAP_API_TOKEN && env.MAILTRAP_FROM_EMAIL) ||
    (env.RESEND_API_KEY && env.RESEND_FROM) || (env.SMTP_HOST && env.SMTP_FROM));
}

async function deliver(env, email, filename, bytes, message) {
  const mailtrap = env.MAILTRAP_API_TOKEN && env.MAILTRAP_FROM_EMAIL;
  const resend = env.RESEND_API_KEY && env.RESEND_FROM;
  if (mailtrap || resend) {
    const content = bytes.toString('base64');
    const url = mailtrap ? 'https://send.api.mailtrap.io/api/send' : 'https://api.resend.com/emails';
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + (mailtrap ? env.MAILTRAP_API_TOKEN : env.RESEND_API_KEY),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(mailtrap ? {
        ...message,
        from: { email: env.MAILTRAP_FROM_EMAIL, name: env.MAILTRAP_FROM_NAME || 'DEUDAS' },
        to: [{ email }],
        category: env.MAILTRAP_CATEGORY || 'DEUDAS',
        attachments: [{ filename, content, type: 'application/pdf', disposition: 'attachment' }]
      } : {
        ...message, from: env.RESEND_FROM, to: [email], attachments: [{ filename, content }]
      }),
      signal: AbortSignal.timeout(20000)
    });
    const receipt = await response.json();
    const accepted = mailtrap ? receipt.success !== false && receipt.message_ids?.[0] : receipt.id;
    if (!response.ok || !accepted) throw new Error('Envío sin confirmar');
    return mailtrap ? 'mailtrap' : 'resend';
  }

  if (env.SMTP_HOST && env.SMTP_FROM) {
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: Number(env.SMTP_PORT || 587),
      secure: env.SMTP_SECURE === 'true',
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined
    });
    const receipt = await transport.sendMail({
      ...message, from: env.SMTP_FROM, to: email,
      attachments: [{ filename, content: bytes, contentType: 'application/pdf' }]
    });
    if (!receipt.accepted?.length) throw new Error('Envío sin confirmar');
    return 'smtp';
  }

  return null;
}

export async function exportPaidReport(db, env, month, email) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw error(400, 'Selecciona un mes válido.');
  const to = String(email || '').trim();
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)) {
    throw error(400, 'El gerente debe configurar su correo antes de exportar.');
  }

  // effective_paid_date ya es la fecha local de Lima, incluso si se pagó una deuda vencida.
  const { rows } = await db.query(
    `SELECT creditor_name, amount_cents, due_date, effective_paid_date, payment_method,
            voucher_name, payment_ref, payment_receipt
       FROM debts
      WHERE portfolio='final' AND status='paid' AND substr(effective_paid_date,1,7)=$1
      ORDER BY effective_paid_date, creditor_name, id`,
    [month]
  );
  const total = rows.reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const period = new Date(month + '-01T12:00:00Z').toLocaleDateString('es-PE', {
    month: 'long', year: 'numeric', timeZone: 'America/Lima'
  });
  const bytes = await pdf(period, rows, total);
  let mode;
  try {
    mode = await deliver(env, to, 'deudas-' + month + '.pdf', bytes, {
      subject: 'Deudas pagadas en ' + period,
      text: 'Adjuntamos el reporte de pagos de ' + period + ' en formato PDF.'
    });
  } catch {
    throw error(502, 'No se pudo confirmar el envío del reporte. Revisa el servicio de correo.');
  }
  if (!mode) throw error(503, 'Falta configurar el servicio de correo.');
  return { sent: true, mode, count: rows.length, total_cents: total };
}
