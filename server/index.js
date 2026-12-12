import {openDb} from './db.js';
import {createApp} from './app.js';
import {pushService,notifyDue} from './push.js';
if(!process.env.PAYMENT_MODE&&process.env.NODE_ENV!=='production')process.env.PAYMENT_MODE='demo';
const db=await openDb(),push=pushService(),app=createApp(db,{push}),port=Number(process.env.PORT||3001);
app.listen(port,'0.0.0.0',()=>console.log('API DEUDAS en puerto '+port));
if(process.env.NODE_ENV!=='production'&&push.enabled){setInterval(()=>notifyDue(db,push).catch(e=>console.error(e.message)),60000).unref();}
