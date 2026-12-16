import React, { useLayoutEffect, useRef } from 'react';
import { dateLabel, monthLabel } from '../api.js';

export default function DueDateCalendar({ today, selected, month, days, onMonth, onDay, onClose, error }) {
  const grid = useRef(null);
  const pendingFocus = useRef(null);
  const [year, number] = month.split('-').map(Number);
  const offset = (new Date(Date.UTC(year, number - 1, 1)).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const tabDay = [selected, today].find(d => d?.startsWith(month)) || month + '-01';

  useLayoutEffect(() => {
    if (pendingFocus.current) {
      grid.current.querySelector('[data-date="' + pendingFocus.current + '"]')?.focus();
      pendingFocus.current = null;
    }
  }, [month]);

  function move(delta) {
    const value = new Date(Date.UTC(year, number - 1 + delta, 1)).toISOString().slice(0, 7);
    onMonth(value);
  }

  function onKeyDown(event) {
    if (event.key === 'Escape') return onClose();
    const day = event.target.dataset.date;
    const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!day || !delta) return;
    event.preventDefault();
    const next = new Date(Date.UTC(year, number - 1, Number(day.slice(-2)) + delta)).toISOString().slice(0, 10);
    if (next.startsWith(month)) {
      grid.current.querySelector('[data-date="' + next + '"]').focus();
    } else {
      pendingFocus.current = next;
      onMonth(next.slice(0, 7));
    }
  }

  return <aside id="due-calendar" className="panel calendar" aria-label="Calendario de vencimientos" onKeyDown={onKeyDown}>
    <div className="cal-head">
      <button aria-label="Mes anterior" onClick={() => move(-1)}>‹</button>
      <h2 aria-live="polite">{monthLabel(month)}</h2>
      <button aria-label="Mes siguiente" onClick={() => move(1)}>›</button>
    </div>
    <div className="days" ref={grid}>
      {['Lu','Ma','Mi','Ju','Vi','Sá','Do'].map(label => <span key={label}>{label}</span>)}
      {Array.from({ length: count }, (_, index) => {
        const date = month + '-' + String(index + 1).padStart(2, '0');
        const due = days[date] || 0;
        const status = !due ? '' : date < today ? 'late' : 'due';
        const state = date < today ? 'vencida' : 'pendiente';
        const info = dateLabel(date) + (due ? ', ' + due + ' ' + state + (due === 1 ? '' : 's') : '');
        return <button key={date} data-date={date} aria-label={info} title={info} aria-pressed={date === selected}
          tabIndex={date === tabDay ? 0 : -1}
          aria-current={date === today ? 'date' : undefined} className={status}
          style={index === 0 ? { gridColumnStart: offset + 1 } : undefined}
          onClick={() => onDay(date)}>{index + 1}</button>;
      })}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </aside>;
}
