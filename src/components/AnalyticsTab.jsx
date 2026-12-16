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

function debtCount(count) {
  return count + (count === 1 ? ' deuda' : ' deudas');
}

function shareLabel(percent) {
  if (percent > 0 && percent < 1) return '<1%';
  if (percent > 99 && percent < 100) return '>99%';
  return Math.round(percent) + '%';
}

function PaymentSplit({ total, paid, status, onSelect, period }) {
  const pending = total - paid;
  const exact = paid / total * 100;
  const paidShare = exact >= 1 && exact <= 99 ? Math.round(exact) : exact;
  return <>
    {pending > 0 && <button className="segment pending" style={{ flexGrow: pending }}
      aria-label={period + ', pendientes ' + money(pending)} aria-pressed={status === 'pending'} onClick={() => onSelect('pending')}
      title={'Pendiente · ' + money(pending)}>
      <span>{shareLabel(100 - paidShare)}</span>
    </button>}
    {paid > 0 && <button className="segment paid" style={{ flexGrow: paid }}
      aria-label={period + ', pagadas ' + money(paid)} aria-pressed={status === 'paid'} onClick={() => onSelect('paid')}
      title={'Pagado · ' + money(paid)}>
      <span>{shareLabel(paidShare)}</span>
    </button>}
  </>;
}

function MonthlyChart({ date, months, period, selected, status, onSelect, selectedBar }) {
  const visibleMonths = months.map(month => ({
    ...month,
    total_cents: status === 'paid' ? month.paid_cents : status === 'pending' ? month.total_cents - month.paid_cents : month.total_cents,
    paid_cents: status === 'pending' ? 0 : month.paid_cents
  }));
  const axis = scale(visibleMonths);
  return <section className="panel chart-panel" aria-label="Totales del periodo">
    <div className="chart-filter" role="group" aria-label="Filtrar deudas por estado">
      <button aria-pressed={!status} onClick={() => onSelect(null, null)}>Todas</button>
      <button aria-pressed={status === 'pending'} onClick={() => onSelect(period.month, 'pending')}>Pendientes</button>
      <button aria-pressed={status === 'paid'} onClick={() => onSelect(period.month, 'paid')}>Pagadas</button>
    </div>
    <p className="chart-filter-total">{status === 'paid' ? 'Total pagado' : status === 'pending' ? 'Total pendiente' : 'Total'} <strong>{money(status === 'paid' ? period.paid_cents : status === 'pending' ? period.total_cents - period.paid_cents : period.total_cents)}</strong></p>
    <div className="plot">
      <div className="axis" aria-hidden="true">{axis.map(tick =>
        <span key={tick}>{amountLabel(tick)}</span>)}</div>
      <div className="bars" style={{ gridTemplateColumns: "repeat(" + months.length + ", minmax(0, 1fr))" }} role="group" aria-label="Deudas por vencimiento en soles">
        {visibleMonths.map(({ month, total_cents: total, paid_cents: paid }, i) => {
          const active = selected === month;
          const label = date ? dateLabel(date) : shortMonth(month);
          const description = [date ? label : monthLabel(month), money(total), 'Pendiente ' + money(total - paid), 'Pagado ' + money(paid)];
          const newYear = i > 0 && month.endsWith('-01');
          return <div className={'bar' + (newYear ? ' new-year' : '')} key={month} data-active={active}>
            <button className="month-trigger" ref={active ? selectedBar : null}
              title={description.join('\n')} aria-label={description.join(', ')}
              aria-expanded={active} aria-controls={active ? 'month-detail' : undefined}
              onClick={() => onSelect(active ? null : month, total && total === paid ? 'paid' : 'pending')}>
              <span className="tick">{date ? label : <>{label[0]}<span>{label.slice(1)}</span></>}</span>
            </button>
            {total > 0 && <>
              <span className="column" style={{ height: total / axis[0] * 100 + '%' }}>
                <PaymentSplit total={total} paid={paid} period={description[0]} status={active ? status : null}
                  onSelect={state => onSelect(month, state)} />
              </span>
              <strong style={{ bottom: total / axis[0] * 100 + '%' }}>{amountLabel(total)}</strong>
            </>}
          </div>;
        })}
      </div>
    </div>
  </section>;
}

function MonthDetail({ date, month, status, onSelect, session, busy, exportReport, onClose }) {
  const [result, setResult] = useState(null);
  const heading = useRef(null);
  const title = month.title || monthLabel(month.month);
  const paid = status === 'paid';
  const query = new URLSearchParams({ status });
  if (date) query.set('date', date);
  if (month.from) query.set('from', month.from);
  const path = '/api/chart/' + (month.to || month.month) + '?' + query;
  const { days, error } = result?.path === path ? result : {};
  const count = days?.reduce((sum, day) => sum + day.count, 0);
  useEffect(() => {
    heading.current.scrollIntoView({ block: 'nearest' });
  }, [status]);
  useEffect(() => {
    let current = true;
    api(path).then(rows => {
      if (current) setResult({ path, days: rows });
    }).catch(e => current && setResult({ path, error: e.message }));
    return () => { current = false; };
  }, [path, session]);

  return <section className="panel month-detail" id="month-detail" aria-label={title}>
    <div className="month-head" ref={heading}>
      <h2 aria-live="polite">{title}</h2>
      {!date && !month.from && <button className="btn export" disabled={busy || !session.hasEmail || !session.mailReady}
        title={'Enviar al gerente los pagos de ' + title}
        onClick={() => exportReport(month.month)}><MailIcon />Enviar PDF</button>}
      <button className="btn btn-ghost" aria-label="Cerrar detalle" onClick={onClose}><CloseIcon /></button>
    </div>
    {month.count ? <>
      <div className="chart-filter" role="group" aria-label="Estado del detalle">
        <button aria-pressed={!paid} onClick={() => onSelect('pending')}>Pendientes</button>
        <button aria-pressed={paid} onClick={() => onSelect('paid')}>Pagadas</button>
      </div>
      <p className="chart-filter-total">{paid ? 'Total pagado' : 'Total pendiente'} <strong>{money(paid ? month.paid_cents : month.total_cents - month.paid_cents)}</strong>
        {count != null && <span>{debtCount(count)}</span>}</p>
    </> : <p className="hint">Sin deudas.</p>}
    {error ? <p className="error" role="alert">{error}</p> : !days ? <p role="status">Cargando…</p> :
      days.length > 0 ? <table className="month-table">
        <caption aria-live="polite">{paid ? 'Deudas pagadas' : 'Deudas pendientes'}</caption>
        <thead><tr><th>Vencimiento</th><th>Acreedor</th><th>Responsable</th><th>{paid ? 'Importe pagado' : 'Importe pendiente'}</th></tr></thead>
        {days.map(day => <tbody key={day.due_date}>
          {day.debts.map((debt, index) => <tr key={debt.id}>
            {index === 0 && <th scope="rowgroup" rowSpan={day.count}>{dateLabel(day.due_date)}</th>}
            <td>{debt.creditor_name}{debt.status === 'processing' && <small>Pago en proceso</small>}
              {debt.effective_paid_date && <small>Pagada el {dateLabel(debt.effective_paid_date)}</small>}</td>
            <td>{debt.assigned_role === 'admin' ? 'Gerente' : 'Asistente'}</td>
            <td>{money(debt.amount_cents)}</td>
          </tr>)}
        </tbody>)}
      </table> : month.count > 0 && <p className="hint settled">
        {paid ? 'No hay deudas pagadas en este periodo.' : 'Todas las deudas de este periodo están pagadas.'}</p>}
  </section>;
}

export default function AnalyticsTab({ session, busy, exportReport }) {
  const [months, setMonths] = useState(null);
  const [selected, setSelected] = useState(null);
  const [status, setStatus] = useState(null);
  function select(month, state) {
    setSelected(month);
    setStatus(state);
  }
  const [error, setError] = useState('');
  const [year, setYear] = useState('');
  const centerYear = Number(year || session.today.slice(0, 4));
  const [date, setDate] = useState('');
  function filter(nextYear, nextDate = '') {
    setYear(nextYear);
    setDate(nextDate);
    if (year === nextYear && date === nextDate) return;
    setMonths(null);
    select(nextDate ? nextDate.slice(0, 7) : status ? 'period' : null, status);
  }
  const selectedBar = useRef(null);

  useEffect(() => {
    let current = true;
    const query = date ? '?date=' + date : year ? '?year=' + year : '';
    api('/api/chart' + query).then(rows => {
      if (!current) return;
      setError('');
      setMonths(rows);
      setSelected(previous => previous === 'period' || rows.some(row => row.month === previous) ? previous : null);
    }).catch(e => current && setError(e.message));
    return () => { current = false; };
  }, [session, year, date]);

  const period = months && (date ? { ...months[0], title: dateLabel(date) } : {
    month: 'period', from: months[0].month, to: months.at(-1).month,
    title: year || monthLabel(months[0].month) + ' – ' + monthLabel(months.at(-1).month),
    total_cents: months.reduce((sum, m) => sum + m.total_cents, 0),
    paid_cents: months.reduce((sum, m) => sum + m.paid_cents, 0),
    count: months.reduce((sum, m) => sum + m.count, 0)
  });
  const month = selected === 'period' || (date && selected) ? period : months?.find(m => m.month === selected);
  const state = status || (month?.count && month.total_cents === month.paid_cents ? 'paid' : 'pending');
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
    {months && <MonthlyChart date={date} months={months} period={period} selected={selected} status={status}
      onSelect={select} selectedBar={selectedBar} />}
    {month && <MonthDetail date={date} key={selected} month={month} status={state} onSelect={setStatus} session={session} busy={busy}
      exportReport={exportReport} onClose={closeDetail} />}
  </div>;
}
