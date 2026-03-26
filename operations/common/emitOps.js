import { DatumValue, ScalarValue, BoolValue, IntervalValue } from "../../object/valueType.js";

// chartId -> Map(emitId -> DatumValue)
const emitStore = new Map();

function toTrimmedString(v) {
  if (v == null) return "";
  const s = String(v).trim();
  return s;
}

function getChartBucket(chartId) {
  const key = String(chartId ?? "");
  if (!key) return null;
  if (!emitStore.has(key)) emitStore.set(key, new Map());
  return emitStore.get(key);
}

function coerceToNumericDatumValue(entry, emitId, label) {
  if (!entry) return null;

  if (entry instanceof DatumValue) {
    const clone = new DatumValue(
      entry.category ?? "category",
      entry.measure ?? "value",
      entry.target ?? label ?? emitId,
      entry.group ?? null,
      entry.value,
      String(emitId)
    );
    clone.lookupId = String(emitId);
    if (label) clone.name = label;
    return clone;
  }

  if (entry instanceof ScalarValue) {
    const n = Number(entry.value);
    if (!Number.isFinite(n)) return null;
    const dv = new DatumValue("category", "value", label ?? String(emitId), null, n, String(emitId));
    dv.lookupId = String(emitId);
    if (label) dv.name = label;
    return dv;
  }

  if (entry instanceof BoolValue || entry instanceof IntervalValue) {
    return null;
  }

  if (typeof entry === "object") {
    const rawValue = entry.value ?? entry.amount ?? entry.y ?? entry.x;
    const n = Number(rawValue);
    if (!Number.isFinite(n)) return null;
    const dv = new DatumValue(
      entry.category ?? "category",
      entry.measure ?? "value",
      entry.target ?? label ?? String(emitId),
      entry.group ?? entry.series ?? null,
      n,
      String(emitId)
    );
    dv.lookupId = String(emitId);
    if (label) dv.name = label;
    return dv;
  }

  const n = Number(entry);
  if (!Number.isFinite(n)) return null;
  const dv = new DatumValue("category", "value", label ?? String(emitId), null, n, String(emitId));
  dv.lookupId = String(emitId);
  if (label) dv.name = label;
  return dv;
}

function markKeepInput(result) {
  if (result && typeof result === "object" && !Object.prototype.hasOwnProperty.call(result, "__keepInput")) {
    Object.defineProperty(result, "__keepInput", {
      value: true,
      enumerable: false,
      configurable: true
    });
  }
  if (Array.isArray(result)) {
    result.forEach(markKeepInput);
  }
  return result;
}

export function resetEmits(chartId) {
  if (!chartId) return;
  emitStore.delete(String(chartId));
}

export function getEmittedResults(chartId) {
  const bucket = chartId ? emitStore.get(String(chartId)) : null;
  if (!bucket) return [];
  return Array.from(bucket.values()).filter(Boolean);
}

/**
 * emit: pick the current result (usually a single DatumValue) and register it for the `last` summary chart.
 * Spec:
 *   { op:"emit", id:"sum_baseline", label:"Baseline sum", index?:0 }
 *
 * - `id` is required and becomes the stable result id used inside `last` (e.g., targetA/targetB).
 * - If `currentData` is an array, `index` chooses which element to emit (default 0).
 */
export async function handleEmitOp(chartId, op, currentData) {
  const emitId = toTrimmedString(op?.id ?? op?.key ?? op?.name);
  if (!emitId) {
    console.warn("emit: missing id", op);
    return markKeepInput(currentData);
  }

  const label = toTrimmedString(op?.label ?? op?.text ?? op?.title);
  const idx = Number.isFinite(Number(op?.index)) ? Number(op.index) : 0;
  const picked = Array.isArray(currentData) ? currentData[idx] : currentData;
  const dv = coerceToNumericDatumValue(picked, emitId, label);
  if (!dv) {
    console.warn("emit: could not coerce a numeric result to DatumValue", { emitId, picked });
    return markKeepInput(currentData);
  }

  const bucket = getChartBucket(chartId);
  if (!bucket) return markKeepInput(currentData);
  bucket.set(emitId, dv);
  return markKeepInput(currentData);
}

