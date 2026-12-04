export const DIAS_AVISO_PATRON = 30;

const fechaMadrid = new Intl.DateTimeFormat("sv-SE", {dateStyle:"short", timeZone:"Europe/Madrid"});
const dia = 86400000;
export const etiquetasPatron = {
  vigente:"Vigente", proximo:"Próximo a vencer", fuera:"Vencido",
  pendiente:"Datos pendientes", noConforme:"No conforme", inactivo:"Inactivo"
};

export function estadoPatron(p, hoy=fechaMadrid.format(new Date())) {
  const dias = (Date.parse(p.proxima) - Date.parse(hoy)) / dia;
  if (p.activo === false) return {estado:"inactivo", dias};
  if (p.conforme === false) return {estado:"noConforme", dias};
  if (dias < 0) return {estado:"fuera", dias};
  if (!Number.isFinite(dias) || !p.ultima || !p.certificado_id || p.proxima < p.ultima || p.ultima > hoy)
    return {estado:"pendiente", dias};
  return {estado:dias <= DIAS_AVISO_PATRON ? "proximo" : "vigente", dias};
}

export const requiereAtencion = estado => estado !== "vigente" && estado !== "inactivo";

export async function cargarAgendaPatrones(client, {detalle=false}={}) {
  const consultas=[
    client.from("v_patrones_certificados_vigentes")
      .select("patron_id,codigo,descripcion,familia,fabricante,modelo,numero_serie,rango,activo,certificado_id,numero_certificado,laboratorio,acreditacion,fecha_calibracion,fecha_vencimiento,conforme,archivo_url")
      .order("codigo")
  ];
  if (detalle) {
    consultas.push(client.from("patrones").select("id,unidad,incertitud_certificada,factor_cobertura,factor_k,trazabilidad"));
    consultas.push(client.from("v_patron_valores_activos")
      .select("certificado_id,nominal,unidad,correccion,incertidumbre,incertidumbre_us,k,estado").order("nominal"));
  }
  const respuestas=await Promise.all(consultas);
  for (const {error} of respuestas) if (error) throw error;
  const [agenda,fichas,valores]=respuestas.map(r=>r.data ?? []);
  const fichasPorId=new Map((fichas ?? []).map(f=>[f.id,f]));
  const puntosPorCertificado=new Map();
  for (const punto of valores ?? []) {
    if (!puntosPorCertificado.has(punto.certificado_id)) puntosPorCertificado.set(punto.certificado_id,[]);
    puntosPorCertificado.get(punto.certificado_id).push(punto);
  }
  return agenda.map(p=>({
    ...fichasPorId.get(p.patron_id), ...p, id:p.patron_id,
    ultima:p.fecha_calibracion, proxima:p.fecha_vencimiento,
    puntos:puntosPorCertificado.get(p.certificado_id) ?? []
  }));
}
