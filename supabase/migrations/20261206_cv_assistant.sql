-- Assistente de encomendas CV do Saldo Positivo
-- Executar no SQL Editor do Supabase. Não contém dados bancários nem segredos.

create table if not exists public.cv_orders (
  id uuid primary key default gen_random_uuid(),
  order_code text not null unique,
  template_code text not null,
  template_name text not null,
  category text not null check (category in ('professional','first')),
  price_aoa numeric(12,2) not null check (price_aoa > 0),
  customer_whatsapp text,
  status text not null default 'pending'
    check (status in ('pending','paid','delivered','cancelled')),
  delivery_code text unique,
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  delivered_at timestamptz
);

create index if not exists cv_orders_created_idx
  on public.cv_orders(created_at desc);
create index if not exists cv_orders_status_idx
  on public.cv_orders(status, created_at desc);

create table if not exists public.cv_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.cv_orders enable row level security;
alter table public.cv_admins enable row level security;

-- Sem acesso direto público. Só Edge Functions com service role podem ler/escrever encomendas.
revoke all on public.cv_orders from anon, authenticated;
revoke all on public.cv_admins from anon, authenticated;

comment on table public.cv_orders is
'Encomendas individuais de modelos premium de CV. A referência SP-CV identifica a encomenda, não o cliente.';
comment on table public.cv_admins is
'Lista de utilizadores autorizados a confirmar pagamentos CV. Inserir apenas o UUID da conta administradora autenticada.';
