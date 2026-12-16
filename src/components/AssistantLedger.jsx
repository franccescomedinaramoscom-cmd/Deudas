import React from 'react';
import { money } from '../api.js';
import { AlertCircleIcon, ChevronRightIcon, ClockIcon } from './ui/Icons.jsx';
import DebtPayment from './DebtPayment.jsx';

const longDate = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
});

function DueStatus({ debt, today }) {
  if (debt.status === 'processing') {
    return <span className="due-tag processing"><ClockIcon />En proceso</span>;
  }
  if (debt.due_date < today) {
    return <span className="due-tag late"><AlertCircleIcon size={14} />Vencido</span>;
  }
  if (debt.due_date === today) {
    return <span className="due-tag today"><ClockIcon />Vence hoy</span>;
  }
  return <span className="due-tag upcoming"><ClockIcon />Por vencer</span>;
}

function DebtRow({ debt, session, busy, open, pay }) {
  const delegated = debt.assigned_role === 'admin';
  const processing = debt.status === 'processing';
  const supplier = debt.category === 'supplier';
  const category = supplier ? 'Proveedores' : debt.debt_category === 'rent' ? 'Alquiler' : 'Servicios';
  const concept = debt.description || debt.creditor_name;
  const detail = () => open({ ...debt, viewOnly: true });

  return <tr className="pending-entry">
    <th scope="row">
      <button className="entry-title" onClick={detail}>
        <strong>{concept}</strong>
        {debt.description ? <span>{debt.creditor_name}</span> : debt.invoice_name && <span>Ver sustento</span>}
      </button>
    </th>
    <td className="entry-category">{category}</td>
    <td className="entry-money">{money(debt.amount_cents)}</td>
    <td className="entry-status">
      <DueStatus debt={debt} today={session.today} />
      {!processing && !delegated && <small>
        {supplier && session.hasCard ? 'Pago en un clic' : 'Voucher requerido'}
      </small>}
    </td>
    <td className="entry-actions">
      <div>
        {delegated ? <span>Asignada al gerente</span> :
          <DebtPayment debt={debt} session={session} busy={busy} open={open} pay={pay} />}
        <button className="entry-detail" onClick={detail} aria-label={'Ver detalle de ' + concept}>
          <ChevronRightIcon />
        </button>
      </div>
    </td>
  </tr>;
}

export default function AssistantLedger({ rows, date, clearDate, ...actions }) {
  const days = new Map();
  if (date) days.set(date, []);
  for (const debt of rows) {
    if (!days.has(debt.due_date)) days.set(debt.due_date, []);
    days.get(debt.due_date).push(debt);
  }
  if (!days.size) return <p className="panel assistant-ledger empty">Sin deudas pendientes.</p>;

  return <section className="panel assistant-ledger">
    <table aria-label="Deudas pendientes por vencimiento">
      <thead><tr>
        <th scope="col">Concepto</th>
        <th scope="col">Categoría</th>
        <th scope="col" className="entry-money">Monto / pendiente</th>
        <th scope="col">Estado</th>
        <th scope="col" aria-label="Acciones" />
      </tr></thead>
      {[...days.keys()].sort().map(day => <tbody key={day}>
        <tr><th className="entry-date" scope="rowgroup" colSpan={5}>
          <time dateTime={day}>{longDate.format(new Date(day))}</time>
          {date && <button className="reset-day" aria-label="Quitar filtro de fecha"
            disabled={actions.busy} onClick={clearDate}>×</button>}
        </th></tr>
        {days.get(day).map(debt => <DebtRow key={debt.id} debt={debt} {...actions} />)}
        {!days.get(day).length && <tr><td className="empty" colSpan={5}>Sin pagos pendientes para esta fecha.</td></tr>}
      </tbody>)}
    </table>
  </section>;
}
