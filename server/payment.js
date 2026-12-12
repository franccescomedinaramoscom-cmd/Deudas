// Solo sandbox. Cada proveedor requiere credenciales/identificadores propios.
import {claim,release,settle,debtById} from './domain.js';
function cfg(env){try{return JSON.parse(env.PAYMENT_SUPPLIERS_JSON||'{}')}catch{throw new Error('Configuración de proveedores inválida')}}
async function remote(url,options){const r=await fetch(url,{...options,signal:AbortSignal.timeout(20000)});const data=await r.json();if(!r.ok){const err=new Error('Pasarela rechazó la solicitud ('+r.status+')');err.definitive=r.status>=400&&r.status<500&&r.status!==429;throw err}return data}
export function available(env,supplier,method){if(env.PAYMENT_MODE==='demo')return true;const s=cfg(env)[supplier];return method==='card'?Boolean(env.STRIPE_SECRET_KEY?.startsWith('sk_test_')&&s?.stripeCustomer&&s?.stripePaymentMethod&&s?.stripeDestination):Boolean(s?.mercadoPagoToken?.startsWith('TEST-')&&env.APP_URL)}
export async function configure(db,env,supplier,method,enabled){if(typeof supplier!=='string'||!supplier.trim()||supplier.length>100||!['card','wallet'].includes(method)||typeof enabled!=='boolean')throw new Error('Configuración inválida');if(enabled&&!available(env,supplier,method))throw new Error('Faltan credenciales sandbox del proveedor');await db.query('INSERT INTO methods(supplier,method,enabled) VALUES($1,$2,$3) ON CONFLICT(supplier,method) DO UPDATE SET enabled=excluded.enabled',[supplier,method,enabled?1:0])}
export async function startPayment(db,env,id,method,demoResult='approved'){
 const d=await debtById(db,id);if(!d||d.kind!=='supplier'||!['card','wallet'].includes(method))throw new Error('Pago directo exclusivo para proveedores');
 const m=(await db.query('SELECT enabled FROM methods WHERE supplier=$1 AND method=$2',[d.supplier,method])).rows[0];if(!m?.enabled||!available(env,d.supplier,method))throw new Error('Método no configurado por el administrador');
 const attempt=await claim(db,id,method);const demo=env.PAYMENT_MODE==='demo';
 if(demo){if(demoResult==='rejected'){await release(db,id,attempt);return {status:'rejected',mode:'demo'}}await settle(db,id,attempt,method,'DEMO-'+attempt);return {status:'paid',mode:'demo'}}
 const s=cfg(env)[d.supplier];
 try{
 if(method==='card'){
  const body=new URLSearchParams({amount:String(d.amount_cents),currency:'pen',customer:s.stripeCustomer,payment_method:s.stripePaymentMethod,confirm:'true',off_session:'true','transfer_data[destination]':s.stripeDestination,'metadata[debt_id]':id,'metadata[attempt_id]':attempt});
  const p=await remote('https://api.stripe.com/v1/payment_intents',{method:'POST',headers:{Authorization:'Bearer '+env.STRIPE_SECRET_KEY,'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':attempt},body});
  await db.query('UPDATE debts SET provider_order=$1 WHERE id=$2 AND attempt_id=$3',[p.id,id,attempt]);
  if(p.status==='succeeded'&&p.livemode===false&&p.amount_received===d.amount_cents&&p.currency==='pen'){await settle(db,id,attempt,'card','stripe:'+p.id);return {status:'paid',mode:'sandbox'}}
  if(['requires_payment_method','canceled'].includes(p.status)){await release(db,id,attempt);return {status:'rejected',mode:'sandbox'}}
  return {status:'processing',message:'Pago requiere conciliación; no se ha marcado como pagado.'};
 }
 const base=env.APP_URL.replace(/\/$/,'');const p=await remote('https://api.mercadopago.com/checkout/preferences',{method:'POST',headers:{Authorization:'Bearer '+s.mercadoPagoToken,'Content-Type':'application/json'},body:JSON.stringify({items:[{id,title:d.description,quantity:1,currency_id:'PEN',unit_price:d.amount_cents/100}],external_reference:attempt,back_urls:{success:base+'/?pago='+id,failure:base+'/?pago='+id,pending:base+'/?pago='+id},auto_return:'approved',payment_methods:{excluded_payment_types:[{id:'ticket'},{id:'bank_transfer'},{id:'credit_card'},{id:'debit_card'},{id:'prepaid_card'}],installments:1}})});
 if(!p.sandbox_init_point||!p.id)throw new Error('Pasarela no devolvió enlace de prueba');await db.query('UPDATE debts SET provider_order=$1,checkout_url=$2 WHERE id=$3 AND attempt_id=$4',[String(p.id),p.sandbox_init_point,id,attempt]);return {status:'processing',checkout:p.sandbox_init_point,mode:'sandbox'};
 }catch(e){if(e.definitive)await release(db,id,attempt);throw new Error(e.message+'; revisa el estado antes de reintentar.')}
}
export async function reconcile(db,env,id,paymentId){
 const d=await debtById(db,id);if(!d||d.status!=='processing'||!d.attempt_id)throw new Error('Sin pago activo');
 const s=cfg(env)[d.supplier];if(!s||!available(env,d.supplier,d.attempt_method))throw new Error('Falta configuración sandbox');
 if(d.attempt_method==='card'){
 if(!d.provider_order)throw new Error('Resultado incierto: revisar en Stripe por metadata attempt_id antes de repetir');
 const p=await remote('https://api.stripe.com/v1/payment_intents/'+encodeURIComponent(d.provider_order),{headers:{Authorization:'Bearer '+env.STRIPE_SECRET_KEY}});
 if(p.status==='succeeded'&&p.livemode===false&&p.amount_received===d.amount_cents&&p.currency==='pen'&&p.metadata?.attempt_id===d.attempt_id){await settle(db,id,d.attempt_id,'card','stripe:'+p.id);return {status:'paid'}}
 if(['canceled','requires_payment_method'].includes(p.status)){await release(db,id,d.attempt_id);return {status:'rejected'}}return {status:'processing'};
 }
 if(!/^\d+$/.test(String(paymentId)))throw new Error('Ingresa el identificador de pago de Mercado Pago');
 const p=await remote('https://api.mercadopago.com/v1/payments/'+encodeURIComponent(paymentId),{headers:{Authorization:'Bearer '+s.mercadoPagoToken}});
 if(p.external_reference!==d.attempt_id||Math.round(Number(p.transaction_amount)*100)!==d.amount_cents||p.currency_id!=='PEN'||p.live_mode!==false||!['account_money','digital_wallet'].includes(p.payment_type_id))throw new Error('El pago no coincide con la deuda o billetera de prueba');
 if(p.status==='approved'){await settle(db,id,d.attempt_id,'wallet','mp:'+p.id);return {status:'paid'}}
 // Una preferencia de checkout puede admitir otro intento: no se libera automáticamente.
 return {status:'processing',message:'Pago no aprobado. La deuda continúa sin pagar.'};
}
