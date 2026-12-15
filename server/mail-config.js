import { readFileSync, existsSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { mailConfigured } from './report.js';

// El ensayo local solo importa el correo. No conecta la base publicada.
export function loadMail(env = process.env) {
  const file = new URL('../despliegue/.env', import.meta.url);
  if (env.NODE_ENV === 'production' || mailConfigured(env) || !existsSync(file)) return;
  const saved = parseEnv(readFileSync(file, 'utf8'));
  for (const [key, value] of Object.entries(saved)) {
    if (/^(MANAGER_EMAIL$|ASSISTANT_EMAIL$|MAILTRAP_|RESEND_|SMTP_)/.test(key) && !env[key]) env[key] = value;
  }
}
