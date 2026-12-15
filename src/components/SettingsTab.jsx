import React from 'react';
import { api, json } from '../api.js';
import { CreditCardIcon, MailIcon, PlusIcon } from './ui/Icons.jsx';

export default function SettingsTab({ session, busy, run }) {
  const sandbox = session.paymentMode === 'sandbox';
  const { card } = session;

  function registerCard() {
    run(async () => {
      await api('/api/card', json('POST'));
      return { message: 'Tarjeta lista para pagar a proveedores.' };
    });
  }

  function addSupplier(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    run(async () => {
      await api('/api/creditors', json('POST', body));
      form.reset();
      return { message: 'Proveedor registrado. Sus deudas pendientes ya admiten pago directo.' };
    });
  }

  function saveEmail(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    run(async () => {
      await api('/api/settings/manager-email', json('PUT', body));
      return { message: 'Correo del gerente guardado.' };
    });
  }

  return (
    <>
      <div className="page-head"><h1>Configuración</h1></div>
      <div className="settings">
        <div className="stack">
          <section className="panel padded stack">
            <h2><CreditCardIcon size={21} />Tarjeta para proveedores</h2>
            {card ? (
              <div className="saved-card">
                <strong>{card.brand} ···· {card.last4}</strong>
                <span>{card.gateway_mode === 'sandbox' ? 'Tarjeta de prueba de Stripe' : 'Simulación sin cargos'}</span>
              </div>
            ) : (
              <>
                <p className="hint">Actívala una sola vez para todas las deudas de proveedores. La tarjeta queda fija y no mueve dinero real.</p>
                <button className="btn btn-primary" disabled={busy} onClick={registerCard}>
                  {sandbox ? 'Vincular tarjeta de prueba de Stripe' : 'Activar Visa simulada ···· 4242'}
                </button>
              </>
            )}
          </section>
          <form className="panel padded stack" onSubmit={saveEmail}>
            <h2><MailIcon size={21} />Reporte mensual</h2>
            <label>Correo del gerente
              <input name="email" type="email" defaultValue={session.managerEmail} placeholder="gerente@ejemplo.com" required />
            </label>
            <button className="btn" disabled={busy}>Guardar correo</button>
          </form>
        </div>
        <section className="panel padded stack">
          <h2>Proveedores con pago directo</h2>
          <p className="hint">Registra el nombre una sola vez. Las deudas con ese nombre se podrán pagar con la tarjeta. El proveedor queda registrado de forma permanente.</p>
          <form className="stack" onSubmit={addSupplier}>
            <label>Nombre del proveedor
              <input name="name" placeholder="Por ejemplo, BCP" required />
            </label>
            {sandbox && <label>Cuenta de prueba de Stripe
              <input name="stripe_destination" placeholder={session.hasDestination ? 'Usar cuenta predeterminada' : 'acct_…'}
                required={!session.hasDestination} />
            </label>}
            <button className="btn" disabled={busy}><PlusIcon />Agregar proveedor</button>
          </form>
          {session.suppliers.length > 0 &&
            <ul className="plain-list">{session.suppliers.map(name => <li key={name}>{name}</li>)}</ul>}
        </section>
      </div>
    </>
  );
}
