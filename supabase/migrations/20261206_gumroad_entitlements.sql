-- Saldo Positivo Digital: direitos de acesso aos produtos Gumroad Plus
-- Migração aditiva: não altera nem substitui schema.sql ou migrações anteriores.
-- Executar uma única vez no SQL Editor do Supabase depois de rever o conteúdo.

create table if not exists public.product_entitlements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  purchaser_email text not null,
  provider text not null default 'gumroad' check (provider = 'gumroad'),
  provider_product_id text not null,
  purchase_type text not null check (purchase_type in ('subscription', 'lifetime')),
  external_key text not null unique,
  subscription_id text,
  source_sale_id text,
  status text not null default 'active'
    check (status in ('active', 'cancelled', 'expired', 'refunded', 'disputed')),
  valid_until timestamptz,
  cancel_at_period_end boolean not null default false,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists product_entitlements_user_status_idx
  on public.product_entitlements(user_id, status);

create index if not exists product_entitlements_email_idx
  on public.product_entitlements(lower(purchaser_email));

create index if not exists product_entitlements_subscription_idx
  on public.product_entitlements(subscription_id)
  where subscription_id is not null;

create table if not exists public.gumroad_webhook_events (
  id bigint generated always as identity primary key,
  resource_name text not null,
  external_event_key text not null,
  payload jsonb not null default '{}'::jsonb,
  processed_at timestamptz not null default now(),
  unique(resource_name, external_event_key)
);

alter table public.product_entitlements enable row level security;
alter table public.gumroad_webhook_events enable row level security;

drop policy if exists "Users can view their own product entitlements"
  on public.product_entitlements;
create policy "Users can view their own product entitlements"
  on public.product_entitlements
  for select to authenticated
  using ((select auth.uid()) = user_id);

-- Não há políticas de escrita para utilizadores. Apenas a Edge Function,
-- com a service_role guardada nos secrets do Supabase, pode inserir/alterar direitos.

create or replace function public.claim_gumroad_entitlements()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_count integer := 0;
begin
  if v_user_id is null or v_email = '' then
    raise exception 'Inicia sessão com o mesmo e-mail usado na compra da Gumroad.';
  end if;

  update public.product_entitlements
     set user_id = v_user_id,
         updated_at = now()
   where user_id is null
     and lower(trim(purchaser_email)) = v_email
     and status = 'active';

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.claim_gumroad_entitlements() from public;
revoke all on function public.claim_gumroad_entitlements() from anon;
grant execute on function public.claim_gumroad_entitlements() to authenticated;

comment on table public.product_entitlements is
  'Direitos de acesso confirmados no servidor após validação da compra Gumroad.';
comment on table public.gumroad_webhook_events is
  'Registo idempotente dos eventos Gumroad recebidos e processados pela Edge Function.';
