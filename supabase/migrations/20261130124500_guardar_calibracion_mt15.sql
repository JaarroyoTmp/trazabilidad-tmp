-- La misma cuenta de Calidad que publica MT17 puede registrar MT15.
create policy mt15_insert_calidad on public.calibraciones
  for insert to authenticated
  with check (
    (select auth.uid()) = '68395826-1ec1-4412-ba8d-76b6376b5af1'::uuid
    and creado_por = (select auth.uid())
    and procedimiento_codigo = 'MT15-CAP-08'
    and familia_equipo = 'TAMPON_LISO_PNP'
    and estado_guardado = 'GUARDADO_TMP_MT15'
  );

create function public.guardar_calibracion_mt15(p_payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  cal public.calibraciones;
  equipo public.instrumentos;
  punto public.calibracion_puntos;
  datos_punto jsonb;
  fecha_hoy date := (now() at time zone 'Europe/Madrid')::date;
  numero_informe text;
  id_punto uuid;
begin
  if (select auth.uid()) is distinct from '68395826-1ec1-4412-ba8d-76b6376b5af1'::uuid then
    raise exception 'Se necesita el acceso de Calidad para guardar MT15.' using errcode = '42501';
  end if;

  cal := jsonb_populate_record(null::public.calibraciones, p_payload->'calibracion');
  if cal.id is null or cal.instrumento_id is null
    or cal.resultado is null or cal.resultado not in ('APTO', 'NO_APTO')
    or nullif(btrim(cal.operador), '') is null
    or cal.procedimiento_codigo is distinct from 'MT15-CAP-08'
    or cal.familia_equipo is distinct from 'TAMPON_LISO_PNP'
    or jsonb_array_length(p_payload->'puntos') is distinct from 2
    or jsonb_array_length(p_payload->'lecturas') is distinct from 10
    or coalesce(jsonb_array_length(p_payload->'patrones'), 0) < 1 then
    raise exception 'Faltan el operario, el resultado, el patrón o las cinco lecturas de cada lado.';
  end if;

  select * into strict equipo from public.instrumentos where id = cal.instrumento_id for update;
  select numero into numero_informe from public.certificados where calibracion_id = cal.id and version_motor = 'MT15';
  if found then
    if not exists (select 1 from public.calibraciones where id = cal.id and instrumento_id = equipo.id and creado_por = auth.uid()) then
      raise exception 'El registro existente no coincide con esta calibración.';
    end if;
    return jsonb_build_object('numero', numero_informe);
  end if;

  if cal.fecha_ultima is distinct from fecha_hoy
    or cal.fecha_proxima is null or cal.fecha_proxima <= fecha_hoy
    or coalesce(equipo.fecha_proxima_calibracion, equipo.proxima_calibracion) >= fecha_hoy then
    raise exception 'Revisa las fechas de calibración y la vigencia actual del equipo.';
  end if;

  cal.creado_por := auth.uid();
  cal.creado_en := now();
  cal.estado_guardado := 'GUARDADO_TMP_MT15';
  numero_informe := 'MT15-' || to_char(fecha_hoy,'YYYYMMDD') || '-' || upper(left(cal.id::text, 8));
  cal.codigo := numero_informe;
  cal.execution_id := numero_informe;

  insert into public.calibraciones select (cal).*;

  for datos_punto in select value from jsonb_array_elements(p_payload->'puntos') loop
    punto := jsonb_populate_record(null::public.calibracion_puntos, datos_punto);
    punto.id := gen_random_uuid();
    punto.calibracion_id := cal.id;
    if punto.punto_ordinal is null or punto.punto_ordinal not between 1 and 2
      or punto.patron_id is null or punto.nominal is null
      or punto.tolerancia_min is null or punto.tolerancia_max is null
      or punto.tolerancia_min >= punto.tolerancia_max
      or punto.incertidumbre_expandida is null then
      raise exception 'Los dos lados necesitan patrón, incertidumbre y límites válidos.';
    end if;
    insert into public.calibracion_puntos select (punto).*;
    id_punto := punto.id;

    insert into public.calibracion_lecturas
      (punto_id, lectura_ordinal, valor, funcion, etiqueta_punto, unidad, registrado_por, datos)
    select id_punto, l.lectura_ordinal, l.valor, punto.funcion, punto.etiqueta, punto.unidad, cal.operador, l.datos
    from jsonb_to_recordset(p_payload->'lecturas') as l(punto_index integer, lectura_ordinal integer, valor numeric, datos jsonb)
    where l.punto_index = punto.punto_ordinal - 1 and l.valor > 0 and l.lectura_ordinal between 1 and 5;

    if (select count(distinct lectura_ordinal) from public.calibracion_lecturas where punto_id = id_punto) <> 5 then
      raise exception 'Introduce las cinco lecturas válidas de cada lado.';
    end if;
  end loop;

  if (select count(distinct punto_ordinal) from public.calibracion_puntos where calibracion_id = cal.id) <> 2 then
    raise exception 'La calibración debe incluir el lado PASA y el lado NO PASA.';
  end if;

  insert into public.calibracion_patrones (calibracion_id, patron_id, factor_aplicacion)
  select cal.id, p.patron_id, min(p.factor_aplicacion)
  from jsonb_to_recordset(p_payload->'patrones') as p(patron_id uuid, factor_aplicacion text)
  group by p.patron_id;

  insert into public.certificados
    (calibracion_id, numero, regla_decision, decision_global, datos, execution_id, estado_final, conforme, version_motor)
  values
    (cal.id, numero_informe, cal.regla_decision, cal.resultado, cal.payload_completo,
      cal.execution_id, cal.estado_final, cal.conforme, 'MT15');

  update public.instrumentos
    set fecha_calibracion = cal.fecha_ultima,
        fecha_proxima_calibracion = cal.fecha_proxima,
        proxima_calibracion = cal.fecha_proxima,
        estado = case when cal.resultado = 'NO_APTO' then 'NO APTO'
                      when upper(btrim(estado)) = 'NO APTO' then 'En laboratorio'
                      else estado end
    where id = cal.instrumento_id;
  if not found then
    raise exception 'No se actualizó la ficha del instrumento.';
  end if;

  return jsonb_build_object('numero', numero_informe);
end
$$;

revoke all on function public.guardar_calibracion_mt15(jsonb) from public, anon;
grant execute on function public.guardar_calibracion_mt15(jsonb) to authenticated;
