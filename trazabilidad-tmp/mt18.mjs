import { ponerQrEquipo, enlaceEquipo } from "./equipo_qr.mjs";
import { esEquipoRetirado } from "./vigencia_instrumento.mjs?v=mt17-agenda";
import { resolveFamilyFromInstrument, TMP_FAMILY_KEYS } from "./calibraciones_mt15%20copy/core/metrology_core/mt16_family_resolver.js";
import { buildMT18ExteriorPlan } from "./calibraciones_mt15%20copy/core/metrology_core/procedure_rules/micrometro_exterior.js?v=manual-mt15";
import { buildMT18InteriorPlan } from "./calibraciones_mt15%20copy/core/metrology_core/procedure_rules/micrometro_interior.js?v=manual-mt15";

const $ = id => document.getElementById(id);
const norm = value => String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const fmt = new Intl.NumberFormat("es-ES", {maximumFractionDigits:3});
const family = TMP_FAMILY_KEYS;
const types = new Map([
  [family.MICROMETRO_EXTERIOR, {name:"Exteriores", chapter:2, build:buildMT18ExteriorPlan}],
  [family.MICROMETRO_INTERIOR_3_CONTACTOS, {name:"Interiores", chapter:13, build:buildMT18InteriorPlan}]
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

function showPoints(points) {
  $("point-table").hidden = !points.length;
  $("points").replaceChildren(...points.map(([label,nominal,count])=>{
    const row=document.createElement("tr");
    for (const value of [label,fmt.format(nominal),count]) row.insertCell().textContent=value;
    return row;
  }));
}

function showInteriorPoints() {
  const ring = Number($("ring").value);
  showPoints(ring ? [["Cero en recepción",ring,"5"],["Calibración",ring,"Reutilizar las 5 si no se ajusta el cero. Si se ajusta, repetir 5."]] : []);
}

function showPlan(equipment, type) {
  const range = parseRange(equipment.rango);
  const plan = range && type.build(range);
  const division = Number(String(equipment.precision ?? "").trim().replace(",",".").replace(/\s*mm$/i,""));
  const documentedDivision = [0.01,0.005,0.001].includes(division);
  const interior = type.chapter === 13;
  const marking = norm(equipment.descripcion);
  const unsupportedInterior = interior && /\bdigital\b|\b(?:2|dos)\s+(?:contactos|puntos)\b/.test(marking);
  $("procedure").textContent = `Manual MT-15 · capítulo ${type.chapter} · revisión 04`;
  $("pattern").textContent = (interior ? "Anillo patrón" : "Calas patrón") + (documentedDivision
    ? ` · Incertidumbre máxima del patrón: ${division===0.01 ? "0,002" : "0,0005"} mm.`
    : " · Revisa la división de escala en la ficha.");
  $("ring-label").hidden = true;
  $("ring").replaceChildren();
  showPoints([]);
  if (!range) {
    $("plan-status").textContent = "Revisa el alcance en la ficha.";
    return;
  }
  if (!plan || unsupportedInterior || !documentedDivision) {
    $("plan-status").textContent = "El alcance, tipo o división de escala requiere una pauta específica.";
    return;
  }
  if (interior) {
    $("plan-status").textContent = "Comprueba que sea analógico de tres contactos. Gira el anillo entre lecturas y aplica la presión con el embrague.";
    $("ring-label").hidden = false;
    if (plan.rings.length > 1) $("ring").append(new Option("Selecciona un anillo",""));
    for (const ring of plan.rings) $("ring").append(new Option(fmt.format(ring),ring));
    showInteriorPoints();
  } else {
    $("plan-status").textContent = "Comprueba el cero en recepción con la cala menor. Si requiere ajuste, registra el ajuste antes de medir las tres calas. Alterna los bordes y el centro de los contactos.";
    showPoints([["Cero en recepción",plan.zero,"5"],...plan.points.map((point,i)=>[
      ["Calibración · inferior","Calibración · centro","Calibración · superior"][i],point,"5"
    ])]);
  }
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
  showPlan(equipment,type);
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
$("ring").addEventListener("change",showInteriorPoints);
$("choices").addEventListener("change",()=>show(matches[$("choices").value]));
$("query").value=new URLSearchParams(location.search).get("codigo") || "";
if ($("query").value) search();
