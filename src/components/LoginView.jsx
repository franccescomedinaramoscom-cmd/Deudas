import React from 'react';

export default function LoginView({ onLogin, busy, error, mode }) {
  return (
    <main className="login">
      <section className="panel stack">
        <div className="brand"><img src="/icon.svg" alt="" />Deudas</div>
        <div>
          <h1>Inicia sesión</h1>
          <p className="hint">Consulta las deudas pendientes y registra pagos.</p>
        </div>
        <form className="stack" onSubmit={event => {
          event.preventDefault();
          onLogin(Object.fromEntries(new FormData(event.currentTarget)));
        }}>
          <label>Usuario
            <select name="username" autoComplete="username">
              <option value="asistente">Asistente</option>
              <option value="admin">Gerente</option>
            </select>
          </label>
          <label>Contraseña
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Ingresando…' : 'Ingresar'}</button>
        </form>
        {mode && <span className="hint">{mode === 'sandbox' ? 'Tarjeta de prueba de Stripe' : 'Pagos con tarjeta simulados'}</span>}
      </section>
    </main>
  );
}
