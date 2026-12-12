import express from 'express';
import multer from 'multer';
import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import {createDebt,pending,report,chart,dayInLima,debtById,claim,release,settle} from './domain.js';
import {storage,voucherType} from './storage.js';
import {pdf,sendReport} from './report.js';
import {pushService,notifyDue} from './push.js';
import {available,configure,startPayment,reconcile} from './payment.js';
function equals(a,b){const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return x.length===y.length&&timingSafeEqual(x,y)}
function publicDebt(d){return {id:d.id,description:d.description,supplier:d.supplier,kind:d.kind,amount_cents:d.amount_cents,due_date:d.due_date,status:d.status,paid_at:d.paid_at,payment_method:d.payment_method,payment_demo:!!d.payment_ref?.startsWith('DEMO-'),voucher:!!d.voucher_path,checkout_url:d.checkout_url}}
function validPush(s){try{const u=new URL(s.endpoint);const host=u.hostname;return u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','push.services.mozilla.com'].includes(host)||u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&(host.endsWith('.notify.windows.com')||host.endsWith('.push.apple.com'))}catch{return false}}
export function createApp(db,{env=process.env,files=storage(env),push=pushService(env),clock=()=>dayInLima()}={}){
 const app=express();app.disable('x-powered-by');app.set('trust proxy',1);app.use(express.json({limit:'64kb'}));
 const production=env.NODE_ENV==='production', secret=env.SESSION_SECRET||'local-demo-only-secret-do-not-deploy', admin=env.ADMIN_PASSWORD||'admin-demo-2026', user=env.USER_PASSWORD||'usuario-demo-2026';
 if(production&&(!env.SESSION_SECRET||env.SESSION_SECRET.length<32||!env.ADMIN_PASSWORD||!env.USER_PASSWORD||env.ADMIN_PASSWORD.length<10||env.USER_PASSWORD.length<10||env.ADMIN_PASSWORD===env.USER_PASSWORD||!env.CRON_SECRET||env.CRON_SECRET.length<32))throw new Error('Faltan credenciales seguras de producción');
 const sign=s=>createHmac('sha256',secret).update(s).digest('base64url');
 function token(role){const body=Buffer.from(JSON.stringify({role,exp:Date.now()+8*3600000})).toString('base64url');return body+'.'+sign(body)}
 function auth(req,res,next){const [body,sig]=String(req.headers.authorization||'').replace(/^Bearer /,'').split('.');try{if(!body||!equals(sig,sign(body)))throw Error();const data=JSON.parse(Buffer.from(body,'base64url'));if(data.exp<Date.now()||!['admin','user'].includes(data.role))throw Error();req.role=data.role;next()}catch{res.status(401).json({error:'Inicia sesión'})}}
 function adminOnly(req,res,next){if(req.role!=='admin')return res.status(403).json({error:'Solo administrador'});next()}
 const failures=new Map();
 app.get('/api/health',(_,res)=>res.json({ok:true,storage:env.DATABASE_URL?'supabase':'local',payments:env.PAYMENT_MODE==='demo'?'demo':'sandbox',push:push.enabled}));
 app.post('/api/login',(req,res)=>{const ip=req.ip,now=Date.now();if(failures.size>10000)for(const [k,v] of failures)if(now-v.at>60000)failures.delete(k);let f=failures.get(ip)||{at:now,n:0};if(now-f.at>60000)f={at:now,n:0};if(f.n>=10)return res.status(429).json({error:'Espera un minuto'});const {username,password}=req.body||{};const role=username==='admin'&&equals(password,admin)?'admin':username==='usuario'&&equals(password,user)?'user':null;if(!role){failures.set(ip,{at:f.at,n:f.n+1});return res.status(401).json({error:'Credenciales incorrectas'})}failures.delete(ip);res.json({token:token(role),role})});
 app.post('/api/jobs/due',async(req,res)=>{if(!env.CRON_SECRET||!equals(req.headers['x-cron-secret'],env.CRON_SECRET))return res.status(403).json({error:'No autorizado'});if(!push.enabled)return res.status(503).json({error:'Web Push no configurado'});res.json(await notifyDue(db,push,clock()))});
 app.use('/api',auth);
 app.get('/api/session', (req,res)=>res.json({role:req.role,today:clock(),demo:env.PAYMENT_MODE==='demo',remoteStorage:!!env.DATABASE_URL}));
 app.get('/api/debts',async(req,res)=>{const rows=await pending(db,clock());const methods=(await db.query('SELECT * FROM methods WHERE enabled=1')).rows;res.json(rows.map(d=>({...publicDebt(d),methods:methods.filter(m=>m.supplier===d.supplier&&available(env,d.supplier,m.method)).map(m=>m.method)})))});
 app.post('/api/debts',async(req,res)=>res.status(201).json({id:await createDebt(db,req.body||{})}));
 const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:5*1024*1024,files:1,fields:1}}).single('voucher');
 app.post('/api/debts/:id/manual',upload,async(req,res)=>{if(!req.file)throw new Error('El voucher es obligatorio');const [ext,mime]=voucherType(req.file.buffer),id=req.params.id,attempt=await claim(db,id,'voucher'),path=attempt+'.'+ext;let stored=false;
  try{await files.put(path,req.file.buffer,mime);stored=true;await settle(db,id,attempt,'voucher','voucher:'+attempt,path);res.json({status:'paid'})}catch(e){const current=await debtById(db,id).catch(()=>null);if(current?.status==='processing'&&current.attempt_id===attempt){if(stored)await files.remove(path).catch(()=>{});await release(db,id,attempt)}else if(current?.status==='paid'&&current.payment_ref==='voucher:'+attempt)return res.json({status:'paid'});throw e}});
 app.get('/api/methods',adminOnly,async(req,res)=>{const suppliers=(await db.query("SELECT DISTINCT supplier FROM debts WHERE kind='supplier' ORDER BY supplier")).rows.map(r=>r.supplier);const rows=(await db.query('SELECT * FROM methods')).rows;res.json(suppliers.map(supplier=>({supplier,methods:['card','wallet'].map(method=>({method,available:available(env,supplier,method),enabled:!!rows.find(r=>r.supplier===supplier&&r.method===method&&r.enabled)}))})))});
 app.put('/api/methods',adminOnly,async(req,res)=>{const {supplier,method,enabled}=req.body||{};await configure(db,env,supplier,method,enabled);res.json({ok:true})});
 app.post('/api/debts/:id/direct',async(req,res)=>res.json(await startPayment(db,env,req.params.id,req.body?.method,req.body?.demoResult)));
 app.post('/api/debts/:id/reconcile',async(req,res)=>res.json(await reconcile(db,env,req.params.id,req.body?.paymentId)));
 app.get('/api/report/:month',async(req,res)=>res.json((await report(db,req.params.month)).map(publicDebt)));
 app.get('/api/report/:month/pdf',async(req,res)=>{const month=req.params.month,bytes=await pdf(month,await report(db,month));res.type('application/pdf').attachment('deudas-'+month+'.pdf').send(bytes)});
 app.post('/api/report/:month/email',async(req,res)=>{const month=req.params.month,bytes=await pdf(month,await report(db,month));res.json(await sendReport(String(req.body?.email||''),month,bytes,env))});
 app.get('/api/report/:month/voucher/:id',async(req,res)=>{const rows=await report(db,req.params.month),d=rows.find(r=>r.id===req.params.id);if(!d?.voucher_path)return res.status(404).json({error:'Voucher no encontrado'});res.attachment('voucher-'+d.voucher_path).send(await files.get(d.voucher_path))});
 app.get('/api/chart',adminOnly,async(req,res)=>res.json(await chart(db,clock())));
 app.get('/api/push/key',(_,res)=>res.json({enabled:push.enabled,key:push.publicKey}));
 app.post('/api/push/subscribe',async(req,res)=>{const s=req.body;if(!push.enabled)throw new Error('Web Push no configurado');if(!validPush(s)||typeof s.keys?.p256dh!=='string'||typeof s.keys?.auth!=='string'||s.endpoint.length>2000||s.keys.p256dh.length>200||s.keys.auth.length>100)throw new Error('Suscripción inválida');await db.query('INSERT INTO subscriptions(endpoint,payload,owner) VALUES($1,$2,$3) ON CONFLICT(endpoint) DO UPDATE SET payload=excluded.payload,owner=excluded.owner',[s.endpoint,JSON.stringify(s),req.role]);res.json({ok:true})});
 app.delete('/api/push/subscribe',async(req,res)=>{await db.query('DELETE FROM subscriptions WHERE endpoint=$1 AND owner=$2',[String(req.body?.endpoint||''),req.role]);res.json({ok:true})});
 app.use((req,res)=>res.status(404).json({error:'Ruta no encontrada'}));
 app.use((err,req,res,next)=>{console.error(err.message);const msg=err instanceof multer.MulterError?'Voucher inválido o mayor de 5 MB':err.message||'Error inesperado';res.status(400).json({error:msg})});
 return app;
}
