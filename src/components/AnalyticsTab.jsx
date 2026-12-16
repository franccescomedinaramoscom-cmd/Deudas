import React, { useEffect, useRef, useState } from 'react';
import { api, dateLabel, money, monthLabel } from '../api.js';
import { CalendarIcon, CloseIcon, MailIcon } from './ui/Icons.jsx';

const shortMonth = value => monthLabel(value, true).slice(0, 3);
const numeric = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 });

function amountLabel(cents) {
  const amount = cents / 100;
  if (amount < 100000) return numeric.format(amount);
  const [divisor, unit] = amount >= 1e9 ? [1e9, ' mil M'] : amount >= 1e6 ? [1e6, ' M'] : [1e3, ' mil'];
  return numeric.format(Number((amount / divisor).toPrecision(3))) + unit;
}

// El paso se calcula en céntimos para distinguir incluso importes menores a S/ 1.
function scale(months) {
  const max = Math.max(...months.map(m => m.total_cents));
  if (!max) return [0];
  const base = 10 ** Math.max(0, Math.floor(Math.log10(max / 4)));
  const step = [1, 2, 2.5, 3, 4, 5, 6, 8, 10].map(n => Math.ceil(n * base)).find(n => n * 4 >= max);
  return [4, 3, 2, 1, 0].map(i => i * step);
}

function Totals({ total, paid }) {
  return <dl className="chart-totals">
    <div><dt>Total</dt><dd>{money(total)}</dd></div>
    <div><dt className="key-pending">Pendiente</dt><dd>{money(total - paid)}</dd></div>
    <div><dt className="key-paid">Pagado</dt><dd>{money(paid)}</dd></div>
  </dl>;
}

function MonthlyChart({ date, months, selected, onSelect, selectedBar }) {
  const axis = scale(months);
  const sum = months.reduce((total, m) => total + m.total_cents, 0);
  const paid = months.reduce((total, m) => total + m.paid_cents, 0);
  return <section className="panel chart-panel" aria-label="Totales del periodo">
    <Totals total={sum} paid={paid} />
    <div className="plot">
      <div className="axis" aria-hidden="true">{axis.map(tick =>
        <span key={tick}>{amountLabel(tick)}</span>)}</div>
      <div className="bars" style={{ gridTemplateColumns: "repeat(" + months.length + ", minmax(0, 1fr))" }} role="group" aria-label="Deudas por vencimiento en soles">
        {months.map(({ month, total_cents: total, paid_cents: paid }, i) => {
          const active = selected === month;
          const label = date ? dateLabel(date) : shortMonth(month);
          const description = [date ? label : monthLabel(month), money(total), 'Pendiente ' + money(total - paid), 'Pagado ' + money(paid)];
          const newYear = i > 0 && month.endsWith('-01');
          return <button className={'bar' + (newYear ? ' new-year' : '')} key={month} ref={active ? selectedBar : null}
            title={description.join('\n')} aria-label={description.join(', ')}
            aria-expanded={active} aria-controls={active ? 'month-detail' : undefined}
            onClick={() => onSelect(active ? null : month)}>
            {total > 0 && <>
              <span className="column" style={{ height: total / axis[0] * 100 + '%' }}>
                <span style={{ height: paid / total * 100 + '%' }} />
              </span>
              <strong style={{ bottom: total / axis[0] * 100 + '%' }}>{amountLabel(total)}</strong>
            </>}
            <span className="tick">{date ? label : <>{label[0]}<span>{label.slice(1)}</span></>}</span>
          </button>;
        })}
      </div>
    </div>
  </section>;
}

function MonthDetail({ date, month, session, busy, exportReport, onClose }) {
  const [days, setDays] = useState(null);
  const [error, setError] = useState('');
  const heading = useRef(null);
  const selected = month.month;
  const title = date ? dateLabel(date) : monthLabel(selected);
  useEffect(() => {
    heading.current.scrollIntoView({ block: 'nearest' });
  }, []);
  useEffect(() => {
    let current = true;
    api('/api/chart/' + selected + (date ? '?date=' + date : '')).then(rows => {
      if (!current) return;
      setError('');
      setDays(rows);
    }).catch(e => current && setError(e.message));
    return () => { current = false; };
  }, [selected, session, date]);

  return <section className="panel month-detail" id="month-detail" aria-label={title}>
    <div className="month-head" ref={heading}>
      <h2 aria-live="polite">{title}</h2>
      {!date && <button className="btn export" disabled={busy || !session.hasEmail || !session.mailReady}
        title={'Enviar al gerente los pagos de ' + title}
        onClick={() => exportReport(selected)}><MailIcon />Enviar PDF</button>}
      <button className="btn btn-ghost" aria-label="Cerrar detalle" onClick={onClose}><CloseIcon /></button>
    </div>
    {month.count ? <Totals total={month.total_cents} paid={month.paid_cents} /> : <p className="hint">Sin deudas.</p>}
    {error ? <p className="error" role="alert">{error}</p> : !days ? <p role="status">Cargando…</p> :
      days.length > 0 && <table className="month-table">
        <caption>Pendientes de {title}</caption>
        <thead><tr><th>Vencimiento</th><th>Acreedor</th><th>Responsable</th><th>Importe pendiente</th></tr></thead>
        {days.map(day => <tbody key={day.due_date}>
          {day.debts.map((debt, index) => <tr key={debt.id}>
            {index === 0 && <th scope="rowgroup" rowSpan={day.count}>{dateLabel(day.due_date)}</th>}
            <td>{debt.creditor_name}{debt.status === 'processing' && <small>Pago en proceso</small>}</td>
            <td>{debt.assigned_role === 'admin' ? 'Gerente' : 'Asistente'}</td>
            <td>{money(debt.amount_cents)}</td>
          </tr>)}
        </tbody>)}
      </table>}
  </section>;
}

export default function AnalyticsTab({ session, busy, exportReport }) {
  const [months, setMonths] = useState(null);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState('');
  const [year, setYear] = useState('');
  const centerYear = Number(year || session.today.slice(0, 4));
  const [date, setDate] = useState('');
  function filter(nextYear, nextDate = '') {
    setYear(nextYear);
    setDate(nextDate);
    if (year === nextYear && date === nextDate) return;
    setMonths(null);
    setSelected(nextDate ? nextDate.slice(0, 7) : null);
  }
  const selectedBar = useRef(null);

  useEffect(() => {
    let current = true;
    const query = date ? '?date=' + date : year ? '?year=' + year : '';
    api('/api/chart' + query).then(rows => {
      if (!current) return;
      setError('');
      setMonths(rows);
      setSelected(previous => rows.some(row => row.month === previous) ? previous : null);
    }).catch(e => current && setError(e.message));
    return () => { current = false; };
  }, [session, year, date]);

  const month = months?.find(m => m.month === selected);
  function closeDetail() {
    selectedBar.current?.focus();
    setSelected(null);
  }

  return <div className="analytics" onKeyDown={event => {
    if (month && event.key === 'Escape') closeDetail();
  }}>
    <div className="page-head">
      <h1>Deudas por vencimiento</h1>
      <div className="period">
        <CalendarIcon size={17} />
        <select aria-label="Año de vencimiento" value={year} onChange={e => filter(e.target.value)}>
          <option value="">Últimos 12 meses</option>
          {Array.from({ length: 21 }, (_, i) => centerYear - 10 + i).filter(y => y >= 1000 && y <= 9999)
            .map(y => <option key={y}>{y}</option>)}
        </select>
        <input type="date" aria-label="Día de vencimiento" min={(year || '1000') + '-01-01'} max={(year || '9999') + '-12-31'}
          value={date} onChange={e => {
            const day = e.target.value;
            if (e.target.validity.valid) filter(day.slice(0, 4) || year, day);
          }} />
        {date && <button title="Ver todo el año" aria-label="Ver todo el año" onClick={() => filter(year)}><CloseIcon size={16} /></button>}
      </div>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {!months && !error && <p role="status">Cargando…</p>}
    {months && <MonthlyChart date={date} months={months} selected={selected} onSelect={setSelected} selectedBar={selectedBar} />}
    {month && <MonthDetail date={date} key={selected} month={month} session={session} busy={busy}
      exportReport={exportReport} onClose={closeDetail} />}
  </div>;
}
