import { createPoint, rangePoints } from "./shared.js";

export function buildMicrometroInteriorProcedure(ctx = {}) {
  const max = ctx.rango_max || 25;
  const min = ctx.rango_min || 0;
  const rep = ctx.repeticiones || 5;
  const puntos = rangePoints(max - min, [0.2, 0.5, 0.9]).map(offset => min + offset);

  return {
    procedimiento: "MT15-CAP-13",
    norma: ["MT-15 Cap.13", "ILAC-G8", "ISO 14253"],
    descripcion: "Pauta automatica micrometro interior 3 contactos",
    funciones: [
      {
        id: "INTERIORES",
        nombre: "Medicion interior con anillos patron",
        patron_tipo: "ANILLO_PATRON",
        puntos: puntos.map((p, i) => createPoint({
          id: `MIC_INT_${i + 1}`,
          etiqueta: `Interior ${p} mm`,
          funcion: "INTERIORES",
          nominal: p,
          patron_tipo: "ANILLO_PATRON",
          repeticiones: rep
        }))
      }
    ],
    regla_global: "PEOR_PUNTO"
  };
}

// MT-15 rev. 04, cap. 13, §3.2. Each range uses one of the listed rings.
const MT18_RING_OPTIONS = new Map([
  ["6-8",[8]], ["8-10",[8,10]], ["10-12",[10,11]], ["11-14",[11]],
  ["14-17",[16,17]], ["17-20",[17]], ["20-25",[25]], ["25-30",[25]],
  ["30-35",[35]], ["35-40",[35,40]], ["40-50",[40,50]], ["50-63",[50]]
]);

export function buildMT18InteriorPlan({rango_min:min,rango_max:max}) {
  const rings = MT18_RING_OPTIONS.get(`${min}-${max}`);
  return rings ? {rings:[...rings]} : null;
}
