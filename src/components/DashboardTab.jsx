import React, { useEffect, useRef, useState } from 'react';
import { api, json, dateLabel, monthLabel, money } from '../api.js';
import Modal from './ui/Modal.jsx';
import { CreditorForm } from './CreditorsTab.jsx';
import DueDateCalendar from './DueDateCalendar.jsx';
import { CalendarIcon, MailIcon, PlusIcon, FileTextIcon } from './ui/Icons.jsx';

function Support({ debt }) {
  const [url, setUrl] = useState('');
  const [type, setType] = useState('');
  const [failure, setFailure] = useState('');
  useEffect(() => {
    if (!debt.invoice_name) return;
    let live = true;
    let link;
    api('/api/debts/' + debt.id + '/support', {}, true).then(async blob => {
      const bytes = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
      if (!live) return;
      const magic = String.fromCharCode(...bytes);
      const mime = magic.startsWith('%PDF-') ? 'application/pdf'
        : magic.startsWith('\x89PNG') ? 'image/png'
        : magic.startsWith('\xff\xd8\xff') ? 'image/jpeg'
        : magic.startsWith('GIF8') ? 'image/gif' : 'application/octet-stream';
      link = URL.createObjectURL(blob.slice(0, blob.size, mime));
      setUrl(link);
      setType(mime);
    }).catch(e => live && setFailure(e.message));
    return () => {
      live = false;
      if (link) URL.revokeObjectURL(link);
    };
  }, [debt]);
  if (!debt.invoice_name) return <p>Registro anterior sin sustento.</p>;
  return <section className="support stack">
    <h3>Documento de sustento</h3>
    {failure ? <p className="error">{failure}</p> : !url ? <p>Cargando documento…</p> :
      <>
        <a href={url} download={debt.invoice_name}>Descargar {debt.invoice_name}</a>
        {type.startsWith('image/') && <img src={url} alt="Sustento de la deuda" />}
        {type === 'application/pdf' && <iframe src={url} title="Documento de sustento" />}
      </>}
  </section>;
}

export default function DashboardTab({ rows, session, date, selectDate, busy, run, error, clearError, exportReport }) {
  const today = session.today;
  const currentMonth = today.slice(0, 7);
  const trigger = useRef(null);
  const [showCalendar, setShowCalendar] = useState(false);
  const [hasVoucher, setHasVoucher] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [reportMonth, setReportMonth] = useState(null);
  const month = reportMonth ?? (date || today).slice(0, 7);
  const [days, setDays] = useState({});
  const [calendarError, setCalendarError] = useState('');
  const [creditor, setCreditor] = useState('');
  const admin = session.role === 'admin';
  const groups = date ? [['Vencimiento · ' + dateLabel(date), rows]] : [
    ['Vencen hoy · ' + dateLabel(today), rows.filter(d => d.due_date === today)],
    ['Vencidas', rows.filter(d => d.due_date < today)],
    ['Por vencer este mes', rows.filter(d => d.due_date > today)]
  ].filter(([, items]) => items.length);

  useEffect(() => {
    if (!showCalendar) return;
    let live = true;
    setCalendarError('');
    setDays({});
    api('/api/debts/calendar?month=' + month).then(value => {
      if (live) setDays(value);
    }).catch(e => live && setCalendarError(e.message));
    return () => { live = false; };
  }, [month, rows, showCalendar]);

  function closeCalendar() {
    setShowCalendar(false);
    trigger.current?.focus();
  }

  function filterDay(day) {
    closeCalendar();
    setReportMonth(null);
    selectDate(day);
  }

  function open(value) {
    clearError();
    if (value === 'new') setCreditor('');
    setHasVoucher(false);
    setDialog(value);
  }

  function create(event) {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    run(async () => {
      const debt = await api('/api/debts', {method:'POST', body});
      setDialog(null);
      setShowCalendar(false);
      setReportMonth(null);
      const period = debt.due_date.slice(0, 7) > currentMonth ? debt.due_date : '';
      return { period, message: 'Deuda registrada para ' + debt.creditor_name + '.' };
    });
  }

  function voucher(event) {
    event.preventDefault();
    const body = new FormData(event.currentTarget);
    run(async () => {
      await api('/api/debts/' + dialog.id + '/manual', { method: 'POST', body });
      setDialog(null);
      return { message: 'Pago registrado con voucher.' };
    });
  }

  function pay(debt) {
    run(async () => {
      await api('/api/debts/' + debt.id + '/pay-supplier', json('POST'));
      setDialog(null);
      return { message: 'Pago registrado con tarjeta.' };
    });
  }

  function group(title, items) {
    const total = items.reduce((sum, d) => sum + d.amount_cents, 0);
    return <section className="panel ledger" key={title}>
      <div className="summary">
        <div><h2>{title}{date && <button className="reset-day" aria-label="Quitar filtro de fecha"
          title="Quitar filtro de fecha" disabled={busy} onClick={() => filterDay('')}>×</button>}</h2>
          <p className="hint">{items.length} {items.length === 1 ? 'deuda' : 'deudas'}</p>
        </div>
        <strong className="amount">{money(total)}</strong>
      </div>
      {!items.length && <p className="empty">Sin pagos pendientes para esta fecha.</p>}
      {items.map(d => {
        const delegated = !admin && d.assigned_role === 'admin';
        return <article key={d.id} className="daily-row">
          <div><strong>{d.creditor_name}</strong>
            {!date && d.due_date < today && <small className="overdue">Venció el {dateLabel(d.due_date)}</small>}
            {!date && d.due_date > today && <small>Vence el {dateLabel(d.due_date)}</small>}
            {d.invoice_name && <button className="support-link" onClick={() => open({ ...d, viewOnly:true })}>
              <FileTextIcon />Ver sustento</button>}
          </div>
          <strong className="num">{money(d.amount_cents)}</strong>
          {delegated ? <span className="assigned">Asignada al gerente</span> :
            <div className="pay-options">
              <button className="btn btn-primary" disabled={busy} onClick={() => d.status === 'processing' ? pay(d) : open(d)}>
                {d.status === 'processing' ? 'Verificar pago' : 'Pagar'}</button>
            </div>}
        </article>;
      })}
    </section>;
  }

  return <>
    <div className="page-head daily-head">
      <h1>{admin ? 'Mis pagos pendientes' : 'Deudas pendientes'}</h1>
    </div>
    <div className="actions">
      {admin ? <input type="month" aria-label="Mes del reporte" value={month} onChange={e => setReportMonth(e.target.value)} /> :
        <button className="btn calendar-toggle" ref={trigger} aria-expanded={showCalendar}
          aria-controls={showCalendar ? 'due-calendar' : undefined}
          aria-label={'Calendario de vencimientos y mes del reporte, ' + monthLabel(month)}
          onKeyDown={event => {
            if (event.key === 'Escape') closeCalendar();
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setShowCalendar(true);
              requestAnimationFrame(() => document.querySelector('#due-calendar [tabindex="0"]')?.focus());
            }
          }}
          onClick={() => setShowCalendar(!showCalendar)}>
          <CalendarIcon size={18} />{monthLabel(month)}
        </button>}
      <button className="btn export" disabled={busy || !month || !session.hasEmail || !session.mailReady}
        title={month ? 'Enviar al gerente los pagos de ' + monthLabel(month) : 'Selecciona un mes'}
        onClick={() => exportReport(month)}><MailIcon />Enviar PDF</button>
      {!admin && <button className="btn btn-primary" disabled={busy} onClick={() => open('new')}><PlusIcon />Nueva deuda</button>}
    </div>
    {(!session.hasEmail || !session.mailReady) && <p className="hint">Falta configurar el correo del reporte.</p>}
    <div className="ledger-layout">
      {showCalendar && <DueDateCalendar today={today} selected={date} month={month} days={days}
        onMonth={setReportMonth} onDay={filterDay} onClose={closeCalendar} error={calendarError} />}
      <div className="stack">
        {groups.map(([title, items]) => group(title, items))}
        {!groups.length && <p className="panel empty">Sin deudas pendientes.</p>}
      </div>
    </div>
    {dialog === 'new' && !admin && <Modal title="Nueva deuda" busy={busy} errorText={error} onClose={() => open(null)}>
      {creditor === null && <button className="support-link" onClick={() => setCreditor('')}>Volver a la lista</button>}
      {!session.creditors.length || creditor === null ? <CreditorForm busy={busy} run={run} onSaved={setCreditor} /> : null}
      <form className="stack" hidden={!session.creditors.length || creditor === null} onSubmit={create}>
        <label>Acreedor<select name="creditor_name" required value={creditor ?? ''} onChange={e => setCreditor(e.target.value)}>
          <option value="" disabled>Selecciona un acreedor</option>
          {session.creditors.map(c => <option key={c.name}>{c.name}</option>)}
        </select></label>
        <button type="button" className="support-link" onClick={() => setCreditor(null)}>+ Nuevo acreedor</button>
        <label>Monto en soles<input name="amount" inputMode="decimal" placeholder="10,00" required /></label>
        <label>Fecha de vencimiento<input type="date" name="due_date" defaultValue={date || today} required /></label>
        <label>¿Quién paga?<select name="assigned_role" defaultValue="user">
          <option value="user">Asistente</option><option value="admin">Gerente</option>
        </select></label>
        <label>Documento de sustento<input type="file" name="support" required />
          <span className="hint">Cualquier formato, hasta 5 MB</span>
        </label>
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar deuda'}</button>
      </form>
    </Modal>}
    {dialog?.id && <Modal title={dialog.viewOnly ? 'Detalle de la deuda' : 'Registrar pago'}
      subtitle={dialog.creditor_name + ' · ' + money(dialog.amount_cents)}
      busy={busy} errorText={error} onClose={() => open(null)} wide>
      <div className="stack">
        {!dialog.viewOnly && <form className="stack" onSubmit={voucher}>
          <label>Voucher de pago<input name="voucher" type="file" onChange={e => setHasVoucher(!!e.target.files.length)} accept="image/jpeg,image/png,application/pdf" required />
            <span className="hint">JPG, PNG o PDF de hasta 5 MB</span></label>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Registrar pago con voucher'}</button>
        </form>}
        {!dialog.viewOnly && dialog.category === 'supplier' && session.hasCard &&
          <button className="btn" disabled={busy || hasVoucher} onClick={() => pay(dialog)}>Registrar con tarjeta sin voucher</button>}
        <Support debt={dialog} />
      </div>
    </Modal>}
  </>;
}
