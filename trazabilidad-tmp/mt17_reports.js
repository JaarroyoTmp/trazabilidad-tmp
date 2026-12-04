import './config.mjs';
import {paramioReportLogo} from './report_logo.js';
import {tmpLabAddress, reportSignoffFields, reportSignoffStyles} from './report_signoff.js?v=sin-firma';

const table = () => window.supabase.from('calibraciones_mt17');

export function mt17ReportNumber({id, fecha}) {
  return 'MT17-' + fecha.replaceAll('-', '') + '-' + id.slice(0, 8).toUpperCase();
}

export async function loadCloudMT17(id) {
  const {data, error} = await table().select('id,instrumento_id,fecha,resultado,equipo_snapshot,datos').eq('id', id).maybeSingle();
  if (error) throw error;
  if (data?.resultado==="APTO" && !Object.hasOwn(data.datos || {}, "fecha_proxima_calibracion")) {
    const {data:equipment}=await window.supabase.from("instrumentos")
      .select("fecha_calibracion,fecha_calibracion_apta_mt17,fecha_proxima_calibracion")
      .eq("id",data.instrumento_id).maybeSingle();
    if (equipment?.fecha_calibracion===data.fecha && equipment.fecha_calibracion_apta_mt17===data.fecha) {
      data.datos={...data.datos,fecha_proxima_calibracion:equipment.fecha_proxima_calibracion};
    }
  }
  return data;
}

export async function publishMT17(record) {
  const {error} = await table().insert(record);
  const stored = await loadCloudMT17(record.id);
  if (!stored) throw error || new Error("No se pudo confirmar el registro MT17.");
  return stored;
}

export async function listCloudMT17() {
  const records = [];
  for (let offset = 0; ; offset += 200) {
    const {data, error} = await table()
      .select('id,fecha,resultado,equipo_snapshot,operario:datos->>operario,criterio:datos->criterio->>document')
      .order('fecha', {ascending:false}).order('id').range(offset, offset + 199);
    if (error) throw error;
    records.push(...data);
    if (data.length < 200) return records;
  }
}

function escape(value) {
  return String(value ?? '—').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  })[char]);
}

const format = new Intl.NumberFormat('es-ES', {maximumFractionDigits: 9});
const mm = value => Number.isFinite(value) ? format.format(value) : '—';
const status = accepted => accepted ? 'APTO' : 'NO APTO';

export function reportDocument(record, title, content, scope = '', module = 'MT17', number = mt17ReportNumber(record)) {
  const reportNumber = number;
  const date = record.fecha.split('-').reverse().join('/');
  const result = record.resultado;
  const isTrial = result === 'PENDIENTE';
  const next=record.datos.fecha_proxima_calibracion;
  const nextDate=result==='APTO'
    ? (/^\d{4}-\d{2}-\d{2}$/.test(next ?? '') ? next.split('-').reverse().join('/') : 'Sin fecha registrada')
    : result==='NO APTO' ? 'No renovada · resultado NO APTO' : 'Pendiente de dictamen';
  const decisionClass = result === 'APTO' ? 'pass' : result === 'NO APTO' ? 'fail' : 'pending';
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(reportNumber)} · ${escape(title)}</title>
<style>
@page{size:A4;margin:14mm}
*{box-sizing:border-box}
body{margin:0;background:#e8edf2;color:#1b2d3e;font:10pt/1.4 Arial,Helvetica,sans-serif}
.toolbar,.sheet{max-width:182mm;margin:16px auto}
.toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:0 12px}
.toolbar button{background:#173653;color:white;border:0;border-radius:5px;padding:9px 14px;font:inherit;cursor:pointer}
.sheet{background:white;padding:10mm}
.report-header{display:grid;grid-template-columns:36mm minmax(0,1fr);align-items:center;gap:5mm;border-bottom:2px solid #173653;padding-bottom:4mm}
.brand img{display:block;width:100%;height:auto}
.report-title span,.result span{font-size:8pt;letter-spacing:.06em;font-weight:bold;color:#405b72}
h1{margin:2px 0;font-size:18pt;line-height:1.15;color:#173653}
.report-title p{margin:4px 0 0;font-variant-numeric:tabular-nums}
.result{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:4mm 0;padding:2.5mm 3mm;border:1px solid #c7d5e2;background:#eef4fa;border-radius:4px;break-inside:avoid}
.result-scope{margin:2px 0 0;font-weight:bold}
.result strong{padding:3px 9px;font-size:11pt;border:1px solid currentColor;border-radius:4px}
.pass{color:#165f38;background:#e8f5ec}.fail{color:#9c2230;background:#fcebed}.pending{color:#744a0b;background:#fff3d7}
.document-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px 12px;margin:3mm 0}
.document-fields p{margin:2px 0}
.document-fields b,.authorization b{color:#173653}
h2,h3{break-after:avoid;color:#173653;line-height:1.2}
h2{font-size:12pt;border-bottom:1px solid #c4d4e2;padding-bottom:3px;margin:15px 0 6px}
h3{font-size:10pt;margin:12px 0 5px}
p{margin:5px 0 8px}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;margin-bottom:8px}
th,td{padding:4px;text-align:right;border-bottom:1px solid #ccd7e1;overflow-wrap:anywhere}
th{background:#eef4fa;color:#173653}tr{break-inside:avoid}thead{display:table-header-group}
th:first-child,td:first-child{text-align:left}
footer{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 12px;border-top:1px solid #c4d4e2;margin-top:16px;padding-top:6px;font-size:8pt;color:#405b72;break-inside:avoid}
@media screen and (max-width:720px){.sheet{margin:8px;padding:14px}.report-header{grid-template-columns:100px minmax(0,1fr);gap:12px}.table-wrap{overflow-x:auto}.table-wrap table{min-width:460px}h1{font-size:15pt}}
@media print{
  body{background:white;font-size:9pt;line-height:1.28;print-color-adjust:exact;-webkit-print-color-adjust:exact}
  .toolbar{display:none}.sheet{max-width:none;margin:0;padding:0}
  .report-header{padding-bottom:3mm;break-inside:avoid}.result{margin:3mm 0;padding:2mm 3mm}
  h2{margin:9px 0 4px}h3{margin:7px 0 4px}p{margin:3px 0 5px}
  th,td{padding:3px}footer{margin-top:9px}
}
${reportSignoffStyles}
</style>
</head>
<body>
<div class="toolbar"><span>Informe A4</span><button type="button" onclick="window.print()">Imprimir / Guardar PDF</button></div>
<article class="sheet">
<header class="report-header">
  <div class="brand"><img alt="Talleres Mecánicos Paramio" width="136" height="41" src="${paramioReportLogo}"></div>
  <div class="report-title"><span>CONTROL METROLÓGICO · ${escape(module)}</span><h1>${escape(title)}</h1><p>${escape(reportNumber)}</p></div>
</header>
<div class="document-fields">
  <p><b>${isTrial ? 'Fecha del ensayo' : 'Fecha de calibración'}</b> · ${escape(date)}</p>
  <p><b>Próxima calibración</b> · ${escape(nextDate)}</p>
  <p><b>Realizado por</b> · ${escape(record.datos.operario || 'Sin identificar')}</p>
  <p><b>Laboratorio interno TMP</b> · ${tmpLabAddress}</p>
</div>
<div class="result">
  <div><span>Equipo ${escape(record.equipo_snapshot.codigo)} · Resultado</span>${scope ? `<p class="result-scope">${escape(scope)}</p>` : ''}</div>
  <strong class="${decisionClass}">${escape(result)}</strong>
</div>
${content}
<section class="document-signoff">
  <h2>Autorización del documento</h2>
  ${reportSignoffFields}
</section>
<footer><span>Talleres Mecánicos Paramio · Control metrológico interno</span><span>Fin del documento · ${escape(reportNumber)}</span></footer>
</article>
</body>
</html>`;
}

export function reportTable(title, headers, rows) {
  return `<h3>${title}</h3><div class="table-wrap"><table><thead><tr>${headers.map(h => `<th scope="col">${escape(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(value => `<td>${escape(value)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function buildCalibratorReport(record) {
  const {equipo_snapshot: equipo, datos} = record;
  const {ambiente, patron, criterio, evaluacion, lecturas} = datos;
  const fmtDate = date => date.split('-').reverse().join('/');
  const result = flag => flag ? 'Cumple' : 'No cumple';
  const measurements = evaluacion.points.map((point, i) => [
    mm(point.nominalMm), ...lecturas[i].map(mm), mm(point.meanMm), mm(point.deviationMm)
  ]);
  const decisions = evaluacion.points.map(point => [
    mm(point.nominalMm), mm(point.referenceCorrectionMm), mm(point.bankExpandedMm), mm(point.bankK),
    mm(point.correctionMm), mm(point.expandedMm), result(point.correctionAccepted), result(point.uncertaintyAccepted)
  ]);
  return reportDocument(record, 'Informe de calibración de reloj comparador', `
<h2>Identificación del equipo</h2>
<p>Equipo ${escape(equipo.codigo)} · ${escape(equipo.descripcion)} · ${escape(equipo.fabricante)}.
Rango de la ficha 0–${mm(datos.equipo.alcanceMm)} mm · División de escala ${mm(criterio.divisionMm)} mm.</p>
<p>Los resultados corresponden al equipo identificado y a los puntos indicados.</p>
<p>Mayor |corrección| ${mm(evaluacion.maxCorrectionMm)} mm · Mayor U ${mm(evaluacion.maxExpandedMm)} mm.</p>
<h2>Método y trazabilidad</h2>
<p>${escape(criterio.document)}. Adaptación del montaje descrito en el capítulo 5: banco en lugar de calas. Patrón ${escape(patron.nombre)} · ${escape(patron.codigo)} ·
Certificado ${escape(patron.certificado)}, válido hasta ${escape(fmtDate(patron.hasta))}. Se utiliza la envolvente Us para corrección global nula.</p>
<p>Montaje y puesta a cero comprobados · Inicio ${mm(ambiente.temperatura[0])} °C y ${mm(ambiente.humedad[0])} % HR ·
Cierre ${mm(ambiente.temperatura[1])} °C y ${mm(ambiente.humedad[1])} % HR.</p>
${reportTable('Lecturas del reloj (mm)', ['Nominal','L1','L2','L3','L4','L5','Media','s'], measurements)}
${reportTable('Corrección, incertidumbre y decisión', ['Nominal (mm)','C patrón (mm)','Us patrón (mm)','k patrón','Corrección (mm)','U (mm)','Corrección','Incertidumbre'], decisions)}
<h2>Cálculo y límites</h2>
<p>Corrección = media − (nominal + corrección del patrón).
U = k × √[(Us patrón / k patrón)² + s²/5 + D²/3].
s es la desviación típica muestral y D el valor de división de escala registrado. Factor de cobertura k = ${mm(evaluacion.k)} para cinco lecturas.</p>
<p>APTO si en los tres puntos |corrección| ≤ ${mm(criterio.limitMm)} mm y U ≤ ${mm(criterio.maxExpandedMm)} mm.
Cada límite se comprueba por separado según la pauta Calibrator.</p>`,
  `Dictamen limitado a los puntos calibrados de ${evaluacion.points.map(point => mm(point.nominalMm)).join(' / ')} mm.`);
}

export function buildMT17Report(record) {
  if (record.datos.version === 4) return buildCalibratorReport(record);
  const {equipo_snapshot: equipment, datos} = record;
  const {ambiente, patron, criterio, evaluacion, recorrido, repetibilidad, equipo} = datos;
  const automatic = datos.version >= 2;
  const pending = record.resultado === 'PENDIENTE';
  const title = pending ? 'Registro de ensayo de reloj comparador' : 'Informe de calibración de reloj comparador';
  const budget = datos.presupuesto;
  const detailed = datos.version >= 3;
  const partial = pending && !budget;
  const sections = recorrido.map((group, direction) => reportTable(direction === 0 ? 'Subida' : 'Bajada',
    ['Punto', 'Banco', 'Reloj', 'Corrección', ...(detailed ? ['u banco', 'u térmica', 'u alineación', 'u combinada'] : ['U del banco (k=2)']),
      partial ? 'U parcial' : 'U', ...(automatic ? ['k'] : []), '|Corrección| + U', 'Decisión'],
    group.map((row, index) => {
      const point = evaluacion?.points?.[direction]?.[index];
      return [row.target, row.bank, row.indicator, point?.correctionMm,
        ...(detailed ? [point?.bankStandardMm, point?.thermalStandardMm, point?.alignmentStandardMm,
          point?.combinedStandardMm] : [row.bankExpandedMm]),
        partial ? point?.calculatedExpandedMm : point?.expandedMm,
        ...(automatic ? [point?.k] : []), pending ? null : point?.guardedErrorMm]
        .map(mm).concat(pending ? '—' : status(point.accepted));
    })));
  const repeats = repetibilidad.map((group, index) => reportTable(index === 0 ? 'Punto superior' : 'Punto inferior',
    ['Toma', 'Banco', 'Reloj', 'Reloj − banco'],
    group.map((row, i) => [i + 1, mm(row.bank), mm(row.indicator), mm(row.deviationMm)])));

  return reportDocument(record, title, `
<h2>Identificación del equipo</h2>
<p>Equipo ${escape(equipment.codigo)} · ${escape(equipment.descripcion)} · ${escape(equipment.fabricante)}<br>
Rango 0–${mm(equipo.alcanceMm)} mm · División de escala ${mm(equipo.divisionMm)} mm</p>
${pending ? `<p>Ensayo pendiente de dictamen de conformidad.</p><ul>${(datos.pendientes ?? []).map(reason => `<li>${escape(reason)}</li>`).join('')}</ul>`
  : `<p>Los resultados corresponden al equipo identificado y a los puntos del recorrido consignados.</p><p>Mayor |corrección| + U: ${mm(evaluacion.maxGuardedMm)} mm · Mayor U: ${mm(evaluacion.maxExpandedMm)} mm</p>`}
${evaluacion?.comparablePoints ? `<p>Diferencia máxima subida/bajada: ${mm(evaluacion.maxHysteresisMm)} mm en ${evaluacion.comparablePoints} posiciones coincidentes.</p>` : ''}
${datos.ensayo_origen ? `<p>Identificador del ensayo de origen: ${escape(datos.ensayo_origen)}.</p>` : ''}
<h2>Método y trazabilidad</h2>
<p>Procedimiento ${escape(datos.metodo)} (§5.7, §5.9.4, §6.1 y tabla 13, anexo 8.4). Patrón ${escape(patron.nombre)} · ${escape(patron.codigo)} · Certificado ${escape(patron.certificado)}.</p>
<p>Adaptador fijo, alineación del palpador y puesta a cero confirmados. Inicio ${mm(ambiente.temperatura[0])} °C y ${mm(ambiente.humedad[0])} % HR. Cierre ${mm(ambiente.temperatura[1])} °C y ${mm(ambiente.humedad[1])} % HR.</p>
<h2>Criterio e incertidumbre</h2>
${criterio ? `<p>Referencia documentada: ${escape(criterio.document)}. Límite simétrico ±${mm(criterio.limitMm)} mm.
${criterio.maxExpandedMm === null ? '' : `Incertidumbre máxima admitida ${mm(criterio.maxExpandedMm)} mm.`}</p>` : ''}
<p>Regla binaria con banda de guarda (ILAC G8:09/2019). APTO si todos los puntos de subida y bajada cumplen
|corrección| + U ≤ límite y, cuando aplica, U ≤ incertidumbre máxima.</p>
<p>Corrección = desviación inicial − (indicación del reloj − indicación del banco).</p>
${automatic ? `<p>Presupuesto de incertidumbre: ${escape(budget?.document ?? 'pendiente')}.
U = k × √[(U banco/2)² + u escala² + u repetibilidad² + u térmica² + u alineación² + u deriva²].
${partial ? 'La U parcial usa los términos disponibles y se indica sin redondeo a la división de escala.'
  : 'La U de la tabla se redondea por exceso a la división de escala.'}
${evaluacion ? `Mayor U calculada antes de redondear ${mm(evaluacion.maxCalculatedExpandedMm)} mm.` : 'Cálculo pendiente de revisión de las condiciones del ensayo.'}</p>
<p>u escala = ${mm(evaluacion?.scaleStandardMm)} mm · s<sub>R</sub> = ${mm(evaluacion?.repeatabilityMm)} mm ·
u repetibilidad = ${mm(evaluacion?.repeatStandardMm)} mm · u deriva = ${mm(evaluacion?.driftStandardMm)} mm ·
Ángulo máximo del montaje ${mm(budget?.alignmentMaxDegrees)}°.</p>`
  : `<p>U = k × √[(U banco/2)² + u escala² + u repetibilidad² + u adicional²].
k = ${mm(criterio.k)} · u escala = ${mm(evaluacion?.scaleStandardMm)} mm · s<sub>R</sub> = ${mm(evaluacion?.repeatabilityMm)} mm · u repetibilidad = ${mm(evaluacion?.repeatStandardMm)} mm · u adicional = ${mm(criterio.otherStandardMm)} mm.</p>`}
<h2>Recorrido de la escala (mm)</h2>${sections.join('')}
<h2>Tomas de repetibilidad (mm)</h2>${repeats.join('')}`);
}

export function downloadMT17(record) {
  const url = URL.createObjectURL(new Blob([buildMT17Report(record)], {type:'text/html;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = mt17ReportNumber(record) + '.html';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
