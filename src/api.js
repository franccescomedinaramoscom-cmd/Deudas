const key = 'deudas-final-token';
export const setToken = token => token ? sessionStorage.setItem(key, token) : sessionStorage.removeItem(key);
export const hasToken = () => !!sessionStorage.getItem(key);
export const json = (method, body = {}) => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
});

export async function api(path, options = {}, binary = false) {
  const headers = new Headers(options.headers);
  if (hasToken()) headers.set('Authorization', 'Bearer ' + sessionStorage.getItem(key));
  let response;
  try {
    response = await fetch(path, { ...options, headers });
  } catch {
    throw new Error('No se pudo conectar con el servidor.');
  }
  if (binary && response.ok) return response.blob();
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    if (response.status === 401) setToken('');
    throw new Error(data?.error || 'Servidor no disponible. Vuelve a intentarlo.');
  }
  return data;
}

const soles = new Intl.NumberFormat('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = cents => 'S/ ' + soles.format(cents / 100);
export const dateLabel = date => date.split('-').reverse().join('/');
export function monthLabel(value, short = false) {
  const label = new Date(value + '-01T12:00:00Z').toLocaleDateString('es-PE', {
    month: short ? 'short' : 'long', year: 'numeric', timeZone: 'America/Lima'
  });
  return label[0].toUpperCase() + label.slice(1);
}
