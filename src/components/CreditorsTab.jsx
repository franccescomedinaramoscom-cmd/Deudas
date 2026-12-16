import React from 'react';
import { api, json } from '../api.js';
import { PlusIcon } from './ui/Icons.jsx';

function CreditorForm({ busy, run }) {
  function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = new FormData(form).get('name');
    run(async () => {
      const saved = await api('/api/creditors', json('POST', { name }));
      form.reset();
      return { message: 'Acreedor registrado. ' + saved.name };
    });
  }
  return <form className="stack" onSubmit={save}>
    <label>Nombre del acreedor<input name="name" required placeholder="Persona, empresa o entidad" /></label>
    <button className="btn btn-primary" disabled={busy}><PlusIcon />Guardar acreedor</button>
  </form>;
}

export default function CreditorsTab({ session, busy, run }) {
  return <>
    <div className="page-head"><h1>Acreedores</h1></div>
    <div className="settings">
      <section className="panel padded stack">
        <h2>Nuevo acreedor</h2>
        <CreditorForm busy={busy} run={run} />
      </section>
      <section className="panel padded stack">
        <h2>Acreedores registrados</h2>
        {session.creditors.length ? <ul className="plain-list">
          {session.creditors.map(c => <li key={c.name}><span>{c.name}</span>
            <small>{c.category === 'supplier' ? 'Proveedor' : 'Servicio'}</small>
          </li>)}
        </ul> : <p className="hint">Todavía no hay acreedores.</p>}
        <p className="hint">El gerente habilita el pago en un clic desde Configuración → Pago a proveedores.</p>
      </section>
    </div>
  </>;
}
