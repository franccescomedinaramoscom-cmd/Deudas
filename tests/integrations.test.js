import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {openDb} from '../server/db.js';
import {createDebt,debtById} from '../server/domain.js';
import {configure,startPayment,reconcile} from '../server/payment.js';
import {pdf,sendReport} from '../server/report.js';
import worker from '../worker.js';
const supplier='Proveedor de prueba';
const env={PAYMENT_MODE:'sandbox',APP_URL:'https://deudas.example.test',STRIPE_SECRET_KEY:'sk_test_mock',PAYMENT_SUPPLIERS_JSON:JSON.stringify({[supplier]:{stripeCustomer:'cus_demo',stripePaymentMethod:'pm_demo',stripeDestination:'acct_demo',mercadoPagoToken:'TEST-mock'}})};
const seed=db=>createDebt(db,{description:'Compra',kind:'supplier',supplier,due_date:'2026-12-12',amount:'10.25'});
test('Adaptador tarjeta sandbox: monto, destinatario, clave idempotente y confirmación comprobada (API simulada)',async t=>{
 const db=await openDb({file:':memory:'});try{const id=await seed(db);await configure(db,env,supplier,'card',true);
 t.mock.method(globalThis,'fetch',async(url,o)=>{assert.match(url,/stripe\.com/);assert.equal(o.body.get('amount'),'1025');assert.equal(o.body.get('payment_method'),'pm_demo');assert.equal(o.body.get('transfer_data[destination]'),'acct_demo');assert.ok(o.headers['Idempotency-Key']);return Response.json({id:'pi_demo',status:'succeeded',livemode:false,amount_received:1025,currency:'pen'})});
 const r=await startPayment(db,env,id,'card');assert.equal(r.status,'paid');assert.equal((await debtById(db,id)).payment_ref,'stripe:pi_demo');
 }finally{await db.close()}
});
test('Adaptador billetera sandbox: crear checkout y confirmar externamente; rechaza coincidencias falsas (API simulada)',async t=>{
 const db=await openDb({file:':memory:'});try{const id=await seed(db);await configure(db,env,supplier,'wallet',true);let ref,bad=true;
 t.mock.method(globalThis,'fetch',async(url,o)=>{if(url.includes('preferences')){const b=JSON.parse(o.body);assert.equal(b.items[0].unit_price,10.25);assert.equal(b.items[0].currency_id,'PEN');ref=b.external_reference;return Response.json({id:'pref_demo',sandbox_init_point:'https://sandbox.mercadopago.com.pe/checkout'})}return Response.json({id:555,external_reference:bad?'incorrecta':ref,transaction_amount:10.25,currency_id:'PEN',live_mode:false,payment_type_id:'account_money',status:'approved'})});
 assert.equal((await startPayment(db,env,id,'wallet')).status,'processing');await assert.rejects(reconcile(db,env,id,'555'),/no coincide/);assert.equal((await debtById(db,id)).status,'processing');bad=false;assert.equal((await reconcile(db,env,id,'555')).status,'paid');
 }finally{await db.close()}
});
test('SMTP: envío de PDF por protocolo real a receptor de prueba local',async()=>{
 let received='';const smtp=createServer(socket=>{socket.setEncoding('utf8');socket.write('220 Local SMTP\r\n');let buffer='',data=false;socket.on('data',chunk=>{buffer+=chunk;while(buffer.includes('\r\n')){const idx=buffer.indexOf('\r\n'),line=buffer.slice(0,idx);buffer=buffer.slice(idx+2);if(data){if(line==='.'){data=false;socket.write('250 queued\r\n')}else received+=line+'\n';continue}if(/^EHLO/i.test(line))socket.write('250-local\r\n250 OK\r\n');else if(/^DATA/i.test(line)){data=true;socket.write('354 go ahead\r\n')}else if(/^QUIT/i.test(line)){socket.write('221 bye\r\n');socket.end()}else socket.write('250 OK\r\n')}})});
 await new Promise(r=>smtp.listen(0,'127.0.0.1',r));try{const bytes=await pdf('2026-12',[]);const r=await sendReport('prueba@example.test','2026-12',bytes,{SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.address().port),SMTP_FROM:'demo@example.test'});assert.equal(r.mode,'smtp');assert.match(received,/Content-Type: application\/pdf/i);assert.match(received,/deudas-2026-12.pdf/);assert.match(received,/JVBERi0/)}finally{await new Promise(r=>smtp.close(r))}
});
test('Cloudflare: ruta privada bloqueada, proxy same-origin y cron autenticado',async t=>{
 const config={BACKEND_URL:'https://backend.example.test',CRON_SECRET:'secret'};
 const calls=[];t.mock.method(globalThis,'fetch',async(req,opts)=>{calls.push([req,opts]);return Response.json({ok:true})});
 assert.equal((await worker.fetch(new Request('https://deudas.example.test/api/jobs/due'),config)).status,403);
 const res=await worker.fetch(new Request('https://deudas.example.test/api/debts',{headers:{Authorization:'Bearer token'}}),config);assert.equal(res.status,200);assert.equal(calls[0][0].url,'https://backend.example.test/api/debts');assert.equal(calls[0][0].headers.get('Authorization'),'Bearer token');
 let job;await worker.scheduled({},config,{waitUntil:p=>job=p});await job;assert.equal(String(calls[1][0]),'https://backend.example.test/api/jobs/due');assert.equal(calls[1][1].headers['x-cron-secret'],'secret');
});
test('Correo HTTPS para Render Free: destinatario, PDF base64 y rechazo (API simulada)',async t=>{
 const bytes=await pdf('2026-12',[]);let reject=false;
 t.mock.method(globalThis,'fetch',async(url,o)=>{assert.equal(url,'https://api.resend.com/emails');const body=JSON.parse(o.body);assert.equal(body.to[0],'prueba@example.test');assert.equal(body.attachments[0].filename,'deudas-2026-12.pdf');assert.deepEqual(Buffer.from(body.attachments[0].content,'base64'),bytes);return reject?Response.json({message:'not allowed'},{status:403}):Response.json({id:'mail-id'})});
 const e={RESEND_API_KEY:'test',RESEND_FROM:'demo@example.test'};assert.equal((await sendReport('prueba@example.test','2026-12',bytes,e)).mode,'https');reject=true;await assert.rejects(sendReport('prueba@example.test','2026-12',bytes,e),/no aceptó/);
});
