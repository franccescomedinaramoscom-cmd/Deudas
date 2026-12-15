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

export async function addSupplier(db, name, destination = '') {
  name = cleanName(name);
  const id = supplierKey(name);
  const saved = await db.query(
    `INSERT INTO creditors(id, name, category, stripe_destination, portfolio, created_at)
     VALUES($1,$2,'supplier',$3,'final',$4) ON CONFLICT(id) DO NOTHING`,
    [id, name, destination, new Date().toISOString()]
  );
  if (!saved.count) throw error('El proveedor ya está registrado.', 409);
  // Permite que Gerencia habilite el pago después del alta, sin tocar pagos anteriores.
  const { rows } = await db.query(
    "SELECT DISTINCT creditor_name FROM debts WHERE portfolio='final' AND status='pending' AND creditor_id IS NULL"
  );
  for (const row of rows) {
    if (supplierKey(row.creditor_name) === id) {
      await db.query(
        `UPDATE debts SET creditor_id=$1, category='supplier'
         WHERE portfolio='final' AND status='pending' AND creditor_id IS NULL AND creditor_name=$2`,
        [id, row.creditor_name]
      );
    }
  }
  return { name };
}

const visibleFields = 'id, creditor_name, amount_cents, due_date, status, category';

export async function createDebt(db, { creditor_name, amount, due_date }) {
  const name = cleanName(creditor_name);
  const value = String(amount ?? '').trim().replace(',', '.');
  const cents = Math.round(Number(value) * 100);
  if (!/^\d+(\.\d{1,2})?$/.test(value) || cents < 1 || cents > 2147483647) {
    throw error('Ingresa un monto positivo en soles con hasta dos decimales.');
  }
  if (!validDate(due_date)) throw error('Elige una fecha de vencimiento.');
  const id = randomUUID();
  const result = await db.query(
    `INSERT INTO debts(id, portfolio, creditor_id, creditor_name, category, description,
                       amount_cents, due_date, created_at)
     SELECT $1, 'final', c.id, $2, CASE WHEN c.id IS NULL THEN 'service' ELSE 'supplier' END,
            '', $3, $4, $5
     FROM (SELECT 1 AS seed) AS seed LEFT JOIN creditors c ON c.id=$6 AND c.portfolio='final'
     RETURNING ${visibleFields}`,
    [id, name, cents, due_date, new Date().toISOString(), supplierKey(name)]
  );
  return result.rows[0];
}

export async function pending(db, today, month) {
  if (month !== undefined && !validMonth(month)) throw error('Elige un mes válido.');
  const { rows } = await db.query(
    `SELECT ${visibleFields} FROM debts
     WHERE portfolio='final' AND status<>'paid' AND substr(due_date,1,7) ${month ? '=' : '<='} $1
     ORDER BY due_date, created_at, id`, [month || today.slice(0, 7)]
  );
  return rows;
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
       WHERE id=$5 AND portfolio='final' AND status='pending' AND category<>'supplier'`,
      [new Date().toISOString(), today, path, name, id]
    );
    if (!result.count) throw error('La deuda ya no está pendiente o requiere el pago a proveedor.', 409);
  } catch (e) {
    await files.remove(path);
    throw e;
  }
  return { status: 'paid', payment_method: 'voucher' };
}

export async function chart(db, today) {
  const months = monthsEnding(today);
  const { rows } = await db.query(
    `SELECT substr(due_date,1,7) AS month, SUM(amount_cents) AS total,
       SUM(CASE WHEN status='paid' THEN amount_cents ELSE 0 END) AS paid,
       COUNT(*) AS count
     FROM debts WHERE portfolio='final' AND substr(due_date,1,7) BETWEEN $1 AND $2
     GROUP BY substr(due_date,1,7)`, [months[0], months.at(-1)]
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
