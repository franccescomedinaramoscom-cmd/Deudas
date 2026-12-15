import React, { useState } from 'react';
import { api, json, dateLabel, money, monthLabel } from '../api.js';
import Modal from './ui/Modal.jsx';
import { CheckCircleIcon, MailIcon, PlusIcon, CreditCardIcon, FileTextIcon } from './ui/Icons.jsx';

export default function DashboardTab({ rows, session, month, selectMonth, busy, run, error, clearError, exportReport }) {
  const [dialog, setDialog] = useState(null);
  const current = session.today.slice(0, 7);
  const period = month || current;
  const total = rows.reduce((sum, debt) => sum + debt.amount_cents, 0);

  function open(value) {
    clearError();
    setDialog(value);
  }

  function create(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    run(async () => {
      const debt = await api('/api/debts', json('POST', data));
      setDialog(null);
      const due = debt.due_date.slice(0, 7);
      return { period: due > current || month ? due : '' };
    });
  }

  function voucher(event) {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    run(async () => {
      await api('/api/debts/' + dialog.id + '/manual', { method: 'POST', body });
      setDialog(null);
      return { message: 'Pago registrado con voucher. Se incluirá en el reporte de ' + monthLabel(current) + '.' };
    });
  }

  function pay(debt) {
    run(async () => {
      const result = await api('/api/debts/' + debt.id + '/pay-supplier', json('POST'));
      return { message: result.mode === 'sandbox' ? 'Stripe confirmó el pago de prueba.' : 'Pago simulado registrado.' };
    });
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Deudas pendientes</h1>
          <p className="hint">{month ? 'Vencimientos de ' + monthLabel(month) : monthLabel(current) + ' y meses anteriores'}</p>
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={() => open('new')}><PlusIcon size={19} />Nueva deuda</button>
      </div>

      <section className="panel ledger">
        <div className="summary">
          <div>
            <span className="hint">Total pendiente · {rows.length} {rows.length === 1 ? 'deuda' : 'deudas'}</span>
            <strong className="amount">{money(total)}</strong>
          </div>
          <div className="filters">
            {month && <button className="btn btn-ghost" disabled={busy}
              onClick={() => selectMonth('')}>Volver al inicio</button>}
            <label>Ver por mes
              <input type="month" value={month} disabled={busy} onChange={e => selectMonth(e.target.value)} />
            </label>
          </div>
        </div>
        {rows.length === 0 ? (
          <div className="empty">
            <CheckCircleIcon size={36} />
            <h2>Sin deudas pendientes</h2>
            <p>Agrega una deuda o consulta otro mes.</p>
          </div>
        ) : (
          <div className="debt-list">
            <div className="debt-row headings" aria-hidden="true">
              <span>Nombre</span><span>Vencimiento</span><span>Monto</span><span>Pago</span>
            </div>
            {rows.map(d => (
              <article className="debt-row" key={d.id}>
                <strong>{d.creditor_name}</strong>
                <span className={d.due_date < session.today ? 'overdue' : ''}>
                  <span className="mobile-label">Vence </span>{dateLabel(d.due_date)}
                  {d.due_date < session.today && <small>Vencida</small>}
                </span>
                <strong className="num">{money(d.amount_cents)}</strong>
                {d.category === 'supplier' ? (
                  session.hasCard ? <button className="btn btn-pay" disabled={busy} onClick={() => pay(d)}>
                    <CreditCardIcon size={18} />{d.status === 'processing' ? 'Verificar pago' : 'Pagar'}
                  </button> : <span className="hint">Falta la tarjeta del gerente</span>
                ) : <button className="btn" disabled={busy} onClick={() => open(d)}>
                  <FileTextIcon size={18} />Adjuntar voucher
                </button>}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="panel export-row">
        <div>
          <h2>Reporte de pagos · {monthLabel(period)}</h2>
          <p className="hint">{!session.hasEmail ? 'El gerente debe registrar su correo en Configuración.'
            : !session.mailReady ? 'Falta conectar el servicio de correo.'
            : 'Envía al gerente el PDF de las deudas pagadas en este mes.'}</p>
        </div>
        <button className="btn" disabled={busy || !session.hasEmail || !session.mailReady} onClick={() => exportReport(period)}>
          <MailIcon size={19} />Exportar PDF
        </button>
      </section>

      {dialog === 'new' && (
        <Modal title="Nueva deuda" busy={busy} errorText={error} onClose={() => open(null)}>
          <form className="stack" onSubmit={create}>
            <label>Nombre
              <input name="creditor_name" list="suppliers" placeholder="SUNAT, BCP o una persona" required autoComplete="off" />
            </label>
            <datalist id="suppliers">{session.suppliers.map(name => <option key={name} value={name} />)}</datalist>
            <label>Monto en soles
              <input name="amount" inputMode="decimal" placeholder="10,00" required />
            </label>
            <label>Fecha de vencimiento
              <input type="date" name="due_date" defaultValue={month && month !== current ? month + '-01' : session.today} required />
            </label>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar deuda'}</button>
          </form>
        </Modal>
      )}
      {dialog?.id && (
        <Modal title="Registrar pago" subtitle={dialog.creditor_name + ' · ' + money(dialog.amount_cents)}
          busy={busy} errorText={error} onClose={() => open(null)}>
          <form className="stack" onSubmit={voucher}>
            <label>Voucher de pago
              <input name="voucher" type="file" accept="image/jpeg,image/png,application/pdf" required />
              <span className="hint">JPG, PNG o PDF de hasta 5 MB</span>
            </label>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Marcar como pagada'}</button>
          </form>
        </Modal>
      )}
    </>
  );
}
