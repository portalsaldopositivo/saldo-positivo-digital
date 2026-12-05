-- Saldo Positivo Digital: estrutura inicial do backend
-- Executar no SQL Editor de um projeto Supabase novo.
-- Não inserir chaves secretas neste ficheiro nem no GitHub.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  country text,
  preferred_currency text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  description text,
  product_type text not null check (product_type in ('digital', 'service', 'tool', 'course')),
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  order_number text unique not null default ('SP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))),
  status text not null default 'pending' check (status in ('pending', 'paid', 'processing', 'completed', 'cancelled', 'refunded', 'failed')),
  currency text not null,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  total numeric(12,2) not null default 0 check (total >= 0),
  payment_provider text,
  provider_reference text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  item_name text not null,
  quantity integer not null default 1 check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  plan_code text not null check (plan_code in ('essencial', 'plus', 'premium')),
  status text not null default 'pending' check (status in ('pending', 'active', 'past_due', 'cancelled', 'expired')),
  billing_period text not null check (billing_period in ('monthly', 'annual')),
  currency text not null,
  current_period_start timestamptz,
  current_period_end timestamptz,
  provider text,
  provider_subscription_id text,
  created_at timestamptz not null default now()
);

create table if not exists public.service_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  order_id uuid references public.orders(id) on delete set null,
  service_type text not null,
  status text not null default 'received' check (status in ('received', 'in_progress', 'waiting_customer', 'delivered', 'cancelled')),
  customer_notes text,
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_user_created_idx on public.orders(user_id, created_at desc);
create index if not exists subscriptions_user_status_idx on public.subscriptions(user_id, status);
create index if not exists service_requests_user_created_idx on public.service_requests(user_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.subscriptions enable row level security;
alter table public.service_requests enable row level security;

drop policy if exists "Users can view their own profile" on public.profiles;
create policy "Users can view their own profile" on public.profiles
for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "Users can create their own profile" on public.profiles;
create policy "Users can create their own profile" on public.profiles
for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile" on public.profiles
for update to authenticated using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

drop policy if exists "Public can view active products" on public.products;
create policy "Public can view active products" on public.products
for select to anon, authenticated using (is_active = true);

drop policy if exists "Users can view their own orders" on public.orders;
create policy "Users can view their own orders" on public.orders
for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can view items from their own orders" on public.order_items;
create policy "Users can view items from their own orders" on public.order_items
for select to authenticated using (
  exists (
    select 1 from public.orders o
    where o.id = order_items.order_id and o.user_id = (select auth.uid())
  )
);

drop policy if exists "Users can view their own subscriptions" on public.subscriptions;
create policy "Users can view their own subscriptions" on public.subscriptions
for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can view their own service requests" on public.service_requests;
create policy "Users can view their own service requests" on public.service_requests
for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users can submit service requests" on public.service_requests;
create policy "Users can submit service requests" on public.service_requests
for insert to authenticated with check (
  (select auth.uid()) = user_id
  and order_id is null
  and status = 'received'
  and admin_notes is null
);

-- Importante:
-- Não existem políticas de INSERT/UPDATE para encomendas, itens ou assinaturas.
-- A criação/alteração destes registos será feita apenas por Edge Functions
-- após confirmação do pagamento pelo fornecedor (webhook verificado).
-- O acesso a ficheiros pagos deverá usar Storage privado e URLs assinadas.
