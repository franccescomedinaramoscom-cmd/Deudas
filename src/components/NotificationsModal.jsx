import React, { useEffect, useState } from 'react';
import Modal from './ui/Modal.jsx';
import { api, json } from '../api.js';

const activatedKey = 'deudas-final-avisos';

export default function NotificationsModal({ onClose }) {
  const [nativeEnabled, setNativeEnabled] = useState(false);
  const [windows, setWindows] = useState(false);
  const [key, setKey] = useState('');
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function prepare() {
      const config = await api('/api/push/key');
      if (config.windows && config.native) {
        setWindows(true);
        setNativeEnabled(true);
        return;
      }
      if (config.windows) setWindows(true);
      if (!window.isSecureContext || !navigator.serviceWorker || !window.PushManager || !window.Notification) {
        throw new Error('Usa Chrome o Edge desde HTTPS o localhost para activar los avisos.');
      }

      if (!config.enabled || !config.key) throw new Error('Faltan las claves de Web Push en el servidor.');
      const registration = await navigator.serviceWorker.getRegistration('/');
      const sub = await registration?.pushManager.getSubscription();
      setActive(Boolean(sub && Notification.permission === 'granted' && localStorage.getItem(activatedKey) === config.key));
      setKey(config.key);
    }
    prepare().catch(e => setError(e.message)).finally(() => setBusy(false));
  }, []);

  async function run(action) {
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function activate() {
    if (await Notification.requestPermission() !== 'granted') {
      throw new Error('Permite las notificaciones en la configuración del sitio y vuelve a intentarlo.');
    }
    await navigator.serviceWorker.register('/sw.js');
    const registration = await navigator.serviceWorker.ready;
    const manager = registration.pushManager;
    const bytes = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
    const applicationServerKey = Uint8Array.from(bytes, c => c.charCodeAt(0));
    let sub = await manager.getSubscription();
    if (sub && new Uint8Array(sub.options.applicationServerKey).toString() !== applicationServerKey.toString()) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await manager.subscribe({ userVisibleOnly: true, applicationServerKey });
    await api('/api/push/subscribe', json('POST', sub.toJSON()));
    localStorage.setItem(activatedKey, key);
    setActive(true);
  }

  async function deactivate() {
    const registration = await navigator.serviceWorker.ready;
    const sub = await registration.pushManager.getSubscription();
    if (sub) {
      await api('/api/push/subscribe', json('DELETE', { endpoint: sub.endpoint }));
      await sub.unsubscribe();
    }
    localStorage.removeItem(activatedKey);
    setActive(false);
  }

  async function testDevice() {
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification('Prueba de avisos · Deudas', {
      body: 'Este dispositivo puede mostrar notificaciones.',
      icon: '/icon-192.png',
      tag: 'deudas-prueba'
    });
  }

  return (
    <Modal title="Avisos del dispositivo" onClose={onClose} busy={busy}>
      <div className="stack">
        <p>Recibe un aviso en este equipo el día que vence cada deuda pendiente, incluso con la página cerrada.</p>
        {windows ? <p className="hint">Con el servidor local en marcha, Windows recibe los avisos mediante PowerShell incluso si cierras el navegador.</p> : <p className="hint">Permite las notificaciones del navegador en Windows y su ejecución en segundo plano.</p>}
        {windows && !active && <>
          <strong>{nativeEnabled ? 'Avisos de Windows activados' : 'Avisos de Windows desactivados'}</strong>
          <button className="btn" disabled={busy} onClick={() => run(async () => {
            await api('/api/push/windows', json('POST', {active: !nativeEnabled}));
            onClose();
          })}>{nativeEnabled ? 'Desactivar avisos de Windows' : 'Activar avisos de Windows'}</button>
        </>}
        {error && <p className="error" role="alert">{error}</p>}
        {busy && <p className="hint" role="status">Comprobando avisos…</p>}
        {!busy && key && (active ? (
          <>
            <strong role="status">Avisos activados en este dispositivo</strong>
            <button className="btn btn-primary" onClick={() => run(testDevice)}>Probar aviso local</button>
            <button className="btn" onClick={() => run(deactivate)}>Desactivar avisos</button>
          </>
        ) : (
          <button className="btn btn-primary" onClick={() => run(activate)}>{windows ? 'Usar Web Push en este navegador' : 'Activar avisos'}</button>
        ))}
      </div>
    </Modal>
  );
}
