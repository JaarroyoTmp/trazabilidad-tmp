import { ponerQrEquipo, enlaceEquipo } from "./equipo_qr.mjs";
import { esEquipoRetirado } from "./vigencia_instrumento.mjs?v=mt17-agenda";
import { resolveFamilyFromInstrument, TMP_FAMILY_KEYS } from "./calibraciones_mt15%20copy/core/metrology_core/mt16_family_resolver.js";
import { buildMicrometroExteriorProcedure } from "./calibraciones_mt15%20copy/core/metrology_core/procedure_rules/micrometro_exterior.js?v=mt18";
import { buildMicrometroInteriorProcedure } from "./calibraciones_mt15%20copy/core/metrology_core/procedure_rules/micrometro_interior.js?v=mt18";

const $ = id => document.getElementById(id);
const norm = value => String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const fmt = new Intl.NumberFormat("es-ES", {maximumFractionDigits:3});
const family = TMP_FAMILY_KEYS;
const types = new Map([
  [family.MICROMETRO_EXTERIOR, {name:"Exteriores", pattern:"Bloques patrón longitudinales adecuados al alcance.", build:buildMicrometroExteriorProcedure}],
  [family.MICROMETRO_INTERIOR_3_CONTACTOS, {name:"Interiores", pattern:"Anillos patrón para el tipo de contactos y el rango del equipo.", build:buildMicrometroInteriorProcedure}]
]);

function parseRange(value) {
  const m = String(value ?? "").trim().match(/^[Ø⌀]?\s*(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)\s*(?:mm)?$/i);
  if (!m) return null;
  const [rango_min,rango_max] = m.slice(1).map(x=>Number(x.replace(",",".")));
  return rango_max > rango_min ? {rango_min,rango_max} : null;
}

let inventory;
let matches = [];
async function getInventory() {
  if (inventory) return inventory;
  const {data,error} = await window.supabase.from("instrumentos")
    .select("id,codigo,descripcion,fabricante,rango,precision,estado")
    .or("descripcion.ilike.%micrometro%,descripcion.ilike.%micrómetro%")
    .order("codigo").limit(500);
  if (error) throw error;
  inventory = (data ?? []).filter(i=>!esEquipoRetirado(i) && types.has(resolveFamilyFromInstrument(i).family));
  return inventory;
}

function show(equipment) {
  $("equipment").hidden = $("plan").hidden = !equipment;
  if (!equipment) return;
  const type=types.get(resolveFamilyFromInstrument(equipment).family);
  $("equipment-title").textContent=`${equipment.codigo} · ${equipment.descripcion}`;
  $("equipment-info").textContent=[type.name,equipment.fabricante,
    `Alcance: ${equipment.rango || "pendiente"}`,
    `División de escala: ${equipment.precision || "pendiente"}`].filter(Boolean).join(" · ");
  $("file").href=enlaceEquipo(equipment.codigo)+"&vista=ficha";
  ponerQrEquipo($("qr"),equipment.codigo);
  $("pattern").textContent=type.pattern;
  const range=parseRange(equipment.rango);
  const points=range ? type.build(range).funciones[0].puntos : [];
  $("plan-status").textContent=points.length
    ? (type.name==="Interiores" ? "Confirma el tipo de contactos antes de elegir los anillos." : "")
    : "Revisa el alcance en la ficha para poder proponer los puntos.";
  $("point-table").hidden=!points.length;
  $("points").replaceChildren(...points.map((point,index)=>{
    const row=document.createElement("tr");
    for(const value of [index+1,fmt.format(point.nominal),point.repeticiones]) row.insertCell().textContent=value;
    return row;
  }));
  const url=new URL(location.href);
  url.searchParams.set("codigo",equipment.codigo);
  history.replaceState(null,"",url);
}

async function search() {
  const query=norm($("query").value);
  if (!query) return;
  const button=$("search").querySelector("button");
  button.disabled=true;
  $("choices-label").hidden=true;
  show(null);
  $("status").textContent="Buscando micrómetros…";
  try {
    const results=(await getInventory()).filter(i=>norm([i.codigo,i.descripcion,i.fabricante].join(" ")).includes(query));
    const exact=results.filter(i=>norm(i.codigo)===query);
    matches=exact.length ? exact : results;
    $("choices").replaceChildren(new Option("Selecciona un micrómetro",""),
      ...matches.map((i,j)=>new Option(`${i.codigo} · ${i.descripcion}`,j)));
    $("choices-label").hidden=matches.length<2;
    $("status").textContent=matches.length ? "" : "No hay micrómetros activos que coincidan con la búsqueda.";
    if (matches.length===1) show(matches[0]);
  } catch {
    $("status").textContent="No se pudieron consultar los equipos. Vuelve a pulsar Buscar.";
  } finally {
    button.disabled=false;
  }
}
$("search").addEventListener("submit",event=>{event.preventDefault();search();});
$("choices").addEventListener("change",()=>show(matches[$("choices").value]));
$("query").value=new URLSearchParams(location.search).get("codigo") || "";
if ($("query").value) search();
