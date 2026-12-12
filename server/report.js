import PDFDocument from 'pdfkit';
import nodemailer from 'nodemailer';
import {mkdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const fmt=n=>'S/ '+(Number(n)/100).toFixed(2);
export async function pdf(month,rows){return new Promise((resolve,reject)=>{const d=new PDFDocument({margin:42,size:'A4'}),chunks=[];d.on('data',c=>chunks.push(c));d.on('end',()=>resolve(Buffer.concat(chunks)));d.on('error',reject);
 d.fillColor('#18334b').fontSize(24).text('DEUDAS');d.fontSize(14).text('Reporte mensual | '+month);d.moveDown();d.fontSize(11).fillColor('#222').text('Mes según fecha de vencimiento. Incluye deudas pagadas y no pagadas.');
 d.moveDown().fontSize(12).text('Total: '+fmt(rows.reduce((s,r)=>s+Number(r.amount_cents),0))).text('Pagadas: '+fmt(rows.filter(r=>r.status==='paid').reduce((s,r)=>s+Number(r.amount_cents),0))).text('Pendientes / en proceso: '+fmt(rows.filter(r=>r.status!=='paid').reduce((s,r)=>s+Number(r.amount_cents),0)));d.moveDown();
 for(const r of rows){if(d.y>700)d.addPage();d.fontSize(12).fillColor('#18334b').text(r.description+' | '+fmt(r.amount_cents));d.fontSize(10).fillColor('#444').text('Vence: '+r.due_date+' | '+({paid:'Pagada',pending:'Pendiente',processing:'En proceso'}[r.status])+(r.supplier?' | Proveedor: '+r.supplier:''));if(r.paid_at)d.text('Pago: '+r.paid_at+' | '+r.payment_method+(r.payment_ref?.startsWith('DEMO-')?' (SIMULADO)':''));d.moveDown(.6)}
 if(!rows.length)d.fontSize(11).text('Sin deudas en este mes.');d.end()})}
export async function sendReport(email,month,bytes,env=process.env){if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)throw new Error('Correo inválido');
 if(env.RESEND_API_KEY&&env.RESEND_FROM){
 const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:env.RESEND_FROM,to:[email],subject:'DEUDAS - Reporte '+month,text:'Adjuntamos el reporte mensual de deudas.',attachments:[{filename:'deudas-'+month+'.pdf',content:bytes.toString('base64')}]}),signal:AbortSignal.timeout(20000)});const result=await r.json();if(!r.ok||!result.id)throw new Error('El servicio de correo no aceptó el envío (HTTP '+r.status+')');return {mode:'https',messageId:result.id}}
 if(env.SMTP_HOST&&env.SMTP_FROM){const tx=nodemailer.createTransport({host:env.SMTP_HOST,port:Number(env.SMTP_PORT||587),secure:env.SMTP_SECURE==='true',auth:env.SMTP_USER?{user:env.SMTP_USER,pass:env.SMTP_PASS}:undefined});const res=await tx.sendMail({from:env.SMTP_FROM,to:email,subject:'DEUDAS - Reporte '+month,text:'Adjuntamos el reporte mensual de deudas.',attachments:[{filename:'deudas-'+month+'.pdf',content:bytes,contentType:'application/pdf'}]});if(!res.accepted?.length)throw new Error('Servidor de correo no aceptó el destinatario');return {mode:'smtp',messageId:res.messageId}}
 if(env.NODE_ENV==='production')throw new Error('Servicio de correo no configurado');
 await mkdir('data/outbox',{recursive:true});const file='data/outbox/'+month+'-'+randomUUID()+'.pdf';await writeFile(file,bytes);return {mode:'local',message:'PDF guardado en bandeja local. No se envió correo real.',file};
}
