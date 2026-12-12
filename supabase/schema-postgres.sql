BEGIN;
-- Ejecutar en un proyecto exclusivo DEUDAS. No borra datos.
create table if not exists debts (
 id text primary key, description text not null, supplier text not null default '',
 kind text not null check (kind in ('general','supplier')), amount_cents integer not null check(amount_cents > 0),
 due_date text not null, status text not null default 'pending' check(status in ('pending','processing','paid')),
 paid_at text, payment_method text, payment_ref text unique, voucher_path text,
 attempt_id text, provider_order text, checkout_url text, attempt_method text, created_at text not null
);
create index if not exists debts_status_date on debts(status,due_date);
create table if not exists methods (
 supplier text not null, method text not null check(method in ('card','wallet')),
 enabled integer not null check(enabled in (0,1)), primary key(supplier,method)
);
create table if not exists subscriptions (
 endpoint text primary key, payload text not null, owner text not null
);
create table if not exists notifications (
 debt_id text not null references debts(id), endpoint text not null, day text not null,
 primary key(debt_id,endpoint,day)
);

ALTER TABLE debts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE debts FROM anon, authenticated;
ALTER TABLE methods ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE methods FROM anon, authenticated;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE subscriptions FROM anon, authenticated;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE notifications FROM anon, authenticated;
COMMIT;
