import {readFileSync,mkdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import pg from 'pg';
const schema=readFileSync(new URL('../supabase/schema.sql',import.meta.url),'utf8');
export async function openDb({url=process.env.DATABASE_URL, file=process.env.LOCAL_DB||'data/deudas.sqlite'}={}){
 if(url){
  const pool=new pg.Pool({connectionString:url, max:5});
  await pool.query(readFileSync(new URL('../supabase/schema-postgres.sql',import.meta.url),'utf8'));
  return {query:async(sql,args=[])=>{const r=await pool.query(sql,args);return {rows:r.rows, count:r.rowCount}},close:()=>pool.end()};
 }
 if(process.env.NODE_ENV==='production')throw new Error('DATABASE_URL obligatoria en producción');
 if(file!==':memory:')mkdirSync('data',{recursive:true});
 const db=new DatabaseSync(file);db.exec('PRAGMA foreign_keys=ON;'+schema);
 return {query:async(sql,args=[])=>{const vals=[];const s=sql.replace(/\$(\d+)/g,(_,n)=>{vals.push(args[Number(n)-1]);return '?'});const st=db.prepare(s);if(/^\s*(SELECT|WITH)/i.test(s)||/RETURNING/i.test(s)){const rows=st.all(...vals);return {rows,count:rows.length}}const r=st.run(...vals);return {rows:[],count:Number(r.changes)}},close:()=>db.close()};
}
