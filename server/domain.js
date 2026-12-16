import { randomUUID } from 'node:crypto';
import { sanitizeFilename, voucherType } from './storage.js';

export function dayInLima(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

export function validDate(v) {
  return (
    typeof v === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v
  );
}

export function validMonth(v) {
  return typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

export function monthsEnding(day) {
  const [y, m] = day.slice(0, 7).split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(y, m - 12 + i, 1)).toISOString().slice(0, 7)
  );
}

export function error(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

function cleanName(input) {
  const name = (typeof input === 'string' ? input : '').normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!name) throw error('Escribe un nombre.');
  return name;
}

// La misma clave para «BCP» y «bcp», sin consultar datos de identidad.
const supplierKey = name => 'final:' + name.toLocaleLowerCase('es-PE');

function insertCreditor(db, name) {
  return db.query(
    `INSERT INTO creditors(id,name,category,portfolio,created_at)
     VALUES($1,$2,'service','final',$3) ON CONFLICT(id) DO NOTHING`,
    [supplierKey(name), name, new Date().toISOString()]
  );
}

export async function addSupplier(db, body) {
  const name = cleanName(body.name);
  const saved = await insertCreditor(db, name);
  if (!saved.count) throw error('El acreedor ya está registrado.', 409);
  return { name };
}

export async function setSupplierStatus(db, { name, supplier }) {
  const creditor = cleanName(name);
  if (typeof supplier !== 'boolean') throw error('Indica si el acreedor es proveedor.');
  const category = supplier ? 'supplier' : 'service';
  const result = await db.query(
    `UPDATE creditors SET category=$1
     WHERE id=$2 AND portfolio='final'
       AND NOT EXISTS (SELECT 1 FROM debts WHERE creditor_id=$2 AND status='processing')`,
    [category, supplierKey(creditor)]
  );
  if (!result.count) throw error('Revisa el acreedor y si tiene pagos en proceso.', 409);
  return { name: creditor, category };
}

export function cardDisplay(body) {
  return {
    holder: String(body.holder ?? '').trim(),
    bank: String(body.bank ?? '').trim(),
    brand: body.brand === 'Visa' || body.brand === 'Mastercard' ? body.brand : null,
    last4: String(body.last4 ?? '').replace(/\D/g, '').slice(-4),
    expiry: String(body.expiry ?? '').trim()
  };
}

export async function setDestination(db, body, destination) {
  const name = cleanName(body.name);
  const card = cardDisplay(body);
  const saved = await db.query(
    `UPDATE creditors SET category='supplier',stripe_destination=$2,card_details=$3
     WHERE id=$1 AND portfolio='final' AND stripe_destination=''`,
    [supplierKey(name), destination, JSON.stringify(card)]
  );
  if (!saved.count) throw error('Selecciona un acreedor registrado con una tarjeta editable.', 409);
  return { name };
}

const visibleFields = 'id, creditor_name, description, amount_cents, due_date, status, category, assigned_role, invoice_name';

export async function createDebt(db, { creditor_name, description = '', category, amount, due_date, assigned_role = 'user' }, file, files) {
  const name = cleanName(creditor_name);
  if (typeof description !== 'string' || description.length > 120) throw error('El concepto admite hasta 120 caracteres.');
  if (!['user','admin'].includes(assigned_role)) throw error('Elige quién paga.');
  const value = String(amount ?? '').trim().replace(',', '.');
  const cents = Math.round(Number(value) * 100);
  if (!/^\d+(\.\d{1,2})?$/.test(value) || cents < 1 || cents > 2147483647) {
    throw error('Ingresa un monto positivo en soles con hasta dos decimales.');
  }
  if (!validDate(due_date)) throw error('Elige una fecha de vencimiento.');
  let path = null;
  let filename = null;
  if (file) {
    if (!file.buffer?.length) throw error('El documento está vacío. Elige otro archivo o retíralo.');
    path = randomUUID() + '.bin';
    filename = Buffer.from(file.originalname, 'latin1').toString('utf8').replace(/[\\/\x00-\x1f]/g, '_');
    await files.put(path, file.buffer, 'application/octet-stream');
  }
  try {
    await insertCreditor(db, name);
    const creditor = (await db.query(
      "SELECT id, name, category FROM creditors WHERE portfolio='final' AND id=$1", [supplierKey(name)]
    )).rows[0];
    if (!creditor) throw error('No se pudo identificar al acreedor.', 409);
    const { rows } = await db.query(
      `INSERT INTO debts(id,portfolio,creditor_id,creditor_name,category,description,
        amount_cents,due_date,created_at,assigned_role,invoice_path,invoice_name)
       VALUES($1,'final',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING ${visibleFields}`,
      [randomUUID(), creditor.id, creditor.name, category === 'rent' ? 'rent' : creditor.category,
       description.trim(), cents, due_date, new Date().toISOString(), assigned_role, path, filename]
    );
    return rows[0];
  } catch (e) {
    if (path) await files.remove(path);
    throw e;
  }
}

export async function pending(db, today, role, date) {
  if (date !== undefined && !validDate(date)) throw error('Elige una fecha válida.');
  const admin = role === 'admin';
  const month = today.slice(0, 7);
  if (admin && date && date.slice(0, 7) > month) return [];
  const filter = date ? 'due_date=$1' : 'substr(due_date,1,7) <= $1';
  return (await db.query(
    `SELECT id, creditor_name, description, amount_cents, due_date, status, assigned_role, invoice_name,
      category AS debt_category,
      COALESCE((SELECT c.category FROM creditors c WHERE c.id=debts.creditor_id AND c.portfolio=debts.portfolio), category) AS category
     FROM debts WHERE portfolio='final' AND status<>'paid' AND ${filter}
     ${admin ? "AND assigned_role='admin'" : ''}
     ORDER BY CASE WHEN due_date > $2 THEN 1 ELSE 0 END,
       CASE WHEN due_date > $2 THEN due_date END, due_date DESC, created_at, id`, [date ?? month, today]
  )).rows;
}

export async function calendar(db, month) {
  if (!validMonth(month)) throw error('Elige un mes válido.');
  const { rows } = await db.query(
    `SELECT due_date, COUNT(*) AS n FROM debts WHERE portfolio='final' AND status<>'paid'
     AND substr(due_date,1,7)=$1 GROUP BY due_date`, [month]
  );
  return Object.fromEntries(rows.map(row => [row.due_date, Number(row.n)]));
}

export async function chartDetail(db, month, date, status = 'pending', from = month) {
  const paid = status === 'paid';
  const { rows } = await db.query(
    `SELECT due_date, id, creditor_name, assigned_role, status, amount_cents
       ${paid ? ', effective_paid_date' : ''}
     FROM debts WHERE portfolio='final' AND ${paid ? "status='paid'" : "status<>'paid'"}
       AND due_date BETWEEN $1 AND $2
     ORDER BY due_date, creditor_name, id`, [date || from + '-01', date || month + '-31']
  );
  const days = [];
  for (const { due_date, ...debt } of rows) {
    if (days.at(-1)?.due_date !== due_date) {
      days.push({ due_date, count: 0, amount_cents: 0, debts: [] });
    }
    const day = days.at(-1);
    day.debts.push(debt);
    day.count++;
    day.amount_cents += debt.amount_cents;
  }
  return days;
}

export async function recordVoucher(db, files, id, file, today) {
  if (!file?.buffer?.length) throw error('Adjunta el voucher de pago.');
  const [ext, mime] = voucherType(file.buffer);
  const path = randomUUID() + '.' + ext;
  const name = sanitizeFilename(file.originalname, ext);
  await files.put(path, file.buffer, mime);
  try {
    const result = await db.query(
      `UPDATE debts SET status='paid', payment_method='voucher', paid_at=$1,
        effective_paid_date=$2, voucher_path=$3, voucher_name=$4
       WHERE id=$5 AND portfolio='final' AND status='pending'`,
      [new Date().toISOString(), today, path, name, id]
    );
    if (!result.count) throw error('La deuda ya no está pendiente.', 409);
  } catch (e) {
    await files.remove(path);
    throw e;
  }
  return { status: 'paid', payment_method: 'voucher' };
}

export async function chart(db, today, date) {
  const months = date ? [date.slice(0, 7)] : monthsEnding(today);
  const { rows } = await db.query(
    `SELECT substr(due_date,1,7) AS month, SUM(amount_cents) AS total,
       SUM(CASE WHEN status='paid' THEN amount_cents ELSE 0 END) AS paid,
       COUNT(*) AS count
     FROM debts WHERE portfolio='final' AND due_date BETWEEN $1 AND $2
     GROUP BY substr(due_date,1,7)`, [date || months[0] + '-01', date || months.at(-1) + '-31']
  );
  return months.map(month => {
    const row = rows.find(r => r.month === month);
    return { month, total_cents: Number(row?.total || 0), paid_cents: Number(row?.paid || 0),
      count: Number(row?.count || 0) };
  });
}

export async function managerEmail(db, env) {
  const { rows } = await db.query("SELECT value FROM settings WHERE key='final_manager_email'");
  return rows[0]?.value || env.MANAGER_EMAIL || '';
}

export async function saveEmail(db, email) {
  const value = String(email ?? '').trim();
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value)) throw error('Escribe un correo válido.');
  await db.query(
    `INSERT INTO settings(key, value, updated_at) VALUES('final_manager_email',$1,$2)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
    [value, new Date().toISOString()]
  );
  return { managerEmail: value };
}
