create function tmp_indicadores.mt17_guardar_fecha_informe()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  equipo public.instrumentos%rowtype;
  proxima date;
begin
  if new.resultado = 'APTO' then
    select * into equipo from public.instrumentos where id=new.instrumento_id for update;
    if found and equipo.frecuencia_calibracion_meses>0
       and (greatest(equipo.fecha_calibracion,equipo.fecha_ultima_verificacion) is null
         or new.fecha>=greatest(equipo.fecha_calibracion,equipo.fecha_ultima_verificacion))
       and upper(trim(coalesce(equipo.estado,''))) not in ('BAJA DEFINITIVA','BAJA TÉCNICA','RETIRADO')
       and upper(trim(coalesce(equipo.ubicacion_actual,'')))<>'RETIRADO' then
      proxima := (new.fecha + pg_catalog.make_interval(months => equipo.frecuencia_calibracion_meses))::date;
    end if;
  end if;
  new.datos := coalesce(new.datos,'{}'::jsonb) || jsonb_build_object('fecha_proxima_calibracion',proxima);
  return new;
end;
$$;

revoke all on function tmp_indicadores.mt17_guardar_fecha_informe() from public, anon, authenticated;

create trigger mt17_guardar_fecha_informe
before insert on public.calibraciones_mt17
for each row execute function tmp_indicadores.mt17_guardar_fecha_informe();
