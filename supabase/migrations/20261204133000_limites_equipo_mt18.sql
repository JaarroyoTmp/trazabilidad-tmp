create table public.mt18_limites_equipo (
  instrumento_id uuid primary key references public.instrumentos(id),
  correccion_max_mm numeric not null check (correccion_max_mm > 0 and correccion_max_mm <= 1),
  incertidumbre_max_mm numeric not null check (incertidumbre_max_mm > 0 and incertidumbre_max_mm <= 1),
  referencia text not null,
  aprobado_el date not null
);

alter table public.mt18_limites_equipo enable row level security;
revoke all on public.mt18_limites_equipo from anon, authenticated;
grant select on public.mt18_limites_equipo to authenticated;
create policy mt18_consultar_limites_equipo
  on public.mt18_limites_equipo for select to authenticated using (true);
