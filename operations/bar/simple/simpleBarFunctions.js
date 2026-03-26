import {DatumValue, IntervalValue} from "../../../object/valueType.js";
import {
    retrieveValue,
    filter as dataFilter,
    findExtremum as dataFindExtremum,
    sort as dataSort,
    sum as dataSum,
    average as dataAverage,
    diff as dataDiff,
    nth as dataNth,
    compare as dataCompare,
    compareBool as dataCompareBool,
    count as dataCount,
    lagDiff as dataLagDiff
} from "../../operationFunctions.js";
import { OP_COLORS } from "../../../object/colorPalette.js";
import { normalizeLagDiffResults } from "../../common/lagDiffHelpers.js";
import { makeGetSvgAndSetup } from "../../common/chartContext.js";
import { clearAnnotations } from "../../common/annotations.js";
import {
    getMarkValue as readMarkValue,
    getDatumKey,
    getMarkKey,
    selectMarks
} from "../../common/markAccessors.js";
import { signalOpDone, delay as commonDelay } from "../../common/events.js";
import { handleDrawOp } from "../../common/drawActions.js";

// 🔥 템플릿 임포트
import * as Helpers from '../../animationHelpers.js';
import { DURATIONS, OPACITIES } from '../../animationConfig.js';
import {
    highlightBarsByKeys,
    labelBars,
    drawValueGuideline,
    drawCenterGuideline,
    resetAnnotations,
    sortBars,
    drawDiffBridge,
    highlightFirstNBars,
    makeValueScaleFromData,
    dimBarsExcludingKeys,
    dimAllBars,
    selectBarsByKeys,
    addCenterValueLabel,
    runSumStackAnimation,
    renderLagDiffBars,
    drawLagDiffZeroLine,
    labelLagDiffBars,
    summarizeLagDiff
} from "./simpleBarActionPrimitives.js";

// ============= Helper functions =============
const selectAllMarks = (g) => selectMarks(g, 'rect');
const getBarKeyFromDatum = (d) => getDatumKey(d, '');
const getBarKeyFromNode = (node) => getMarkKey(node, '');
const getMarkValue = (node) => readMarkValue(node);

function markKeepInput(arr) {
    if (!Array.isArray(arr)) return arr;
    if (!Object.prototype.hasOwnProperty.call(arr, '__keepInput')) {
        Object.defineProperty(arr, '__keepInput', {
            value: true,
            enumerable: false,
            configurable: true
        });
    }
    return arr;
}

export const getSvgAndSetup = makeGetSvgAndSetup({ preferPlotArea: true, defaultOrientation: "vertical" });

export const clearAllAnnotations = clearAnnotations;

export function getCenter(bar, orientation, margins) {
    const x0 = +bar.getAttribute("x"), y0 = +bar.getAttribute("y"),
        w = +bar.getAttribute("width"), h = +bar.getAttribute("height");
    const valueAttr = Number(bar.getAttribute("data-value"));
    const isNegative = Number.isFinite(valueAttr) && valueAttr < 0;
    if (orientation === "horizontal") {
        if (isNegative) {
            return { x: x0 - 6 + margins.left, y: y0 + h / 2 + margins.top };
        }
        return { x: x0 + w + 6 + margins.left, y: y0 + h / 2 + margins.top };
    } else {
        if (isNegative) {
            return { x: x0 + w / 2 + margins.left, y: y0 + h + 14 + margins.top };
        }
        return { x: x0 + w / 2 + margins.left, y: y0 - 6 + margins.top };
    }
}

export const delay = commonDelay;

// ============= RETRIEVE VALUE (✅ 템플릿 적용) =============
export async function simpleBarRetrieveValue(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const selected = retrieveValue(data, op, isLast) || [];

    const keys = selected.map(d => isLast
        ? String(d?.id ?? d?.target ?? getBarKeyFromDatum(d))
        : getBarKeyFromDatum(d));

    await handleDrawOp(chartId, { action: "clear" }, data);
    await handleDrawOp(chartId, {
        action: "highlight",
        select: { by: "key", keys, mark: "rect" },
        style: { color: OP_COLORS.RETRIEVE_VALUE }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys, mark: "rect" },
        style: { color: OP_COLORS.RETRIEVE_VALUE }
    }, data);
    signalOpDone(chartId, 'retrieveValue');

    if (isLast) {
        const first = selected[0];
        const lastResult = first ? [new DatumValue(first.category, first.measure, first.target, first.group, first.value, first.id)] : [];
        return markKeepInput(lastResult);
    }
    return markKeepInput(selected);
}

// ============= FILTER (✅ 템플릿 적용) =============
export async function simpleBarFilter(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const { xField, yField } = ctx;
    const effectiveOp = { ...op };
    if (data.length > 0) {
        const sample = data[0];
        if (op.field === sample.measure) {
            effectiveOp.field = 'value';
        } else if (op.field === sample.category) {
            effectiveOp.field = 'target';
        }
    }

    const filteredData = dataFilter(data, effectiveOp, xField, yField, isLast);

    await handleDrawOp(chartId, { action: "clear" }, data);

    if (!filteredData || filteredData.length === 0) {
        await handleDrawOp(chartId, {
            action: "dim",
            select: { by: "key", keys: [] },
            style: { opacity: 0 }
        }, data);
        signalOpDone(chartId, 'filter');
        return isLast
            ? [new DatumValue('filter', 'count', 'result', null, 0, 'last_filter')]
            : [];
    }

    const keptKeys = filteredData.map(d => String(d.target));

    const sampleDatum = data[0] || {};
    const measureFieldName = sampleDatum.measure || yField;
    const numericOps = new Set(['>','>=','<','<=','==','eq']);
    const isMeasureField = effectiveOp.field === 'value' || effectiveOp.field === yField || effectiveOp.field === measureFieldName;
    const isNumericMeasureFilter = numericOps.has(op.operator) && Number.isFinite(+op.value) && isMeasureField;

    if (isNumericMeasureFilter) {
        await handleDrawOp(chartId, {
            action: "valueGuideline",
            value: +op.value,
            style: { color: OP_COLORS.FILTER_THRESHOLD }
        }, data);
    }

    await handleDrawOp(chartId, {
        action: "highlight",
        select: { by: "key", keys: keptKeys, mark: "rect" },
        style: { color: OP_COLORS.FILTER_KEEP }
    }, filteredData);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: keptKeys, mark: "rect" },
        style: { color: "#111" }
    }, filteredData);

    signalOpDone(chartId, 'filter');
    return isLast
        ? [new DatumValue('filter', 'count', 'result', null, Array.isArray(filteredData) ? filteredData.length : 0, 'last_filter')]
        : (filteredData || []);
}

// ============= FIND EXTREMUM (✅ 템플릿 적용) =============
export async function simpleBarFindExtremum(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const { xField, yField } = ctx;

    if (!Array.isArray(data) || data.length === 0) {
        signalOpDone(chartId, 'findExtremum');
        return [];
    }
    
    const selected = dataFindExtremum(data, op, xField, yField, isLast);
    if (!selected) {
        signalOpDone(chartId, 'findExtremum');
        return [];
    }

    const key = String(selected.target);
    await handleDrawOp(chartId, { action: "clear" }, data);
    await handleDrawOp(chartId, {
        action: "highlight",
        select: { by: "key", keys: [key], mark: "rect" },
        style: { color: OP_COLORS.EXTREMUM }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: [key], mark: "rect" },
        style: { color: OP_COLORS.EXTREMUM, text: `${op?.which === 'min' ? 'Min' : 'Max'}: ${selected.value}` }
    }, data);
    await handleDrawOp(chartId, {
        action: "valueGuideline",
        value: selected.value,
        style: { color: OP_COLORS.EXTREMUM }
    }, data);

    signalOpDone(chartId, 'findExtremum');
    
    if (isLast) {
        return [new DatumValue(selected.category, selected.measure, selected.target, selected.group, selected.value, selected.id)];
    }
    return [selected];
}

// ============= DETERMINE RANGE (✅ 템플릿 적용) =============
export async function simpleBarDetermineRange(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const { xField, yField, orientation } = ctx;

    if (!Array.isArray(data) || data.length === 0) {
        signalOpDone(chartId, 'determineRange');
        return null;
    }

    const valueField = op.field || (orientation === 'vertical' ? yField : xField);
    const categoryAxisName = orientation === 'vertical' ? xField : yField;

    const values = data
        .map(d => {
            const raw = d.value !== undefined ? d.value : d[valueField];
            return Number(raw);
        })
        .filter(Number.isFinite);

    if (!values.length) {
        console.warn("DetermineRange: No valid data to determine range.");
        signalOpDone(chartId, 'determineRange');
        return null;
    }

    const minV = d3.min(values);
    const maxV = d3.max(values);
    const valueScale = makeValueScaleFromData(ctx, data);

    const isValue = (d, target) => {
        const v = d.value !== undefined ? d.value : d[valueField];
        return Number.isFinite(+v) && +v === target;
    };

    const minKeys = data.filter(d => isValue(d, minV)).map(d => String(d.target));
    const maxKeys = data.filter(d => isValue(d, maxV)).map(d => String(d.target));

    await handleDrawOp(chartId, { action: "clear" }, data);
    await handleDrawOp(chartId, {
        action: "valueGuideline",
        value: minV,
        style: { color: OP_COLORS.RANGE }
    }, data);
    await handleDrawOp(chartId, {
        action: "valueGuideline",
        value: maxV,
        style: { color: OP_COLORS.RANGE }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: minKeys },
        style: { color: OP_COLORS.RANGE, text: `Min: ${minV}` }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: maxKeys },
        style: { color: OP_COLORS.RANGE, text: `Max: ${maxV}` }
    }, data);

    signalOpDone(chartId, 'determineRange');
    return new IntervalValue(categoryAxisName, minV, maxV);
}

// ============= COMPARE (✅ 템플릿 적용) =============
export async function simpleBarCompare(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const { svg, xField, yField, margins, plot, orientation } = ctx;
    if (!Array.isArray(data) || data.length === 0) {
        signalOpDone(chartId, 'compare');
        return [];
    }

    const winner = dataCompare(data, op, xField, yField, isLast);
    const aggregateMode = typeof op?.aggregate === 'string'
        ? op.aggregate.toLowerCase()
        : null;
    const isPercentOfTotal = aggregateMode === 'percentage_of_total' || aggregateMode === 'percent_of_total';
    const animationPromises = [];

    const keyA = String(op.targetA);
    const keyB = String(op.targetB);

    const resolveKey = (k) => {
        if (!isLast || !Array.isArray(data)) return k;
        const foundById = data.find(d => String(d?.id) === k);
        if (foundById) return String(foundById.id);
        const foundByLookup = data.find(d => d?.lookupId != null && String(d.lookupId) === k);
        if (foundByLookup) {
            return String(foundByLookup.id ?? foundByLookup.lookupId);
        }
        const foundByTarget = data.find(d => String(d?.target) === k);
        return foundByTarget ? String(foundByTarget.target) : k;
    };
    const visKeyA = resolveKey(keyA);
    const visKeyB = resolveKey(keyB);

    const colorA = OP_COLORS.COMPARE_A;
    const colorB = OP_COLORS.COMPARE_B;

    // 스케일 설정 (값 → 픽셀)
    const valueScale = orientation === "vertical"
        ? d3.scaleLinear().domain([0, d3.max(data, d => +d.value) || 0]).nice().range([plot.h, 0])
        : d3.scaleLinear().domain([0, d3.max(data, d => +d.value) || 0]).nice().range([0, plot.w]);

    await handleDrawOp(chartId, { action: "clear" }, data);
    await handleDrawOp(chartId, {
        action: "highlight",
        select: { by: "key", keys: [visKeyA], mark: "rect" },
        style: { color: colorA }
    }, data);
    await handleDrawOp(chartId, {
        action: "highlight",
        select: { by: "key", keys: [visKeyB], mark: "rect" },
        style: { color: colorB }
    }, data);
    await handleDrawOp(chartId, {
        action: "valueGuideline",
        value: winner?.value,
        style: { color: OP_COLORS.DIFF_LINE }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: [visKeyA], mark: "rect" },
        style: { color: colorA }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: [visKeyB], mark: "rect" },
        style: { color: colorB }
    }, data);
    await handleDrawOp(chartId, {
        action: "diffBridge",
        selectA: { by: "key", keys: [visKeyA], mark: "rect" },
        selectB: { by: "key", keys: [visKeyB], mark: "rect" },
        style: { color: OP_COLORS.DIFF_LINE }
    }, data);

    signalOpDone(chartId, 'compare');
    return winner ? [winner] : [];
}

// ============= COMPARE BOOL (✅ 템플릿 적용 - compare와 동일) =============
export async function simpleBarCompareBool(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const { xField, yField, orientation } = ctx;

    if (!Array.isArray(data) || data.length === 0) {
        signalOpDone(chartId, 'compareBool');
        return null;
    }

    const verdict = dataCompareBool(data, op, xField, yField, isLast);
    const keyA = String(op.targetA);
    const keyB = String(op.targetB);

    const resolveKey = (k) => {
        if (!isLast || !Array.isArray(data)) return k;
        const foundById = data.find(d => String(d?.id) === k);
        if (foundById) return String(foundById.id);
        const foundByLookup = data.find(d => d?.lookupId != null && String(d.lookupId) === k);
        if (foundByLookup) {
            return String(foundByLookup.id ?? foundByLookup.lookupId);
        }
        const foundByTarget = data.find(d => String(d?.target) === k);
        return foundByTarget ? String(foundByTarget.target) : k;
    };
    const visKeyA = resolveKey(keyA);
    const visKeyB = resolveKey(keyB);

    const colorA = OP_COLORS.COMPARE_A;
    const colorB = OP_COLORS.COMPARE_B;

    const valueScale = orientation === "vertical"
        ? d3.scaleLinear().domain([0, d3.max(data, d => +d.value) || 0]).nice().range([ctx.plot.h, 0])
        : d3.scaleLinear().domain([0, d3.max(data, d => +d.value) || 0]).nice().range([0, ctx.plot.w]);

    await handleDrawOp(chartId, { action: "clear" }, data);
    await handleDrawOp(chartId, {
        action: "highlight",
        select: { by: "key", keys: [visKeyA], mark: "rect" },
        style: { color: colorA }
    }, data);
    await handleDrawOp(chartId, {
        action: "highlight",
        select: { by: "key", keys: [visKeyB], mark: "rect" },
        style: { color: colorB }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: [visKeyA], mark: "rect" },
        style: { color: colorA }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: [visKeyB], mark: "rect" },
        style: { color: colorB }
    }, data);

    signalOpDone(chartId, 'compareBool');
    return verdict;
}

// ============= SORT (✅ 템플릿 적용) =============
export async function simpleBarSort(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const { xField, yField, orientation } = ctx;
    
    if (!Array.isArray(data) || data.length === 0) { 
        signalOpDone(chartId, 'sort'); 
        return data; 
    }
    
    const categoryName = data[0]?.category || (orientation === 'vertical' ? xField : yField);
    const getCategoryIdFromData = (d) => {
        if (!d) return '';
        if (d.target !== undefined) return String(d.target);
        if (categoryName && d[categoryName] !== undefined) return String(d[categoryName]);
        if (xField && d[xField] !== undefined) return String(d[xField]);
        return '';
    };
    const sortedData = dataSort(data, op, xField, yField, isLast);
    const sortedIds = sortedData.map(getCategoryIdFromData);

    await handleDrawOp(chartId, { action: "reorder", sortedIds, style: { duration: 300 } }, sortedData);

    signalOpDone(chartId, 'sort');
    
    if (isLast) {
        const first = sortedData && sortedData[0];
        if (!first) return [];
        return [new DatumValue(first.category, first.measure, first.target, first.group, first.value, first.id)];
    }
    return sortedData;
}

// ============= SUM (✅ 템플릿 적용) =============
export async function simpleBarSum(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const { xField, yField } = ctx;

    const result = dataSum(data, op, xField, yField, isLast);
    if (!result) {
        signalOpDone(chartId, 'sum');
        return [];
    }

    const totalSum = +result.value;
    if (!Number.isFinite(totalSum)) {
        const errorDatum = new DatumValue(result.category, result.measure, result.target, result.group, result.value, result.id);
        signalOpDone(chartId, 'sum');
        return [errorDatum];
    }

    const sumDatum = new DatumValue(
        result.category,
        result.measure,
        result.target,
        result.group,
        result.value,
        result.id
    );

    await handleDrawOp(chartId, { action: "clear" }, data);
    await handleDrawOp(chartId, {
        action: "valueGuideline",
        value: totalSum,
        style: { color: OP_COLORS.SUM_LINE || "#f59e0b" }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: [sumDatum.target], mark: "rect" },
        style: { color: OP_COLORS.SUM_LINE || "#f59e0b", text: `Sum: ${totalSum.toLocaleString()}` }
    }, data);

    signalOpDone(chartId, 'sum');
    return isLast ? [sumDatum] : [sumDatum];
}

// ============= AVERAGE (✅ 템플릿 적용) =============
export async function simpleBarAverage(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const { xField, yField } = ctx;

    const numeric = Array.isArray(data) ? data.map(d => +d.value).filter(v => !Number.isNaN(v)) : [];

    if (numeric.length === 0) {
        console.warn('simpleBarAverage: Input data is empty or contains no numeric values.');
        signalOpDone(chartId, 'average');
        return [];
    }

    const result = dataAverage(data, op, xField, yField, isLast);
    if (!result) {
        console.warn('simpleBarAverage: unable to compute average');
        signalOpDone(chartId, 'average');
        return [];
    }

    const avg = +result.value;

    if (!Number.isFinite(avg)) {
        console.error('simpleBarAverage: Average value is not a finite number.', { result });
        const errorDatum = new DatumValue(result.category, result.measure, result.target, result.group, result.value, result.id);
        signalOpDone(chartId, 'average');
        return [errorDatum];
    }

    const averageDatum = new DatumValue(
        result.category,
        result.measure,
        result.target,
        result.group,
        result.value,
        result.id
    );

    await handleDrawOp(chartId, { action: "clear" }, data);
    await handleDrawOp(chartId, {
        action: "valueGuideline",
        value: avg,
        style: { color: OP_COLORS.AVERAGE }
    }, data);
    await handleDrawOp(chartId, {
        action: "addText",
        text: `Avg: ${avg.toLocaleString(undefined, { maximumFractionDigits: 2 })}`,
        style: { color: OP_COLORS.AVERAGE, y: (ctx.margins.top || 0) + 14 }
    }, data);

    signalOpDone(chartId, 'average');
    return isLast ? [averageDatum] : [averageDatum];
}

// ============= DIFF (✅ 템플릿 적용) =============
export async function simpleBarDiff(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const { xField, yField, orientation, plot } = ctx;

    const result = dataDiff(data, op, xField, yField, isLast);
    if (!result) {
        console.warn('simpleBarDiff: unable to compute diff', op);
        signalOpDone(chartId, 'diff');
        return [];
    }

    const aggregateMode = typeof op?.aggregate === 'string'
        ? op.aggregate.toLowerCase()
        : null;
    const isPercentOfTotal = aggregateMode === 'percentage_of_total' || aggregateMode === 'percent_of_total';
    const isRatioMode = String(op?.mode || '').toLowerCase() === 'ratio';
    const isPercentMode = isPercentOfTotal || op?.percent === true || isRatioMode;

    const diffValue = Number.isFinite(result?.value) ? result.value : null;
    const diffMagnitude = Number.isFinite(diffValue)
        ? (isPercentMode ? diffValue : Math.abs(diffValue))
        : NaN;

    const diffDatum = new DatumValue(
        result.category, result.measure, result.target,
        result.group, Number.isFinite(diffMagnitude) ? diffMagnitude : result.value, result.id
    );

    await handleDrawOp(chartId, { action: "clear" }, data);
    await handleDrawOp(chartId, {
        action: "highlight",
        select: { by: "key", keys: toArray(op.targetA).map(String), mark: "rect" },
        style: { color: OP_COLORS.DIFF_A }
    }, data);
    await handleDrawOp(chartId, {
        action: "highlight",
        select: { by: "key", keys: toArray(op.targetB).map(String), mark: "rect" },
        style: { color: OP_COLORS.DIFF_B }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: toArray(op.targetA).map(String), mark: "rect" },
        style: { color: OP_COLORS.DIFF_A }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: toArray(op.targetB).map(String), mark: "rect" },
        style: { color: OP_COLORS.DIFF_B }
    }, data);
    if (!isPercentMode && Number.isFinite(diffMagnitude)) {
        await handleDrawOp(chartId, {
            action: "diffBridge",
            selectA: { by: "key", keys: toArray(op.targetA).map(String), mark: "rect" },
            selectB: { by: "key", keys: toArray(op.targetB).map(String), mark: "rect" },
            style: { color: OP_COLORS.DIFF_LINE, label: `Diff: ${diffMagnitude.toLocaleString(undefined, { maximumFractionDigits: 2 })}` }
        }, data);
    }

    signalOpDone(chartId, 'diff');
    return [diffDatum];
}

export async function simpleBarLagDiff(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const diffsRaw = dataLagDiff(data, op, null, null, isLast);
    if (!Array.isArray(diffsRaw) || diffsRaw.length === 0) {
        console.warn('[simpleBarLagDiff] no differences computed');
        return [];
    }

    const canonicalCategory = diffsRaw[0]?.category || ctx.xField || 'target';
    const canonicalMeasure = diffsRaw[0]?.measure || ctx.yField || 'value';
    const diffDatumValues = normalizeLagDiffResults(diffsRaw, canonicalCategory, canonicalMeasure);

    await handleDrawOp(chartId, { action: "clear" }, diffDatumValues);
    await handleDrawOp(chartId, { action: "lagDiff", data: diffDatumValues }, diffDatumValues);

    signalOpDone(chartId, 'lagDiff');
    return diffDatumValues;
}

export async function simpleBarNth(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const { xField, yField, orientation } = ctx;

    const resultArray = dataNth(data, op, xField, yField, isLast);

    if (!Array.isArray(resultArray) || resultArray.length === 0) {
        console.warn('simpleBarNth: selection failed, dataNth returned empty.');
        signalOpDone(chartId, 'nth');
        return [];
    }

    const rankInputs = Array.isArray(op?.n) ? op.n : [op?.n ?? 1];
    const nToHighlight = rankInputs
        .map((value) => Number(value))
        .filter(Number.isFinite)
        .reduce((max, val) => Math.max(max, val), 0) || resultArray.length;

    await handleDrawOp(chartId, { action: "clear" }, data);
    await handleDrawOp(chartId, {
        action: "highlightTopN",
        select: { by: "key", keys: resultArray.map(d => String(d.target)), mark: "rect" },
        n: nToHighlight,
        style: { color: OP_COLORS.NTH, opacity: OPACITIES.DIM }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: resultArray.map(d => String(d.target)), mark: "rect" },
        style: { color: OP_COLORS.NTH }
    }, data);

    signalOpDone(chartId, 'nth');
    return resultArray;
}

// ============= COUNT (✅ 수정 완료 - 순서 보장) =============
export async function simpleBarCount(chartId, op, data, isLast = false) {
    const ctx = getSvgAndSetup(chartId);
    const { xField, yField } = ctx;

    const result = dataCount(data, op, xField, yField, isLast);
    const totalCount = result ? Number(result.value) : 0;
    const bars = selectAllMarks(ctx.g);

    if (totalCount <= 0) {
        signalOpDone(chartId, 'count');
        return result ? [result] : [];
    }

    await handleDrawOp(chartId, { action: "clear" }, data);
    await handleDrawOp(chartId, {
        action: "highlightTopN",
        select: { by: "key", keys: data.map(d => String(d.target)), mark: "rect" },
        n: totalCount,
        style: { color: OP_COLORS.COUNT, opacity: OPACITIES.SEMI_DIM }
    }, data);
    await handleDrawOp(chartId, {
        action: "label",
        select: { by: "key", keys: data.map(d => String(d.target)), mark: "rect" },
        style: { color: OP_COLORS.COUNT }
    }, data);

    signalOpDone(chartId, 'count');
    return result ? [result] : [];
}
