create table public.mt18_registros_pendientes (
  id uuid primary key default gen_random_uuid(),
  instrumento_id uuid not null references public.instrumentos(id),
  alcance text not null check (length(alcance) between 1 and 96),
  fecha date not null,
  certificado_id uuid not null,
  datos jsonb not null check (jsonb_typeof(datos) = 'object' and octet_length(datos::text) <= 32768),
  creado_en timestamptz not null default now()
);

create index mt18_pendientes_por_equipo on public.mt18_registros_pendientes
  (instrumento_id, alcance, creado_en desc);

alter table public.mt18_registros_pendientes enable row level security;
revoke all on public.mt18_registros_pendientes from anon, authenticated;
grant select, insert on public.mt18_registros_pendientes to authenticated;
create policy mt18_consultar_registros_pendientes on public.mt18_registros_pendientes
  for select to authenticated using ((select auth.uid()) = '68395826-1ec1-4412-ba8d-76b6376b5af1'::uuid);
create policy mt18_insertar_registros_pendientes on public.mt18_registros_pendientes
  for insert to authenticated with check ((select auth.uid()) = '68395826-1ec1-4412-ba8d-76b6376b5af1'::uuid);
