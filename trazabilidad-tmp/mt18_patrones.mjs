import {
  getCorrection, getExpandedU, getK
} from "./calibraciones_mt15%20copy/core/metrology_core/thread/core/mt16_thread_traceability_engine.js";

export async function loadMT18Patterns(client) {
  const [inventory,certified] = await Promise.all([
    client.from("v_patrones_certificados_vigentes")
      .select("patron_id,certificado_id,codigo,descripcion,tipo_patron,numero_certificado,fecha_calibracion,fecha_vencimiento,conforme")
      .eq("activo",true).order("codigo"),
    client.from("v_patron_valores_activos")
      .select("patron_id,certificado_id,nominal,unidad,correccion,incertidumbre,incertidumbre_us,k,numero_certificado,estado,rango_desde,rango_hasta")
      .eq("activo",true).order("patron_id")
  ]);
  if (inventory.error || certified.error) throw inventory.error || certified.error;
  const values = new Map();
  for (const row of certified.data || []) {
    if (!values.has(row.certificado_id)) values.set(row.certificado_id,[]);
    values.get(row.certificado_id).push(row);
  }
  return (inventory.data || []).map(pattern=>({...pattern,values:values.get(pattern.certificado_id) || []}));
}

export function matchesMT18Pattern(pattern,interior) {
  const name=[pattern.tipo_patron,pattern.descripcion].join(" ").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
  return interior ? /\banillo\b/.test(name) : /\btrimos\b|\bbanco\b.*\b(?:longitudinal|horizontal)\b/.test(name);
}

export const MT18_PRIMARY_BANK="TA-102610011";

const usableStates=new Set(["VIGENTE","ACTIVO","APROBADO"]);

export function mt18PatternValues(pattern,nominal,interior) {
  const rows=pattern.values.filter(row=>String(row.unidad).trim().toLowerCase()==="mm" &&
    usableStates.has(String(row.estado).trim().toUpperCase()));
  const envelope=!interior && pattern.codigo==="1288" && pattern.numero_certificado==="C-11377.00002";
  const exact=rows.filter(row=>row.nominal!==null && Math.abs(Number(row.nominal)-nominal)<1e-8);
  const row=envelope ? rows.find(r=>r.rango_desde!==null && r.rango_hasta!==null &&
    nominal>=Number(r.rango_desde) && nominal<=Number(r.rango_hasta)) : exact.length===1 ? exact[0] : null;
  if (!row && exact.length===0 && !interior && pattern.codigo===MT18_PRIMARY_BANK &&
      pattern.numero_certificado==="00275LAT 26-M0193") {
    const points=rows.filter(r=>r.nominal!=null && r.correccion!=null && r.correccion!=="" &&
      getExpandedU(r)>0 && getK(r)===2).sort((a,b)=>a.nominal-b.nominal);
    const right=points.findIndex(r=>Number(r.nominal)>nominal);
    if (right<1) return null;
    const lower=points[right-1], upper=points[right];
    const fraction=(nominal-Number(lower.nominal))/(Number(upper.nominal)-Number(lower.nominal));
    const correction=getCorrection(lower)+(getCorrection(upper)-getCorrection(lower))*fraction;
    if (!Number.isFinite(correction)) return null;
    return {correction, uncertainty:Math.max(getExpandedU(lower),getExpandedU(upper)), coverage:2,
      interpolated:true, referencePoints:[Number(lower.nominal),Number(upper.nominal)]};
  }
  if (!row || (!envelope && (row.correccion===null || row.correccion===""))) return null;
  const result={correction:getCorrection(row,nominal),uncertainty:getExpandedU(row,nominal),coverage:getK(row)};
  return Number.isFinite(result.correction) && result.uncertainty>0 && result.coverage>0 ? result : null;
}

export function selectMT18Pattern(catalog, nominals, interior, division, date) {
  const maxU=interior ? (division===0.01 ? 0.002 : 0.0005) : Infinity;
  const eligible=catalog.filter(p=>matchesMT18Pattern(p,interior) && !mt18PatternIssue(p,nominals,interior,date))
    .map(pattern=>({pattern,u:Math.max(...nominals.map(n=>mt18PatternValues(pattern,n,interior).uncertainty))}))
    .filter(candidate=>candidate.u<=maxU);
  return eligible.sort((a,b)=>{
    const priority = Number(!interior && b.pattern.codigo===MT18_PRIMARY_BANK) -
      Number(!interior && a.pattern.codigo===MT18_PRIMARY_BANK);
    return priority || a.u-b.u;
  })[0]?.pattern ?? null;
}

export function mt18PatternIssue(pattern,nominals,interior,date) {
  if (!pattern.certificado_id || !pattern.numero_certificado || !pattern.fecha_calibracion || !pattern.fecha_vencimiento) return "Certificado incompleto";
  if (pattern.conforme===false) return "Certificado no conforme";
  if (date && date<pattern.fecha_calibracion) return "Fecha anterior al certificado";
  if (date && date>pattern.fecha_vencimiento) return "Certificado vencido";
  if (nominals.some(n=>!mt18PatternValues(pattern,n,interior))) return interior ? "Sin valor certificado para el diámetro elegido" : "Sin cobertura para todos los puntos de la pauta";
  return "";
}
