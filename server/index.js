import { loadMail } from './mail-config.js';
import express from 'express';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { ensureLocalVapid, pushService, notifyDue } from './push.js';

loadMail();
process.env.WINDOWS_NOTICES ??= 'true';
await ensureLocalVapid();
const db = await openDb();
const push = pushService();
const app = createApp(db, { push });
const port = Number(process.env.PORT || 3001);
app.use(express.static(process.env.DEUDAS_DIST || 'dist'));
app.listen(port, process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1', () =>
  console.log('DEUDAS · http://127.0.0.1:' + port)
);

if (push.enabled || push.windows) {
  const run = () => notifyDue(db, push, undefined, { portfolio: 'final' }).catch(e => console.error(e.message));
  run();
  setInterval(run, process.env.NODE_ENV === 'production' ? 300000 : 60000).unref();
}
