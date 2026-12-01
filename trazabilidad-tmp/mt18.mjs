import {mt16Access} from "./mt16_cloud.js";
import {loadMT18Patterns,matchesMT18Pattern,mt18PatternValues,mt18PatternIssue} from "./mt18_patrones.mjs";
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
let catalog;
let catalogRequest;
let currentMethod;
let publication;
let saving=false;
let attempt;
let finished;
const settingFields=["indication","criterion","zero-c","zero-u","cal-c","cal-u","bank-document","bank-u-max"];
const precision = new Intl.NumberFormat("es-ES",{maximumFractionDigits:8});
const today = new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Madrid",dateStyle:"short"}).format(new Date());
$("date").max = today;
const number = value => /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value.trim())
  ? Number(value.trim().replace(",",".")) : NaN;

function draftKey() {
  return `tmp:mt18:v1:${worksheet.equipment.id}:${worksheet.division}:${worksheet.points.map(p=>p[1]).join(",")}`;
}
function metrologyMethod() {
  const pattern=$("pattern-choice").value;
  if (!pattern) return "";
  if (pattern==="manual") return "manual";
  const record=(catalog || []).find(p=>p.patron_id===pattern);
  if (!record) return "";
  return worksheet.interior ? "anillo" : `banco:${record.patron_id}:${record.certificado_id}`;
}
function settingsKey(method) {
  return `${draftKey()}:config:${method}`;
}
function readSettings(method) {
  if (!method) return null;
  try { return JSON.parse(localStorage.getItem(settingsKey(method))); } catch { return null; }
}
function indicationFromEquipment() {
  if (worksheet.interior) return "analog";
  const description=norm(worksheet.equipment.descripcion);
  if (/\bdigital\b/.test(description)) return "digital";
  return /\banalogic[oa]\b|\bnonio\b/.test(description) ? "analog" : "";
}
function applySettings({restoreDraft=false}={}) {
  const method=metrologyMethod();
  if (method===currentMethod && !restoreDraft) return;
  const previous=currentMethod;
  currentMethod=method;
  const values=readSettings(method);
  if (previous && method!==previous && !restoreDraft) {
    for (const id of settingFields) $(id).value="";
  }
  for (const id of settingFields) {
    if (values?.[id]!==undefined) $(id).value=values[id];
  }
  if (!$("indication").value) $("indication").value=indicationFromEquipment();
  $("technical-status").textContent="";
}
function saveSettings() {
  if (!worksheet) return;
  if (!currentMethod || !$("indication").value || !$("criterion").value.trim() || !readLimits("zero") || !readLimits("cal") ||
      (currentMethod.startsWith("banco:") && !hasBankCriteria())) {
    $("technical-status").textContent="Selecciona el método y completa la configuración aprobada antes de guardarla.";
    return;
  }
  try {
    localStorage.setItem(settingsKey(currentMethod),JSON.stringify(Object.fromEntries(settingFields.map(id=>[id,$(id).value]))));
    $("technical-settings").open=false;
    remember();
    updateWorksheet();
  } catch {
    $("technical-status").textContent="El navegador no pudo guardar la configuración.";
  }
}
function hasBankCriteria() {
  const max=number($("bank-u-max").value);
  return Boolean($("bank-document").value.trim()) && Number.isFinite(max) && max>0;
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
  $("date").value=saved.date ?? today;
  renderPatternChoices(saved["pattern-choice"] ?? (saved["pattern-0-cert"] ? "manual" : ""));
  for (const field of $("worksheet").querySelectorAll("[data-draft]")) {
    if (field.id==="pattern-choice") continue;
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
  if (!worksheet) publication=null;
  $("publication-status").textContent="";
  $("open-report").hidden=true;
  if (!worksheet) return;
  $("patterns").replaceChildren(...worksheet.nominals.map(patternFields));
  $("series").replaceChildren(...points.map(readingRow));
  $("contacts-label").hidden = !worksheet.interior;
  currentMethod="";
  $("technical-settings").open=false;
  restore();
  applySettings({restoreDraft:true});
  updateWorksheet();
  if (!catalog) refreshPatterns();
}

function renderPatternChoices(previous=$("pattern-choice").value) {
  const select=$("pattern-choice");
  const candidates=(catalog || []).filter(p=>matchesMT18Pattern(p,worksheet.interior));
  $("pattern-choice-label").firstChild.textContent=worksheet.interior ? "Anillo patrón del catálogo" : "Banco patrón del catálogo";
  const eligible=[];
  select.replaceChildren(new Option("Selecciona un patrón",""));
  for (const pattern of candidates) {
    const issue=mt18PatternIssue(pattern,worksheet.nominals,worksheet.interior,$("date").value);
    const option=new Option([pattern.codigo,pattern.descripcion,issue].filter(Boolean).join(" · "),pattern.patron_id);
    option.disabled=Boolean(issue);
    if (!issue) eligible.push(option.value);
    select.append(option);
  }
  select.append(new Option(worksheet.interior ? "Introducir un certificado manualmente" : "Usar calas y registrar sus certificados","manual"));
  if (previous && ![...select.options].some(o=>o.value===previous)) {
    const unavailable=new Option("Patrón del borrador · pendiente de recuperar",previous);
    unavailable.disabled=true;
    select.append(unavailable);
  }
  select.value=previous || (eligible.length===1 ? eligible[0] : "");
  if (select.selectedIndex===-1) select.value="";
}
async function refreshPatterns() {
  if (catalogRequest) return;
  const status=$("catalog-status");
  status.textContent="Consultando Patrones…";
  $("refresh-patterns").disabled=true;
  catalogRequest=loadMT18Patterns(window.supabase);
  try {
    catalog=await catalogRequest;
    status.textContent="";
  } catch {
    catalog=undefined;
    status.textContent="No se pudo consultar Patrones. Pulsa Actualizar lista para reintentar.";
  } finally {
    catalogRequest=null;
    $("refresh-patterns").disabled=false;
    if (worksheet) {
      renderPatternChoices();
      applySettings();
      updateWorksheet();
    }
  }
}

function showPatternSummary(pattern,values) {
  const host=$("catalog-summary");
  host.replaceChildren();
  if (!pattern) return;
  const summary=document.createElement("p");
  summary.textContent=[pattern.codigo,pattern.numero_certificado,pattern.fecha_vencimiento && "Válido hasta "+pattern.fecha_vencimiento].filter(Boolean).join(" · ");
  host.append(summary);
  const list=document.createElement("ul");
  for (const [index,value] of values.entries()) {
    if (!value) continue;
    const item=document.createElement("li");
    item.textContent=`${fmt.format(worksheet.nominals[index])} mm · Corrección ${precision.format(value.correction)} mm · U ${precision.format(value.uncertainty)} mm · k ${precision.format(value.coverage)}`;
    list.append(item);
  }
  if (list.childElementCount) {
    const details=document.createElement("details");
    const title=document.createElement("summary");
    title.textContent="Valores certificados por punto";
    details.append(title,list);
    host.append(details);
  }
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
  if (!worksheet) {publication=null;return;}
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
  const savedSettings=readSettings(currentMethod);
  const configured=Boolean(savedSettings) && settingFields.every(id=>savedSettings[id]===$(id).value);
  $("technical-summary").textContent=configured ? "Criterio aplicado · "+$("criterion").value : "Configuración metrológica pendiente de guardar.";
  $("review-technical").hidden=configured;
  if (!configured || !zeroLimits || !calLimits || !$("criterion").value.trim()) reasons.push("Calidad debe dejar guardada la configuración de este equipo y método.");

  const selected=$("pattern-choice").value;
  const manual=selected==="manual";
  const bank=!worksheet.interior && Boolean(selected) && !manual;
  $("patterns").hidden=!manual;
  $("bank-method").hidden=!bank;
  const found=(catalog || []).find(p=>p.patron_id===selected && matchesMT18Pattern(p,worksheet.interior));
  const issue=found && mt18PatternIssue(found,worksheet.nominals,worksheet.interior,date);
  const values=worksheet.nominals.map((nominal,index)=>manual ? readPattern(index,date)
    : found && !issue ? mt18PatternValues(found,nominal,worksheet.interior) : null);
  showPatternSummary(found,values);
  if (!selected) reasons.push("Seleccionar un patrón del catálogo.");
  else if (values.includes(null)) reasons.push(issue || "Completar los datos del patrón y comprobar la vigencia del certificado.");
  if (bank) {
    const max=number($("bank-u-max").value);
    if (!hasBankCriteria()) reasons.push("Indicar el método aprobado para el banco y su incertidumbre máxima admitida.");
    else if (values.some(value=>value && value.uncertainty>max)) reasons.push("La incertidumbre del banco supera el máximo aprobado en algún punto.");
  } else if (!manual && values.some(value=>value && value.uncertainty>(worksheet.division===0.01 ? 0.002 : 0.0005))) {
    reasons.push("La incertidumbre del anillo supera el límite del procedimiento.");
  }
  const resolution=indication==="analog" ? worksheet.division/2 : indication==="digital" ? worksheet.division : NaN;
  const series=worksheet.points.map((_,index)=>Array.from({length:MT18_REPETITIONS},(_,n)=>number($(`r-${index}-${n}`).value)));
  if (series.some((readings,index)=>!(reused && index===1) && readings.some(v=>!Number.isFinite(v)))) reasons.push("Completar las cinco lecturas de cada serie.");
  const evaluations=worksheet.points.map(([,nominal],index)=>{
    const pattern=values[worksheet.nominals.indexOf(nominal)];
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
  publication=result && found ? {
    instrumento_id:worksheet.equipment.id, fecha:date, operario:$("operator").value.trim(),
    tipo:worksheet.interior ? "interior" : "exterior", indicacion:indication, ajustado:adjusted,
    ajuste:adjusted==="yes" ? $("adjustment").value.trim() : null,
    comprobado:$("setup").checked, tres_contactos:worksheet.interior && $("contacts").checked,
    criterio:$("criterion").value.trim(), limites:{cero:zeroLimits,calibracion:calLimits},
    patron_id:found.patron_id, certificado_id:found.certificado_id,
    banco_metodo:bank ? $("bank-document").value.trim() : null,
    banco_u_max:bank ? number($("bank-u-max").value) : null,
    anillo:worksheet.interior ? worksheet.nominals[0] : null,
    series:reused ? [series[0],null] : series
  } : null;
  const published=publication && finished?.request===JSON.stringify(publication);
  $("save-mt18").disabled=!publication || saving || Boolean(published);
  $("open-report").hidden=!published;
  if (result && !found) $("publication-status").textContent="Para guardar el informe elige un patrón certificado del catálogo.";
  else if (!saving && !published) $("publication-status").textContent="";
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

async function saveCalibration() {
  if (!publication || saving) return;
  const payload=publication;
  const request=JSON.stringify(payload);
  const scope=draftKey();
  const status=$("publication-status");
  saving=true;
  $("save-mt18").disabled=true;
  status.textContent="Guardando calibración…";
  try {
    if (!await mt16Access()) {
      window.dispatchEvent(new CustomEvent("mt16-request-login"));
      status.textContent="Identifícate con el acceso de Calidad y vuelve a pulsar Guardar.";
      return;
    }
    if (attempt?.request!==request) {
      let pending;
      try { pending=JSON.parse(localStorage.getItem(scope+":publicacion")); } catch {}
      attempt=pending?.request===request ? pending : {request,id:crypto.randomUUID()};
      try { localStorage.setItem(scope+":publicacion",JSON.stringify(attempt)); } catch {}
    }
    const {data,error}=await window.supabase.rpc("guardar_calibracion_mt18",{p_id:attempt.id,p:payload});
    if (error || !data?.numero) throw error || new Error("Supabase no devolvió el número de informe.");
    finished={request};
    const link=$("open-report");
    link.href="./certificados.ver.html?id="+encodeURIComponent(data.numero);
    link.hidden=!publication || JSON.stringify(publication)!==request;
    status.textContent=`Guardado · ${data.numero} · ${data.resultado}`;
  } catch (error) {
    status.textContent="No se pudo guardar: "+(error.message || "vuelve a intentarlo.");
  } finally {
    saving=false;
    $("save-mt18").disabled=!publication || finished?.request===JSON.stringify(publication);
  }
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
  $("pattern").textContent = (interior ? "Anillo patrón" : "Banco patrón en medición directa. Calas como alternativa del manual") + (documentedDivision && interior
    ? ` · Incertidumbre máxima del patrón: ${division===0.01 ? "0,002" : "0,0005"} mm.`
    : documentedDivision ? "." : " · Revisa la división de escala en la ficha.");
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
    $("plan-status").textContent = "Comprueba el cero en recepción en el punto inferior. Si requiere ajuste, regístralo antes de medir los tres puntos de calibración.";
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
$("worksheet").addEventListener("input",event=>{
  if (!worksheet) return;
  if (event.target.id==="date") renderPatternChoices();
  if (event.target.id==="pattern-choice" || event.target.id==="date") applySettings();
  remember();
  updateWorksheet();
});
$("review-technical").addEventListener("click",()=>{
  $("technical-settings").open=true;
  $("indication").focus();
});
$("save-technical").addEventListener("click",saveSettings);
$("refresh-patterns").addEventListener("click",refreshPatterns);
$("save-mt18").addEventListener("click",saveCalibration);
$("print").addEventListener("click",()=>window.print());
$("ring").addEventListener("change",showInteriorPoints);
$("choices").addEventListener("change",()=>show(matches[$("choices").value]));
$("query").value=new URLSearchParams(location.search).get("codigo") || "";
if ($("query").value) search();
