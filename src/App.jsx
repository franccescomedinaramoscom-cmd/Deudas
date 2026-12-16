import React, { useEffect, useRef, useState } from 'react';
import { api, hasToken, json, monthLabel, setToken } from './api.js';
import LoginView from './components/LoginView.jsx';
import DashboardTab from './components/DashboardTab.jsx';
import CreditorsTab from './components/CreditorsTab.jsx';
import SettingsTab from './components/SettingsTab.jsx';
import AnalyticsTab from './components/AnalyticsTab.jsx';
import NotificationsModal from './components/NotificationsModal.jsx';
import { BellIcon, LogOutIcon } from './components/ui/Icons.jsx';

export default function App() {
  const [session, setSession] = useState(null);
  const [tab, setTab] = useState('Pendientes');
  const [alerts, setAlerts] = useState(false);
  const [busy, setBusy] = useState(hasToken);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [rows, setRows] = useState([]);
  const [date, setDate] = useState('');
  const request = useRef(0);

  function logout() {
    request.current++;
    setToken('');
    setSession(null);
    setTab('Pendientes');
    setDate('');
    setAlerts(false);
    setRows([]);
    setMessage('');
    setError('');
  }

  useEffect(() => {
    if (session) setTab(session.role === 'admin' ? 'Gráfico' : 'Pendientes');
  }, [session?.role]);

  async function refresh(period = date) {
    const id = ++request.current;
    const [account, debts] = await Promise.all([
      api('/api/session'), api('/api/debts' + (period ? '?date=' + period : ''))
    ]);
    if (id !== request.current) return;
    setSession(account);
    setDate(period);
    setRows(debts);
  }

  function reportError(err) {
    if (!hasToken()) logout();
    setError(err.message);
  }

  useEffect(() => {
    if (hasToken()) refresh().catch(reportError).finally(() => setBusy(false));
  }, []);

  useEffect(() => {
    if (!session || busy) return;
    const reload = () => {
      if (!document.hidden) refresh().catch(reportError);
    };
    window.addEventListener('focus', reload);
    const timer = setInterval(reload, 30000);
    return () => {
      window.removeEventListener('focus', reload);
      clearInterval(timer);
    };
  }, [session, busy, date]);

  async function run(action, { reload = true, period = date } = {}) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await action();
      if (result?.message) setMessage(result.message);
      if (reload) await refresh(result?.period ?? period);
    } catch (err) {
      reportError(err);
      if (hasToken() && reload) await refresh().catch(reportError);
    } finally {
      setBusy(false);
    }
  }

  function login(body) {
    run(async () => {
      const { token } = await api('/api/login', json('POST', body));
      setToken(token);
    });
  }

  function exportReport(period) {
    run(async () => {
      const result = await api('/api/report/' + period + '/email', json('POST'));
      const count = result.count === 1 ? '1 pago' : result.count + ' pagos';
      return { message: 'PDF de ' + monthLabel(period) + ' aceptado para envío al gerente · ' + count };
    }, { reload: false });
  }

  if (!session) return <LoginView onLogin={login} busy={busy} error={error} />;

  const admin = session.role === 'admin';
  const tabs = admin ? ['Gráfico', 'Configuración'] : ['Pendientes', 'Acreedores'];
  const props = { session, busy, run, error, clearError: () => setError(''), exportReport };
  return (
    <>
      <header className="top">
        <div className="wrap toolbar">
          <div className="brand"><img src="/icon.svg" alt="" />Deudas</div>
          <nav aria-label="Principal">{tabs.map(item =>
            <button key={item} className={tab === item ? 'active' : ''} disabled={busy}
              aria-current={tab === item ? 'page' : undefined} onClick={() => {
                setError('');
                setMessage('');
                setTab(item);
                refresh('').catch(reportError);
              }}>{item}</button>
          )}</nav>
          <div className="account">
            <span title={session.email}>{admin ? 'Gerente' : 'Asistente'}</span>
            <button className="btn btn-ghost" onClick={() => setAlerts(true)} aria-label="Avisos del dispositivo" title="Avisos del dispositivo">
              <BellIcon size={20} /><span>Avisos</span>
            </button>
            <button className="btn btn-ghost" disabled={busy} onClick={logout} aria-label="Cerrar sesión" title="Cerrar sesión">
              <LogOutIcon size={19} />
            </button>
          </div>
        </div>
      </header>
      <main className={'wrap content' + (admin ? ' manager' : '')}>
        {message && <div className="notice" role="status">{message}</div>}
        {error && <div className="error" role="alert">{error}</div>}
        {!admin && tab === 'Pendientes' && <DashboardTab {...props} rows={rows} date={date}
          selectDate={period => run(() => refresh(period), { reload: false })} />}
        {!admin && tab === 'Acreedores' && <CreditorsTab {...props} />}
        {tab === 'Gráfico' && <AnalyticsTab {...props} />}
        {tab === 'Configuración' && <SettingsTab {...props} />}
      </main>
      {alerts && <NotificationsModal onClose={() => setAlerts(false)} />}
    </>
  );
}
