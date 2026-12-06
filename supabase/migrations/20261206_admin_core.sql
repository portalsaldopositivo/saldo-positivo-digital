-- Núcleo administrativo unificado do Saldo Positivo Digital.
-- Migração aditiva: preserva CV, loja, Gumroad e tabelas existentes.
-- A autorização inicial é herdada dos administradores CV já aprovados.

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner','manager','support','finance')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

insert into public.admin_users(user_id, role, is_active)
select user_id, 'owner', true
from public.cv_admins
on conflict (user_id) do update
set role = 'owner', is_active = true;

create index if not exists admin_audit_log_created_idx
  on public.admin_audit_log(created_at desc);
create index if not exists admin_audit_log_actor_idx
  on public.admin_audit_log(actor_user_id, created_at desc);

alter table public.admin_users enable row level security;
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_users from anon, authenticated;
revoke all on public.admin_audit_log from anon, authenticated;

comment on table public.admin_users is
  'Acesso central à administração do portal. Gerido apenas por operações seguras no servidor.';
comment on table public.admin_audit_log is
  'Registo imutável de operações administrativas sensíveis realizadas pelo servidor.';
