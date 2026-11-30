import { calculateMicrometerPoint, micrometerAccepted, MT18_REPETITIONS } from "./calibraciones_mt15%20copy/core/metrology_core/procedure_rules/micrometro_calculo.js";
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
let worksheet;
let context;
const precision = new Intl.NumberFormat("es-ES",{maximumFractionDigits:8});
const today = new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Madrid",dateStyle:"short"}).format(new Date());
$("date").max = today;
const number = value => /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value.trim())
  ? Number(value.trim().replace(",",".")) : NaN;

function draftKey() {
  return `tmp:mt18:v1:${worksheet.equipment.id}:${worksheet.division}:${worksheet.points.map(p=>p[1]).join(",")}`;
}
function remember() {
  if (!worksheet) return;
  const fields = [...$("worksheet").querySelectorAll("[data-draft]")];
  const data = Object.fromEntries(fields.map(field=>[field.id,field.type==="checkbox" ? field.checked : field.value]));
  try { localStorage.setItem(draftKey(),JSON.stringify(data)); } catch {}
}
function restore() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(draftKey())) || {}; } catch {}
  for (const field of $("worksheet").querySelectorAll("[data-draft]")) {
    if (field.type==="checkbox") field.checked = Boolean(saved[field.id]);
    else field.value = saved[field.id] ?? (field.id==="date" ? today : "");
  }
}

function input(id,label,type="text") {
  const field = document.createElement("input");
  field.id = id;
  field.type = type;
  field.setAttribute("aria-label",label);
  field.dataset.draft = "";
  return field;
}
function patternFields(nominal,index) {
  const box = document.createElement("fieldset");
  const title = document.createElement("legend");
  title.textContent = `Patrón de ${fmt.format(nominal)} mm`;
  const grid = document.createElement("div");
  grid.className = "grid";
  for (const [name,label,type,decimal] of [
    ["code","Código del patrón"],["cert","Certificado"],["issued","Fecha del certificado","date"],
    ["expiration","Válido hasta","date"],["c","Corrección certificada (mm)","text",true],
    ["u","U certificada (mm)","text",true],["k","Factor k del patrón","text",true]
  ]) {
    const wrapper = document.createElement("label");
    const field = input(`pattern-${index}-${name}`,label,type);
    if (decimal) field.inputMode = "decimal";
    wrapper.append(label,field);
    grid.append(wrapper);
  }
  box.append(title,grid);
  return box;
}
function readingRow([label,nominal],index) {
  const row = document.createElement("tr");
  row.id = "reading-row-"+index;
  row.insertCell().textContent = label;
  row.insertCell().textContent = fmt.format(nominal);
  for (let reading=0;reading<MT18_REPETITIONS;reading++) {
    const field = input(`r-${index}-${reading}`,`${label}, lectura ${reading+1}`);
    field.inputMode = "decimal";
    row.insertCell().append(field);
  }
  row.insertCell().id = "c-"+index;
  row.insertCell().id = "u-"+index;
  return row;
}
function openWorksheet(points) {
  worksheet = points.length ? {...context,points,nominals:[...new Set(points.map(p=>p[1]))]} : null;
  $("worksheet").hidden = !worksheet;
  if (!worksheet) return;
  $("patterns").replaceChildren(...worksheet.nominals.map(patternFields));
  $("series").replaceChildren(...points.map(readingRow));
  $("contacts-label").hidden = !worksheet.interior;
  restore();
  updateWorksheet();
}

function readPattern(index,date) {
  const get = key => $(`pattern-${index}-${key}`).value.trim();
  const pattern = {correction:number(get("c")),uncertainty:number(get("u")),coverage:number(get("k"))};
  const maxUncertainty = worksheet.division===0.01 ? 0.002 : 0.0005;
  const issued=get("issued"), expires=get("expiration");
  if (!get("code") || !get("cert") || !issued || !expires || !date || date<issued || date>expires ||
      !Number.isFinite(pattern.correction) ||
      !(pattern.uncertainty > 0 && pattern.uncertainty <= maxUncertainty) ||
      !Number.isFinite(pattern.coverage) || !(pattern.coverage > 0)) return null;
  return pattern;
}
function readLimits(phase) {
  const correction=number($(`${phase}-c`).value), uncertainty=number($(`${phase}-u`).value);
  return Number.isFinite(correction) && correction>=0 && Number.isFinite(uncertainty) && uncertainty>0
    ? {correction,uncertainty} : null;
}
function updateWorksheet() {
  if (!worksheet) return;
  const reasons=[];
  const date=$("date").value;
  const indication=$("indication").value;
  const adjusted=$("adjusted").value;
  const reused=worksheet.interior && adjusted==="no";
  $("reading-row-1").hidden=reused;
  $("repeat-note").hidden=!reused;
  $("adjustment-label").hidden=adjusted!=="yes";
  if (!date || date>today || !$("operator").value.trim()) reasons.push("Fecha válida y operario.");
  if (!$("setup").checked) reasons.push("Confirmar las comprobaciones del equipo.");
  if (!indication || (worksheet.interior && (indication!=="analog" || !$("contacts").checked))) {
    reasons.push(worksheet.interior ? "Confirmar indicación analógica y tres contactos." : "Indicar si la escala es analógica o digital.");
  }
  if (!adjusted) reasons.push("Indicar si se ajustó el cero.");
  if (adjusted==="yes" && !$("adjustment").value.trim()) reasons.push("Registrar el ajuste efectuado en el cero.");
  const zeroLimits=readLimits("zero"), calLimits=readLimits("cal");
  if (!zeroLimits || !calLimits || !$("criterion").value.trim()) reasons.push("Documento y límites aprobados de cero y calibración.");

  const patterns=worksheet.nominals.map((_,index)=>readPattern(index,date));
  if (patterns.includes(null)) reasons.push("Patrón identificado, certificado vigente en la fecha de calibración y datos de corrección, U y k válidos.");
  const resolution=indication==="analog" ? worksheet.division/2 : indication==="digital" ? worksheet.division : NaN;
  const series=worksheet.points.map((_,index)=>Array.from({length:MT18_REPETITIONS},(_,n)=>number($(`r-${index}-${n}`).value)));
  if (series.some((readings,index)=>!(reused && index===1) && readings.some(v=>!Number.isFinite(v)))) reasons.push("Completar las cinco lecturas de cada serie.");
  const evaluations=worksheet.points.map(([,nominal],index)=>{
    const pattern=patterns[worksheet.nominals.indexOf(nominal)];
    const readings=series[reused && index===1 ? 0 : index];
    const result=pattern && calculateMicrometerPoint({nominal,readings,resolution,pattern});
    $("c-"+index).textContent=result ? precision.format(result.correction) : "—";
    $("u-"+index).textContent=result ? precision.format(result.uncertainty) : "—";
    return result;
  });
  const reception=evaluations[0];
  if (reception && zeroLimits && adjusted==="no" && Math.abs(reception.correction)>zeroLimits.correction+1e-12) {
    reasons.push("El cero superó el límite de corrección en recepción. Registra el ajuste y repite la calibración.");
  }

  let result="";
  if (!reasons.length) {
    const finalZero=adjusted==="yes" ? evaluations[1] : reception;
    const zeroOk=micrometerAccepted(finalZero,zeroLimits);
    const calOk=evaluations.slice(1).every(point=>micrometerAccepted(point,calLimits));
    result=zeroOk && calOk ? "APTO" : "NO APTO";
  }
  const decision=$("decision");
  decision.dataset.result=result;
  decision.textContent=result ? `Dictamen del registro local · ${result}` : "Dictamen pendiente";
  $("issues").hidden=!reasons.length;
  $("issues").replaceChildren(...reasons.map(reason=>{
    const item=document.createElement("li");
    item.textContent=reason;
    return item;
  }));
}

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
  const points=ring ? [["Cero en recepción",ring,"5"],["Calibración",ring,"Reutilizar las 5 si no se ajusta el cero. Si se ajusta, repetir 5."]] : [];
  showPoints(points);
  openWorksheet(points);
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
  openWorksheet([]);
  context={equipment,interior,division};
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
    const points=[["Cero en recepción",plan.zero,"5"],...plan.points.map((point,i)=>[
      ["Calibración · inferior","Calibración · centro","Calibración · superior"][i],point,"5"
    ])];
    showPoints(points);
    openWorksheet(points);
  }
}

function show(equipment) {
  $("equipment").hidden = $("plan").hidden = !equipment;
  if (!equipment) {openWorksheet([]);return;}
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
$("worksheet").addEventListener("input",()=>{remember();updateWorksheet();});
$("print").addEventListener("click",()=>window.print());
$("ring").addEventListener("change",showInteriorPoints);
$("choices").addEventListener("change",()=>show(matches[$("choices").value]));
$("query").value=new URLSearchParams(location.search).get("codigo") || "";
if ($("query").value) search();
