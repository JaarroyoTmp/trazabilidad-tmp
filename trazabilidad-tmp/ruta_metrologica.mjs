import { isMechanicalComparatorRecord } from "./calibraciones_mt15%20copy/core/metrology_core/procedure_rules/comparador.js";
import { resolveFamilyFromInstrument, TMP_FAMILY_KEYS } from "./calibraciones_mt15%20copy/core/metrology_core/mt16_family_resolver.js";
import { controlaPorMT16 } from "./vigencia_instrumento.mjs?v=mt17-agenda";

const modules = {
  MT15: { label: "Tampones lisos P/NP", action: "Calibrar con MT15", notes: ["ISO 286", "ISO 1938", "ILAC G8"] },
  MT16: { label: "Roscados P/NP", action: "Verificar con MT16", notes: ["ISO 1502", "ISO 965", "Banco Trimos"] },
  MT17: { label: "Comparadores / relojes", action: "Calibrar con MT17", notes: ["Pauta Calibrator o CEM DI-010"] },
  MT18: { label: "Micrómetros", action: "Preparar en MT18", notes: ["Exteriores e interiores · Preparación de pauta"] }
};

export function rutaMetrologica(equipo) {
  const code = encodeURIComponent(String(equipo?.codigo ?? "").trim());
  const { family } = resolveFamilyFromInstrument(equipo);
  const F = TMP_FAMILY_KEYS;
  let module;
  if (isMechanicalComparatorRecord(equipo) && !controlaPorMT16(equipo)) module = "MT17";
  else if (family === F.TAMPON_ROSCADO_PNP || family === F.ANILLO_ROSCADO ||
           (controlaPorMT16(equipo) && family === F.DESCONOCIDO)) module = "MT16";
  else if (family === F.TAMPON_LISO_PNP && !controlaPorMT16(equipo)) module = "MT15";

  else if ([F.MICROMETRO_EXTERIOR, F.MICROMETRO_INTERIOR_3_CONTACTOS].includes(family)) module = "MT18";

  if (!module) {
    return { label:"Módulo por determinar", action:"Consultar Centro de Calibración",
      href:"calibraciones.html?codigo="+code, notes:["Revisar la familia y el procedimiento disponible"], future:true };
  }
  const {label,action,notes} = modules[module];
  return {module, label:module+" · "+label, action, notes,
    href:module.toLowerCase()+".html?codigo="+code, future:false };
}
