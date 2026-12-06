-- Gestão segura de rascunhos de produtos.
-- Não altera nem publica produtos existentes.

create table if not exists public.admin_product_drafts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text,
  product_type text not null check (product_type in ('digital', 'service', 'tool', 'course')),
  price_usd numeric(12,2) check (price_usd is null or price_usd >= 0),
  price_aoa numeric(12,2) check (price_aoa is null or price_aoa >= 0),
  gumroad_url text,
  status text not null default 'draft'
    check (status in ('draft', 'pending_approval', 'approved', 'rejected')),
  review_note text,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (gumroad_url is null or gumroad_url ~ '^https://')
);

create index if not exists admin_product_drafts_status_created_idx
  on public.admin_product_drafts(status, created_at desc);

alter table public.admin_product_drafts enable row level security;
revoke all on public.admin_product_drafts from anon, authenticated;

comment on table public.admin_product_drafts is
  'Rascunhos administrativos de produtos. Não são visíveis na loja nem publicados automaticamente.';
