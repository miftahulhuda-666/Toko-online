-- Jalankan seluruh isi file ini di Supabase > SQL Editor.
create extension if not exists pgcrypto;

create table if not exists admins (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text unique not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text default '',
  price bigint not null check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  image_url text default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  order_code text unique not null,
  customer_name text not null,
  phone text not null,
  address text not null,
  payment_method text not null check (payment_method in ('TRANSFER','QRIS','COD')),
  payment_status text not null default 'PENDING'
    check (payment_status in ('PENDING','PAID','REJECTED')),
  order_status text not null default 'NEW'
    check (order_status in ('NEW','CONFIRMED','PROCESSING','SHIPPED','COMPLETED','CANCELLED')),
  subtotal bigint not null,
  shipping_cost bigint not null default 0,
  total bigint not null,
  proof_url text default '',
  notes text default '',
  created_at timestamptz not null default now()
);

create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  product_id uuid references products(id) on delete set null,
  product_name text not null,
  price bigint not null,
  quantity integer not null check (quantity > 0),
  line_total bigint not null
);

create table if not exists news (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  image_url text default '',
  published boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists gallery (
  id uuid primary key default gen_random_uuid(),
  title text default '',
  image_url text not null,
  created_at timestamptz not null default now()
);

-- Fungsi transaksi: stok dicek dan dikurangi secara atomik di database.
create or replace function place_order(
  p_customer_name text,
  p_phone text,
  p_address text,
  p_payment_method text,
  p_shipping_cost bigint,
  p_notes text,
  p_items jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_id uuid;
  v_code text;
  v_subtotal bigint := 0;
  v_total bigint;
  v_item jsonb;
  v_product products%rowtype;
  v_qty integer;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Keranjang kosong';
  end if;
  if p_payment_method not in ('TRANSFER','QRIS','COD') then
    raise exception 'Metode pembayaran tidak valid';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    if v_qty < 1 or v_qty > 50 then raise exception 'Jumlah produk tidak valid'; end if;
    select * into v_product from products
      where id = (v_item->>'product_id')::uuid and active = true
      for update;
    if not found then raise exception 'Produk tidak ditemukan'; end if;
    if v_product.stock < v_qty then raise exception 'Stok produk tidak mencukupi: %', v_product.name; end if;
    v_subtotal := v_subtotal + (v_product.price * v_qty);
  end loop;

  v_total := v_subtotal + greatest(coalesce(p_shipping_cost,0),0);
  v_code := 'MR-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(encode(gen_random_bytes(4),'hex'),1,8));

  insert into orders(order_code,customer_name,phone,address,payment_method,subtotal,shipping_cost,total,notes)
  values(v_code,p_customer_name,p_phone,p_address,p_payment_method,v_subtotal,
         greatest(coalesce(p_shipping_cost,0),0),v_total,coalesce(p_notes,''))
  returning id into v_order_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::integer;
    select * into v_product from products
      where id = (v_item->>'product_id')::uuid and active = true
      for update;
    update products set stock = stock - v_qty, updated_at = now() where id = v_product.id;
    insert into order_items(order_id,product_id,product_name,price,quantity,line_total)
    values(v_order_id,v_product.id,v_product.name,v_product.price,v_qty,v_product.price*v_qty);
  end loop;

  return jsonb_build_object('id',v_order_id,'order_code',v_code,'subtotal',v_subtotal,'total',v_total);
end;
$$;

-- Akses tabel dilakukan server-side memakai service role.
-- Jangan menaruh SUPABASE_SERVICE_ROLE_KEY di browser.


-- RPC hanya boleh dipanggil backend menggunakan service_role.
revoke all on function place_order(text,text,text,text,bigint,text,jsonb) from public;
revoke all on function place_order(text,text,text,text,bigint,text,jsonb) from anon;
revoke all on function place_order(text,text,text,text,bigint,text,jsonb) from authenticated;
grant execute on function place_order(text,text,text,text,bigint,text,jsonb) to service_role;
