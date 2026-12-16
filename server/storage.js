import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
import { resolve, basename } from 'node:path';

export function storage(env = process.env) {
  const storageKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const usesSecretApiKey = /^sb_secret_[A-Za-z0-9_-]+$/.test(storageKey);
  const remote = Boolean(env.SUPABASE_URL && storageKey);
  if (env.NODE_ENV === 'production' && !remote) {
    throw new Error('Configura Supabase Storage');
  }
  const dir = resolve(env.LOCAL_VOUCHERS_DIR || 'data/vouchers-final');
  const base = (env.SUPABASE_URL || '').replace(/\/$/, '') + '/storage/v1/object/vouchers/';
  const headers = usesSecretApiKey
    ? { apikey: storageKey }
    : { Authorization: 'Bearer ' + storageKey, apikey: storageKey };

  return {
    put: async (path, bytes, mime) => {
      if (!/^[\w-]+\.(pdf|png|jpg|bin)$/.test(path)) throw new Error('Nombre de archivo inválido');
      if (remote) {
        const r = await fetch(base + path, {
          method: 'POST',
          headers: { ...headers, 'Content-Type': mime, 'x-upsert': 'false' },
          body: bytes
        });
        if (!r.ok) throw new Error('No se pudo guardar el comprobante');
        return;
      }
      await mkdir(dir, { recursive: true });
      await writeFile(resolve(dir, path), bytes, { flag: 'wx' });
    },
    get: async path => {
      if (!/^[\w-]+\.(pdf|png|jpg|bin)$/.test(path)) throw new Error('Archivo inválido');
      if (!remote) return readFile(resolve(dir, path));
      const response = await fetch(base.replace('/object/', '/object/authenticated/') + path, { headers });
      if (!response.ok) throw new Error('No se pudo recuperar el documento.');
      return Buffer.from(await response.arrayBuffer());
    },
    remove: async (path) => {
      if (!path || !/^[\w-]+\.(pdf|png|jpg|bin)$/.test(path)) return;
      if (remote) {
        await fetch(base.slice(0, -1), {
          method: 'DELETE',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefixes: [path] })
        }).catch(() => {});
        return;
      }
      await unlink(resolve(dir, path)).catch(() => {});
    }
  };
}

export function voucherType(buffer) {
  if (buffer.subarray(0, 5).toString() === '%PDF-') return ['pdf', 'application/pdf'];
  if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return ['png', 'image/png'];
  if (buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return ['jpg', 'image/jpeg'];
  throw Object.assign(new Error('Adjunta un voucher PDF, JPG o PNG.'), { statusCode: 400 });
}

export function sanitizeFilename(name, fallbackExt = 'pdf') {
  const base = basename(String(name || '')).replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_{2,}/g, '_');
  const trimmed = base.replace(/^\.+/, '').slice(0, 100);
  if (!trimmed || !/\.(pdf|png|jpe?g)$/i.test(trimmed)) {
    const stem = (trimmed || 'comprobante').replace(/\.+$/, '').slice(0, 80) || 'comprobante';
    return `${stem}.${fallbackExt}`;
  }
  return trimmed;
}
