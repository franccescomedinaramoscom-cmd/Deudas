import React, { useEffect, useState } from 'react';
import Modal from './ui/Modal.jsx';
import { api, json } from '../api.js';

function decodeKey(key) {
  const bytes = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bytes, c => c.charCodeAt(0));
}

function usesKey(sub, applicationServerKey) {
  return new Uint8Array(sub.options.applicationServerKey).toString() === applicationServerKey.toString();
}

export default function NotificationsModal({ onClose }) {
  const [nativeEnabled, setNativeEnabled] = useState(false);
  const [nativeOther, setNativeOther] = useState(false);
  const [windows, setWindows] = useState(false);
  const [key, setKey] = useState('');
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function prepare() {
      const config = await api('/api/push/key');
      setWindows(config.windows);
      setNativeEnabled(config.native);
      setNativeOther(config.nativeOther);
      if (config.native) return;
      if (!window.isSecureContext || !navigator.serviceWorker || !window.PushManager || !window.Notification) {
        throw new Error('Usa Chrome o Edge desde HTTPS o localhost para activar los avisos.');
      }

      if (!config.enabled || !config.key) throw new Error('Faltan las claves de Web Push en el servidor.');
      const registration = await navigator.serviceWorker.getRegistration('/');
      const sub = await registration?.pushManager.getSubscription();
      // La misma suscripción del navegador puede haber cambiado de responsable.
      if (sub && Notification.permission === 'granted' && usesKey(sub, decodeKey(config.key))) {
        const status = await api('/api/push/status', json('POST', { endpoint: sub.endpoint }));
        setActive(status.active);
      }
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
    const applicationServerKey = decodeKey(key);
    let sub = await manager.getSubscription();
    if (sub && !usesKey(sub, applicationServerKey)) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await manager.subscribe({ userVisibleOnly: true, applicationServerKey });
    await api('/api/push/subscribe', json('POST', sub.toJSON()));
    setActive(true);
  }

  async function deactivate() {
    const registration = await navigator.serviceWorker.ready;
    const sub = await registration.pushManager.getSubscription();
    if (sub) {
      const { removed } = await api('/api/push/subscribe', json('DELETE', { endpoint: sub.endpoint }));
      if (removed) await sub.unsubscribe();
    }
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
        <p>Recibe un aviso el día en que vence cada deuda a tu cargo, incluso con la página cerrada.</p>
        {windows && !active ? <p className="hint">Con el servidor local en marcha, Windows avisa a la última cuenta que inició sesión o activó los avisos.</p> : <p className="hint">Permite las notificaciones del navegador y su ejecución en segundo plano.</p>}
        {windows && !active && <>
          <strong>{nativeOther ? 'Windows avisa a otra cuenta' : nativeEnabled ? 'Avisos de Windows activados' : 'Avisos de Windows desactivados'}</strong>
          <button className="btn" disabled={busy} onClick={() => run(async () => {
            await api('/api/push/windows', json('POST', {active: !nativeEnabled}));
            onClose();
          })}>{nativeOther ? 'Usar Windows para mi cuenta' : nativeEnabled ? 'Desactivar avisos de Windows' : 'Activar avisos de Windows'}</button>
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
