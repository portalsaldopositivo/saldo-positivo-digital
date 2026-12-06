-- Saldo Positivo Digital: base segura para encomendas por transferência BAI
-- Executar no SQL Editor do Supabase antes de ligar o checkout ao portal.
-- Não contém IBAN, palavras-passe ou chaves secretas.

alter table public.products
  add column if not exists price_usd numeric(12,2)
    check (price_usd is null or price_usd >= 0),
  add column if not exists price_aoa numeric(12,2)
    check (price_aoa is null or price_aoa >= 0),
  add column if not exists gumroad_url text;

-- Registar o produto que já está publicado na Gumroad.
-- O preço local fica NULL até ser definido; por isso não pode ser comprado por IBAN ainda.
insert into public.products (
  slug, name, description, product_type, is_active,
  price_usd, price_aoa, gumroad_url
)
values (
  'planner-poupanca-inteligente',
  'Planner de Poupança Inteligente',
  'Planner digital de 41 páginas para planeamento e acompanhamento da poupança durante 12 meses.',
  'digital',
  true,
  4.99,
  null,
  'https://saldopositivo.gumroad.com/l/planner-poupanca-inteligente'
)
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  product_type = excluded.product_type,
  is_active = true,
  price_usd = excluded.price_usd,
  gumroad_url = excluded.gumroad_url;

-- Criar encomenda pendente para transferência bancária.
-- O cliente nunca escolhe o preço: este é lido diretamente do catálogo.
create or replace function public.create_bai_transfer_order(
  p_product_slug text,
  p_quantity integer default 1
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_product public.products%rowtype;
  v_order_id uuid;
  v_order_number text;
  v_total numeric(12,2);
begin
  if v_user_id is null then
    raise exception 'É necessário iniciar sessão para criar uma encomenda.';
  end if;

  if p_quantity is null or p_quantity < 1 or p_quantity > 10 then
    raise exception 'Quantidade inválida.';
  end if;

  select *
    into v_product
    from public.products
   where slug = p_product_slug
     and is_active = true
   limit 1;

  if not found then
    raise exception 'Produto indisponível.';
  end if;

  if v_product.price_aoa is null or v_product.price_aoa <= 0 then
    raise exception 'O preço em Kz deste produto ainda não está configurado.';
  end if;

  v_total := v_product.price_aoa * p_quantity;

  insert into public.orders (
    user_id, status, currency, subtotal, total, payment_provider
  )
  values (
    v_user_id, 'pending', 'AOA', v_total, v_total, 'bai_iban'
  )
  returning id, order_number
    into v_order_id, v_order_number;

  insert into public.order_items (
    order_id, product_id, item_name, quantity, unit_price
  )
  values (
    v_order_id, v_product.id, v_product.name, p_quantity, v_product.price_aoa
  );

  return jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'product', v_product.name,
    'quantity', p_quantity,
    'currency', 'AOA',
    'total', v_total,
    'status', 'pending',
    'payment_method', 'bai_iban'
  );
end;
$$;

-- Apenas utilizadores autenticados podem solicitar a criação de uma encomenda.
revoke all on function public.create_bai_transfer_order(text, integer) from public;
revoke all on function public.create_bai_transfer_order(text, integer) from anon;
grant execute on function public.create_bai_transfer_order(text, integer) to authenticated;

comment on function public.create_bai_transfer_order(text, integer)
is 'Cria uma encomenda pendente para transferência BAI usando o preço guardado no catálogo; não confirma nem liquida pagamentos.';
