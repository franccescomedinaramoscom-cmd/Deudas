import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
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
  assert.equal(a.checked, 1);
  assert.deepEqual(calls.map(([sub]) => sub.owner).sort(), ['final:admin', 'final:user']);
  for (const [, payload, options] of calls) {
    assert.equal(payload.body, 'Vladimir · S/ 10.00 · 15/12/2026');
    assert.equal(payload.dueDate, day);
    assert.equal(payload.tag, 'hoy-' + day);
    assert.equal(options.TTL, 30);
  }
});

test('Un fallo temporal permite reintentar y una suscripción caducada queda fuera del envío', async t => {
  const db = await setup(t);
  const fail = { send: async sub => { throw { statusCode: sub.owner === 'final:admin' ? 410 : 503 }; } };
  assert.equal((await notifyDue(db, fail, day)).failed, 2);
  const ok = { send: async () => {} };
  assert.deepEqual(await notifyDue(db, ok, day), { sent: 1, checked: 1, failed: 0, skipped: 0, subscriptions: 1 });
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
