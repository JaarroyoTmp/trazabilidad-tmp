create table public.mt18_configuraciones (
  tipo text not null check (tipo in ('interior','exterior')),
  division numeric not null check (division in (0.01, 0.005, 0.001)),
  metodo text not null check (metodo in ('anillo','manual')
    or metodo ~ '^banco:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
  indicacion text not null check (indicacion in ('analog','digital')),
  criterio text not null check (length(btrim(criterio)) between 1 and 300),
  cero_c numeric not null check (cero_c between 0 and 1000),
  cero_u numeric not null check (cero_u > 0 and cero_u <= 1000),
  cal_c numeric not null check (cal_c between 0 and 1000),
  cal_u numeric not null check (cal_u > 0 and cal_u <= 1000),
  banco_metodo text,
  banco_u_max numeric,
  primary key (tipo, division, indicacion, metodo),
  check (case when metodo like 'banco:%' then
    banco_metodo is not null and length(btrim(banco_metodo)) between 1 and 300
    and banco_u_max is not null and banco_u_max > 0 and banco_u_max <= 1000
    else banco_metodo is null and banco_u_max is null end),
  check (case when tipo = 'interior' then indicacion = 'analog' and metodo in ('anillo','manual')
    else metodo <> 'anillo' end)
);

alter table public.mt18_configuraciones enable row level security;
revoke all on public.mt18_configuraciones from anon, authenticated;
grant select, insert, update on public.mt18_configuraciones to authenticated;

create policy mt18_consultar_configuracion on public.mt18_configuraciones
  for select to authenticated using (true);
create policy mt18_insertar_configuracion_calidad on public.mt18_configuraciones
  for insert to authenticated
  with check ((select auth.uid()) = '68395826-1ec1-4412-ba8d-76b6376b5af1'::uuid);
create policy mt18_actualizar_configuracion_calidad on public.mt18_configuraciones
  for update to authenticated
  using ((select auth.uid()) = '68395826-1ec1-4412-ba8d-76b6376b5af1'::uuid)
  with check ((select auth.uid()) = '68395826-1ec1-4412-ba8d-76b6376b5af1'::uuid);
