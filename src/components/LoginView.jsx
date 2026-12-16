import React from 'react';

export default function LoginView({ onLogin, busy, error }) {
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
          <label>Correo o usuario
            <input name="username" autoComplete="username" autoCapitalize="none"
              spellCheck={false} placeholder="nombre@ejemplo.com" required />
          </label>
          <label>Contraseña
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Ingresando…' : 'Ingresar'}</button>
        </form>
      </section>
    </main>
  );
}
