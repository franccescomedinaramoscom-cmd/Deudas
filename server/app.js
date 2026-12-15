import express from 'express';
import multer from 'multer';
import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';
import { dayInLima, monthsEnding, error, pending, createDebt, recordVoucher,
  chart, addSupplier, managerEmail, saveEmail } from './domain.js';
import { getCard, saveCard, resolvePaymentMode, paySupplierDebt } from './payment.js';
import { exportPaidReport, mailConfigured } from './report.js';
import { notifyDue, pushService } from './push.js';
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

  if (
    production &&
    (!env.SESSION_SECRET ||
      env.SESSION_SECRET.length < 32 ||
      !env.ADMIN_PASSWORD ||
      !(env.ASSISTANT_PASSWORD || env.USER_PASSWORD) ||
      adminPassword.length < 10 ||
      assistantPassword.length < 10 ||
      adminPassword === assistantPassword ||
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

  app.post('/api/login', (req, res) => {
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
      uname === 'admin' && equals(password, adminPassword)
        ? 'admin'
        : ['asistente', 'usuario'].includes(uname) && equals(password, assistantPassword)
          ? 'user'
          : null;

    if (!role) {
      failures.set(ip, { at: f.at, n: f.n + 1 });
      return res.status(401).json({ error: 'Credenciales incorrectas' });
    }
    failures.delete(ip);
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
      db.query("SELECT name FROM creditors WHERE portfolio='final' AND category='supplier' ORDER BY name")
    ]);
    res.json({
      email: req.role === 'admin' ? email : env.ASSISTANT_EMAIL,
      role: req.role, today: clock(), paymentMode: resolvePaymentMode(env),
      hasCard: !!card, hasEmail: !!email, mailReady: mailConfigured(env),
      suppliers: suppliers.rows.map(row => row.name),
      ...(req.role === 'admin' && { card, managerEmail: email, hasDestination: !!env.STRIPE_DESTINATION })
    });
  });

  app.put('/api/settings/manager-email', adminOnly, async (req, res) => {
    res.json(await saveEmail(db, req.body?.email));
  });
  app.post('/api/card', adminOnly, async (req, res) => {
    res.status(201).json(await saveCard(db, env));
  });
  app.post('/api/creditors', adminOnly, async (req, res) => {
    const sandbox = resolvePaymentMode(env) === 'sandbox';
    const dest = sandbox ? String(req.body?.stripe_destination || env.STRIPE_DESTINATION || '').trim() : '';
    if (sandbox && !/^acct_[a-zA-Z0-9]+$/.test(dest)) throw error('Indica la cuenta de prueba del proveedor.');
    res.status(201).json(await addSupplier(db, req.body?.name, dest));
  });

  app.get('/api/debts', async (req, res) => {
    res.json(await pending(db, clock(), req.query.month));
  });
  app.post('/api/debts', async (req, res) => {
    const debt = await createDebt(db, req.body || {});
    if (debt.due_date === clock()) checkDue();
    res.status(201).json(debt);
  });

  const upload = multer({ limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single('voucher');
  app.post('/api/debts/:id/manual', upload, async (req, res) => {
    res.json(await recordVoucher(db, files, req.params.id, req.file, clock()));
  });
  app.post('/api/debts/:id/pay-supplier', async (req, res) => {
    res.json(await paySupplierDebt(db, env, req.params.id, { today: clock() }));
  });

  app.post('/api/report/:month/email', async (req, res) => {
    const email = await managerEmail(db, env);
    res.json(await exportPaidReport(db, env, req.params.month, email));
  });
  app.get('/api/chart', adminOnly, async (req, res) => res.json(await chart(db, clock())));
  app.get('/api/chart/:month', adminOnly, async (req, res) => {
    const { month } = req.params;
    if (!monthsEnding(clock()).includes(month)) throw error('Elige uno de los últimos doce meses.');
    res.json(await pending(db, clock(), month));
  });

  app.get('/api/push/key', async (req, res) => {
    const native = push.windows && !(await db.query("SELECT key FROM settings WHERE key='windows_disabled'")).count;
    res.json({ enabled: push.enabled, key: push.publicKey, windows: !!push.windows, native: !!native });
  });

  app.post('/api/push/windows', async (req, res) => {
    if (!push.windows) throw error('Solo disponible en Windows local.', 404);
    if (req.body?.active) {
      await db.query("DELETE FROM settings WHERE key='windows_disabled'");
      checkDue();
    } else {
      await db.query("INSERT INTO settings(key,value,updated_at) VALUES('windows_disabled','1',$1) ON CONFLICT DO NOTHING",
        [new Date().toISOString()]);
    }
    res.json({ok:true});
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
    await db.query('DELETE FROM subscriptions WHERE endpoint=$1 AND owner=$2', [
      String(req.body?.endpoint || ''),
      portfolio + ':' + req.role
    ]);
    res.json({ ok: true });
  });

  app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));
  app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: 'Adjunta un solo voucher de hasta 5 MB.' });
    }
    if (err.statusCode && !err.type) return res.status(err.statusCode).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Solicitud inválida.' });
    console.error(err.message);
    res.status(500).json({ error: 'No se pudo completar la operación.' });
  });
  return app;
}
