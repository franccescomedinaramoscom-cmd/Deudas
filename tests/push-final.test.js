import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import vm from 'node:vm';
import { createApp } from '../server/app.js';
import { dayInLima } from '../server/domain.js';
import { openDb } from '../server/db.js';
import { notifyDue, secondsUntilLimaMidnight } from '../server/push.js';

const day = '2026-12-15';
const now = new Date('2026-12-16T04:59:30Z');

async function setup(t) {
  const db = await openDb({ url: '', file: ':memory:' });
  t.after(() => db.close());
  const add = (id, due, status = 'pending', portfolio = 'final') => db.query(
    `INSERT INTO debts(id, creditor_name, category, amount_cents, due_date, created_at, status, portfolio)
     VALUES($1, 'Vladimir', 'service', 1000, $2, $3, $4, $5)`, [id, due, now.toISOString(), status, portfolio]
  );
  await add('hoy', day);
  await add('gerente', day);
  await db.query("UPDATE debts SET assigned_role='admin' WHERE id='gerente'");
  await add('pagada', day, 'paid');
  await add('vencida', '2026-12-14');
  await add('futura', '2026-12-16');
  await add('anterior', day, 'pending', 'exam');
  for (const owner of ['final:admin', 'final:user', 'admin']) {
    await db.query('INSERT INTO subscriptions(endpoint, payload, owner) VALUES($1,$2,$3)', [
      'equipo-' + owner, JSON.stringify({ owner }), owner
    ]);
  }
  return db;
}

test('Una alerta por equipo para impagas de hoy aunque coincidan el registro y la tarea periódica', async t => {
  const db = await setup(t);
  const calls = [];
  const push = { send: async (...args) => { calls.push(args); } };
  const send = () => notifyDue(db, push, day, { portfolio: 'final', now });
  const [a, b] = await Promise.all([send(), send()]);
  assert.equal(a.sent + b.sent, 2);
  assert.equal(a.skipped + b.skipped, 2);
  assert.equal(a.checked, 2);
  assert.deepEqual(calls.map(([sub]) => sub.owner).sort(), ['final:admin', 'final:user']);
  for (const [, payload, options] of calls) {
    assert.equal(payload.body, 'Vladimir · S/ 10.00 · 15/12/2026');
    assert.equal(payload.dueDate, day);
    assert.ok(['hoy-' + day,'gerente-' + day].includes(payload.tag));
    assert.equal(options.TTL, 30);
  }
});

test('Una orden sin confirmación al vencer avisa para verificar y no repite el aviso al pagarse', async t => {
  const db = await setup(t);
  await db.query("UPDATE debts SET status='processing' WHERE id='hoy'");
  const calls = [];
  const push = { send: async (_sub, message) => calls.push(message) };
  await notifyDue(db, push, day, { now });
  assert.match(calls.find(message => message.tag === 'hoy-' + day).title, /Pago por verificar/);
  await db.query("UPDATE debts SET status='paid' WHERE id='hoy'");
  const stats = await notifyDue(db, push, day, { now });
  assert.equal(stats.checked, 1);
  assert.equal(stats.sent, 0);
});

test('Un fallo temporal permite reintentar y una suscripción caducada queda fuera del envío', async t => {
  const db = await setup(t);
  const fail = { send: async sub => { throw { statusCode: sub.owner === 'final:admin' ? 410 : 503 }; } };
  assert.equal((await notifyDue(db, fail, day)).failed, 2);
  const ok = { send: async () => {} };
  assert.deepEqual(await notifyDue(db, ok, day), { sent: 1, checked: 2, failed: 0, skipped: 0, subscriptions: 1 });
});

test('Se omiten los avisos en cola si el dispositivo cambió de cuenta durante el envío', async t => {
  const db = await setup(t);
  const sent = [];
  const push = {
    async send(_sub, message) {
      sent.push(message.tag);
      await db.query("UPDATE subscriptions SET owner='final:admin' WHERE owner='final:user'");
    }
  };
  const stats = await notifyDue(db, push, day, { now });
  assert.equal(stats.skipped, 1);
  assert.deepEqual(sent, ['gerente-' + day]);
});

test('El service worker muestra el aviso en el dispositivo y lo descarta pasada la medianoche de Lima', async () => {
  let instant = now;
  const listeners = {};
  const shown = [];
  const self = {
    addEventListener(name, handler) { listeners[name] = handler; },
    registration: { showNotification: async (title, options) => shown.push({ title, options }) }
  };
  class Clock extends Date { constructor() { super(instant); } }
  vm.runInNewContext(await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, Date: Clock });
  const deliver = async payload => {
    let pending;
    listeners.push({ data: { json: () => payload }, waitUntil(p) { pending = p; } });
    await pending;
  };
  const payload = { title: 'Vence hoy', body: 'Vladimir · S/ 10.00', dueDate: day };
  await deliver(payload);
  assert.equal(shown[0].options.body, payload.body);
  instant = new Date('2026-12-16T05:00:00Z');
  assert.equal(secondsUntilLimaMidnight(instant), 86400);
  await deliver(payload);
  await deliver({});
  assert.equal(shown.length, 1);
});

async function withPushApi(t, push) {
  const db = await setup(t);
  await db.query('DELETE FROM subscriptions');
  const env = { CRON_SECRET: 'prueba-local' };
  let instant = now;
  const app = createApp(db, { env, push, clock: () => dayInLima(instant) });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));

  const request = token => async (path, data, method = data ? 'POST' : 'GET') => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    if (path === 'jobs/due') headers['x-cron-secret'] = env.CRON_SECRET;
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method, headers, body: JSON.stringify(data)
    });
    assert.equal(response.status, 200, path);
    return response.json();
  };
  async function login(username, password) {
    const { token } = await request()('login', { username, password });
    return request(token);
  }
  const admin = await login('admin', 'admin-demo-2026');
  const user = await login('asistente', 'usuario-demo-2026');
  return {
    admin, user,
    tick(date) {
      instant = date;
      return request()('jobs/due', {});
    }
  };
}

test('Web Push distingue la cuenta suscrita y la tarea sin sesión avisa al cambiar de día en Lima', async t => {
  const sent = [];
  const { admin, user, tick } = await withPushApi(t, {
    enabled: true, send: async (_sub, message) => sent.push(message.tag)
  });
  const endpoint = 'https://fcm.googleapis.com/prueba-compartida';
  const sub = { endpoint, keys: { p256dh: 'prueba', auth: 'prueba' } };
  await admin('push/subscribe', sub);
  assert.equal((await user('push/status', { endpoint })).active, false);
  await user('push/subscribe', sub);
  assert.equal((await admin('push/status', { endpoint })).active, false);
  assert.equal((await admin('push/subscribe', { endpoint }, 'DELETE')).removed, false);
  assert.equal((await user('push/status', { endpoint })).active, true);
  assert.deepEqual(sent, ['gerente-' + day, 'hoy-' + day]);
  assert.equal((await tick(now)).sent, 0);
  const midnight = new Date('2026-12-16T05:00:00Z');
  assert.equal((await tick(midnight)).sent, 1);
  assert.equal((await tick(midnight)).sent, 0);
  assert.equal(sent.at(-1), 'futura-2026-12-16');
});

test('Al reactivar Windows desde otra sesión, solo se avisa al responsable activo', async t => {
  const sent = [];
  const { admin, user, tick } = await withPushApi(t, {
    enabled: true, windows: true, sendWindows: async message => sent.push(message.tag)
  });
  assert.equal((await user('push/key')).native, true);
  assert.equal((await admin('push/key')).nativeOther, true);
  await user('push/windows', { active: false });
  assert.equal((await user('push/key')).native, false);
  await admin('push/windows', { active: true });
  await user('push/windows', { active: false });
  assert.equal((await admin('push/key')).native, true);
  const midnight = new Date('2026-12-16T05:00:00Z');
  assert.equal((await tick(midnight)).sent, 0);
  assert.deepEqual(sent, ['gerente-' + day, 'hoy-' + day]);
  await user('push/windows', { active: true });
  assert.equal((await tick(midnight)).sent, 0);
  assert.equal(sent.at(-1), 'futura-2026-12-16');
});
