import React, { useState } from 'react';
import { cardBrand } from '../card.js';
import { api, json } from '../api.js';
import { CreditCardIcon, MailIcon } from './ui/Icons.jsx';

function CardPreview({ data, destination }) {
  return <div className={'bank-card' + (destination ? ' destination' : '')}>
    <div className="card-line">
      <strong>{data.bank || (destination ? 'Banco de destino' : 'Banco de origen')}</strong>
      <span>{destination ? 'Destino' : 'Origen'}</span>
    </div>
    <div className="card-line">
      <svg viewBox="0 0 44 32" width="42" height="31" aria-hidden="true">
        <rect x="1" y="1" width="42" height="30" rx="6" fill="#ecd19b" />
        <path d="M13 1v8h18V1M1 10h12v12H1M13 31v-9h18v9M43 10H31v12h12M1 16h12m18 0h12" fill="none" stroke="#98733b"/>
      </svg>
      <b>{data.brand || '—'}</b>
    </div>
    <div className="card-number" aria-label={'Terminación ' + (data.last4 || 'sin configurar')}>
      •••• •••• •••• {data.last4?.padEnd(4,'•') || '••••'}
    </div>
    <div className="card-line">
      <div><span>Titular</span><strong>{data.holder || '—'}</strong></div>
      <div><span>Vence</span><strong>{data.expiry || 'MM/AA'}</strong></div>
    </div>
  </div>;
}

function CardPanel({ creditor, session, busy, run }) {
  const destination = !!creditor;
  const saved = destination ? creditor.card : session.card;
  const sandbox = session.paymentMode === 'sandbox';
  const [editing, setEditing] = useState(false);
  const initial = { holder: saved?.holder || '', bank: saved?.bank || '', expiry: saved?.expiry || '', brand: saved?.brand || '', last4: saved?.last4 || '' };
  const [draft, setDraft] = useState(initial);
  function updateNumber(event) {
    const digits = event.target.value.replace(/\D/g, '');
    setDraft({ ...draft, brand: cardBrand(digits), last4: digits.slice(-4) });
  }
  function update(event) {
    const { name, value } = event.target;
    setDraft({ ...draft, [name]: value });
  }
  function save(event) {
    event.preventDefault();
    const body = destination ? { ...draft, name: creditor.name } : sandbox ? {} : draft;
    run(async () => {
      await api(destination ? '/api/creditors/destination' : '/api/card', json('POST', body));
      setEditing(false);
      return { message: destination ? 'Tarjeta de destino guardada.' : 'Tarjeta del gerente guardada.' };
    });
  }
  const form = !saved || editing;
  return <>
    <CardPreview data={form ? draft : saved} destination={destination} />
    {!form && !sandbox && <button className="btn" onClick={() => { setDraft(initial); setEditing(true); }}>Editar tarjeta</button>}
    {form && <form className="stack" onSubmit={save} autoComplete="off">
      {(destination || !sandbox) && <>
        <label>Titular<input name="holder" value={draft.holder || ''} onChange={update} /></label>
        <label>Número de tarjeta<input inputMode="numeric" onChange={updateNumber}
          placeholder={saved?.last4 ? "•••• " + saved.last4 : "0000 0000 0000 0000"} autoComplete="off" />
          <span className="hint">Solo se guardan los últimos 4 dígitos.</span></label>
        <div className="card-fields">
          <label>Banco<input name="bank" placeholder="Ej. BCP" value={draft.bank || ''} onChange={update} /></label>
          <label>Vencimiento<input name="expiry" placeholder="MM/AA" value={draft.expiry || ''} onChange={update} /></label>
        </div>
      </>}
      {destination && sandbox && <label>Cuenta de Stripe
        <input name="stripe_destination" placeholder={session.hasDestination ? 'Usar cuenta predeterminada' : 'acct_…'}
          required={!session.hasDestination} onChange={update} />
      </label>}
      <button className="btn btn-primary" disabled={busy}>{sandbox && !destination ? 'Vincular tarjeta de Stripe' : 'Guardar tarjeta'}</button>
      {editing && <button className="btn" type="button" disabled={busy} onClick={() => setEditing(false)}>Cancelar</button>}
    </form>}
  </>;
}

export default function SettingsTab({ session, busy, run }) {
  const [selected, setSelected] = useState('');
  const creditor = session.creditors.find(c => c.name === selected) ||
    session.creditors.find(c => c.card) || session.creditors[0];
  const props = { session, busy, run };
  const supplier = creditor?.category === 'supplier';
  function changeSupplierStatus() {
    const name = creditor.name;
    run(async () => {
      await api('/api/creditors/supplier', json('PUT', { name, supplier: !supplier }));
      return { message: supplier ? name + ' se pagará con voucher.' : name + ' quedó registrado como proveedor.' };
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

  return <>
    <div className="page-head"><h1>Configuración</h1></div>
    <div className="settings">
      <section className="panel padded stack">
        <h2><CreditCardIcon size={21} />Tarjeta del gerente</h2>
        <CardPanel {...props} />
      </section>
      <section className="panel padded stack">
        <h2><CreditCardIcon size={21} />Pago a proveedores</h2>
        {creditor ? <>
          <label>Acreedor
            <select name="name" disabled={busy} value={creditor.name} onChange={e => setSelected(e.target.value)}>
              {session.creditors.map(c => <option value={c.name} key={c.name}>{c.name}{c.category === 'supplier' ? ' · Proveedor' : ''}</option>)}
            </select>
          </label>
          {session.paymentMode === 'sandbox' ? <CardPanel {...props} creditor={creditor} key={creditor.name} /> : <>
            <p className="hint">{supplier
              ? (session.hasCard ? 'Pago en un clic con la tarjeta del gerente.' : 'Guarda la tarjeta del gerente para habilitar el pago en un clic.')
              : 'Márcalo como proveedor para pagar sus deudas pendientes y futuras con la tarjeta del gerente.'}</p>
            <button className={supplier ? 'btn' : 'btn btn-primary'} disabled={busy} onClick={changeSupplierStatus}>
              {supplier ? 'Quitar de proveedores' : 'Marcar como proveedor'}
            </button>
            {supplier && <details key={creditor.name} className="destination-card">
              <summary>Tarjeta del acreedor (opcional)</summary>
              <div className="stack"><CardPanel {...props} creditor={creditor} /></div>
            </details>}
          </>}
        </> : <p className="hint">El asistente aún no ha registrado acreedores.</p>}
      </section>
      <form className="panel padded stack" onSubmit={saveEmail}>
        <h2><MailIcon size={21} />Reporte mensual</h2>
        <label>Correo del gerente
          <input name="email" type="email" defaultValue={session.managerEmail} placeholder="gerente@ejemplo.com" required />
        </label>
        <button className="btn" disabled={busy}>Guardar correo</button>
      </form>
    </div>
  </>;
}
