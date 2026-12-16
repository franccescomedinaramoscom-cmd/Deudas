import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { recordVoucher } from '../server/domain.js';
import { getCard, saveCard, paySupplierDebt } from '../server/payment.js';

const today = '2026-12-15';
const sandbox = {
  PAYMENT_MODE: 'sandbox', STRIPE_SECRET_KEY: 'sk_test_mock',
  STRIPE_CUSTOMER_ID: 'cus_demo', STRIPE_PAYMENT_METHOD_ID: 'pm_demo',
  STRIPE_DESTINATION: 'acct_default'
};

async function setup(t, destination = 'acct_supplier') {
  const db = await openDb({ url: '', file: ':memory:' });
  t.after(() => db.close());
  await db.query("INSERT INTO creditors(id,name,stripe_destination,created_at) VALUES('s','BCP',$1,$2)", [destination, today]);
  await db.query(
    `INSERT INTO debts(id,creditor_id,creditor_name,category,amount_cents,due_date,created_at) VALUES
     ('a','s','BCP','supplier',1000,$1,$1), ('b','s','BCP','supplier',5000,$1,$1)`, [today]
  );
  return db;
}

const row = async db => (await db.query("SELECT * FROM debts WHERE id='a'")).rows[0];
const pay = (db, env = {}, id = 'a') => paySupplierDebt(db, env, id, { today });

test('Una tarjeta simulada cubre dos deudas sin reemplazo ni pago duplicado', async t => {
  const db = await setup(t);
  assert.equal(await getCard(db), null);
  await assert.rejects(pay(db), { statusCode: 409 });
  const details = { holder:'Ana Vega', bank:'BCP', expiry:'12/33' };
  const card = await saveCard(db, {}, {...details,brand:'Visa',last4:'4242'},today);
  assert.deepEqual(card, { ...details, brand: 'Visa', last4: '4242', gateway_mode: 'simulated' });
  await assert.rejects(saveCard(db, sandbox), { statusCode: 409 });
  await assert.rejects(pay(db, sandbox), { statusCode: 409 });
  const payments = await Promise.allSettled([pay(db), pay(db)]);
  assert.equal(payments.filter(p => p.status === 'fulfilled').length, 1);
  assert.equal(payments.find(p => p.status === 'rejected').reason.statusCode, 409);
  const first = await row(db);
  assert.equal(first.status, 'paid');
  assert.equal(first.payment_method, 'card');
  assert.equal(first.effective_paid_date, today);
  assert.equal(JSON.parse(first.payment_receipt).mode, 'simulated');
  const second = await pay(db, {}, 'b');
  assert.equal(second.receipt.amount_cents, 5000);
  assert.notEqual(second.payment_ref, first.payment_ref);
});

function mockStripe(t, respond) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer sk_test_mock');
    const path = new URL(url).pathname.slice(4);
    if (path === 'customers/cus_demo/payment_methods/pm_demo') {
      return Response.json({
        id: 'pm_demo', customer: 'cus_demo', card: { brand: 'visa', last4: '1234' }, livemode: false
      });
    }
    calls.push({ path, ...init });
    return respond(path, init);
  });
  return calls;
}

const order = {
  id: 'pi_test', amount: 1000, currency: 'pen', livemode: false, status: 'requires_confirmation',
  payment_method: 'pm_demo', customer: 'cus_demo', metadata: { debt_id: 'a' },
  transfer_data: { destination: 'acct_supplier', amount: 1000 }
};

test('Una orden con tarjeta o destino distintos se descarta antes de reservar la deuda', async t => {
  const db = await setup(t);
  const invalid = [
    { ...order, payment_method: 'pm_otra' },
    { ...order, transfer_data: { destination: 'acct_otro', amount: 1000 } }
  ];
  const calls = mockStripe(t, () => Response.json(invalid.shift()));
  await saveCard(db, sandbox);
  for (let i = 0; i < 2; i++) {
    await assert.rejects(pay(db, sandbox), { statusCode: 502 });
    const debt = await row(db);
    assert.equal(debt.status, 'pending');
    assert.equal(debt.attempt_id, null);
  }
  assert.deepEqual(calls.map(c => c.path), ['payment_intents', 'payment_intents']);
});

test('Stripe confirma una sola vez aunque se pulse dos veces', async t => {
  const db = await setup(t);
  const calls = mockStripe(t, path => path === 'payment_intents' ? Response.json(order) :
    Response.json({ ...order, status: 'succeeded', amount_received: 1000 }));
  await saveCard(db, sandbox);
  const results = await Promise.allSettled([pay(db, sandbox), pay(db, sandbox)]);
  assert.equal(results.filter(p => p.status === 'fulfilled').length, 1);
  const creations = calls.filter(c => c.path === 'payment_intents');
  assert.equal(new Set(creations.map(c => c.headers['Idempotency-Key'])).size, 1);
  assert.equal(calls.filter(c => c.path.endsWith('/confirm')).length, 1);
  const debt = await row(db);
  assert.equal(debt.payment_ref, 'stripe:pi_test');
  assert.equal(JSON.parse(debt.payment_receipt).mode, 'sandbox');
});

test('Una respuesta perdida se aclara con la orden original sin volver a cobrar', async t => {
  const db = await setup(t);
  const calls = mockStripe(t, path => {
    if (path === 'payment_intents') return Response.json(order);
    if (path === 'payment_intents/pi_test/confirm') throw new Error('Sin conexión');
    if (path === 'payment_intents/pi_test') {
      return Response.json({
        ...order, amount_received: 1000, status: 'succeeded',
        latest_charge: { created: Date.parse('2026-12-01T04:59:00Z') / 1000 }
      });
    }
  });
  const card = await saveCard(db, sandbox);
  assert.deepEqual(card, { brand: 'visa', last4: '1234', gateway_mode: 'sandbox' });
  await assert.rejects(pay(db, sandbox), { statusCode: 503 });
  assert.equal((await row(db)).status, 'processing');
  const result = await pay(db, sandbox);
  assert.equal(result.payment_ref, 'stripe:pi_test');
  assert.equal((await row(db)).effective_paid_date, '2026-11-30');
  assert.equal(calls[0].body.get('amount'), '1000');
  assert.equal(calls[0].body.get('transfer_data[destination]'), 'acct_supplier');
  assert.equal(calls[0].body.get('payment_method'), 'pm_demo');
  assert.equal(calls[1].body.get('off_session'), 'true');
  assert.ok(calls[1].headers['Idempotency-Key']);
  assert.equal(calls[2].method, 'GET');
  await assert.rejects(pay(db, sandbox), { statusCode: 409 });
  assert.equal(calls.length, 3);
});

test('El voucher exige un comprobante válido y no cierra un pago por tarjeta en proceso', async t => {
  const db = await setup(t);
  const saved = new Map();
  const files = { put: (key, bytes) => saved.set(key, bytes), remove: key => saved.delete(key) };
  const file = { originalname: 'pago.pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') };
  await assert.rejects(recordVoucher(db, files, 'a', { ...file, buffer: Buffer.from('texto') }, today),
    { statusCode: 400 });
  assert.equal((await row(db)).status, 'pending');
  assert.equal(saved.size, 0);

  mockStripe(t, path => {
    if (path === 'payment_intents') return Response.json(order);
    throw new Error('Sin conexión');
  });
  await saveCard(db, sandbox);
  await assert.rejects(pay(db, sandbox), { statusCode: 503 });
  await assert.rejects(recordVoucher(db, files, 'a', file, today), { statusCode: 409 });
  assert.equal(saved.size, 0);
  const debt = await row(db);
  assert.equal(debt.status, 'processing');
  assert.equal(debt.attempt_id, order.id);
  assert.equal(debt.voucher_path, null);
});

test('El rechazo definitivo deja la deuda pendiente y respeta el destino por defecto', async t => {
  const db = await setup(t, '');
  const pi = { ...order, transfer_data: { destination: 'acct_default', amount: 1000 } };
  const calls = mockStripe(t, path => path === 'payment_intents' ? Response.json(pi) :
    Response.json({ error: { payment_intent: { ...pi, status: 'requires_payment_method' } } }, { status: 402 }));
  await saveCard(db, sandbox);
  await assert.rejects(pay(db, { ...sandbox, STRIPE_DESTINATION: '' }), { statusCode: 409 });
  assert.equal(calls.length, 0);
  await assert.rejects(pay(db, sandbox), { statusCode: 402 });
  assert.equal(calls[0].body.get('transfer_data[destination]'), 'acct_default');
  const debt = await row(db);
  assert.equal(debt.status, 'pending');
  assert.equal(debt.payment_ref, null);
});

test('Sandbox exige clave de prueba y nunca liquida un importe distinto', async t => {
  const db = await setup(t);
  mockStripe(t, path => path === 'payment_intents' ? Response.json(order) :
    Response.json({ ...order, status: 'succeeded', amount_received: 900 }));
  await assert.rejects(saveCard(db, { ...sandbox, STRIPE_SECRET_KEY: 'sk_live_mock' }), { statusCode: 503 });
  assert.equal(await getCard(db), null);
  await saveCard(db, sandbox);
  await assert.rejects(pay(db, sandbox), { statusCode: 503 });
  const debt = await row(db);
  assert.equal(debt.status, 'processing');
  assert.equal(debt.payment_ref, null);
});
