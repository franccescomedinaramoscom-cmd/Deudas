import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import nodemailer from 'nodemailer';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';

const today = '2026-12-15';
const manager = 'gerencia@example.test';
function debt(name, amount, date = today, role = 'user') {
  const form = new FormData();
  form.set('creditor_name', name);
  form.set('amount', amount);
  form.set('due_date', date);
  form.set('assigned_role', role);
  form.set('support', new Blob(['mi sustento']), 'prueba.docx');
  return form;
}
const names = rows => rows.map(row => row.creditor_name);

async function setup(t, push, clock = () => today) {
  const db = await openDb({ file: ':memory:', url: '' });
  const vouchers = new Map();
  const messages = [];
  t.mock.method(nodemailer, 'createTransport', () => ({
    sendMail(mail) { messages.push(mail); return { accepted: [mail.to] }; }
  }));
  const app = createApp(db, {
    env: { PAYMENT_MODE: 'simulated', SMTP_HOST: 'smtp.example.test', SMTP_FROM: 'deudas@example.test' },
    files: { get: key => vouchers.get(key), put: (key, bytes) => vouchers.set(key, bytes), remove: key => vouchers.delete(key) },
    push, clock
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await db.close();
  });

  const client = token => async (method, path, status = 200, data) => {
    const headers = token ? { Authorization: 'Bearer ' + token } : {};
    const form = data instanceof FormData;
    if (data && !form) headers['Content-Type'] = 'application/json';
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method, headers, body: form ? data : JSON.stringify(data)
    });
    const result = response.headers.get('content-type').includes('application/json')
      ? await response.json() : await response.text();
    assert.equal(response.status, status, method + ' ' + path + ' ' + (result.error || ''));
    return result;
  };
  const guest = client();
  async function login(username, password) {
    return client((await guest('POST', '/login', 200, { username, password })).token);
  }
  const admin = await login('admin', 'admin-demo-2026');
  const assistant = await login('asistente', 'usuario-demo-2026');
  return { guest, admin, assistant, vouchers, messages };
}

test('Alta sin sustento, nuevo acreedor y voucher obligatorio para el pago manual', async t => {
  const { assistant, vouchers } = await setup(t);
  const body = { creditor_name: 'Agua', amount: '12,50', due_date: today };
  await assistant('POST', '/debts', 400, { ...body, amount: '0' });
  assert.equal((await assistant('GET', '/session')).creditors.length, 0);
  const created = await assistant('POST', '/debts', 201, body);
  assert.equal(created.invoice_name, null);
  assert.equal(created.assigned_role, 'user');
  assert.equal(vouchers.size, 0);
  const path = '/debts/' + created.id;
  await assistant('GET', path + '/support', 404);
  await assistant('POST', path + '/manual', 400, new FormData());
  assert.equal((await assistant('GET', '/debts'))[0].status, 'pending');
  const form = new FormData();
  form.set('voucher', new Blob(['%PDF-1.4\n%%EOF']), 'abono.pdf');
  await assistant('POST', path + '/manual', 200, form);
  assert.deepEqual(await assistant('GET', '/debts'), []);
  const next = await assistant('POST', '/debts', 201, debt(' agua ', 20));
  assert.equal(next.creditor_name, 'Agua');
  assert.equal((await assistant('GET', '/session')).creditors.length, 1);
  assert.equal(await assistant('GET', '/debts/' + next.id + '/support'), 'mi sustento');
});

test('La vista inicial incluye todo el mes y las vencidas, respetando al responsable de pago', async t => {
  const { admin, assistant, guest } = await setup(t);
  await guest('GET', '/debts', 401);
  await admin('POST', '/debts', 403, debt('Agua', 20));
  await admin('POST','/creditors',403,{name:'Agua'});
  await assistant('POST','/debts',400,debt('   ',20));
  for (const name of ['Agua','Luz','Vladimir','SUNAT','BCP','Gas','Enero']) await assistant('POST','/creditors',201,{name});
  await assistant('POST','/debts',400,{creditor_name:'Agua',amount:20});
  await assistant('POST','/debts',201,debt('Vladimir',50,'2026-11-30'));
  const own = await assistant('POST','/debts',201,debt('SUNAT','10,50'));
  const assigned = await assistant('POST','/debts',201,debt('BCP',10,today,'admin'));
  const next = await assistant('POST','/debts',201,debt('Agua',11,'2026-12-16','admin'));
  await assistant('POST','/debts',201,debt('Gas',15,'2026-12-31'));
  const future = await assistant('POST','/debts',201,debt('Enero',12,'2027-01-01','admin'));
  await assistant('POST','/debts',201,debt('Luz',2,'2026-12-14'));
  const list = await assistant('GET','/debts');
  assert.deepEqual(names(list).slice(2),['Luz','Vladimir','Agua','Gas']);
  assert.deepEqual(names(await assistant('GET','/debts?date=' + today)).sort(),['BCP','SUNAT']);
  assert.deepEqual(names(await assistant('GET','/debts?date=2027-01-01')),['Enero']);
  await assistant('GET','/debts?date=2026-02-29',400);
  assert.deepEqual(names(await admin('GET','/debts')),['BCP','Agua']);
  assert.deepEqual(names(await admin('GET','/debts?date=2026-12-16')),['Agua']);
  assert.deepEqual(await assistant('GET','/debts/calendar?month=2026-12'),
    {'2026-12-14':1,'2026-12-15':2,'2026-12-16':1,'2026-12-31':1});
  await admin('GET','/debts/calendar?month=2026-12',403);
  assert.equal(await admin('GET','/debts/'+assigned.id+'/support'),'mi sustento');
  await admin('GET','/debts/'+own.id+'/support',403);
  await admin('POST','/debts/'+future.id+'/manual',403);
  assert.equal(await admin('GET','/debts/'+next.id+'/support'),'mi sustento');
  const form = new FormData();
  form.set('voucher',new Blob(['%PDF-1.4\n%%EOF']),'voucher.pdf');
  await admin('POST','/debts/'+next.id+'/manual',200,form);
  assert.deepEqual(names(await admin('GET','/debts')),['BCP']);
  assert.deepEqual(await assistant('GET','/debts?date=2026-12-16'),[]);
  assert.equal((await assistant('GET','/debts/calendar?month=2026-12'))['2026-12-16'],undefined);
  await admin('POST','/debts/'+own.id+'/manual',403);
  await assistant('POST','/debts/'+assigned.id+'/manual',403);
});

test('El cambio de año incorpora el mes nuevo y conserva deudas antiguas fuera del gráfico', async t => {
  let day = '2026-12-31';
  const { admin, assistant } = await setup(t, undefined, () => day);
  for (const name of ['Anterior','Diciembre','Enero','Febrero']) {
    await assistant('POST','/creditors',201,{name});
  }
  await assistant('POST','/debts',201,debt('Anterior',100,'2025-10-31'));
  await assistant('POST','/debts',201,debt('Diciembre',35,'2026-12-31'));
  await assistant('POST','/debts',201,debt('Enero',40,'2027-01-31'));
  await assistant('POST','/debts',201,debt('Febrero',50,'2027-02-01'));
  assert.deepEqual(names(await assistant('GET','/debts')), ['Diciembre','Anterior']);
  day = '2027-01-01';
  assert.deepEqual(names(await assistant('GET','/debts')), ['Diciembre','Anterior','Enero']);
  const months = await admin('GET','/chart');
  assert.equal(months.length, 12);
  assert.equal(months[0].month, '2026-02');
  assert.equal(months.at(-1).month, '2027-01');
  assert.equal(months.reduce((sum, row) => sum + row.total_cents, 0), 7500);
});

test('Las vencidas conservan su responsable hasta que se paga la deuda', async t => {
  const { admin, assistant } = await setup(t);
  await assistant('POST','/creditors',201,{name:'Agua'});
  const old = await assistant('POST','/debts',201,debt('Agua',20,'2026-11-30','admin'));
  const current = await assistant('POST','/debts',201,debt('Agua',10,today,'admin'));
  await assistant('POST','/debts',201,debt('Agua',15,'2026-12-14','user'));
  const ids = async () => (await admin('GET','/debts')).map(d => d.id);
  assert.deepEqual(await ids(), [current.id, old.id]);
  const path = '/debts/' + old.id;
  assert.equal(await admin('GET',path+'/support'),'mi sustento');
  await assistant('POST',path+'/manual',403);
  await assistant('POST',path+'/pay-supplier',403);
  const form = new FormData();
  form.set('voucher', new Blob(['%PDF-1.4\n%%EOF'], {type:'application/pdf'}), 'voucher.pdf');
  assert.equal((await admin('POST',path+'/manual',200,form)).status,'paid');
  assert.deepEqual(await ids(),[current.id]);
});

test('Las tarjetas simuladas muestran solo los datos de presentación en Gerencia', async t => {
  const { admin, assistant } = await setup(t);
  const data = { holder:'Ana Vega', bank:'BCP', brand:'Visa', last4:'1234', expiry:'12/29' };
  const partial = await admin('POST','/card',201,{bank:'1',last4:'123456',expiry:'13/29'});
  assert.equal(partial.last4, '3456');
  assert.equal((await admin('GET','/session')).card.expiry, '13/29');
  await admin('POST','/card',201,{...data,cvv:'omitido',number:'omitido'});
  await assistant('POST','/creditors',201,{name:'Servicio'});
  const destination = {...data,holder:'Luis Vega',brand:'Mastercard',last4:'5678'};
  await admin('POST','/creditors/destination',201,{...destination,name:'Servicio'});
  const manager = await admin('GET','/session');
  assert.deepEqual(manager.card,{...data,gateway_mode:'simulated'});
  assert.deepEqual(manager.creditors[0].card,destination);
  const user = await assistant('GET','/session');
  assert.equal(user.hasCard,true);
  assert.equal(user.card,undefined);
  assert.equal(user.creditors[0].card,undefined);
});

test('Tarjeta por acreedor y pago directo exclusivo del responsable', async t => {
  const { admin, assistant } = await setup(t);
  await assistant('POST', '/card', 403);
  const emptyCard = await admin('POST', '/card', 201);
  assert.equal(emptyCard.last4, '');
  const creditor = { name:'BCP', method:'card', holder:'María Prado',bank:'BCP',expiry:'11/33',brand:'Visa',last4:'1234' };
  await admin('POST','/card',201,{...creditor,holder:'123abc'});
  await admin('POST','/card',201,{...creditor,expiry:'11/26'});
  await admin('POST','/card',201,creditor);
  await admin('POST','/card',201,{...creditor,last4:'7890'});
  assert.equal((await admin('GET','/session')).card.last4, '7890');
  await assistant('POST','/creditors',201,creditor);
  assert.equal((await admin('GET','/session')).creditors[0].card,undefined);
  const existing = await assistant('POST','/debts',201,debt('BCP',9));
  await assistant('POST','/creditors/destination',403,creditor);
  await admin('POST','/creditors/destination',409,{...creditor,name:'Desconocido'});
  await admin('POST','/creditors/destination',201,creditor);
  await admin('POST','/creditors/destination',201,{...creditor,last4:'6789'});
  assert.equal((await assistant('GET','/debts'))[0].category,'supplier');
  assert.equal((await assistant('POST','/debts/'+existing.id+'/pay-supplier')).receipt.amount_cents,900);
  assert.equal((await admin('GET','/session')).creditors[0].card.last4,'6789');
  assert.equal((await assistant('GET','/session')).creditors[0].card,undefined);
  const first = await assistant('POST','/debts',201,debt('BCP',10,today,'admin'));
  const pay = '/debts/' + first.id + '/pay-supplier';
  await assistant('POST',pay,403);
  assert.equal((await admin('POST',pay)).receipt.amount_cents,1000);
  await admin('POST',pay,409);
  for (const path of ['/card','/creditors/final:bcp','/debts/'+first.id]) {
    for (const method of ['PUT','PATCH','DELETE']) await admin(method,path,404);
  }
});

test('El gerente habilita el pago directo de deudas existentes y futuras con una sola tarjeta', async t => {
  const { admin, assistant } = await setup(t);
  const body = { creditor_name:'Proveedor A', amount:'25', due_date:today };
  const first = await assistant('POST', '/debts', 201, body);
  const path = '/creditors/supplier';
  const mark = { name:body.creditor_name, supplier:true };
  const pay = '/debts/' + first.id + '/pay-supplier';
  await assistant('PUT', path, 403, mark);
  await assistant('POST', pay, 404);
  await admin('PUT', path, 200, mark);
  await assistant('POST', pay, 409);
  await admin('POST','/card',201,{holder:'Ana Vega',bank:'BCP',brand:'Visa',last4:'4242',expiry:'12/33'});
  assert.equal((await assistant('GET','/debts'))[0].category, 'supplier');
  assert.equal((await assistant('POST', pay)).status, 'paid');
  await assistant('POST', pay, 409);
  const next = await assistant('POST', '/debts', 201, body);
  assert.equal(next.category, 'supplier');
  await admin('PUT', path, 200, { ...mark, supplier:false });
  await assistant('POST', '/debts/' + next.id + '/pay-supplier', 404);
  assert.equal((await assistant('GET','/debts'))[0].category, 'service');
});

test('Un voucher cierra la deuda. Ambos roles exportan el PDF solo al gerente y él consulta el gráfico', async t => {
  const { admin, assistant, messages, vouchers } = await setup(t);
  for (const name of ['Vladimir','SUNAT']) await assistant('POST','/creditors',201,{name});
  const old = await assistant('POST', '/debts', 201, debt('Vladimir', 50, '2026-11-30'));
  const pending = await assistant('POST', '/debts', 201, debt('SUNAT', 10, '2026-11-15'));
  const manual = '/debts/' + old.id + '/manual';
  await assistant('POST', manual, 400);
  const form = new FormData();
  form.set('voucher', new Blob(['%PDF-1.4\n%%EOF'], { type: 'application/pdf' }), 'voucher.pdf');
  assert.equal((await assistant('POST', manual, 200, form)).status, 'paid');
  await admin('POST', manual, 409, form);
  assert.equal(vouchers.size, 3);
  assert.deepEqual(names(await assistant('GET', '/debts')), ['SUNAT']);

  const report = '/report/2026-12/email';
  await assistant('POST', report, 400);
  await assistant('PUT', '/settings/manager-email', 403, { email: 'otro@example.test' });
  await admin('PUT', '/settings/manager-email', 200, { email: manager });
  for (const user of [assistant, admin]) {
    const result = await user('POST', report, 200, { email: 'otro@example.test' });
    assert.deepEqual(result, { sent: true, mode: 'smtp', count: 1, total_cents: 5000 });
  }
  assert.equal(messages.length, 2);
  for (const mail of messages) {
    assert.equal(mail.to, manager);
    assert.equal(mail.attachments[0].content.subarray(0, 5).toString(), '%PDF-');
  }

  await assistant('GET', '/chart', 403);
  await assistant('GET', '/chart/2026-11', 403);
  const months = await admin('GET', '/chart');
  assert.equal(months.length, 12);
  assert.equal(months[0].month, '2026-01');
  assert.deepEqual(months[10], { month: '2026-11', count: 2, total_cents: 6000, paid_cents: 5000 });
  assert.deepEqual(months[11], { month: '2026-12', count: 0, total_cents: 0, paid_cents: 0 });
  assert.deepEqual(await admin('GET', '/chart/2026-11'), [{
    due_date:'2026-11-15', count:1, amount_cents:1000, debts: [
      {id:pending.id, creditor_name:'SUNAT', assigned_role:'user', status:'pending', amount_cents:1000}
    ]
  }]);
  assert.deepEqual(await admin('GET', '/chart/2026-12'), []);
  const paidPath = '/chart/2026-11?status=paid';
  await assistant('GET', paidPath, 403);
  const [paidDay] = await admin('GET', paidPath + '&date=2026-11-30');
  assert.deepEqual(names(paidDay.debts), ['Vladimir']);
  assert.equal(paidDay.debts[0].effective_paid_date, today);
  assert.deepEqual(await admin('GET', paidPath + '&date=2026-11-15'), []);
  assert.deepEqual(await admin('GET', '/chart/2026-12?from=2026-01&status=paid'), [paidDay]);
  await admin('GET', '/chart/2026-12?from=2025-12', 400);
  await admin('GET', '/chart/2026-12?status=other', 400);
  await admin('GET', '/chart/2025-13', 400);
  assert.deepEqual(await admin('GET', '/chart/2027-01'), []);
  assert.equal((await admin('GET','/chart?year=2025'))[0].month,'2025-01');
  await admin('GET','/chart?date=2026-02-29',400);
  const daily = await admin('GET','/chart?date=2026-11-15');
  assert.equal(daily.length,1);
  assert.equal(daily[0].total_cents - daily[0].paid_cents,1000);
  assert.deepEqual(await admin('GET','/chart/2026-11?date=2026-11-16'),[]);
});

test('El detalle agrupa sin perder deudas con el mismo vencimiento, y excluye las pagadas', async t => {
  const { admin, assistant } = await setup(t);
  for (const name of ['Gas', 'BCP', 'Luz']) await assistant('POST','/creditors',201,{name});
  await assistant('POST','/debts',201,debt('Gas','0,01',today,'admin'));
  await assistant('POST','/debts',201,debt('BCP','18.87'));
  await assistant('POST','/debts',201,debt('Luz',50,'2026-12-31'));
  const [first, last] = await admin('GET','/chart/2026-12');
  assert.equal(first.count, 2);
  assert.equal(first.amount_cents, 1888);
  assert.deepEqual(names(first.debts), ['BCP','Gas']);
  assert.equal(first.debts[1].assigned_role, 'admin');
  assert.equal(last.amount_cents, 5000);
  assert.equal(last.due_date, '2026-12-31');
});


test('El alta dispara el aviso de hoy al equipo suscrito sin mantener la página abierta', async t => {
  const sent = [];
  const { assistant, admin } = await setup(t, {
    enabled: true, publicKey: 'prueba', send: async (_sub, payload) => sent.push(payload)
  });
  for (const name of ['Mes pasado','Hoy','Equipo desactivado']) await assistant('POST','/creditors',201,{name});
  const endpoint = 'https://fcm.googleapis.com/prueba';
  await assistant('POST', '/push/subscribe', 200, { endpoint, keys: { p256dh: 'prueba', auth: 'prueba' } });
  await assistant('POST', '/debts', 201, debt('Mes pasado', 20, '2026-11-15'));
  await assistant('POST', '/debts', 201, debt('Hoy', 10));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].dueDate, today);
  assert.match(sent[0].body, /^Hoy · S\/ 10.00/);
  await assistant('DELETE', '/push/subscribe', 200, { endpoint });
  await assistant('POST', '/debts', 201, debt('Equipo desactivado', 50));
  assert.equal(sent.length, 1);
});
