import test from 'node:test';
import assert from 'node:assert/strict';



import nodemailer from 'nodemailer';
import { openDb } from '../server/db.js';
import { exportPaidReport } from '../server/report.js';

const manager = 'gerente@example.test';
const month = '2026-12';
const empty = { query: () => ({ rows: [] }) };
const smtp = { SMTP_HOST: 'smtp.example.test', SMTP_FROM: 'deudas@example.test' };

function checkPdf(bytes) {
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
  assert.ok(bytes.toString('latin1').trimEnd().endsWith('%%EOF'));
}

test('Exportar incluye solo pagos del mes efectivo en Lima y requiere un servicio real', async t => {
  const db = await openDb({ file: ':memory:', url: '' });
  t.after(() => db.close());
  await db.query(`INSERT INTO debts
    (id, portfolio, status, creditor_name, category, amount_cents, created_at, due_date,
     effective_paid_date, payment_method, voucher_name, payment_ref, payment_receipt)
    VALUES
    ('1','final','paid','Vladimir','service',5000,'2026-09-01','2026-09-11','2026-12-01','voucher','abono.pdf',NULL,NULL),
    ('2','final','paid','BCP','supplier',1001,'2026-12-01','2026-12-15','2026-12-31','card',NULL,'demo-2','{"mode":"sandbox"}'),
    ('3','final','pending','Sin pago','service',99,'2026-12-01','2026-12-15',NULL,NULL,NULL,NULL,NULL),
    ('4','final','paid','Mes distinto','service',99,'2026-12-01','2026-12-15','2027-01-01','voucher','otro.jpg',NULL,NULL),
    ('5','exam','paid','Cartera previa','service',99,'2026-12-01','2026-12-15','2026-12-20','voucher','otro.jpg',NULL,NULL)`);
  await assert.rejects(exportPaidReport(db, {}, month, manager), { statusCode: 503 });
  let pdf;
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail(mail) { pdf = mail.attachments[0].content; return { accepted: [manager] }; }
  }));
  const summary = await exportPaidReport(db, smtp, month, manager);
  assert.deepEqual(summary, { sent: true, mode: 'smtp', count: 2, total_cents: 6001 });
  checkPdf(pdf);
});

test('SMTP recibe el PDF del mes vacío para el gerente', async t => {
  let message;
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail(mail) { message = mail; return { accepted: [manager] }; }
  }));
  const summary = await exportPaidReport(empty, smtp, month, manager);
  assert.deepEqual(summary, { sent: true, mode: 'smtp', count: 0, total_cents: 0 });
  assert.equal(message.to, manager);
  assert.equal(message.attachments[0].contentType, 'application/pdf');
  checkPdf(message.attachments[0].content);
});

test('Mailtrap y Resend requieren confirmación del servicio y adjuntan el PDF', async t => {
  let message;
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    message = JSON.parse(request.body);
    return Response.json(url.includes('mailtrap') ? { success: true, message_ids: ['test'] } : { id: 'test' });
  });
  const env = { MAILTRAP_API_TOKEN: 'demo', MAILTRAP_FROM_EMAIL: smtp.SMTP_FROM };
  assert.equal((await exportPaidReport(empty, env, month, manager)).mode, 'mailtrap');
  assert.deepEqual(message.to, [{ email: manager }]);
  checkPdf(Buffer.from(message.attachments[0].content, 'base64'));

  const resend = { RESEND_API_KEY: 'demo', RESEND_FROM: smtp.SMTP_FROM };
  assert.equal((await exportPaidReport(empty, resend, month, manager)).mode, 'resend');
  assert.deepEqual(message.to, [manager]);
  checkPdf(Buffer.from(message.attachments[0].content, 'base64'));
});

test('No entrega a terceros ni revela errores internos del servicio', async t => {
  await assert.rejects(exportPaidReport(empty, {}, month, ''), { statusCode: 400 });
  await assert.rejects(exportPaidReport(empty, {}, month, manager + ',a@example.test'), { statusCode: 400 });
  await assert.rejects(exportPaidReport(empty, {}, '../11', manager), { statusCode: 400 });
  await assert.rejects(exportPaidReport(empty, { NODE_ENV: 'production' }, month, manager), { statusCode: 503 });
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: false, message: 'secreto' }));
  const env = { MAILTRAP_API_TOKEN: 'demo', MAILTRAP_FROM_EMAIL: smtp.SMTP_FROM };
  await assert.rejects(exportPaidReport(empty, env, month, manager), err =>
    err.statusCode === 502 && !err.message.includes('secreto')
  );
});
