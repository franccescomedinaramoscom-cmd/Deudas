import { randomUUID } from 'node:crypto';
import { cardDisplay, dayInLima } from './domain.js';

function fail(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode });
}

export function resolvePaymentMode(env = process.env) {
  const mode = env.PAYMENT_MODE || 'simulated';
  if (!['simulated', 'sandbox'].includes(mode)) fail(503, 'Revisa la configuración de pagos.');
  return mode;
}

async function stripe(env, path, params, key) {
  if (!env.STRIPE_SECRET_KEY?.startsWith('sk_test_')) fail(503, 'Falta una clave de Stripe.');
  const headers = { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY };
  if (key) headers['Idempotency-Key'] = key;
  let response, data;
  try {
    response = await fetch('https://api.stripe.com/v1/' + path, {
      method: params ? 'POST' : 'GET', headers,
      body: params ? new URLSearchParams(params) : undefined,
      signal: AbortSignal.timeout(15000)
    });
    data = await response.json();
  } catch {
    fail(503, 'Stripe no respondió. Vuelve a intentar la misma operación.');
  }
  if (response.ok) return data;
  if (response.status === 402 && data?.error?.payment_intent) return data.error.payment_intent;
  fail(502, 'Stripe no pudo completar la operación. Revisa la configuración.');
}

async function readCard(db) {
  const result = await db.query("SELECT value FROM settings WHERE key='final_card'");
  return result.count ? JSON.parse(result.rows[0].value) : null;
}

export async function getCard(db) {
  const card = await readCard(db);
  if (!card) return null;
  const { brand, last4, gateway_mode } = card;
  return { brand, last4, gateway_mode, ...(card.holder !== undefined && { holder: card.holder, bank: card.bank, expiry: card.expiry }) };
}

export async function saveCard(db, env = process.env, body = {}) {
  const existing = 'Gerencia ya configuró la tarjeta.';
  const previous = await readCard(db);
  const mode = resolvePaymentMode(env);
  if (previous && (mode !== 'simulated' || previous.gateway_mode !== mode)) {
    fail(409, existing);
  }
  let card;
  if (mode === 'simulated') {
    card = { gateway_mode: mode, ...cardDisplay(body) };
    if (previous) {
      const updated = await db.query(
        "UPDATE settings SET value=$1, updated_at=$2 WHERE key='final_card' AND value=$3",
        [JSON.stringify(card), new Date().toISOString(), JSON.stringify(previous)]
      );
      if (!updated.count) fail(409, existing);
      return getCard(db);
    }
  }
  if (mode === 'sandbox') {
    const { STRIPE_CUSTOMER_ID: customer, STRIPE_PAYMENT_METHOD_ID: method } = env;
    if (!customer?.startsWith('cus_') || !method?.startsWith('pm_')) {
      fail(503, 'Configura el cliente y la tarjeta en el servidor.');
    }
    const pm = await stripe(env, 'customers/' + encodeURIComponent(customer) + '/payment_methods/' + encodeURIComponent(method));
    if (pm?.livemode !== false || pm.id !== method || pm.customer !== customer || !pm.card?.last4) {
      fail(409, 'Stripe no pudo identificar la tarjeta del cliente.');
    }
    card = { brand: pm.card.brand, last4: pm.card.last4, gateway_mode: mode, customer, method };
  }
  const saved = await db.query(
    "INSERT INTO settings(key, value, updated_at) VALUES('final_card',$1,$2) ON CONFLICT(key) DO NOTHING",
    [JSON.stringify(card), new Date().toISOString()]
  );
  if (!saved.count) fail(409, existing);
  return getCard(db);
}

const changed = 'Esta deuda ya se pagó o está en proceso.';
const uncertain = 'Stripe aún no confirma este pago. Verifica la operación en unos instantes.';

async function charge(db, env, debt, card) {
  const destination = debt.stripe_destination || env.STRIPE_DESTINATION;
  if (!destination?.startsWith('acct_')) fail(409, 'Falta la cuenta del proveedor en Stripe.');
  const { id, amount_cents: amount, attempt_id: previous } = debt;
  function matchesDebt(p) {
    return p?.livemode === false && p.metadata?.debt_id === id && p.amount === amount &&
      p.currency === 'pen' && p.customer === card.customer && p.transfer_data?.destination === destination &&
      p.transfer_data.amount === amount;
  }
  let intent;
  if (debt.status === 'pending') {
    // Primero se conserva la orden sin cobrar. Solo quien la reserve podrá confirmarla.
    intent = await stripe(env, 'payment_intents', {
      amount, currency: 'pen', customer: card.customer, payment_method: card.method,
      'payment_method_types[]': 'card', 'metadata[debt_id]': id,
      'transfer_data[destination]': destination, 'transfer_data[amount]': amount
    }, 'deudas-create-' + id + '-' + (previous || 'first'));
    if (typeof intent?.id !== 'string' || !intent.id.startsWith('pi_') || intent.status !== 'requires_confirmation') {
      fail(502, 'Stripe no creó la orden.');
    }
    if (!matchesDebt(intent) || intent.payment_method !== card.method) {
      fail(502, 'La orden no coincide con la deuda o la tarjeta. No se inició el cobro.');
    }
    const claim = await db.query(
      `UPDATE debts SET status='processing', attempt_id=$1
       WHERE id=$2 AND portfolio='final' AND status='pending' AND COALESCE(attempt_id,'')=$3`,
      [intent.id, id, previous || '']
    );
    if (!claim.count) fail(409, changed);
  } else {
    // Ante un corte, recuperar la misma orden incluso si la respuesta original se perdió.
    intent = await stripe(env, 'payment_intents/' + encodeURIComponent(previous) + '?expand[]=latest_charge');
    if (intent?.id !== previous || !matchesDebt(intent)) fail(503, uncertain);
  }
  const order = intent.id;
  if (intent.status === 'requires_confirmation' && intent.payment_method === card.method) {
    intent = await stripe(env, 'payment_intents/' + order + '/confirm',
      { off_session: 'true', 'expand[]': 'latest_charge' }, 'deudas-confirm-' + order);
    if (intent?.id !== order || !matchesDebt(intent)) fail(503, uncertain);
  }
  if (['requires_payment_method', 'canceled'].includes(intent.status)) {
    await db.query("UPDATE debts SET status='pending' WHERE id=$1 AND status='processing' AND attempt_id=$2", [id, order]);
    fail(402, 'Stripe rechazó el pago. La deuda sigue pendiente.');
  }
  if (intent.status !== 'succeeded' || intent.amount_received !== amount || intent.payment_method !== card.method) {
    fail(503, uncertain);
  }
  return intent;
}

export async function paySupplierDebt(db, env = process.env, id, { today = dayInLima() } = {}) {
  const debt = (await db.query(
    `SELECT d.id,d.status,d.amount_cents,d.attempt_id,c.stripe_destination
     FROM debts d JOIN creditors c ON c.id=d.creditor_id AND c.portfolio=d.portfolio
     WHERE d.id=$1 AND d.portfolio='final' AND c.category='supplier'`, [id]
  )).rows[0];
  if (!debt) fail(404, 'No se encontró la deuda del proveedor.');
  const mode = resolvePaymentMode(env);
  if (debt.status !== 'pending' && !(mode === 'sandbox' && debt.status === 'processing')) fail(409, changed);
  const card = await readCard(db);
  if (!card) fail(409, 'Primero el gerente debe configurar la tarjeta.');
  if (card.gateway_mode !== mode) fail(409, 'La tarjeta pertenece a otro modo.');

  const intent = mode === 'sandbox' ? await charge(db, env, debt, card) : null;
  const payment_ref = intent ? 'stripe:' + intent.id : 'sim:' + randomUUID();
  const created = intent?.latest_charge?.created;
  const paidAt = created ? new Date(created * 1000) : new Date();
  const receipt = { mode, payment_ref, amount_cents: debt.amount_cents, paid_at: paidAt.toISOString() };
  const result = await db.query(
    `UPDATE debts SET status='paid', payment_method='card', payment_ref=$1, payment_receipt=$2,
       paid_at=$3, effective_paid_date=$4
     WHERE id=$5 AND portfolio='final' AND status=$6 AND COALESCE(attempt_id,'')=$7
       AND EXISTS (SELECT 1 FROM creditors WHERE id=debts.creditor_id AND category='supplier')`,
    [payment_ref, JSON.stringify(receipt), receipt.paid_at, created ? dayInLima(paidAt) : today,
      id, intent ? 'processing' : 'pending', intent?.id || '']
  );
  if (!result.count) fail(409, changed);
  return { status: 'paid', mode, payment_ref, receipt };
}
