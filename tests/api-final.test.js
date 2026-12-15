import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import nodemailer from 'nodemailer';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';

const today = '2026-12-15';
const manager = 'gerencia@example.test';
const debt = (creditor_name, amount, due_date = today) => ({ creditor_name, amount, due_date });
const names = rows => rows.map(row => row.creditor_name);

async function setup(t, push) {
  const db = await openDb({ file: ':memory:', url: '' });
  const vouchers = new Map();
  const messages = [];
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail(mail) { messages.push(mail); return { accepted: [mail.to] }; }
  }));
  const app = createApp(db, {
    env: { PAYMENT_MODE: 'simulated', SMTP_HOST: 'smtp.example.test', SMTP_FROM: 'deudas@example.test' },
    files: { put: (key, bytes) => vouchers.set(key, bytes), remove: key => vouchers.delete(key) },
    push, clock: () => today
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await db.close();
  });

  const client = token => async (method, path, status = 200, data) => {
    const headers = token ? { Authorization: 'Bearer ' + token } : {};
    const form = data instanceof FormData;
    if (data && !form) headers['Content-Type'] = 'application/json';
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method, headers, body: form ? data : JSON.stringify(data)
    });
    const result = await response.json();
    assert.equal(response.status, status, method + ' ' + path + ' ' + (result.error || ''));
    return result;
  };
  const guest = client();
  async function login(username, password) {
    return client((await guest('POST', '/login', 200, { username, password })).token);
  }
  const admin = await login('admin', 'admin-demo-2026');
  const assistant = await login('asistente', 'usuario-demo-2026');
  return { guest, admin, assistant, vouchers, messages };
}

test('Ambos roles registran con tres campos y ven todas las pendientes hasta fin de mes', async t => {
  const { guest, admin, assistant } = await setup(t);
  await guest('GET', '/debts', 401);
  await admin('POST', '/debts', 201, debt('Vladimir', 50, '2026-11-30'));
  const sunat = await assistant('POST', '/debts', 201, debt('SUNAT', '10,50'));
  assert.equal(sunat.amount_cents, 1050);
  await assistant('POST', '/debts', 201, debt('Luz', 20, '2026-12-31'));
  await admin('POST', '/debts', 201, debt('Agua', 1, '2027-01-01'));
  for (const user of [admin, assistant]) {
    assert.deepEqual(names(await user('GET', '/debts')), ['Vladimir', 'SUNAT', 'Luz']);
    assert.deepEqual(names(await user('GET', '/debts?month=2027-01')), ['Agua']);
  }
});

test('Solo gerencia configura la tarjeta y el proveedor. Ningún rol edita ni elimina', async t => {
  const { admin, assistant } = await setup(t);
  const first = await assistant('POST', '/debts', 201, debt('bcp', 10));
  await assistant('POST', '/card', 403);
  await assistant('POST', '/creditors', 403, { name: 'BCP' });
  await admin('POST', '/creditors', 201, { name: 'BCP' });
  await admin('POST', '/creditors', 409, { name: '  bcp ' });
  const pay = '/debts/' + first.id + '/pay-supplier';
  await assistant('POST', pay, 409);
  const card = await admin('POST', '/card', 201);
  await admin('POST', '/card', 409);
  for (const path of ['/card', '/creditors/final:bcp', '/debts/' + first.id]) {
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      await admin(method, path, 404);
      await assistant(method, path, 404);
    }
  }
  assert.deepEqual((await admin('GET', '/session')).card, card);
  assert.equal((await assistant('GET', '/session')).card, undefined);
  assert.equal((await assistant('POST', pay)).receipt.amount_cents, 1000);
  await assistant('POST', pay, 409);
  const next = await assistant('POST', '/debts', 201, debt('BCP', 10));
  assert.equal(next.category, 'supplier');
  assert.equal((await admin('POST', '/debts/' + next.id + '/pay-supplier')).status, 'paid');
  assert.deepEqual(await assistant('GET', '/debts'), []);
});

test('Un voucher cierra la deuda. Ambos roles exportan el PDF solo al gerente y él consulta el gráfico', async t => {
  const { admin, assistant, messages, vouchers } = await setup(t);
  const old = await assistant('POST', '/debts', 201, debt('Vladimir', 50, '2026-11-30'));
  await admin('POST', '/debts', 201, debt('SUNAT', 10, '2026-11-15'));
  const manual = '/debts/' + old.id + '/manual';
  await assistant('POST', manual, 400);
  const form = new FormData();
  form.set('voucher', new Blob(['%PDF-1.4\n%%EOF'], { type: 'application/pdf' }), 'voucher.pdf');
  assert.equal((await assistant('POST', manual, 200, form)).status, 'paid');
  await admin('POST', manual, 409, form);
  assert.equal(vouchers.size, 1);
  assert.deepEqual(names(await assistant('GET', '/debts')), ['SUNAT']);

  const report = '/report/2026-12/email';
  await assistant('POST', report, 400);
  await assistant('PUT', '/settings/manager-email', 403, { email: 'otro@example.test' });
  await admin('PUT', '/settings/manager-email', 200, { email: manager });
  for (const user of [assistant, admin]) {
    const result = await user('POST', report, 200, { email: 'otro@example.test' });
    assert.deepEqual(result, { sent: true, mode: 'smtp', count: 1, total_cents: 5000 });
  }
  assert.equal(messages.length, 2);
  for (const mail of messages) {
    assert.equal(mail.to, manager);
    assert.equal(mail.attachments[0].content.subarray(0, 5).toString(), '%PDF-');
  }

  await assistant('GET', '/chart', 403);
  await assistant('GET', '/chart/2026-11', 403);
  const months = await admin('GET', '/chart');
  assert.equal(months.length, 12);
  assert.equal(months[0].month, '2026-01');
  assert.deepEqual(months[10], { month: '2026-11', count: 2, total_cents: 6000, paid_cents: 5000 });
  assert.deepEqual(months[11], { month: '2026-12', count: 0, total_cents: 0, paid_cents: 0 });
  assert.deepEqual(names(await admin('GET', '/chart/2026-11')), ['SUNAT']);
});


test('El alta dispara el aviso de hoy al equipo suscrito sin mantener la página abierta', async t => {
  const sent = [];
  const { assistant, admin } = await setup(t, {
    enabled: true, publicKey: 'prueba', send: async (_sub, payload) => sent.push(payload)
  });
  const endpoint = 'https://fcm.googleapis.com/prueba';
  await assistant('POST', '/push/subscribe', 200, { endpoint, keys: { p256dh: 'prueba', auth: 'prueba' } });
  await admin('POST', '/debts', 201, debt('Mes pasado', 20, '2026-11-15'));
  await admin('POST', '/debts', 201, debt('Hoy', 10));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].dueDate, today);
  assert.match(sent[0].body, /^Hoy · S\/ 10.00/);
  await assistant('DELETE', '/push/subscribe', 200, { endpoint });
  await admin('POST', '/debts', 201, debt('Equipo desactivado', 50));
  assert.equal(sent.length, 1);
});
