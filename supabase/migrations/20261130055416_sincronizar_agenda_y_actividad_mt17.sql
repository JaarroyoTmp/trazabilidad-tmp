alter table public.instrumentos
  add column fecha_calibracion_apta_mt17 date;

create function tmp_indicadores.mt17_actualizar_ficha()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  equipo public.instrumentos%rowtype;
  proxima date;
begin
  if new.resultado not in ('APTO', 'NO APTO') then
    return new;
  end if;

  select * into strict equipo
  from public.instrumentos
  where id = new.instrumento_id
  for update;

  if new.equipo_snapshot->>'codigo' is distinct from equipo.codigo then
    raise exception 'El código del informe MT17 no coincide con la ficha.';
  end if;

  if new.fecha > (current_timestamp at time zone 'Europe/Madrid')::date then
    raise exception 'La fecha de calibración MT17 no puede ser futura.';
  end if;

  if new.fecha < greatest(equipo.fecha_calibracion, equipo.fecha_ultima_verificacion)
     or upper(trim(coalesce(equipo.estado, ''))) in ('BAJA DEFINITIVA', 'BAJA TÉCNICA', 'RETIRADO')
     or upper(trim(coalesce(equipo.ubicacion_actual, ''))) = 'RETIRADO' then
    return new;
  end if;

  if new.resultado = 'APTO' and equipo.frecuencia_calibracion_meses > 0 then
    proxima := (new.fecha + pg_catalog.make_interval(months => equipo.frecuencia_calibracion_meses))::date;
  end if;

  update public.instrumentos
  set fecha_calibracion = new.fecha,
      fecha_calibracion_apta_mt17 = case when new.resultado = 'APTO' then new.fecha end,
      fecha_proxima_calibracion = proxima,
      proxima_calibracion = proxima,
      estado = case
        when new.resultado = 'NO APTO' then 'NO APTO'
        when upper(trim(coalesce(equipo.estado, ''))) = 'NO APTO' then 'En laboratorio'
        else equipo.estado
      end,
      actualizado_en = statement_timestamp()
  where id = equipo.id;

  return new;
end
$$;

revoke all on function tmp_indicadores.mt17_actualizar_ficha() from public, anon, authenticated;

create trigger mt17_actualizar_ficha
after insert on public.calibraciones_mt17
for each row execute function tmp_indicadores.mt17_actualizar_ficha();

-- Incorporar los informes anteriores a la integración sólo si la ficha no tiene
-- un control igual o posterior. No se modifican los documentos históricos.
with ultimo as (
  select distinct on (instrumento_id) instrumento_id, fecha, resultado, equipo_snapshot
  from public.calibraciones_mt17
  where resultado in ('APTO', 'NO APTO')
  order by instrumento_id, fecha desc, creado_en desc, id desc
), agenda as (
  select u.*, case
    when u.resultado = 'APTO' and i.frecuencia_calibracion_meses > 0
    then (u.fecha + pg_catalog.make_interval(months => i.frecuencia_calibracion_meses))::date
  end as proxima
  from ultimo u join public.instrumentos i on i.id = u.instrumento_id
)
update public.instrumentos i
set fecha_calibracion = a.fecha,
    fecha_calibracion_apta_mt17 = case when a.resultado = 'APTO' then a.fecha end,
    fecha_proxima_calibracion = a.proxima,
    proxima_calibracion = a.proxima,
    estado = case
      when a.resultado = 'NO APTO' then 'NO APTO'
      when upper(trim(coalesce(i.estado, ''))) = 'NO APTO' then 'En laboratorio'
      else i.estado
    end,
    actualizado_en = statement_timestamp()
from agenda a
where i.id = a.instrumento_id
  and a.equipo_snapshot->>'codigo' = i.codigo
  and a.fecha <= (current_timestamp at time zone 'Europe/Madrid')::date
  and (greatest(i.fecha_calibracion, i.fecha_ultima_verificacion) is null
       or a.fecha > greatest(i.fecha_calibracion, i.fecha_ultima_verificacion))
  and upper(trim(coalesce(i.estado, ''))) not in ('BAJA DEFINITIVA', 'BAJA TÉCNICA', 'RETIRADO')
  and upper(trim(coalesce(i.ubicacion_actual, ''))) <> 'RETIRADO';

CREATE OR REPLACE FUNCTION tmp_indicadores.actividad_metrologica_anual()
 RETURNS TABLE(anio integer, mes integer, calibraciones bigint, verificaciones bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with periodo as (
    select extract(year from current_timestamp at time zone 'Europe/Madrid')::integer as anio
  ), calibraciones_por_mes as (
    select extract(month from fecha)::integer as mes, count(*) as total
    from (
      select coalesce((c.fecha_calibracion at time zone 'Europe/Madrid')::date,
                      c.fecha_ultima, c.creado_en::date) as fecha
      from public.calibraciones c
      where upper(coalesce(c.estado_guardado,'')) <> 'BORRADOR'
        and c.id <> all (array['38afe107-4d51-413b-809b-dccb8a1ef5c0'::uuid,'43990233-5683-4ef6-b329-65917049b319'::uuid,'4c89d111-351f-4940-8006-aa2f361d972a'::uuid,'7c434b0a-a307-4072-b766-28d48c143b7b'::uuid,'9f0a22ef-9845-4c1b-bb63-80b4bb1d7dcb'::uuid,'c8c805dd-6ecc-42c8-af71-e63d51219d78'::uuid,'ce9859e5-cce1-4b7b-b740-34cb6ac369ea'::uuid,'daf821c7-9b45-43c4-91ce-acf048f48ccf'::uuid,'de660c71-7510-4e45-ab1e-0bcb7a746b8f'::uuid,'e5f31a8b-47b4-4223-8cfa-18efce320ad5'::uuid])
      union all
      select m.fecha
      from public.calibraciones_mt17 m
      where m.resultado in ('APTO', 'NO APTO')
    ) r
    cross join periodo p
    where fecha >= make_date(p.anio, 1, 1) and fecha < make_date(p.anio + 1, 1, 1)
    group by 1
  ), verificaciones_por_mes as (
    select substring(v.datos->'formulario'->>'fecha' from 6 for 2)::integer as mes, count(*) as total
    from public.verificaciones_mt16 v
    cross join periodo p
    where v.tipo = 'VERIFICACION_PERIODICA' and v.resultado in ('OK', 'NOK')
      and (v.datos->'formulario'->>'fecha') ~ ('^' || p.anio || '-(0[1-9]|1[0-2])-[0-3][0-9]$')
    group by 1
  )
  select p.anio, m.mes, coalesce(c.total, 0), coalesce(v.total, 0)
  from periodo p
  cross join generate_series(1, 12) as m(mes)
  left join calibraciones_por_mes c on c.mes = m.mes
  left join verificaciones_por_mes v on v.mes = m.mes
  order by m.mes;
$function$;
