import express from 'express';
import multer from 'multer';
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { dayInLima, validDate, validMonth, monthsEnding, error, pending, createDebt, recordVoucher,
  chart, chartDetail, calendar, addSupplier, setSupplierStatus, setDestination, managerEmail, saveEmail } from './domain.js';
import { getCard, saveCard, resolvePaymentMode, paySupplierDebt } from './payment.js';
import { exportPaidReport, mailConfigured } from './report.js';
import { notifyDue, pushService, windowsRole } from './push.js';
import { storage } from './storage.js';

function equals(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && timingSafeEqual(x, y);
}

function validPush(s) {
  try {
    const u = new URL(s.endpoint);
    const host = u.hostname;
    const baseOk = u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443');
    if (!baseOk) return false;
    return (
      [
        'fcm.googleapis.com',
        'updates.push.services.mozilla.com',
        'web.push.apple.com',
        'push.services.mozilla.com'
      ].includes(host) ||
      host.endsWith('.notify.windows.com') ||
      host.endsWith('.push.apple.com')
    );
  } catch {
    return false;
  }
}

export function createApp(
  db,
  { env = process.env, files = storage(env), push = pushService(env), clock = () => dayInLima() } = {}
) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  const portfolio = 'final';
  const production = env.NODE_ENV === 'production';
  const secret = env.SESSION_SECRET || randomBytes(32);
  const adminPassword = env.ADMIN_PASSWORD || 'admin-demo-2026';
  const assistantPassword = env.ASSISTANT_PASSWORD || env.USER_PASSWORD || 'usuario-demo-2026';

  const adminEmail = String(env.ADMIN_EMAIL || env.MANAGER_EMAIL || '').trim().toLowerCase();
  const assistantEmail = String(env.ASSISTANT_EMAIL || '').trim().toLowerCase();
  if (adminEmail && adminEmail === assistantEmail) {
    throw new Error('El gerente y el asistente deben usar correos distintos.');
  }

  if (
    production &&
    (!env.SESSION_SECRET ||
      env.SESSION_SECRET.length < 32 ||
      !env.ADMIN_PASSWORD ||
      !(env.ASSISTANT_PASSWORD || env.USER_PASSWORD) ||
      adminPassword.length < 8 ||
      assistantPassword.length < 8 ||
      !env.CRON_SECRET ||
      env.CRON_SECRET.length < 32)
  ) {
    throw new Error('Faltan credenciales seguras de producción');
  }

  const sign = s => createHmac('sha256', secret).update(s).digest('base64url');
  function token(role, actor) {
    const actorId = String(actor || (role === 'admin' ? 'admin' : 'asistente'));
    const body = Buffer.from(
      JSON.stringify({ role, actor: actorId, exp: Date.now() + 8 * 3600000 })
    ).toString('base64url');
    return body + '.' + sign(body);
  }

  function auth(req, res, next) {
    const [body, sig] = String(req.headers.authorization || '')
      .replace(/^Bearer /, '')
      .split('.');
    try {
      if (!body || !equals(sig, sign(body))) throw new Error();
      const data = JSON.parse(Buffer.from(body, 'base64url'));
      if (data.exp < Date.now() || !['admin', 'user'].includes(data.role)) throw new Error();
      req.role = data.role;
      req.actor = data.actor || (data.role === 'admin' ? 'admin' : 'asistente');
      next();
    } catch {
      res.status(401).json({ error: 'Inicia sesión' });
    }
  }

  function adminOnly(req, res, next) {
    if (req.role !== 'admin') return res.status(403).json({ error: 'Solo administrador (Gerente)' });
    next();
  }

  const failures = new Map();

  app.get('/api/health', (_, res) =>
    res.json({
      ok: true,
      storage: env.DATABASE_URL ? 'supabase' : 'local',
      payments: resolvePaymentMode(env),
      portfolio,
      push: push.enabled, email: mailConfigured(env)
    })
  );

  app.post('/api/login', async (req, res) => {
    const ip = req.ip;
    const now = Date.now();
    if (failures.size > 10000) {
      for (const [k, v] of failures) if (now - v.at > 60000) failures.delete(k);
    }
    let f = failures.get(ip) || { at: now, n: 0 };
    if (now - f.at > 60000) f = { at: now, n: 0 };
    if (f.n >= 10) return res.status(429).json({ error: 'Espera un minuto' });

    const { username, password } = req.body || {};
    const uname = String(username || '').trim().toLowerCase();
    const role =
      uname === (adminEmail || 'admin') && equals(password, adminPassword)
        ? 'admin'
        : (assistantEmail ? uname === assistantEmail : ['asistente', 'usuario'].includes(uname)) &&
            equals(password, assistantPassword)
          ? 'user'
          : null;

    if (!role) {
      failures.set(ip, { at: f.at, n: f.n + 1 });
      return res.status(401).json({ error: 'Credenciales incorrectas' });
    }
    failures.delete(ip);
    if (push.windows) {
      await setWindowsRole(role);
      checkDue();
    }
    res.json({
      token: token(role, uname),
      role,
      roleLabel: role === 'admin' ? 'Administrador (Gerente)' : 'Asistente',
      actor: uname
    });
  });

  app.post('/api/jobs/due', async (req, res) => {
    if (!env.CRON_SECRET || !equals(req.headers['x-cron-secret'], env.CRON_SECRET)) {
      return res.status(403).json({ error: 'No autorizado' });
    }
    if (!push.enabled) return res.status(503).json({ error: 'Web Push no configurado' });
    res.json(await notifyDue(db, push, clock(), { portfolio }));
  });

  app.use('/api', auth);
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  function checkDue() {
    if (push.enabled || push.windows) notifyDue(db, push, clock(), { portfolio }).catch(e => console.error(e.message));
  }

  app.get('/api/session', async (req, res) => {
    const [card, email, suppliers] = await Promise.all([
      getCard(db), managerEmail(db, env),
      db.query("SELECT name,category,card_details FROM creditors WHERE portfolio='final' ORDER BY name")
    ]);
    res.json({
      email: req.role === 'admin' ? adminEmail || email : assistantEmail,
      role: req.role, today: clock(), paymentMode: resolvePaymentMode(env),
      hasCard: card?.gateway_mode === resolvePaymentMode(env), hasEmail: !!email, mailReady: mailConfigured(env),
      creditors: suppliers.rows.map(row => ({
        name: row.name, category: row.category,
        ...(req.role === 'admin' && row.card_details && { card: JSON.parse(row.card_details) })
      })),
      ...(req.role === 'admin' && { card, managerEmail: email, hasDestination: !!env.STRIPE_DESTINATION })
    });
  });

  app.put('/api/settings/manager-email', adminOnly, async (req, res) => {
    res.json(await saveEmail(db, req.body?.email));
  });
  app.post('/api/card', adminOnly, async (req, res) => {
    res.status(201).json(await saveCard(db, env, req.body || {}));
  });
  app.post('/api/creditors', assistantOnly, async (req, res) => {
    res.status(201).json(await addSupplier(db, req.body || {}));
  });
  app.put('/api/creditors/supplier', adminOnly, async (req, res) => {
    if (resolvePaymentMode(env) !== 'simulated') throw error('Configura el destino del proveedor en Stripe.', 409);
    res.json(await setSupplierStatus(db, req.body || {}));
  });
  app.post('/api/creditors/destination', adminOnly, async (req, res) => {
    const sandbox = resolvePaymentMode(env) === 'sandbox';
    const dest = sandbox ? String(req.body?.stripe_destination || env.STRIPE_DESTINATION || '').trim() : '';
    if (sandbox && !/^acct_[a-zA-Z0-9]+$/.test(dest)) throw error('Indica la cuenta del proveedor.');
    res.status(201).json(await setDestination(db, req.body || {}, dest));
  });

  function assistantOnly(req, res, next) {
    if (req.role !== 'user') throw error('Acceso exclusivo del asistente.', 403);
    next();
  }

  app.get('/api/debts', async (req, res) => {
    res.json(await pending(db, clock(), req.role, req.query.date));
  });
  app.get('/api/debts/calendar', assistantOnly, async (req, res) => {
    res.json(await calendar(db, req.query.month));
  });

  const upload = multer({ limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
  app.post('/api/debts', assistantOnly, upload.single('support'), async (req, res) => {
    const debt = await createDebt(db, req.body || {}, req.file, files);
    if (debt.due_date === clock()) checkDue();
    res.status(201).json(debt);
  });

  async function checkAccess(req, res, next) {
    const { rows } = await db.query(
      "SELECT assigned_role,due_date,invoice_name,invoice_path FROM debts WHERE portfolio='final' AND status<>'paid' AND id=$1",
      [req.params.id]
    );
    const debt = rows[0];
    if (!debt) throw error('La deuda ya no está pendiente.', 409);
    const today = clock();
    const payer = debt.assigned_role;
    const allowed = req.role === 'admin'
      ? payer === 'admin' && debt.due_date.slice(0, 7) <= today.slice(0, 7)
      : payer === 'user' || req.method === 'GET';
    if (!allowed) throw error('Esta deuda corresponde a otro responsable.', 403);
    req.debt = debt;
    next();
  }

  app.get('/api/debts/:id/support', checkAccess, async (req, res) => {
    if (!req.debt.invoice_path) throw error('Sin sustento adjunto.', 404);
    const data = await files.get(req.debt.invoice_path);
    res.attachment(req.debt.invoice_name).type('application/octet-stream').set('X-Content-Type-Options','nosniff').send(data);
  });
  app.post('/api/debts/:id/manual', checkAccess, upload.single('voucher'), async (req, res) => {
    res.json(await recordVoucher(db, files, req.params.id, req.file, clock()));
  });
  app.post('/api/debts/:id/pay-supplier', checkAccess, async (req, res) => {
    res.json(await paySupplierDebt(db, env, req.params.id, { today: clock() }));
  });

  app.post('/api/report/:month/email', async (req, res) => {
    const email = await managerEmail(db, env);
    res.json(await exportPaidReport(db, env, req.params.month, email));
  });
  app.get('/api/chart', adminOnly, async (req, res) => {
    const { year, date } = req.query;
    if (year !== undefined && (typeof year !== 'string' || !/^[1-9]\d{3}$/.test(year))) throw error('Año inválido.');
    if (date !== undefined && (!validDate(date) || year !== undefined)) throw error('Fecha inválida.');
    res.json(await chart(db, year ? year + '-12-31' : clock(), date));
  });
  app.get('/api/chart/:month', adminOnly, async (req, res) => {
    const { month } = req.params;
    const { date, from, status = 'pending' } = req.query;
    if (!validMonth(month) || (date !== undefined && (!validDate(date) || !date.startsWith(month)))) throw error('Periodo inválido.');
    if (from !== undefined && (date || !monthsEnding(month).includes(from))) throw error('Rango inválido.');
    if (!['paid', 'pending'].includes(status)) throw error('Estado inválido.');
    res.json(await chartDetail(db, month, date, status, from));
  });

  function setWindowsRole(role) {
    return db.query(
      "INSERT INTO settings(key,value,updated_at) VALUES('windows_role',$1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",
      [role, new Date().toISOString()]
    );
  }

  app.get('/api/push/key', async (req, res) => {
    const role = push.windows && await windowsRole(db);
    res.json({
      enabled: push.enabled, key: push.publicKey, windows: !!push.windows,
      native: role === req.role, nativeOther: !!role && role !== req.role
    });
  });

  app.post('/api/push/windows', async (req, res) => {
    if (!push.windows) throw error('Solo disponible en Windows local.', 404);
    if (req.body?.active) {
      await setWindowsRole(req.role);
      await db.query("DELETE FROM settings WHERE key='windows_disabled'");
      checkDue();
    } else {
      await db.query(
        `INSERT INTO settings(key,value,updated_at)
         SELECT 'windows_disabled','1',$1 FROM settings WHERE key='windows_role' AND value=$2
         ON CONFLICT DO NOTHING`,
        [new Date().toISOString(), req.role]
      );
    }
    res.json({ok:true});
  });

  app.post('/api/push/status', async (req, res) => {
    const { count } = await db.query(
      'SELECT 1 FROM subscriptions WHERE endpoint=$1 AND owner=$2',
      [String(req.body?.endpoint || ''), portfolio + ':' + req.role]
    );
    res.json({ active: count > 0 });
  });

  app.post('/api/push/subscribe', async (req, res) => {
    const s = req.body;
    if (!push.enabled) throw error('Web Push no configurado', 503);
    if (
      !validPush(s) ||
      typeof s.keys?.p256dh !== 'string' ||
      typeof s.keys?.auth !== 'string' ||
      s.endpoint.length > 2000 ||
      s.keys.p256dh.length > 200 ||
      s.keys.auth.length > 100
    ) {
      throw error('Suscripción inválida');
    }
    await db.query(
      'INSERT INTO subscriptions(endpoint, payload, owner) VALUES($1,$2,$3) ON CONFLICT(endpoint) DO UPDATE SET payload=excluded.payload, owner=excluded.owner',
      [s.endpoint, JSON.stringify(s), portfolio + ':' + req.role]
    );
    checkDue();
    res.json({ ok: true });
  });

  app.delete('/api/push/subscribe', async (req, res) => {
    const { count } = await db.query('DELETE FROM subscriptions WHERE endpoint=$1 AND owner=$2', [
      String(req.body?.endpoint || ''),
      portfolio + ':' + req.role
    ]);
    res.json({ ok: true, removed: count > 0 });
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));
  app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: 'Adjunta un archivo de hasta 5 MB.' });
    }
    if (err.statusCode && !err.type) return res.status(err.statusCode).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Solicitud inválida.' });
    console.error(err.message);
    res.status(500).json({ error: 'No se pudo completar la operación.' });
  });
  return app;
}
