import { windowsToast } from './windows.js';
import webpush from 'web-push';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { dayInLima } from './domain.js';

export async function ensureLocalVapid(env = process.env, file = 'data/vapid.json') {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
    if (!env.VAPID_SUBJECT) env.VAPID_SUBJECT = 'mailto:gerencia@deudas.local';
    return {
      publicKey: env.VAPID_PUBLIC_KEY,
      privateKey: env.VAPID_PRIVATE_KEY,
      subject: env.VAPID_SUBJECT
    };
  }

  if (env.NODE_ENV === 'production') return null;

  try {
    const raw = await readFile(file, 'utf8');
    const saved = JSON.parse(raw);

    if (saved.publicKey && saved.privateKey) {
      env.VAPID_PUBLIC_KEY = saved.publicKey;
      env.VAPID_PRIVATE_KEY = saved.privateKey;
      env.VAPID_SUBJECT = saved.subject || 'mailto:gerencia@deudas.local';
      return saved;
    }
  } catch {
    // Generar claves locales nuevas en el primer arranque.
  }

  const keys = webpush.generateVAPIDKeys();

  const payload = {
    publicKey: keys.publicKey,
    privateKey: keys.privateKey,
    subject: 'mailto:gerencia@deudas.local'
  };

  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(payload, null, 2));

  env.VAPID_PUBLIC_KEY = payload.publicKey;
  env.VAPID_PRIVATE_KEY = payload.privateKey;
  env.VAPID_SUBJECT = payload.subject;

  return payload;
}

export function secondsUntilLimaMidnight(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Lima',
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).formatToParts(now);

  const get = type =>
    Number(parts.find(p => p.type === type)?.value || 0);

  const elapsed =
    (get('hour') % 24) * 3600 +
    get('minute') * 60 +
    get('second');

  return 86400 - elapsed;
}

export function pushService(env = process.env) {
  const subject = env.VAPID_SUBJECT || 'mailto:gerencia@deudas.local';

  const enabled = Boolean(
    env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
  );

  if (enabled) {
    webpush.setVapidDetails(
      subject,
      env.VAPID_PUBLIC_KEY,
      env.VAPID_PRIVATE_KEY
    );
  }

  return {
    enabled,

    windows:
      process.platform === 'win32' &&
      env.NODE_ENV !== 'production' &&
      !env.DATABASE_URL &&
      env.WINDOWS_NOTICES === 'true',

    publicKey: env.VAPID_PUBLIC_KEY || '',

    send: async (subscription, payload, options = {}) => {
      if (!enabled) {
        throw new Error('Web Push no configurado');
      }

      return webpush.sendNotification(
        subscription,
        JSON.stringify(payload),
        options
      );
    }
  };
}

export async function notifyDue(
  db,
  push,
  day = dayInLima(),
  opts = {}
) {
  const {
    force = false,
    now = new Date(),
    portfolio = 'final',
    detailed = false
  } = opts;

  // Vigencia del aviso hasta la medianoche de Perú.
  const TTL = secondsUntilLimaMidnight(now);

  const { rows: debts } = await db.query(
    `SELECT id, creditor_name, amount_cents FROM debts
     WHERE status='pending'
       AND due_date=$1
       AND portfolio=$2
     ORDER BY id`,
    [day, portfolio]
  );

  const { rows: subs } = await db.query(
    "SELECT endpoint, payload FROM subscriptions WHERE owner LIKE $1",
    [portfolio + ':%']
  );

  if (push.windows) {
    const { count } = await db.query(
      "SELECT key FROM settings WHERE key='windows_disabled'"
    );

    if (!count) {
      subs.push({ endpoint: 'windows:local' });
    }
  }

  const stats = {
    checked: debts.length,
    subscriptions: subs.length,
    sent: 0,
    failed: 0,
    skipped: 0
  };

  const notifiedEndpoints = new Set();

  for (const d of debts) {
    const amountLabel =
      'S/ ' + (Number(d.amount_cents) / 100).toFixed(2);

    const body =
      `${d.creditor_name} · ${amountLabel} · ${day.split('-').reverse().join('/')}`;

    for (const sub of subs) {
      const key = [d.id, sub.endpoint, day];

      if (!force) {
        // Evitar avisos duplicados cuando coinciden
        // el registro y el proceso periódico.
        const r = await db.query(
          `INSERT INTO notifications(debt_id, endpoint, day)
           SELECT id, $2, due_date FROM debts
           WHERE id=$1
             AND due_date=$3
             AND status='pending'
           ON CONFLICT DO NOTHING`,
          key
        );

        if (!r.count) {
          stats.skipped++;
          continue;
        }
      }

      try {
        const payload = {
          title: 'Deuda que vence hoy',
          body,
          tag: d.id + '-' + day,
          dueDate: day
        };

        if (sub.endpoint === 'windows:local') {
          const result = await windowsToast(payload, TTL);
          console.info('Windows · ' + result);
        } else {
          await push.send(
            JSON.parse(sub.payload),
            payload,
            { TTL }
          );
        }

        stats.sent++;
        notifiedEndpoints.add(sub.endpoint);
      } catch (e) {
        if (sub.endpoint === 'windows:local') {
          console.warn(
            'Windows no pudo mostrar el aviso. Revisa las notificaciones de PowerShell.'
          );
        }

        stats.failed++;

        if (!force) {
          await db.query(
            'DELETE FROM notifications WHERE debt_id=$1 AND endpoint=$2 AND day=$3',
            key
          );
        }

        if ([404, 410].includes(e.statusCode)) {
          await db.query(
            'DELETE FROM subscriptions WHERE endpoint=$1',
            [sub.endpoint]
          );
        }
      }
    }
  }

  return detailed
    ? {
        ...stats,
        devices_notified: notifiedEndpoints.size,
        day,
        portfolio
      }
    : stats;
}