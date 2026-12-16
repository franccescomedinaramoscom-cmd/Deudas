import React from 'react';
import { CreditCardIcon, FileTextIcon } from './ui/Icons.jsx';

export default function DebtPayment({ debt, session, busy, open, pay }) {
  const processing = debt.status === 'processing';
  const direct = debt.category === 'supplier' && session.hasCard;
  const payByCard = direct || processing;
  const Icon = payByCard ? CreditCardIcon : FileTextIcon;
  const label = processing ? 'Verificar pago' : direct ? 'Pagar con tarjeta' : 'Pagar';

  return <div className="pay-options">
    <button className={session.role === 'admin' ? 'btn btn-primary' : 'entry-pay'}
      disabled={busy} onClick={event => {
        if (event.detail > 1) return;
        if (payByCard) pay(debt);
        else open(debt);
      }}>
      <Icon size={17} />{label}
    </button>
    {direct && !processing &&
      <button className="voucher-option" disabled={busy} onClick={() => open(debt)}>Adjuntar voucher</button>}
  </div>;
}
