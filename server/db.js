import { readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
const sqliteSchema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const postgresSchema = readFileSync(new URL('../supabase/schema-postgres.sql', import.meta.url), 'utf8');

export async function openDb({ url = process.env.DATABASE_URL, file = process.env.LOCAL_DB || 'data/deudas-final.sqlite' } = {}) {
  if (url) {
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    await pool.query(postgresSchema);
    const adapter = {
      query: async (sql, args = []) => {
        const r = await pool.query(sql, args);
        return { rows: r.rows, count: r.rowCount };
      },
      close: () => pool.end()
    };
    return adapter;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('DATABASE_URL obligatoria en producción');
  }
  if (file !== ':memory:') {
    mkdirSync(dirname(file), { recursive: true });
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys=ON;');
  db.exec(sqliteSchema);
  const adapter = {
    query: async (sql, args = []) => {
      const vals = [];
      const s = sql.replace(/\$(\d+)/g, (_, n) => {
        vals.push(args[Number(n) - 1]);
        return '?';
      });
      const st = db.prepare(s);
      if (/^\s*(SELECT|WITH)/i.test(s) || /RETURNING/i.test(s)) {
        const rows = st.all(...vals);
        return { rows, count: rows.length };
      }
      const r = st.run(...vals);
      return { rows: [], count: Number(r.changes) };
    },
    close: () => db.close()
  };
  return adapter;
}
