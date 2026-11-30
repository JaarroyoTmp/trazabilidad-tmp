import { mean, sampleStd } from "../uncertainty_engine.js";

export const MT18_REPETITIONS = 5;
const COVERAGE = 2.87;

export function calculateMicrometerPoint({nominal, readings, pattern, resolution}) {
  if (readings.length !== MT18_REPETITIONS || !readings.every(Number.isFinite) ||
      !Number.isFinite(resolution) || resolution <= 0 ||
      !Number.isFinite(pattern.correction) ||
      !(Number.isFinite(pattern.uncertainty) && pattern.uncertainty > 0) ||
      !(Number.isFinite(pattern.coverage) && pattern.coverage > 0)) return null;
  const average = mean(readings);
  const deviation = sampleStd(readings);
  const reference = nominal + pattern.correction;
  const uncertainty = COVERAGE * Math.hypot(
    pattern.uncertainty / pattern.coverage,
    deviation / Math.sqrt(MT18_REPETITIONS),
    resolution / Math.sqrt(3)
  );
  return {average,reference,correction:average-reference,uncertainty};
}

export function micrometerAccepted({correction,uncertainty},limits) {
  return Math.abs(correction) <= limits.correction + 1e-12 && uncertainty <= limits.uncertainty + 1e-12;
}
