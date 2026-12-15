import React, { useEffect, useRef, useState } from 'react';
import { api, dateLabel, money, monthLabel } from '../api.js';
import { MailIcon } from './ui/Icons.jsx';

export default function AnalyticsTab({ session, busy, exportReport }) {
  const detail = useRef(null);
  const bars = useRef(null);
  const [months, setMonths] = useState([]);
  const [selected, setSelected] = useState(session.today.slice(0, 7));
  const [details, setDetails] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    api('/api/chart').then(rows => {
      if (!current) return;
      setMonths(rows);
      if (!rows.some(row => row.month === selected)) setSelected(rows.at(-1).month);
    }).catch(e => current && setError(e.message));
    return () => { current = false; };
  }, [session]);

  useEffect(() => {
    let current = true;
    setDetails(null);
    setError('');
    api('/api/chart/' + selected).then(rows => {
      if (current) setDetails(rows);
    }).catch(e => current && setError(e.message));
    return () => { current = false; };
  }, [selected, session]);

  const max = Math.max(...months.map(m => m.total_cents), 100);
  const unit = 10 ** Math.floor(Math.log10(max / 4));
  const step = Math.ceil(max / (4 * unit)) * unit;
  const sum = months.reduce((total, m) => total + m.total_cents, 0);
  const compact = new Intl.NumberFormat('es-PE', { notation: 'compact', maximumFractionDigits: 1 });
  const month = months.find(m => m.month === selected);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Deudas de los últimos 12 meses</h1>
          <p className="hint">Cada barra suma las deudas por fecha de vencimiento. Elige un mes para ver el detalle.</p>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="analytics">
        <section className="panel padded" ref={bars}>
          <div className="chart-head">
            <div><h2>Total del periodo</h2><strong className="amount">{money(sum)}</strong></div>
            <div className="legend"><span>Pendiente</span><span>Pagado</span></div>
          </div>
          <div className="chart-scroll" ref={node => {
            if (node && !node.dataset.ready && months.length) {
              node.scrollLeft = node.scrollWidth;
              node.dataset.ready = 'true';
            }
          }}>
          <div className="plot" style={{minWidth: 70 + 12 * Math.max(60, (max / 100).toFixed(2).length * 8 + 24)}}>
          <div className="axis" aria-hidden="true">{[4,3,2,1,0].map(i =>
            <span key={i}>{compact.format(step * i / 100)}</span>)}</div>
          <div className="bars" role="group" aria-label="Deudas por vencimiento en soles">
            {months.map(m => (
              <button className="bar" key={m.month} title={monthLabel(m.month) + ' · ' + money(m.total_cents)}
                aria-label={monthLabel(m.month) + ', ' + money(m.total_cents)} aria-pressed={selected === m.month}
                onClick={() => {
                  setSelected(m.month);
                  detail.current?.scrollIntoView({ block: 'nearest' });
                }}>
                <span className="column" style={{height: (25 * m.total_cents / step) + '%'}}>
                  <strong>{money(m.total_cents).slice(3).replace(/\.00$/, '')}</strong>
                  <span style={{height: (100 * m.paid_cents / (m.total_cents || 1)) + '%'}} />
                </span>
                <span className="tick">{monthLabel(m.month, true).slice(0,3)}<small>{m.month.slice(0,4)}</small></span>
              </button>
            ))}
          </div></div></div>
        </section>
        {month && (
          <section className="panel padded stack breakdown" aria-live="polite" ref={detail}>
            <button className="btn btn-ghost back-chart" onClick={() => bars.current?.scrollIntoView()}>Volver al gráfico</button>
            <h2>{monthLabel(selected)}</h2>
            <div>
              <p className="hint">{month.count === 1 ? '1 deuda' : month.count + ' deudas'} en total</p>
              <strong className="amount">{money(month.total_cents)}</strong>
            </div>
            <dl>
              <div><dt>Pagado</dt><dd>{money(month.paid_cents)}</dd></div>
              <div><dt>Pendiente</dt><dd>{money(month.total_cents - month.paid_cents)}</dd></div>
            </dl>
            <h3>Deudas pendientes</h3>
            {!details && !error && <p role="status">Cargando…</p>}
            {details?.length === 0 && <p className="hint">Sin pendientes en este mes.</p>}
            {details?.length > 0 && <ul className="plain-list">{details.map(d =>
              <li key={d.id}><span>{d.creditor_name}<small>{dateLabel(d.due_date)}</small></span><strong className="num">{money(d.amount_cents)}</strong></li>
            )}</ul>}
            <p className="hint">Las pagadas se detallan en el PDF del mes en que se pagaron.</p>
            <button className="btn" disabled={busy || !session.hasEmail || !session.mailReady} onClick={() => exportReport(selected)}>
              <MailIcon size={18} />Exportar pagos de {monthLabel(selected)}
            </button>
          </section>
        )}
      </div>
    </>
  );
}
