create policy mt18_insert_calidad on public.calibraciones
  for insert to authenticated
  with check (
    (select auth.uid()) = '68395826-1ec1-4412-ba8d-76b6376b5af1'::uuid
    and creado_por = (select auth.uid())
    and procedimiento_codigo = 'MT18'
    and estado_guardado = 'GUARDADO_TMP_MT18'
  );

create function public.guardar_calibracion_mt18(p_id uuid, p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  equipo public.instrumentos;
  patron record;
  valor record;
  cert record;
  dia date := (p->>'fecha')::date;
  hoy date := (now() at time zone 'Europe/Madrid')::date;
  quien text := nullif(btrim(p->>'operario'),'');
  limites jsonb := p->'limites';
  es_interior boolean := p->>'tipo' = 'interior';
  ajustado boolean := p->>'ajustado' = 'yes';
  indicacion text := p->>'indicacion';
  alcance text[];
  inferior numeric;
  superior numeric;
  nominales numeric[];
  anillos numeric[];
  division numeric;
  resolucion numeric;
  max_banco numeric;
  max_patrón numeric;
  cero_c numeric := (limites->'cero'->>'correction')::numeric;
  cero_u numeric := (limites->'cero'->>'uncertainty')::numeric;
  cal_c numeric := (limites->'calibracion'->>'correction')::numeric;
  cal_u numeric := (limites->'calibracion'->>'uncertainty')::numeric;
  serie jsonb;
  x numeric;
  s numeric;
  c numeric;
  u numeric;
  cp numeric;
  up numeric;
  kp numeric;
  i integer;
  cero_ok boolean := false;
  apto boolean := true;
  resultado text;
  numero text;
  siguiente date;
  puntos jsonb := '[]'::jsonb;
  datos jsonb;
  punto jsonb;
  punto_id uuid;
begin
  if (select auth.uid()) is distinct from '68395826-1ec1-4412-ba8d-76b6376b5af1'::uuid then
    raise exception 'Se necesita el acceso de Calidad para guardar MT18.' using errcode = '42501';
  end if;
  if p_id is null or dia is null or dia>hoy or quien is null or length(quien)>120
     or coalesce(p->>'tipo','') not in ('interior','exterior')
     or coalesce(p->>'ajustado','') not in ('yes','no')
     or coalesce(indicacion,'') not in ('analog','digital')
     or p->'comprobado' is distinct from 'true'::jsonb
     or (es_interior and (indicacion<>'analog' or p->'tres_contactos' is distinct from 'true'::jsonb))
     or (ajustado and nullif(btrim(p->>'ajuste'),'') is null)
     or nullif(btrim(p->>'criterio'),'') is null
     or cero_c is null or not (cero_c between 0 and 1000)
     or cero_u is null or not (cero_u > 0 and cero_u <= 1000)
     or cal_c is null or not (cal_c between 0 and 1000)
     or cal_u is null or not (cal_u > 0 and cal_u <= 1000) then
    raise exception 'Completa fecha, comprobaciones, método y criterios documentados.';
  end if;

  select * into equipo from public.instrumentos where id=(p->>'instrumento_id')::uuid for update;
  if not found then raise exception 'No se encuentra el micrómetro.'; end if;
  select c.numero, c.estado_final, c.datos into cert
    from public.certificados c
    join public.calibraciones a on a.id=c.calibracion_id
    where a.id=p_id and a.instrumento_id=equipo.id and a.creado_por=auth.uid() and c.version_motor='MT18';
  if found then
    if cert.datos->'solicitud' is distinct from p then
      raise exception 'Las lecturas no coinciden con el registro ya guardado.';
    end if;
    return jsonb_build_object('numero',cert.numero,'resultado',cert.estado_final);
  end if;
  if equipo.fecha_calibracion > dia then raise exception 'Ya existe una calibración posterior para este equipo.'; end if;
  if exists(select from public.calibraciones a where a.instrumento_id=equipo.id
      and a.procedimiento_codigo='MT18' and a.fecha_ultima=dia) then
    raise exception 'Ya existe un informe MT18 para este equipo y fecha.';
  end if;

  if coalesce(equipo.estado,'') ~* 'dado de baja|^baja$|retirad'
     or coalesce(equipo.descripcion,'') !~* 'micr[oó]metr'
     or (es_interior is distinct from (equipo.descripcion ~* 'interior|3 contactos|tres contactos'))
     or (es_interior and equipo.descripcion ~* 'digital|2 contactos|dos contactos') then
    raise exception 'El equipo no corresponde a esta pauta de micrómetros.';
  end if;
  alcance := regexp_match(coalesce(equipo.rango,''),'^[Ø⌀]?[[:space:]]*([0-9]+([.,][0-9]+)?)[[:space:]]*[-–—][[:space:]]*([0-9]+([.,][0-9]+)?)[[:space:]]*(mm)?$','i');
  if alcance is null then raise exception 'Falta un alcance válido en la ficha.'; end if;
  inferior:=replace(alcance[1],',','.')::numeric;
  superior:=replace(alcance[3],',','.')::numeric;
  division:=case when btrim(coalesce(equipo.precision,'')) ~* '^0[.,][0-9]+[[:space:]]*(mm)?$'
    then replace(regexp_replace(btrim(equipo.precision),'[[:space:]]*mm$','','i'),',','.')::numeric end;
  if division is null or division not in (0.01,0.005,0.001) then
    raise exception 'La división de escala de la ficha no corresponde a la pauta MT18.';
  end if;
  resolucion:=case when indicacion='analog' then division/2 else division end;

  if es_interior then
    anillos:=case inferior::text||'-'||superior::text
      when '6-8' then array[8] when '8-10' then array[8,10] when '10-12' then array[10,11]
      when '11-14' then array[11] when '14-17' then array[16,17] when '17-20' then array[17]
      when '20-25' then array[25] when '25-30' then array[25] when '30-35' then array[35]
      when '35-40' then array[35,40] when '40-50' then array[40,50] when '50-63' then array[50] end;
    x:=(p->>'anillo')::numeric;
    if x is null or anillos is null or not (x=any(anillos)) then raise exception 'Anillo fuera de pauta.'; end if;
    nominales:=array[x,x];
    max_patrón:=case when division=0.01 then 0.002 else 0.0005 end;
  else
    if inferior<0 or superior>250 or superior-inferior<>25 or mod(inferior,25)<>0 then
      raise exception 'Alcance fuera de pauta.';
    end if;
    nominales:=array[inferior+1,inferior+1,inferior+12.5,inferior+24];
    max_banco:=(p->>'banco_u_max')::numeric;
    if nullif(btrim(p->>'banco_metodo'),'') is null or max_banco is null or not (max_banco>0 and max_banco<=1000) then
      raise exception 'Falta el método aprobado y el límite de incertidumbre para medición directa con banco.';
    end if;
    max_patrón:=max_banco;
  end if;

  select v.* into patron from public.v_patrones_certificados_vigentes v
    where v.patron_id=(p->>'patron_id')::uuid and v.certificado_id=(p->>'certificado_id')::uuid
      and v.activo and v.conforme is distinct from false and v.fecha_calibracion<=dia and v.fecha_vencimiento>=dia
      and nullif(btrim(v.numero_certificado),'') is not null;
  if not found or (es_interior and concat_ws(' ',patron.tipo_patron,patron.descripcion) !~* 'anillo')
    or (not es_interior and concat_ws(' ',patron.tipo_patron,patron.descripcion) !~* 'trimos|banco.*(longitudinal|horizontal)') then
    raise exception 'El patrón seleccionado no tiene un certificado compatible y vigente.';
  end if;
  if jsonb_array_length(p->'series') is distinct from cardinality(nominales) then raise exception 'Pauta incompleta.'; end if;
  for i in 1..cardinality(nominales) loop
    serie:=p->'series'->(case when es_interior and not ajustado and i=2 then 0 else i-1 end);
    if jsonb_array_length(serie) is distinct from 5 or exists(
        select from jsonb_array_elements(serie) as q(v) where jsonb_typeof(q.v)<>'number' or abs((q.v::text)::numeric)>1000
      ) then raise exception 'Se necesitan cinco lecturas numéricas por punto.'; end if;

    if not es_interior and patron.codigo='1288' and patron.numero_certificado='C-11377.00002' then
      select v.k into kp from public.v_patron_valores_activos v
        where v.certificado_id=patron.certificado_id and upper(v.estado) in ('VIGENTE','ACTIVO','APROBADO')
          and lower(btrim(v.unidad))='mm' and nominales[i] between v.rango_desde and v.rango_hasta
        order by v.nominal limit 1;
      cp:=0;
      up:=(1.1 + 0.031*nominales[i])/1000;
    else
      select v.correccion,coalesce(v.incertidumbre_us,v.incertidumbre) as u,v.k into strict valor
        from public.v_patron_valores_activos v where v.certificado_id=patron.certificado_id
          and upper(v.estado) in ('VIGENTE','ACTIVO','APROBADO')
          and lower(btrim(v.unidad))='mm' and v.nominal=nominales[i];
      cp:=valor.correccion; up:=valor.u; kp:=valor.k;
    end if;
    if cp is null or up is null or not(up>0 and up<=max_patrón) or kp is null or not(kp>0 and kp<=1000) then
      raise exception 'Los datos certificados del patrón no cumplen la pauta aprobada.';
    end if;

    select avg(t::numeric), stddev_samp(t::numeric) into x,s from jsonb_array_elements_text(serie) t;
    c:=x - (nominales[i]+cp);
    u:=2.87 * sqrt(power(up/kp,2) + power(s,2)/5 + power(resolucion,2)/3);
    if (i=1 and not ajustado) or (i=2 and ajustado) then
      cero_ok:=abs(c)<=cero_c+1e-12 and u<=cero_u+1e-12;
    end if;
    if i=1 and not ajustado and abs(c)>cero_c+1e-12 then raise exception 'El cero en recepción requiere ajuste.'; end if;
    if i>1 then apto:=apto and abs(c)<=cal_c+1e-12 and u<=cal_u+1e-12; end if;
    puntos:=puntos||jsonb_build_object('nominal',nominales[i],'media',x,'correccion',c,'incertidumbre',u,
      'correccion_patron',cp,'u_patron',up,'k_patron',kp,'lecturas',serie);
  end loop;

  apto:=apto and cero_ok;
  resultado:=case when apto then 'APTO' else 'NO APTO' end;
  if coalesce(equipo.frecuencia_calibracion_meses,0)>0 and apto then
    siguiente:=(dia+make_interval(months=>equipo.frecuencia_calibracion_meses))::date;
  end if;
  numero:='MT18-'||to_char(dia,'YYYYMMDD')||'-'||upper(left(p_id::text,8));
  datos:=jsonb_build_object('solicitud',p,'equipo',jsonb_build_object('codigo',equipo.codigo,'descripcion',equipo.descripcion,'fabricante',equipo.fabricante,'rango',equipo.rango,'precision',division),
    'patron',jsonb_build_object('codigo',patron.codigo,'descripcion',patron.descripcion,'certificado',patron.numero_certificado,
      'fecha',patron.fecha_calibracion,'vigencia',patron.fecha_vencimiento),'puntos',puntos,'proxima',siguiente,'resolucion',resolucion);

  insert into public.calibraciones (id,instrumento_id,codigo,execution_id,fecha_ultima,fecha_proxima,fecha_calibracion,laboratorio,operador,
    resultado,estado_final,decision_global,conforme,creado_por,procedimiento_codigo,estado_guardado,regla_decision,payload_completo)
  values (p_id,equipo.id,numero,numero,dia,siguiente,dia::timestamp at time zone 'Europe/Madrid','TMP',quien,
    resultado,resultado,resultado,apto,auth.uid(),'MT18','GUARDADO_TMP_MT18','MT18 · Corrección e incertidumbre frente a sus límites',datos);

  for punto,i in select value,ordinality::int from jsonb_array_elements(puntos) with ordinality loop
    insert into public.calibracion_puntos (calibracion_id,punto_ordinal,funcion,nominal,unidad,media,error,incertidumbre_expandida,k,patron_id,patron_codigo,extras)
    values (p_id,i,case when i=1 then 'Cero en recepción' else 'Calibración' end,(punto->>'nominal')::numeric,'mm',
      (punto->>'media')::numeric,(punto->>'correccion')::numeric,(punto->>'incertidumbre')::numeric,2.87,patron.patron_id,patron.codigo,punto)
      returning id into punto_id;
    insert into public.calibracion_lecturas (punto_id,lectura_ordinal,valor,unidad,registrado_por)
    select punto_id,ordinality::int,value::numeric,'mm',quien from jsonb_array_elements_text(punto->'lecturas') with ordinality;
  end loop;

  insert into public.calibracion_patrones (calibracion_id,patron_id,patron_codigo,certificado_id,certificado_numero,fecha_vencimiento)
  values (p_id,patron.patron_id,patron.codigo,patron.certificado_id,patron.numero_certificado,patron.fecha_vencimiento);
  insert into public.certificados (calibracion_id,numero,version_motor,decision_global,estado_final,conforme,datos,execution_id)
  values (p_id,numero,'MT18',resultado,resultado,apto,datos,numero);

  update public.instrumentos set fecha_calibracion=dia,
    fecha_proxima_calibracion=siguiente,proxima_calibracion=siguiente,
    estado=case when not apto then 'NO APTO' when upper(btrim(estado))='NO APTO' then 'En laboratorio' else estado end
  where id=equipo.id;
  if not found then raise exception 'No se pudo actualizar la ficha.'; end if;
  return jsonb_build_object('numero',numero,'resultado',resultado);
end
$$;

revoke all on function public.guardar_calibracion_mt18(uuid,jsonb) from public, anon;
grant execute on function public.guardar_calibracion_mt18(uuid,jsonb) to authenticated;
