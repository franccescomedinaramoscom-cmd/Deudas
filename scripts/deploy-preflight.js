import { URL } from 'node:url';

const env = process.env;
const checks = [];

function add(status, name, detail) {
  checks.push({ status, name, detail });
}

function isEmail(value) {
  const input = String(value || '').trim();
  const address = input.match(/<([^<>]+)>/)?.[1] || input;
  return address.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address);
}

function parseUrl(value) {
  try {
    return new URL(String(value || ''));
  } catch {
    return null;
  }
}

const adminPassword = String(env.ADMIN_PASSWORD || '');
const userPassword = String(env.USER_PASSWORD || '');
if (!adminPassword || !userPassword) {
  add('missing', 'Acceso de la aplicación', 'Completa ADMIN_PASSWORD y USER_PASSWORD.');
} else if (adminPassword.length < 12 || userPassword.length < 12 || adminPassword === userPassword) {
  add('invalid', 'Acceso de la aplicación', 'Usa dos contraseñas distintas de al menos 12 caracteres.');
} else {
  add('ok', 'Acceso de la aplicación', 'Ambos roles tienen contraseñas separadas.');
}

const sessionSecret = String(env.SESSION_SECRET || '');
const cronSecret = String(env.CRON_SECRET || '');
if (!sessionSecret || !cronSecret) {
  add('missing', 'Secretos de sesión y tareas', 'Completa SESSION_SECRET y CRON_SECRET.');
} else if (sessionSecret.length < 32 || cronSecret.length < 32 || sessionSecret === cronSecret) {
  add('invalid', 'Secretos de sesión y tareas', 'Usa dos secretos distintos de al menos 32 caracteres.');
} else {
  add('ok', 'Secretos de sesión y tareas', 'Ambos secretos son independientes y tienen longitud suficiente.');
}

const databaseUrl = parseUrl(env.DATABASE_URL);
if (!env.DATABASE_URL) {
  add('missing', 'PostgreSQL', 'Completa DATABASE_URL con la URI del pooler de sesión de Supabase.');
} else if (!databaseUrl || !['postgres:', 'postgresql:'].includes(databaseUrl.protocol)) {
  add('invalid', 'PostgreSQL', 'DATABASE_URL debe ser una URI PostgreSQL válida.');
} else if (
  databaseUrl.searchParams.get('sslmode') !== 'verify-full' ||
  !databaseUrl.searchParams.get('sslrootcert')
) {
  add('invalid', 'PostgreSQL', 'Configura sslmode=verify-full y sslrootcert en DATABASE_URL.');
} else {
  add('ok', 'PostgreSQL', 'URI PostgreSQL con verificación de certificado configurada.');
}

const supabaseUrl = parseUrl(env.SUPABASE_URL);
const storageKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const legacyServiceKey = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(storageKey);
const newSecretKey = /^sb_secret_[A-Za-z0-9_-]+$/.test(storageKey);
if (!env.SUPABASE_URL || !storageKey) {
  const missing = [
    !env.SUPABASE_URL ? 'SUPABASE_URL' : null,
    !storageKey ? 'SUPABASE_SERVICE_ROLE_KEY' : null
  ].filter(Boolean);
  add('missing', 'Supabase Storage', `Completa ${missing.join(' y ')}.`);
} else if (!supabaseUrl || supabaseUrl.protocol !== 'https:' || supabaseUrl.username || supabaseUrl.password) {
  add('invalid', 'Supabase Storage', 'SUPABASE_URL debe ser la URL HTTPS del proyecto.');
} else if (!legacyServiceKey && !newSecretKey) {
  add(
    'invalid',
    'Supabase Storage',
    'Usa una clave service_role heredada o una clave de servidor sb_secret_ válida.'
  );
} else {
  add(
    'ok',
    'Supabase Storage',
    newSecretKey
      ? 'URL y clave secret de servidor configuradas. No se contactó Supabase.'
      : 'URL y clave service_role heredada configuradas. No se contactó Supabase.'
  );
}

if (!isEmail(env.MANAGER_EMAIL)) {
  add('missing', 'Destino de reportes', 'Completa MANAGER_EMAIL con un correo válido autorizado.');
} else {
  add('ok', 'Destino de reportes', 'Correo de Gerencia configurado.');
}

const mailtrapToken = String(env.MAILTRAP_API_TOKEN || '').trim();
const mailtrapFrom = String(env.MAILTRAP_FROM_EMAIL || '').trim();
const mailtrapName = String(env.MAILTRAP_FROM_NAME || 'DEUDAS');
const resendKey = String(env.RESEND_API_KEY || '');
const resendFrom = String(env.RESEND_FROM || '');
const smtpHost = String(env.SMTP_HOST || '');
const smtpFrom = String(env.SMTP_FROM || '');
const smtpUser = String(env.SMTP_USER || '');
const smtpPass = String(env.SMTP_PASS || '');
const hasMailtrap = Boolean(mailtrapToken || mailtrapFrom);
const hasResend = Boolean(resendKey || resendFrom);
const hasSmtp = Boolean(smtpHost || smtpFrom || smtpUser || smtpPass);
const configuredMailProviders = [hasMailtrap, hasResend, hasSmtp].filter(Boolean).length;

if (configuredMailProviders > 1) {
  add('invalid', 'Correo', 'Configura un solo proveedor: Mailtrap, Resend o SMTP.');
} else if (hasMailtrap) {
  if (!mailtrapToken || !mailtrapFrom) {
    add('missing', 'Correo', 'Completa juntos MAILTRAP_API_TOKEN y MAILTRAP_FROM_EMAIL.');
  } else if (!isEmail(mailtrapFrom) || !mailtrapName.trim() || mailtrapName.length > 100) {
    add('invalid', 'Correo', 'Revisa MAILTRAP_FROM_EMAIL y MAILTRAP_FROM_NAME.');
  } else {
    add('ok', 'Correo', 'Mailtrap configurado. No se envió ningún mensaje.');
  }
} else if (hasResend) {
  if (!resendKey || !resendFrom) {
    add('missing', 'Correo', 'Completa juntos RESEND_API_KEY y RESEND_FROM.');
  } else if (!/^re_[A-Za-z0-9_-]+$/.test(resendKey) || !isEmail(resendFrom)) {
    add('invalid', 'Correo', 'Revisa el formato de la clave y el remitente de Resend.');
  } else {
    add('ok', 'Correo', 'Resend configurado. No se envió ningún mensaje.');
  }
} else if (hasSmtp) {
  const port = Number(env.SMTP_PORT || 587);
  if (!smtpHost || !smtpFrom || (smtpUser && !smtpPass) || (!smtpUser && smtpPass)) {
    add('missing', 'Correo', 'Completa SMTP_HOST, SMTP_FROM y, si usas autenticación, SMTP_USER y SMTP_PASS.');
  } else if (!isEmail(smtpFrom) || !Number.isInteger(port) || port < 1 || port > 65535) {
    add('invalid', 'Correo', 'Revisa SMTP_FROM y SMTP_PORT.');
  } else {
    add('ok', 'Correo', 'SMTP configurado. No se envió ningún mensaje.');
  }
} else {
  add('missing', 'Correo', 'Configura Mailtrap, Resend o SMTP para habilitar los reportes por correo.');
}

const vapidPublicKey = String(env.VAPID_PUBLIC_KEY || '');
const vapidPrivateKey = String(env.VAPID_PRIVATE_KEY || '');
const vapidSubject = String(env.VAPID_SUBJECT || '').trim();
const validVapidPublicKey = /^[A-Za-z0-9_-]{80,100}$/.test(vapidPublicKey);
const validVapidPrivateKey = /^[A-Za-z0-9_-]{40,60}$/.test(vapidPrivateKey);
if (!vapidPublicKey || !vapidPrivateKey || !vapidSubject) {
  const missing = [
    !vapidPublicKey ? 'VAPID_PUBLIC_KEY' : null,
    !vapidPrivateKey ? 'VAPID_PRIVATE_KEY' : null,
    !vapidSubject ? 'VAPID_SUBJECT' : null
  ].filter(Boolean);
  add('missing', 'Web Push', `Completa ${missing.join(', ')}.`);
} else if (!validVapidPublicKey || !validVapidPrivateKey || !/^mailto:.+/.test(vapidSubject) || !isEmail(vapidSubject.slice(7))) {
  add('invalid', 'Web Push', 'Revisa el par de claves VAPID y usa VAPID_SUBJECT=mailto:correo válido.');
} else {
  add('ok', 'Web Push', 'Claves VAPID y contacto configurados.');
}

const paymentMode = String(env.PAYMENT_MODE || 'simulated').trim();
if (paymentMode === 'simulated') {
  add('info', 'Pagos', 'El botón Pagar simula el pago localmente.');
} else if (paymentMode === 'sandbox' && env.STRIPE_SECRET_KEY?.startsWith('sk_test_') &&
           env.STRIPE_CUSTOMER_ID?.startsWith('cus_') && env.STRIPE_PAYMENT_METHOD_ID?.startsWith('pm_')) {
  add('info', 'Pagos', 'Stripe de prueba. Verifica el destino al agregar el proveedor.');
} else {
  add('invalid', 'Pagos', 'Usa simulated o completa la configuración de Stripe en sandbox.');
}

console.log('Preflight de despliegue — solo revisa presencia y formato. No muestra secretos ni llama proveedores.');
for (const check of checks) {
  const label = { ok: 'OK', info: 'INFO', missing: 'FALTA', invalid: 'REVISAR' }[check.status];
  console.log(`[${label}] ${check.name}: ${check.detail}`);
}

const blockers = checks.filter(check => ['missing', 'invalid'].includes(check.status));
console.log(
  blockers.length
    ? `\nConfiguración pendiente: ${blockers.length} elemento(s).`
    : '\nConfiguración local completa. Confirma las conexiones y secretos del servicio en sus paneles antes de publicar.'
);
if (blockers.length) process.exitCode = 1;
