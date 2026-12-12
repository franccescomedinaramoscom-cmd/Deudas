import webpush from 'web-push';
import {dayInLima} from './domain.js';
export function pushService(env=process.env){const enabled=Boolean(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY&&env.VAPID_SUBJECT);if(enabled)webpush.setVapidDetails(env.VAPID_SUBJECT,env.VAPID_PUBLIC_KEY,env.VAPID_PRIVATE_KEY);return {enabled,publicKey:env.VAPID_PUBLIC_KEY||'',send:async(subscription,payload)=>{if(!enabled)throw new Error('Web Push no configurado');return webpush.sendNotification(subscription,JSON.stringify(payload))}}}
export async function notifyDue(db,push,day=dayInLima()){
 const debts=(await db.query("SELECT id,description,amount_cents FROM debts WHERE status<>'paid' AND due_date=$1",[day])).rows,subs=(await db.query('SELECT * FROM subscriptions')).rows;let sent=0,failed=0;
 for(const d of debts)for(const sub of subs){const r=await db.query('INSERT INTO notifications(debt_id,endpoint,day) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[d.id,sub.endpoint,day]);if(!r.count)continue;
 try{const current=(await db.query("SELECT id FROM debts WHERE id=$1 AND status<>'paid'",[d.id])).rows[0];if(!current)continue;await push.send(JSON.parse(sub.payload),{title:'Deuda vence hoy',body:'Una deuda pendiente vence hoy: '+d.description,tag:d.id+'-'+day});sent++}catch(e){failed++;await db.query('DELETE FROM notifications WHERE debt_id=$1 AND endpoint=$2 AND day=$3',[d.id,sub.endpoint,day]);if([404,410].includes(e.statusCode))await db.query('DELETE FROM subscriptions WHERE endpoint=$1',[sub.endpoint])}}
 return {sent,failed};
}
