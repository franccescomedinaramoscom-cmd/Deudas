import PDFDocument from 'pdfkit';
import nodemailer from 'nodemailer';

const money = cents => 'S/ ' + (cents / 100).toLocaleString('es-PE', { minimumFractionDigits: 2 });
const day = iso => iso.split('-').reverse().join('/');
const error = (statusCode, message) => Object.assign(new Error(message), { statusCode });

function pdf(period, rows, total) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: 'Deudas pagadas en ' + period } });
  const chunks = [];
  const result = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const navy = '#123449', ink = '#172F3E', gray = '#506577', teal = '#007969';
  const font = (size, color = ink, face = 'Helvetica') => doc.font(face).fontSize(size).fillColor(color);
  const bold = (size, color) => font(size, color, 'Helvetica-Bold');
  const right = { width: 515, align: 'right' };
  const rule = y => doc.rect(40, y, 515, 0.6).fill('#D6E1E6');
  const title = period[0].toUpperCase() + period.slice(1);
  const due = { width: 82, align: 'center' };
  const paid = { width: 90, align: 'center' };
  const amount = { width: 112, align: 'right' };
  let y, page = 0;

  function printMoney(cents, x, top, box, size, color) {
    const value = money(cents);
    const width = bold(size, color).widthOfString(value);
    if (width > box.width) doc.fontSize(size * (box.width - 1) / width);
    doc.text(value, x, top, box);
  }

  function pageHeader() {
    if (page++) doc.addPage();
    doc.rect(0, 0, doc.page.width, 119).fill(navy);
    doc.rect(40, 29, 4, 13).fill('#59D1B8');
    bold(10, 'white').text('DEUDAS    /    TESORERÍA', 52, 31);
    font(10, '#DCEAF1').text('Informe mensual de gerencia', 40, 31, right);
    font(29, 'white', 'Times-Bold').text('Pagos del mes', 40, 61);
    bold(15, 'white').text(title, 40, 71, right);
    y = 142;
    if (page === 1) {
      bold(10, gray).text('TOTAL MENSUAL PAGADO', 40, y + 4);
      font(11, gray).text(rows.length === 1 ? '1 pago registrado' : rows.length + ' pagos registrados', 40, y + 25);
      printMoney(total, 225, y + 5, { width: 330, align: 'right' }, 26, teal);
      y += 58;
    }
    doc.rect(40, y, 515, 34).fill('#EAF1F4');
    bold(9, navy).text('ACREEDOR Y REFERENCIA', 52, y + 13)
      .text('VENCIMIENTO', 236, y + 13, due)
      .text('FECHA DE PAGO', 330, y + 13, paid)
      .text('IMPORTE', 431, y + 13, amount);
    y += 34;
    rule(782);
    font(9, gray).text('Periodo según la fecha de pago registrada en Lima.', 40, 798);
    doc.text('Página ' + page, 40, 798, right);
  }

  pageHeader();
  if (!rows.length) font(11, gray).text('No se registraron pagos en este mes.', 52, y + 24);
  // Mantener nombre, importe y comprobante juntos, incluso con textos excepcionalmente largos.
  const nameBox = { width: 170, height: 8 * font(11, ink, 'Helvetica-Bold').currentLineHeight(true), ellipsis: true };
  const proofBox = { width: 491, height: 4 * font(9, gray).currentLineHeight(true), ellipsis: true };
  for (const row of rows) {
    const name = row.creditor_name.replace(/\s+/g, ' ');
    const detail = row.voucher_name || row.payment_ref?.replace(/^sim:/, '') || 'Sin referencia';
    const nameHeight = Math.min(nameBox.height, font(11, ink, 'Helvetica-Bold').heightOfString(name, nameBox));
    const height = nameHeight + Math.min(proofBox.height, font(9, gray).heightOfString(detail, proofBox)) + 36;
    if (y + height > 773) pageHeader();
    bold(11, ink).text(name, 52, y + 15, nameBox);
    font(10, gray).text(day(row.due_date), 236, y + 16, due);
    font(10).text(day(row.effective_paid_date), 330, y + 16, paid);
    printMoney(row.amount_cents, 431, y + 15, amount, 11, ink);
    font(9, gray).text(detail, 52, y + 21 + nameHeight, proofBox);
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
    const id = mailtrap
      ? receipt.success === true && Array.isArray(receipt.message_ids) && receipt.message_ids[0]
      : receipt.id;
    if (!response.ok || typeof id !== 'string' || !id.trim()) throw new Error('Envío sin confirmar');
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
    if (receipt.accepted?.length !== 1 || receipt.accepted[0].toLowerCase() !== email.toLowerCase()) {
      throw new Error('Envío sin confirmar');
    }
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
    `SELECT creditor_name, amount_cents, due_date, effective_paid_date, voucher_name, payment_ref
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
      text: 'Adjuntamos el informe de pagos registrados en ' + period + ' en formato PDF.\n\n' +
        rows.length + (rows.length === 1 ? ' pago registrado' : ' pagos registrados') + ' por ' + money(total) + '.'
    });
  } catch {
    throw error(502, 'No se pudo confirmar el envío del reporte. Revisa el servicio de correo.');
  }
  if (!mode) throw error(503, 'Falta configurar el servicio de correo.');
  return { sent: true, mode, count: rows.length, total_cents: total };
}
