import {reportDocument,reportTable} from "./mt17_reports.js?v=plantilla-mt18";

const escape=value=>String(value ?? "—").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const format=new Intl.NumberFormat("es-ES",{maximumFractionDigits:9});
const mm=value=>Number.isFinite(value) ? format.format(value) : "—";

export function buildMT18Report(certificate) {
  const {solicitud:p,equipo,patron,puntos,proxima,resolucion}=certificate.datos;
  const scope=p.tipo==="interior" ? "Interiores · Tres contactos" : "Exteriores · Medición directa con banco";
  const record={fecha:p.fecha,resultado:certificate.estado_final,equipo_snapshot:equipo,datos:{operario:p.operario}};
  const content=`
    <h2>Equipo y patrón</h2>
    <div class="document-fields">
      <p><b>Micrómetro</b> · ${escape(equipo.descripcion)}</p>
      <p><b>Fabricante</b> · ${escape(equipo.fabricante)}</p>
      <p><b>División de escala</b> · ${mm(equipo.precision)} mm</p>
      <p><b>Resolución utilizada</b> · ${mm(resolucion)} mm</p>
      <p><b>Patrón</b> · ${escape(patron.codigo)} · ${escape(patron.descripcion)}</p>
      <p><b>Certificado del patrón</b> · ${escape(patron.certificado)}</p>
      <p><b>Patrón válido hasta</b> · ${escape(patron.vigencia)}</p>
      <p><b>Próxima calibración</b> · ${escape(proxima)}</p>
    </div>
    <h2>Método y criterio</h2>
    <p>Manual MT-15 · revisión 04 · capítulo ${p.tipo==="interior" ? "13" : "2"}</p>
    ${p.banco_metodo ? `<p><b>Método con banco</b> · ${escape(p.banco_metodo)} · U máxima del banco: ${mm(p.banco_u_max)} mm</p>` : ""}
    <p><b>Criterio</b> · ${escape(p.criterio)}</p>
    <p><b>Cero</b> · |corrección| ≤ ${mm(p.limites.cero.correction)} mm · U ≤ ${mm(p.limites.cero.uncertainty)} mm</p>
    <p><b>Calibración</b> · |corrección| ≤ ${mm(p.limites.calibracion.correction)} mm · U ≤ ${mm(p.limites.calibracion.uncertainty)} mm</p>
    <p><b>Ajuste en recepción</b> · ${escape(p.ajuste || "Sin ajuste")}</p>
    ${p.tipo==="interior" && p.ajustado==="no" ? "<p>La calibración reutiliza las lecturas de recepción.</p>" : ""}
    <h2>Resultados</h2>
    ${reportTable("Lecturas (mm)",["Punto","Nominal","L1","L2","L3","L4","L5","Media"],puntos.map((v,i)=>[i===0?"Cero en recepción":"Calibración",mm(v.nominal),...v.lecturas.map(mm),mm(v.media)]))}
    ${reportTable("Corrección e incertidumbre (mm)",["Punto","Nominal","C patrón","U patrón","k patrón","Corrección","U (k=2,87)"],puntos.map((v,i)=>[i===0?"Cero en recepción":"Calibración",...["nominal","correccion_patron","u_patron","k_patron","correccion","incertidumbre"].map(key=>mm(v[key]))]))}
  `;
  return reportDocument(record,"Informe de calibración de micrómetro",content,scope,"MT18",certificate.numero);
}
