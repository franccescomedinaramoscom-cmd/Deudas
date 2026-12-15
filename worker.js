// Cloudflare: frontend estático, proxy de API y disparador de notificaciones.
export default {
 async fetch(req,env){
  const url=new URL(req.url);
  if(url.pathname.startsWith('/api/')){
   if(url.pathname.startsWith('/api/jobs/'))return new Response('Forbidden',{status:403});
   if(!env.BACKEND_URL)return Response.json({error:'Backend aún no conectado. Versión en configuración.'},{status:503});
   try{const target=new URL(url.pathname+url.search,env.BACKEND_URL);const headers=new Headers(req.headers);headers.delete('host');headers.delete('x-cron-secret');return await fetch(new Request(target,{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:req.body,redirect:'manual'}))}catch{return Response.json({error:'Backend no disponible. Reintenta en unos segundos.'},{status:503})}
  }return env.ASSETS.fetch(req)
 },
 async scheduled(event,env,ctx){
  if(!env.BACKEND_URL||!env.CRON_SECRET)return;
  const trigger=async path=>{
   const r=await fetch(new URL(path,env.BACKEND_URL),{method:'POST',headers:{'x-cron-secret':env.CRON_SECRET}});
   if(!r.ok)throw new Error(`${path}: HTTP ${r.status}`);
   console.log(path,await r.text());
  };
  ctx.waitUntil(trigger('/api/jobs/due'));
 }
}
