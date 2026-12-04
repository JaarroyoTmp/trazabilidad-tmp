import {mt16Access} from "./mt16_cloud.js";
import {loadMT18Patterns,matchesMT18Pattern,mt18PatternValues,mt18PatternIssue,selectMT18Pattern,MT18_PRIMARY_BANK} from "./mt18_patrones.mjs?v=seleccion-rango";
import { calculateMicrometerPoint, micrometerAccepted, MT18_REPETITIONS } from "./calibraciones_mt15%20copy/core/metrology_core/procedure_rules/micrometro_calculo.js";
import { ponerQrEquipo, enlaceEquipo } from "./equipo_qr.mjs";
import { esEquipoRetirado } from "./vigencia_instrumento.mjs?v=mt17-agenda";
import { resolveFamilyFromInstrument, TMP_FAMILY_KEYS } from "./calibraciones_mt15%20copy/core/metrology_core/mt16_family_resolver.js";
import { buildMT18ExteriorPlan } from "./calibraciones_mt15%20copy/core/metrology_core/procedure_rules/micrometro_exterior.js?v=banco-rango";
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
let approvedSettings;
let approvedEquipmentLimits;
let settingsRequest;
let settingsUnavailable=false;
let settingsNeedSession=false;
let savingSettings=false;
let publication;
let pendingRecord;
let pendingSaved;
let pendingAttempt;
let accessingPending=false;
const pendingTable="mt18_registros_pendientes";
let saving=false;
let attempt;
let finished;
const settingsColumns={
  criterion:"criterio", "zero-c":"cero_c", "zero-u":"cero_u",
  "cal-c":"cal_c", "cal-u":"cal_u", "bank-document":"banco_metodo", "bank-u-max":"banco_u_max"
};
const settingFields=Object.keys(settingsColumns);
const configurationTable="mt18_configuraciones";
const precision = new Intl.NumberFormat("es-ES",{maximumFractionDigits:8});
const today = new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Madrid",dateStyle:"short"}).format(new Date());
$("date").max = today;
const number = value => /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value.trim())
  ? Number(value.trim().replace(",",".")) : NaN;

function draftKey() {
  return `tmp:mt18:v1:${worksheet.equipment.id}:${settingsScope()}`;
}
function settingsScope() {
  return `${worksheet.division}:${worksheet.points.map(p=>p[1]).join(",")}`;
}
function metrologyMethod() {
  const pattern=$("pattern-choice").value;
  if (!pattern) return "";
  if (pattern==="manual") return "manual";
  const record=(catalog || []).find(p=>p.patron_id===pattern);
  if (!record) return "";
  return worksheet.interior ? "anillo" : `banco:${record.patron_id}`;
}
function settingsIdentity() {
  return {
    tipo:worksheet.interior ? "interior" : "exterior",
    division:worksheet.division, indicacion:$("indication").value, metodo:currentMethod
  };
}
function writeSettings(values) {
  for (const id of settingFields) $(id).value=values[id] ?? "";
}
function matchesSettings(values) {
  return settingFields.every(id=>$(id).value===(values[id] ?? ""));
}
function settingsValues(row) {
  return Object.fromEntries(settingFields.map(id=>[id,String(row[settingsColumns[id]] ?? "")]));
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
  writeSettings({});
  currentMethod=method;
  const known=indicationFromEquipment();
  if (known) $("indication").value=known;
  $("technical-status").textContent="";
  loadSettings();
}
async function loadSettings() {
  approvedSettings=null;
  approvedEquipmentLimits=null;
  settingsUnavailable=false;
  settingsNeedSession=false;
  settingsRequest=null;
  if (!worksheet || !currentMethod || !$("indication").value) return;
  const before=Object.fromEntries(settingFields.map(id=>[id,$(id).value]));
  const identity=settingsIdentity();
  const request={};
  settingsRequest=request;
  try {
    const user=await mt16Access();
    if (settingsRequest!==request) return;
    if (!user) {
      settingsNeedSession=true;
      return;
    }
    const [group,equipmentCriteria]=await Promise.all([
      window.supabase.from(configurationTable).select(Object.values(settingsColumns).join(","))
        .match(identity).maybeSingle(),
      window.supabase.from("mt18_limites_equipo")
        .select("correccion_max_mm,incertidumbre_max_mm,referencia,aprobado_el")
        .eq("instrumento_id",worksheet.equipment.id).maybeSingle()
    ]);
    if (settingsRequest!==request) return;
    if (equipmentCriteria.error) console.warn("No se pudieron consultar los límites del equipo",equipmentCriteria.error);
    approvedEquipmentLimits=equipmentCriteria.data;
    const {data,error}=group;
    if (error) throw error;
    if (data) {
      approvedSettings=settingsValues(data);
      if (matchesSettings(before)) writeSettings(approvedSettings);
      remember();
    }
  } catch {
    if (settingsRequest===request) settingsUnavailable=true;
  } finally {
    if (settingsRequest===request) {
      settingsRequest=null;
      updateWorksheet();
    }
  }
}
async function saveSettings() {
  if (!worksheet || savingSettings || settingsRequest) return;
  const bank=currentMethod.startsWith("banco:");
  const zero=readLimits("zero"), cal=readLimits("cal");
  if (!currentMethod || !$("indication").value || !$("criterion").value.trim() || !zero || !cal ||
      (worksheet.interior && $("indication").value!=="analog") || (bank && !hasBankCriteria())) {
    $("technical-status").textContent="Selecciona el método y completa la configuración aprobada antes de guardarla.";
    return;
  }
  const before=Object.fromEntries(settingFields.map(id=>[id,$(id).value]));
  const sheet=worksheet;
  const identity=settingsIdentity();
  const values={
    ...identity, criterio:$("criterion").value.trim(),
    cero_c:zero.correction, cero_u:zero.uncertainty, cal_c:cal.correction, cal_u:cal.uncertainty,
    banco_metodo:bank ? $("bank-document").value.trim() : null,
    banco_u_max:bank ? number($("bank-u-max").value) : null
  };
  const stillSelected=()=>worksheet===sheet && currentMethod===identity.metodo && $("indication").value===identity.indicacion;
  savingSettings=true;
  $("save-technical").disabled=true;
  try {
    if (!await mt16Access()) {
      window.dispatchEvent(new Event("mt16-request-login"));
      throw Error("Inicia sesión en Acceso de Calidad y vuelve a guardar. Vuelve a este formulario para completar el guardado.");
    }
    const {data,error}=await window.supabase.from(configurationTable)
      .upsert(values,{onConflict:"tipo,division,indicacion,metodo"})
      .select(Object.values(settingsColumns).join(",")).single();
    if (error) throw Error(error.code==="42501" ? "Se necesita el acceso de Calidad para guardar la pauta." : "No se pudo confirmar la pauta en Supabase. Vuelve a guardar.");
    if (!stillSelected()) return;
    approvedSettings=settingsValues(data);
    settingsUnavailable=false;
    if (matchesSettings(before)) {
      writeSettings(approvedSettings);
      $("technical-settings").open=false;
    }
    $("technical-status").textContent="";
    remember();
    updateWorksheet();
  } catch (error) {
    if (stillSelected()) $("technical-status").textContent=error.message;
  } finally {
    savingSettings=false;
    $("save-technical").disabled=Boolean(settingsRequest);
  }
}
function hasBankCriteria() {
  const max=number($("bank-u-max").value);
  return Boolean($("bank-document").value.trim()) && Number.isFinite(max) && max>0;
}

function draftFields() {
  const fields = [...$("worksheet").querySelectorAll("[data-draft]")];
  return Object.fromEntries(fields.map(field=>[field.id,field.type==="checkbox" ? field.checked : field.value]));
}
function remember() {
  if (!worksheet) return;
  try { localStorage.setItem(draftKey(),JSON.stringify(draftFields())); } catch {}
}
function restore(saved) {
  if (!saved) {
    try { saved=JSON.parse(localStorage.getItem(draftKey())) || {}; } catch { saved={}; }
  }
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
  settingsRequest=null;
  worksheet = points.length ? {...context,points,nominals:[...new Set(points.map(p=>p[1]))]} : null;
  $("worksheet").hidden = !worksheet;
  if (!worksheet) publication=null;
  $("publication-status").textContent="";
  $("pending-status").textContent="";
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

  select.replaceChildren(new Option("Selecciona un patrón",""));
  for (const pattern of candidates) {
    let issue=mt18PatternIssue(pattern,worksheet.nominals,worksheet.interior,$("date").value);
    const maxRingU=worksheet.division===0.01 ? 0.002 : 0.0005;
    if (!issue && worksheet.interior && worksheet.nominals.some(n=>mt18PatternValues(pattern,n,true).uncertainty>maxRingU))
      issue="Incertidumbre superior al límite del manual";
    const isPrimary=!worksheet.interior && pattern.codigo===MT18_PRIMARY_BANK;
    const option=new Option([isPrimary ? "Principal" : "",pattern.codigo,pattern.descripcion,issue].filter(Boolean).join(" · "),pattern.patron_id);
    option.disabled=Boolean(issue);
    select.append(option);
  }
  select.append(new Option(worksheet.interior ? "Introducir un certificado manualmente" : "Usar calas y registrar sus certificados","manual"));
  if (previous && ![...select.options].some(o=>o.value===previous)) {
    const unavailable=new Option("Patrón del borrador · pendiente de recuperar",previous);
    unavailable.disabled=true;
    select.append(unavailable);
  }
  const candidate=selectMT18Pattern(catalog || [],worksheet.nominals,worksheet.interior,worksheet.division,$("date").value);
  select.value=previous || candidate?.patron_id || "";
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
    if (context?.interior && !worksheet && !$("ring").value) chooseRingFromCatalog();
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
    if (value.interpolated) item.textContent+=` · Estimación entre ${value.referencePoints.map(n=>fmt.format(n)).join(" y ")} mm`;
    list.append(item);
  }
  if (list.childElementCount) {
    const details=document.createElement("details");
    const title=document.createElement("summary");
    title.textContent="Datos del patrón por punto";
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
  if (!worksheet) {publication=null;pendingRecord=null;return;}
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
  const configured=Boolean(approvedSettings) && matchesSettings(approvedSettings);
  const known=indicationFromEquipment();
  $("indication-label").hidden=Boolean(known);
  $("technical-settings").hidden=!currentMethod || !indication;
  $("technical-fields").hidden=Boolean(settingsRequest) || settingsNeedSession || settingsUnavailable;
  $("technical-summary").textContent=configured ? "Pauta común aplicada · "+$("criterion").value
    : settingsRequest ? "Buscando la pauta aprobada…"
    : settingsNeedSession ? "Inicia sesión para cargar la pauta aprobada."
    : settingsUnavailable ? "No se pudo consultar la pauta aprobada. Pulsa Reintentar consulta."
    : !currentMethod ? "Selecciona un método para cargar su pauta."
    : !indication ? "Confirma el tipo de indicación para buscar la pauta."
    : approvedSettings ? "Hay cambios en la pauta. Guarda la revisión aprobada para aplicarlos."
    : "Este grupo todavía no tiene una pauta de aceptación aprobada.";
  $("retry-technical").hidden=!settingsUnavailable;
  $("login-technical").hidden=!settingsNeedSession;
  $("save-technical").disabled=Boolean(settingsRequest) || savingSettings;


  const selected=$("pattern-choice").value;
  const manual=selected==="manual";
  const methodLabel=manual ? (worksheet.interior ? "Anillo con certificado manual" : "Calas con certificado manual")
    : worksheet.interior ? "Anillo del catálogo" : $("pattern-choice").selectedOptions[0]?.textContent;
  $("technical-scope").textContent=indication && currentMethod
    ? [worksheet.interior ? "Interiores" : "Exteriores", indication==="analog" ? "Analógica" : "Digital",
      `${fmt.format(worksheet.division)} mm`, methodLabel].filter(Boolean).join(" · ") : "";
  const bank=!worksheet.interior && Boolean(selected) && !manual;
  $("patterns").hidden=!manual;
  $("bank-method").hidden=!bank;
  const found=(catalog || []).find(p=>p.patron_id===selected && matchesMT18Pattern(p,worksheet.interior));
  const issue=found && mt18PatternIssue(found,worksheet.nominals,worksheet.interior,date);
  const values=worksheet.nominals.map((nominal,index)=>manual ? readPattern(index,date)
    : found && !issue ? mt18PatternValues(found,nominal,worksheet.interior) : null);
  const estimated=values.some(value=>value?.interpolated);
  const acceptanceReady=configured && Boolean(zeroLimits) && Boolean(calLimits) && !estimated && !worksheet.extended;
  showPatternSummary(found,values);
  if (!selected) reasons.push(catalog && !catalogRequest
    ? "No hay un patrón vigente que cubra estos puntos. Selecciona la alternativa manual si dispones de un certificado aplicable."
    : "Seleccionar un patrón del catálogo.");
  else if (values.includes(null)) reasons.push(issue || "Completar los datos del patrón y comprobar la vigencia del certificado.");
  if (bank && acceptanceReady) {
    const max=number($("bank-u-max").value);
    if (!hasBankCriteria()) reasons.push("Indicar el método aprobado para el banco y su incertidumbre máxima admitida.");
    else if (values.some(value=>value && value.uncertainty>max)) reasons.push("La incertidumbre del banco supera el máximo aprobado en algún punto.");
  } else if (!bank && !manual && values.some(value=>value && value.uncertainty>(worksheet.division===0.01 ? 0.002 : 0.0005))) {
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
  if (acceptanceReady && reception && adjusted==="no" && Math.abs(reception.correction)>zeroLimits.correction+1e-12) {
    reasons.push("El cero superó el límite de corrección en recepción. Registra el ajuste y repite la calibración.");
  }

  let result="";
  if (acceptanceReady && !reasons.length) {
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
  const completed=evaluations.every(Boolean) && !reasons.length;
  const internalSummary=$("internal-comparison");
  let internalComparison=null;
  internalSummary.textContent="";
  if (approvedEquipmentLimits) {
    const limits={correction:Number(approvedEquipmentLimits.correccion_max_mm),uncertainty:Number(approvedEquipmentLimits.incertidumbre_max_mm)};
    const scope=`|corrección| ≤ ${precision.format(limits.correction)} mm · U ≤ ${precision.format(limits.uncertainty)} mm`;
    internalSummary.textContent=`Límites internos de calibración del equipo · ${scope}`;
    if (completed) {
      const points=evaluations.slice(1);
      const accepted=points.every(point=>micrometerAccepted(point,limits));
      internalComparison={...approvedEquipmentLimits,dentro_de_limites:accepted};
      internalSummary.textContent=`Comparación interna · ${accepted ? "Dentro de los límites" : "Fuera de los límites"} · ${scope}`;
    }
  }
  pendingRecord=!acceptanceReady && found && !reasons.length && evaluations.every(Boolean) ? {
    instrumento_id:worksheet.equipment.id, alcance:settingsScope(), fecha:date, certificado_id:found.certificado_id,
    datos:{campos:draftFields(), certificado:found.numero_certificado, patron:found.codigo, patron_por_punto:values,
      ...(internalComparison && {comparacion_interna:internalComparison}),
      resultados:worksheet.points.map(([punto,nominal],index)=>({punto,nominal,...evaluations[index]}))}
  } : null;
  const storedPending=pendingRecord && pendingSaved===JSON.stringify(pendingRecord);
  $("save-pending").hidden=acceptanceReady;
  $("save-pending").disabled=!pendingRecord || accessingPending || Boolean(storedPending);
  $("restore-pending").disabled=accessingPending || !catalog;
  const published=publication && finished?.request===JSON.stringify(publication);
  $("save-mt18").hidden=!acceptanceReady;
  $("save-mt18").disabled=!publication || saving || Boolean(published);
  $("open-report").hidden=!published;
  if (result && !found) $("publication-status").textContent="Para guardar el informe elige un patrón certificado del catálogo.";
  else if (!saving && !published) $("publication-status").textContent="";
  const decision=$("decision");
  const releaseReason=$("release-reason");
  const class2Reference=!approvedEquipmentLimits && found?.codigo===MT18_PRIMARY_BANK && found.numero_certificado==="00275LAT 26-M0193"
    && !worksheet.interior && worksheet.nominals.join(",")==="126,137.5,149";
  decision.dataset.result=result || (completed ? "NO LIBERAR" : "");
  decision.textContent=result ? `Dictamen · ${result}` : completed ? "NO LIBERAR PARA USO · Conformidad sin determinar" : "Dictamen pendiente";
  if (result || !completed) releaseReason.textContent="";
  else if (approvedEquipmentLimits) {
    releaseReason.textContent=estimated
      ? "La comparación aplica los límites internos aprobados. Para emitir el dictamen falta validar la medición directa con el GV y el tratamiento de los puntos intermedios."
      : "La comparación aplica los límites internos aprobados. Para emitir el dictamen faltan el método y el criterio de cero aprobados.";
  } else if (class2Reference) {
    // PR_TAR18 rev.05, certificate 00275LAT 26-M0193, section 3.2, U at k=2.
    const maxBankU=0.0006+0.0000016*Math.max(...worksheet.nominals);
    releaseReason.textContent=`Referencia evaluada · ISO 3611:2023, clase 2 (125–150 mm). Solo el GV ya aporta hasta ${precision.format(maxBankU)} mm de incertidumbre expandida. El máximo del ensayo sería 0,00075 mm. Para decidir con esta clase hace falta un método con menor incertidumbre o una verificación externa.`;
  } else {
    releaseReason.textContent=estimated
      ? "Las correcciones entre puntos del certificado son estimaciones. El dictamen requiere un método validado y un criterio de aceptación aprobado."
      : worksheet.extended ? "Este alcance usa la pauta ampliada de toma de datos. El dictamen requiere validar el método para este alcance."
      : "Falta un criterio de aceptación aprobado para este grupo. Puedes guardar las lecturas en Supabase.";
  }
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

async function accessPending(restoreRecord=false) {
  if (!worksheet || accessingPending || (!restoreRecord && !pendingRecord)) return;
  const sheet=worksheet;
  const record=pendingRecord;
  const request=JSON.stringify(record);
  const scope=settingsScope();
  const status=$("pending-status");
  accessingPending=true;
  $("save-pending").disabled=$("restore-pending").disabled=true;
  status.textContent=restoreRecord ? "Buscando registro pendiente…" : "Guardando lecturas…";
  try {
    if (!await mt16Access()) {
      window.dispatchEvent(new Event("mt16-request-login"));
      throw new Error("Identifícate con el acceso de Calidad y vuelve a pulsar el botón.");
    }
    const table=window.supabase.from(pendingTable);
    if (restoreRecord) {
      const {data,error}=await table.select("datos,certificado_id,creado_en").eq("instrumento_id",sheet.equipment.id)
        .eq("alcance",scope).order("creado_en",{ascending:false}).limit(1).maybeSingle();
      if (error) throw error;
      if (worksheet!==sheet) return;
      if (!data) {
        status.textContent="Este equipo no tiene registros pendientes guardados para los puntos seleccionados.";
        return;
      }
      const savedPattern=(catalog || []).find(p=>p.patron_id===data.datos.campos["pattern-choice"]);
      if (savedPattern?.certificado_id!==data.certificado_id) {
        status.textContent="El registro está guardado, pero su certificado original ya no está disponible en el catálogo de MT18.";
        return;
      }
      if (!window.confirm("¿Cargar el último registro pendiente y reemplazar los datos que ves en pantalla?")) {
        status.textContent="Carga cancelada.";
        return;
      }
      restore(data.datos.campos);
      applySettings({restoreDraft:true});
      remember();
      status.textContent="Registro pendiente recuperado.";
    } else {
      if (pendingAttempt?.request!==request) pendingAttempt={request,id:crypto.randomUUID()};
      const {error}=await table.insert({...record,id:pendingAttempt.id});
      if (error && error.code!=="23505") throw error;
      pendingSaved=request;
      if (worksheet===sheet) status.textContent="Lecturas guardadas en Supabase · Pendiente de dictamen.";
    }
  } catch (error) {
    if (worksheet===sheet) status.textContent=error.message || "No se pudo acceder al registro pendiente.";
  } finally {
    accessingPending=false;
    updateWorksheet();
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

function chooseRingFromCatalog() {
  const chosen=context.rings?.map(n=>({n,pattern:selectMT18Pattern(catalog || [],[n],true,context.division,today)}))
    .filter(x=>x.pattern)
    .sort((a,b)=>mt18PatternValues(a.pattern,a.n,true).uncertainty-mt18PatternValues(b.pattern,b.n,true).uncertainty)[0];
  if (chosen) {
    $("ring").value=String(chosen.n);
    showInteriorPoints();
  }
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
  context={equipment,interior,division,extended:plan?.extended,rings:plan?.rings};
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
    if (!$("ring").value) {
      if (catalog) chooseRingFromCatalog();
      else refreshPatterns();
    }
  } else {
    if (plan.extended) $("procedure").textContent="Pauta ampliada de toma de datos · Pendiente de validar para este alcance";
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
  if (event.target.id==="indication") {
    writeSettings({});
    loadSettings();
  }
  remember();
  updateWorksheet();
});
$("login-technical").addEventListener("click",()=>window.dispatchEvent(new Event("mt16-request-login")));
window.addEventListener("mt16-cloud-session",()=>{
  loadSettings();
  updateWorksheet();
});
$("retry-technical").addEventListener("click",()=>{
  loadSettings();
  updateWorksheet();
});
$("save-technical").addEventListener("click",saveSettings);
$("refresh-patterns").addEventListener("click",refreshPatterns);
$("save-mt18").addEventListener("click",saveCalibration);
$("save-pending").addEventListener("click",()=>accessPending());
$("restore-pending").addEventListener("click",()=>accessPending(true));
$("print").addEventListener("click",()=>window.print());
$("ring").addEventListener("change",showInteriorPoints);
$("choices").addEventListener("change",()=>show(matches[$("choices").value]));
$("query").value=new URLSearchParams(location.search).get("codigo") || "";
if ($("query").value) search();
