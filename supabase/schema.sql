-- Tablas del final. El filtro por cartera separa las filas de versiones anteriores.
CREATE TABLE IF NOT EXISTS creditors (
  id text PRIMARY KEY,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'supplier',
  portfolio text NOT NULL DEFAULT 'final',
  card_details text,
  stripe_destination text NOT NULL DEFAULT '',
  created_at text NOT NULL
);

CREATE TABLE IF NOT EXISTS debts (
  id text PRIMARY KEY,
  portfolio text NOT NULL DEFAULT 'final',
  creditor_id text REFERENCES creditors(id),
  creditor_name text NOT NULL,
  category text NOT NULL,
  description text NOT NULL DEFAULT '',
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  due_date text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','paid')),
  paid_at text,
  effective_paid_date text,
  payment_method text CHECK (payment_method IN ('card','voucher')),
  payment_ref text UNIQUE,
  payment_receipt text,
  attempt_id text,
  assigned_role text NOT NULL DEFAULT 'user',
  invoice_path text,
  invoice_name text,
  voucher_path text,
  voucher_name text,
  created_at text NOT NULL
);
CREATE INDEX IF NOT EXISTS debts_portfolio_status_date ON debts(portfolio, status, due_date);
CREATE INDEX IF NOT EXISTS debts_month_paid ON debts(portfolio, effective_paid_date);

CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value text NOT NULL,
  updated_at text NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  endpoint text PRIMARY KEY,
  payload text NOT NULL,
  owner text NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  debt_id text NOT NULL REFERENCES debts(id),
  endpoint text NOT NULL,
  day text NOT NULL,
  PRIMARY KEY(debt_id, endpoint, day)
);
