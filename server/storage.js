import {mkdir,writeFile,readFile,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
export function storage(env=process.env){
 const remote=env.SUPABASE_URL&&env.SUPABASE_SERVICE_ROLE_KEY;
 if(env.NODE_ENV==='production'&&!remote)throw new Error('Configura Supabase Storage');
 const dir=resolve('data/vouchers');const base=env.SUPABASE_URL?.replace(/\/$/,'')+'/storage/v1/object/vouchers/';
 const headers={Authorization:'Bearer '+env.SUPABASE_SERVICE_ROLE_KEY,apikey:env.SUPABASE_SERVICE_ROLE_KEY};
 return {put:async(path,bytes,mime)=>{if(remote){const r=await fetch(base+path,{method:'POST',headers:{...headers,'Content-Type':mime,'x-upsert':'false'},body:bytes});if(!r.ok)throw new Error('No se pudo guardar el voucher')}else{await mkdir(dir,{recursive:true});await writeFile(resolve(dir,path),bytes,{flag:'wx'})}},get:async(path)=>{if(!/^[\w-]+\.(pdf|png|jpg)$/.test(path))throw new Error('Ruta inválida');if(remote){const r=await fetch(base.replace('/object/','/object/authenticated/')+path,{headers});if(!r.ok)throw new Error('Voucher no disponible');return Buffer.from(await r.arrayBuffer())}return readFile(resolve(dir,path))},remove:async(path)=>{if(remote){await fetch(base.slice(0,-1),{method:'DELETE',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({prefixes:[path]})})}else await unlink(resolve(dir,path)).catch(()=>{})}};
}
export function voucherType(buffer){if(buffer.subarray(0,5).toString()==='%PDF-'&&buffer.subarray(-1024).includes(Buffer.from('%%EOF')))return ['pdf','application/pdf'];if(buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&buffer.subarray(-8,-4).toString()==='IEND')return ['png','image/png'];if(buffer[0]===255&&buffer[1]===216&&buffer[2]===255&&buffer.at(-2)===255&&buffer.at(-1)===217)return ['jpg','image/jpeg'];throw new Error('Adjunta un voucher PDF, PNG o JPG válido')}
