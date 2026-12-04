import { createPoint, clampPoints, rangePoints } from "./shared.js";

export function buildMicrometroExteriorProcedure(ctx = {}) {
  const max = ctx.rango_max || 25;
  const min = ctx.rango_min || 0;
  const rep = ctx.repeticiones || 5;

  let puntos;
  if (max - min === 25) puntos = [5, 10, 15, 20, 25].map(offset => min + offset);
  else puntos = rangePoints(max - min, [0.1, 0.25, 0.5, 0.75, 0.95]).map(offset => min + offset);

  puntos = clampPoints(puntos.filter((p) => p >= min), max);

  return {
    procedimiento: "MT15-CAP-02",
    norma: ["MT-15 Cap.2", "ILAC-G8", "ISO 14253"],
    descripcion: "Pauta automatica micrometro exterior",
    funciones: [
      {
        id: "EXTERIORES",
        nombre: "Medicion exterior",
        patron_tipo: "JUEGO_CALAS",
        puntos: puntos.map((p, i) => createPoint({
          id: `MIC_EXT_${i + 1}`,
          etiqueta: `Exterior ${p} mm`,
          funcion: "EXTERIORES",
          nominal: p,
          patron_tipo: "JUEGO_CALAS",
          repeticiones: rep
        }))
      }
    ],
    regla_global: "PEOR_PUNTO"
  };
}

// MT-15 rev. 04, cap. 2, §3.2 and §3.4. The reception check uses the smallest block.
export function buildMT18ExteriorPlan({rango_min:min,rango_max:max}) {
  if (!Number.isInteger(min) || min < 0 || min % 25 !== 0 || max - min !== 25 || max > 1000) return null;
  return {
    extended: max > 250,
    zero: min + 1,
    points: [min + 1, min + 12.5, min + 24]
  };
}
