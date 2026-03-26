import {
    retrieveValue as dataRetrieveValue,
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
    determineRange as dataDetermineRange,
    lagDiff as dataLagDiff
} from "../../operationFunctions.js";

import { DatumValue, BoolValue, IntervalValue } from "../../../object/valueType.js";
import { OP_COLORS } from "../../../object/colorPalette.js";
import { normalizeLagDiffResults } from "../../common/lagDiffHelpers.js";
import { storeAxisDomain } from "../../common/scaleHelpers.js";
import { makeGetSvgAndSetup } from "../../common/chartContext.js";
import { clearAnnotations } from "../../common/annotations.js";
import { delay as commonDelay } from "../../common/events.js";
import { handleDrawOp } from "../../common/drawActions.js";

// ---- small helpers ---------------------------------------------------------
const cmpMap = { ">":(a,b)=>a>b, ">=":(a,b)=>a>=b, "<":(a,b)=>a<b, "<=":(a,b)=>a<=b, "==":(a,b)=>a==b, "eq":(a,b)=>a==b, "!=":(a,b)=>a!=b };
export const delay = commonDelay;
const nextFrame = () => new Promise(r => requestAnimationFrame(() => r()));

function markKeepInput(result) {
    if (!Array.isArray(result)) return result;
    if (!Object.prototype.hasOwnProperty.call(result, '__keepInput')) {
        Object.defineProperty(result, '__keepInput', {
            value: true,
            enumerable: false,
            configurable: true
        });
    }
    return result;
}
async function waitFrames(n = 1){ for (let i=0;i<n;i++) await nextFrame(); }

function fmtNum(v){ return (v!=null && isFinite(v)) ? (+v).toLocaleString() : String(v); }
function getDatumCategoryKey(d) {
    if (!d) return '';
    return String(d.key ?? d.target ?? d.category ?? d.id ?? '');
}

function describeTargetSelector(sel) {
    if (sel == null) return '';
    if (typeof sel === 'string' || typeof sel === 'number') return String(sel);
    if (typeof sel === 'object') {
        if (sel.category && sel.series) return `${sel.category}/${sel.series}`;
        if (sel.category) return String(sel.category);
        if (sel.target) return String(sel.target);
    }
    return '';
}
function evalComparison(op, a, b) {
    switch ((op || '').toLowerCase()) {
        case '<':  return a <  b;
        case '<=': return a <= b;
        case '>':  return a >  b;
        case '>=': return a >= b;
        case '==':
        case '=':
        case 'eq': return a === b;
        case '!=':
        case '<>': return a !== b;
        default:   return a > b;
    }
}
function resolveStackedDatum(data, key, sumsMap) {
    const arr = Array.isArray(data) ? data : [];
    const str = String(key);
    let datum = arr.find(d => String(d?.id) === str) || arr.find(d => String(d?.target) === str) || arr.find(d => String(d?.key) === str);
    if (!datum && sumsMap && sumsMap.has(str)) {
        return { datum: null, category: str, value: Number(sumsMap.get(str)) };
    }
    if (!datum) return { datum: null, category: str, value: undefined };
    let numeric = Number(datum.value);
    if (!Number.isFinite(numeric) && datum.measure && datum[datum.measure] !== undefined) numeric = Number(datum[datum.measure]);
    if (!Number.isFinite(numeric) && datum.count   !== undefined) numeric = Number(datum.count);
    if (!Number.isFinite(numeric) && sumsMap) {
        const catKey = String(datum.target ?? datum.key ?? str);
        if (sumsMap.has(catKey)) numeric = Number(sumsMap.get(catKey));
    }
    const category = String(datum.target ?? datum.key ?? str);
    const group = datum.group ?? null;
    return { datum, category, group, value: Number.isFinite(numeric) ? numeric : undefined };
}

export const getSvgAndSetup = makeGetSvgAndSetup({ preferPlotArea: true });
export const clearAllAnnotations = clearAnnotations;


async function stackedBarToSimpleBar(chartId, filteredData) {
    const { svg, g, plot, xField } = getSvgAndSetup(chartId);
    if (!Array.isArray(filteredData)) return [];

    const targetIds = new Set(filteredData.map(d => `${d.target}-${d.group}-${d.value}`));
    const chartRects = g.selectAll("rect");

    // 강조/디밍
    const hi = [];
    chartRects.each(function(){
        const sel = d3.select(this);
        const d = sel.datum();
        const isTarget = d ? targetIds.has(`${d.key}-${d.subgroup}-${d.value}`) : false;
        hi.push(sel.transition().duration(400)
            .attr("opacity", isTarget ? 1 : 0.2)
            .attr("stroke", isTarget ? "black" : "none")
            .attr("stroke-width", 1)
            .end());
    });
    await Promise.all(hi);
    await waitFrames(1);

    if (filteredData.length === 0) {
        await chartRects.transition().duration(300).attr("opacity", 0).remove().end();
        return [];
    }

    const toRemove = chartRects.filter(d => {
        const dd = d || {};
        return !targetIds.has(`${dd.key}-${dd.subgroup}-${dd.value}`);
    }).transition().duration(300).attr("opacity", 0).remove().end();

    const newYMax = d3.max(filteredData, d => d.value) || 0;
    const y = d3.scaleLinear().domain([0, newYMax]).nice().range([plot.h, 0]);

    const stay = chartRects.filter(d => {
        const dd = d || {};
        return targetIds.has(`${dd.key}-${dd.subgroup}-${dd.value}`);
    });
    const geom = [];
    stay.each(function(){
        const rect = d3.select(this);
        const d = rect.datum();
        const targetKey = d.key;
        // simple-bar 스키마로 정규화
        const norm = (xField)
            ? { ...d, [xField]: targetKey, target: targetKey, value: d.value }
            : { ...d, target: targetKey, value: d.value };
        rect.datum(norm).attr("data-target", targetKey).attr("data-id", targetKey);
        geom.push(rect.transition().duration(550)
            .attr("y", y(d.value))
            .attr("height", plot.h - y(d.value))
            .attr("stroke-width", 0.5).end());
    });

    const axis = g.select(".y-axis").transition().duration(550).call(d3.axisLeft(y)).end();

    await Promise.all([toRemove, ...geom, axis].filter(Boolean));
    if (svg.node()) {
        storeAxisDomain(svg.node(), 'y', y.domain());
    }
    await waitFrames(1);
    return filteredData;
}

export async function stackedBarFilter(chartId, op, data, isLast = false) {
    const { xField, yField, colorField, orientation } = getSvgAndSetup(chartId);
    await handleDrawOp(chartId, { action: "clear" }, data);

    if (!Array.isArray(data) || data.length === 0) return [];

    const sample = data[0] || {};
    const measureField = sample.measure || (orientation === "horizontal" ? xField : yField) || "value";
    const categoryField = sample.category || (orientation === "horizontal" ? yField : xField) || "target";
    const subgroup = op?.group != null ? String(op.group) : null;
    const normalizedColorField = colorField ? String(colorField).toLowerCase() : "";
    const normalizedFilterField = op?.field ? String(op.field).toLowerCase() : "";

    let filteredData = [];

    if (subgroup) {
        filteredData = dataFilter(data, { field: "group", operator: "==", value: subgroup }, xField, yField, isLast) || [];
    } else if (normalizedColorField && normalizedFilterField === normalizedColorField) {
        filteredData = dataFilter(data, { ...op, field: "group" }, xField, yField, isLast) || [];
    } else if (op?.field === measureField) {
        const cmp = cmpMap[op.operator];
        const keepCategories = new Set();
        const sumsByCategory = d3.rollup(data, v => d3.sum(v, d => Number(d.value) || 0), d => d.target);
        if (cmp && Number.isFinite(+op.value)) {
            sumsByCategory.forEach((sum, cat) => { if (cmp(sum, +op.value)) keepCategories.add(String(cat)); });
        } else {
            filteredData = dataFilter(data, { ...op, field: "value" }, xField, yField, isLast) || [];
        }
        if (!filteredData.length && keepCategories.size > 0) {
            filteredData = data.filter(d => keepCategories.has(String(d.target ?? d.key ?? d.category ?? d.id)));
        }
    } else if (op?.field === categoryField) {
        filteredData = dataFilter(data, { field: "target", operator: op.operator, value: op.value }, xField, yField, isLast) || [];
    } else {
        const effectiveOp = { ...op };
        if (effectiveOp.field === measureField) effectiveOp.field = "value";
        if (effectiveOp.field === categoryField) effectiveOp.field = "target";
        filteredData = dataFilter(data, effectiveOp, xField, yField, isLast) || [];
    }

    if (!filteredData.length) {
        await handleDrawOp(chartId, {
            action: "dim",
            select: { by: "key", keys: [], mark: "rect" },
            style: { opacity: 0.1 }
        }, data);
        return [];
    }

    const keptTargets = [...new Set(filteredData.map(d => String(d.target ?? d.key ?? d.category ?? d.id)))];
    const select = subgroup
        ? { by: "targetGroup", target: keptTargets, group: subgroup, mark: "rect" }
        : { by: "targetGroup", target: keptTargets, mark: "rect" };

    const numericOps = new Set([">", ">=", "<", "<=", "==", "eq"]);
    const isNumericMeasureFilter = numericOps.has(op?.operator) && Number.isFinite(+op?.value) && (op?.field === measureField);
    if (isNumericMeasureFilter) {
        await handleDrawOp(chartId, {
            action: "valueGuideline",
            value: +op.value,
            style: { color: OP_COLORS.FILTER_THRESHOLD }
        }, data);
    }

    await handleDrawOp(chartId, { action: "highlight", select, style: { color: OP_COLORS.FILTER_KEEP } }, filteredData);
    await handleDrawOp(chartId, { action: "label", select, style: { color: "#111" } }, filteredData);
    await handleDrawOp(chartId, { action: "dim", select, style: { opacity: 0.25 } }, filteredData);

    return markKeepInput(filteredData);
}

export async function stackedBarRetrieveValue(chartId, op, data, isLast = false) {
    const { xField, yField, orientation } = getSvgAndSetup(chartId);
    await handleDrawOp(chartId, { action: "clear" }, data);

    if (!Array.isArray(data) || data.length === 0) return [];

    const subgroup = op?.group != null ? String(op.group) : null;
    const targetData = subgroup ? data.filter(d => String(d.group) === subgroup) : data;
    if (!targetData.length) return [];

    const selected = dataRetrieveValue(targetData, op, xField, yField, isLast) || [];
    if (!selected.length) return [];

    const keptTargets = [...new Set(selected.map(d => String(d.target ?? d.key ?? d.category ?? d.id)))];
    const select = subgroup
        ? { by: "targetGroup", target: keptTargets, group: subgroup, mark: "rect" }
        : { by: "targetGroup", target: keptTargets, mark: "rect" };

    await handleDrawOp(chartId, { action: "highlight", select, style: { color: OP_COLORS.RETRIEVE_VALUE } }, selected);
    await handleDrawOp(chartId, { action: "label", select, style: { color: OP_COLORS.RETRIEVE_VALUE } }, selected);
    await handleDrawOp(chartId, { action: "dim", select, style: { opacity: 0.25 } }, selected);

    if (subgroup) {
        return markKeepInput(selected);
    }

    const measureField = targetData[0]?.measure || (orientation === "horizontal" ? xField : yField) || "value";
    const categoryField = targetData[0]?.category || (orientation === "horizontal" ? yField : xField) || "target";
    const total = d3.sum(selected, d => Number(d.value) || 0);
    const first = selected[0] || {};
    const totalKey = keptTargets[0] || String(first.target ?? first.category ?? first.key ?? op?.target ?? "total");
    const result = new DatumValue(
        first.category ?? categoryField,
        first.measure ?? measureField,
        first.target ?? totalKey,
        first.group ?? null,
        total,
        `${totalKey}-total`
    );
    result.name = result.target;

    await handleDrawOp(chartId, {
        action: "addText",
        text: `Total: ${fmtNum(total)}`,
        style: { color: OP_COLORS.RETRIEVE_VALUE, fontSize: "12px", textAnchor: "start" }
    }, selected);

    return markKeepInput([result]);
}

export async function stackedBarFindExtremum(chartId, op, data, isLast = false) {
    const { xField, yField, orientation } = getSvgAndSetup(chartId);
    await handleDrawOp(chartId, { action: "clear" }, data);

    if (!Array.isArray(data) || data.length === 0) return [];

    const color = OP_COLORS.EXTREMUM;
    const subgroup = op?.group != null ? String(op.group) : null;
    const category = op?.category != null ? String(op.category) : null;

    if (subgroup) {
        const subset = data.filter(d => String(d.group) === subgroup);
        if (!subset.length) return [];
        const target = dataFindExtremum(subset, op, xField, yField, isLast);
        if (!target) return [];
        const select = { by: "targetGroup", target: target.target ?? target.category, group: subgroup, mark: "rect" };

        await handleDrawOp(chartId, { action: "highlight", select, style: { color } }, subset);
        await handleDrawOp(chartId, {
            action: "label",
            select,
            style: { color, text: `${op?.which === 'min' ? 'Min' : 'Max'}: ${fmtNum(target.value)}` }
        }, subset);
        await handleDrawOp(chartId, { action: "valueGuideline", value: target.value, style: { color } }, subset);
        await handleDrawOp(chartId, { action: "dim", select, style: { opacity: 0.25 } }, subset);
        return markKeepInput([target]);
    }

    if (category != null) {
        const subset = data.filter(d => String(d.target ?? d.key ?? d.category ?? d.id) === category);
        if (!subset.length) return [];
        const target = dataFindExtremum(subset, op, xField, yField, isLast);
        if (!target) return [];
        const select = { by: "targetGroup", target: category, group: target.group ?? target.subgroup, mark: "rect" };

        await handleDrawOp(chartId, { action: "highlight", select, style: { color } }, subset);
        await handleDrawOp(chartId, {
            action: "label",
            select,
            style: { color, text: `${op?.which === 'min' ? 'Min' : 'Max'}: ${fmtNum(target.value)}` }
        }, subset);
        await handleDrawOp(chartId, { action: "valueGuideline", value: target.value, style: { color } }, subset);
        await handleDrawOp(chartId, { action: "dim", select, style: { opacity: 0.25 } }, subset);
        return markKeepInput([target]);
    }

    const sums = d3.rollup(data, v => d3.sum(v, d => Number(d.value) || 0), d => d.target);
    if (!sums.size) return [];
    const totals = Array.from(sums.entries(), ([key, value]) => ({ target: key, value }));
    const extremumTotal = dataFindExtremum(totals, op, xField, yField, isLast);
    if (!extremumTotal) return [];

    const select = { by: "targetGroup", target: String(extremumTotal.target), mark: "rect" };
    await handleDrawOp(chartId, { action: "highlight", select, style: { color } }, data);
    await handleDrawOp(chartId, { action: "valueGuideline", value: extremumTotal.value, style: { color } }, totals);
    await handleDrawOp(chartId, {
        action: "label",
        select,
        style: { color, text: `${op?.which === 'min' ? 'Min' : 'Max'} Total: ${fmtNum(extremumTotal.value)}` }
    }, totals);
    await handleDrawOp(chartId, { action: "dim", select, style: { opacity: 0.25 } }, data);

    const match = data.find(d => String(d.target ?? d.key ?? d.category ?? d.id) === String(extremumTotal.target));
    const result = match || new DatumValue(
        data[0]?.category || (orientation === "horizontal" ? yField : xField) || "category",
        data[0]?.measure || (orientation === "horizontal" ? xField : yField) || "value",
        String(extremumTotal.target),
        null,
        extremumTotal.value,
        String(extremumTotal.target)
    );
    return markKeepInput([result]);
}

export async function stackedBarSort(chartId, op, data, isLast = false) {
    const { xField, yField } = getSvgAndSetup(chartId);
    await handleDrawOp(chartId, { action: "clear" }, data);
    if (!Array.isArray(data) || data.length === 0) return data;

    const sortedData = dataSort(data, { ...op, aggregate: op?.aggregate || "sum" }, xField, yField, isLast) || data;
    const sortedIds = sortedData.map(d => String(d.target ?? d.key ?? d.category ?? d.id));
    await handleDrawOp(chartId, { action: "reorder", sortedIds }, sortedData);
    await handleDrawOp(chartId, { action: "dim", select: { mark: "rect" }, style: { opacity: 0.25 } }, sortedData);
    await handleDrawOp(chartId, { action: "highlight", select: { by: "key", keys: sortedIds.slice(0, Math.min(3, sortedIds.length)), mark: "rect" }, style: { opacity: 1 } }, sortedData);

    if (isLast) {
        const first = sortedData[0];
        if (!first) return [];
        return [new DatumValue(first.category, first.measure, first.target, first.group, first.value, first.id)];
    }
    return sortedData;
}

export async function stackedBarSum(chartId, op, data, isLast = false) {
    const { xField, yField } = getSvgAndSetup(chartId);
    await handleDrawOp(chartId, { action: "clear" }, data);

    const result = dataSum(data, op, xField, yField, isLast);
    if (!result) return [];

    const total = Number(result.value);
    const sumDatum = new DatumValue(result.category, result.measure, result.target, result.group, total, result.id);
    sumDatum.name = result.name || sumDatum.target;

    await handleDrawOp(chartId, { action: "valueGuideline", value: total, style: { color: OP_COLORS.SUM_LINE || "#f59e0b" } }, data);
    await handleDrawOp(chartId, { action: "addText", text: `Sum: ${fmtNum(total)}`, style: { color: OP_COLORS.SUM_LINE || "#f59e0b", textAnchor: "start" } }, data);

    return isLast ? [sumDatum] : [sumDatum];
}

export async function stackedBarAverage(chartId, op, data, isLast = false) {
    const { xField, yField } = getSvgAndSetup(chartId);
    await handleDrawOp(chartId, { action: "clear" }, data);

    const result = dataAverage(data, op, xField, yField, isLast);
    if (!result) return [];

    const avg = Number(result.value);
    const avgDatum = new DatumValue(result.category, result.measure, result.target, result.group, avg, result.id);
    avgDatum.name = result.name || avgDatum.target;

    await handleDrawOp(chartId, { action: "valueGuideline", value: avg, style: { color: OP_COLORS.AVERAGE } }, data);
    await handleDrawOp(chartId, { action: "addText", text: `Avg: ${fmtNum(avg)}`, style: { color: OP_COLORS.AVERAGE, textAnchor: "start" } }, data);

    return isLast ? [avgDatum] : [avgDatum];
}

export async function stackedBarDetermineRange(chartId, op, data, isLast = false) {
    const { xField, yField } = getSvgAndSetup(chartId);
    await handleDrawOp(chartId, { action: "clear" }, data);

    if (!Array.isArray(data) || data.length === 0) return null;

    const subgroup = op?.group != null ? String(op.group) : null;
    const targetData = subgroup ? data.filter(d => String(d.group) === subgroup) : data;
    if (!targetData.length) return null;

    const range = dataDetermineRange(targetData, op, xField, yField, isLast);
    if (!range) return null;

    const values = subgroup
        ? targetData.map(d => Number(d.value)).filter(Number.isFinite)
        : Array.from(d3.rollup(targetData, v => d3.sum(v, d => Number(d.value) || 0), d => d.target).values());

    const minVal = range.min ?? d3.min(values);
    const maxVal = range.max ?? d3.max(values);
    const minTargets = [];
    const maxTargets = [];

    if (subgroup) {
        targetData.forEach(d => {
            const v = Number(d.value);
            if (v === minVal) minTargets.push(String(d.target ?? d.key ?? d.category ?? d.id));
            if (v === maxVal) maxTargets.push(String(d.target ?? d.key ?? d.category ?? d.id));
        });
    } else {
        const sums = d3.rollup(targetData, v => d3.sum(v, d => Number(d.value) || 0), d => d.target);
        sums.forEach((sum, cat) => {
            if (sum === minVal) minTargets.push(String(cat));
            if (sum === maxVal) maxTargets.push(String(cat));
        });
    }

    const selectMin = subgroup
        ? { by: "targetGroup", target: minTargets, group: subgroup, mark: "rect" }
        : { by: "targetGroup", target: minTargets, mark: "rect" };
    const selectMax = subgroup
        ? { by: "targetGroup", target: maxTargets, group: subgroup, mark: "rect" }
        : { by: "targetGroup", target: maxTargets, mark: "rect" };

    await handleDrawOp(chartId, { action: "valueGuideline", value: minVal, style: { color: OP_COLORS.RANGE } }, targetData);
    await handleDrawOp(chartId, { action: "valueGuideline", value: maxVal, style: { color: OP_COLORS.RANGE } }, targetData);
    if (minTargets.length) {
        await handleDrawOp(chartId, { action: "highlight", select: selectMin, style: { color: OP_COLORS.RANGE } }, targetData);
        await handleDrawOp(chartId, { action: "label", select: selectMin, style: { color: OP_COLORS.RANGE, text: `Min: ${fmtNum(minVal)}` } }, targetData);
    }
    if (maxTargets.length) {
        await handleDrawOp(chartId, { action: "highlight", select: selectMax, style: { color: OP_COLORS.RANGE } }, targetData);
        await handleDrawOp(chartId, { action: "label", select: selectMax, style: { color: OP_COLORS.RANGE, text: `Max: ${fmtNum(maxVal)}` } }, targetData);
    }
    await handleDrawOp(chartId, { action: "dim", select: { mark: "rect" }, style: { opacity: 0.25 } }, targetData);

    return range;
}

export async function stackedBarCompare(chartId, op, data, isLast = false) {
    const { xField, yField } = getSvgAndSetup(chartId);
    await handleDrawOp(chartId, { action: "clear" }, data);

    if (!Array.isArray(data) || data.length === 0) return [];

    const opFor = { targetA: op.targetA, targetB: op.targetB, group: op.group ?? null, operator: op.operator, which: op.which, field: op.field || yField || "value" };
    const winner = dataCompare(data, opFor, xField, yField, isLast);

    const selectA = { by: "targetGroup", target: op.targetA, group: op.group, mark: "rect" };
    const selectB = { by: "targetGroup", target: op.targetB, group: op.group, mark: "rect" };

    await handleDrawOp(chartId, { action: "highlight", select: selectA, style: { color: OP_COLORS.COMPARE_A } }, data);
    await handleDrawOp(chartId, { action: "highlight", select: selectB, style: { color: OP_COLORS.COMPARE_B } }, data);
    await handleDrawOp(chartId, { action: "label", select: selectA, style: { color: OP_COLORS.COMPARE_A } }, data);
    await handleDrawOp(chartId, { action: "label", select: selectB, style: { color: OP_COLORS.COMPARE_B } }, data);
    await handleDrawOp(chartId, { action: "diffBridge", selectA, selectB, style: { color: OP_COLORS.COMPARE_LINE || "#111" } }, data);
    await handleDrawOp(chartId, { action: "dim", select: { mark: "rect" }, style: { opacity: 0.25 } }, data);

    return winner ? [winner] : [];
}

export async function stackedBarCompareBool(chartId, op, data, isLast = false) {
    const { xField, yField } = getSvgAndSetup(chartId);
    await handleDrawOp(chartId, { action: "clear" }, data);

    if (!Array.isArray(data) || data.length === 0) return [new BoolValue(op.field || yField || "value", false)];

    const opFor = { targetA: op.targetA, targetB: op.targetB, group: op.group ?? null, operator: op.operator, field: op.field || yField || "value" };
    const verdict = dataCompareBool(data, opFor, xField, yField, isLast);

    const selectA = { by: "targetGroup", target: op.targetA, group: op.group, mark: "rect" };
    const selectB = { by: "targetGroup", target: op.targetB, group: op.group, mark: "rect" };

    await handleDrawOp(chartId, { action: "highlight", select: selectA, style: { color: OP_COLORS.COMPARE_A } }, data);
    await handleDrawOp(chartId, { action: "highlight", select: selectB, style: { color: OP_COLORS.COMPARE_B } }, data);
    await handleDrawOp(chartId, { action: "label", select: selectA, style: { color: OP_COLORS.COMPARE_A } }, data);
    await handleDrawOp(chartId, { action: "label", select: selectB, style: { color: OP_COLORS.COMPARE_B } }, data);
    await handleDrawOp(chartId, { action: "diffBridge", selectA, selectB, style: { color: OP_COLORS.COMPARE_LINE || "#111" } }, data);
    await handleDrawOp(chartId, { action: "addText", text: `Result: ${verdict?.bool ? "True" : "False"}`, style: { color: verdict?.bool ? OP_COLORS.COMPARE_A : OP_COLORS.COMPARE_B, textAnchor: "start" } }, data);
    await handleDrawOp(chartId, { action: "dim", select: { mark: "rect" }, style: { opacity: 0.25 } }, data);

    return verdict ? [verdict] : [];
}

export async function stackedBarDiff(chartId, op, data, isLast = false) {
    const { xField, yField } = getSvgAndSetup(chartId);
    await handleDrawOp(chartId, { action: "clear" }, data);

    if (!Array.isArray(data) || data.length === 0) return [];

    const semantic = dataDiff(data, { targetA: op.targetA, targetB: op.targetB, group: op.group ?? null, field: op.field }, xField, yField, isLast);
    if (!semantic) return [];

    const diffValue = op.signed ? semantic.value : Math.abs(semantic.value);
    const result = new DatumValue(semantic.category, semantic.measure, semantic.target, semantic.group ?? op.group ?? null, diffValue, semantic.id);
    result.name = semantic.name || result.target;

    const selectA = { by: "targetGroup", target: op.targetA, group: op.group, mark: "rect" };
    const selectB = { by: "targetGroup", target: op.targetB, group: op.group, mark: "rect" };

    await handleDrawOp(chartId, { action: "highlight", select: selectA, style: { color: OP_COLORS.DIFF_A } }, data);
    await handleDrawOp(chartId, { action: "highlight", select: selectB, style: { color: OP_COLORS.DIFF_B } }, data);
    await handleDrawOp(chartId, { action: "label", select: selectA, style: { color: OP_COLORS.DIFF_A } }, data);
    await handleDrawOp(chartId, { action: "label", select: selectB, style: { color: OP_COLORS.DIFF_B } }, data);
    await handleDrawOp(chartId, {
        action: "diffBridge",
        selectA,
        selectB,
        style: { color: OP_COLORS.DIFF_LINE || "#111", label: `Diff: ${diffValue}` }
    }, data);
    await handleDrawOp(chartId, { action: "dim", select: { mark: "rect" }, style: { opacity: 0.25 } }, data);

    return [result];
}

export async function stackedBarNth(chartId, op, data, isLast = false) {
    await handleDrawOp(chartId, { action: "clear" }, data);
    if (!Array.isArray(data) || data.length === 0) return [];

    const picked = dataNth(data, op) || [];
    if (!picked.length) return [];

    const keys = picked.map(d => String(d.target ?? d.key ?? d.category ?? d.id));
    await handleDrawOp(chartId, { action: "highlight", select: { by: "key", keys, mark: "rect" }, style: { color: OP_COLORS.NTH || OP_COLORS.RETRIEVE_VALUE } }, picked);
    await handleDrawOp(chartId, { action: "label", select: { by: "key", keys, mark: "rect" }, style: { color: OP_COLORS.NTH || OP_COLORS.RETRIEVE_VALUE } }, picked);
    await handleDrawOp(chartId, { action: "dim", select: { mark: "rect" }, style: { opacity: 0.25 } }, picked);

    return markKeepInput(picked);
}

export async function stackedBarCount(chartId, op, data, isLast = false) {
    await handleDrawOp(chartId, { action: "clear" }, data);
    const countDatum = dataCount(data, op, null, null, isLast);
    if (!countDatum) return [];

    await handleDrawOp(chartId, { action: "addText", text: `Count: ${fmtNum(countDatum.value)}`, style: { color: OP_COLORS.COUNT || "#111", textAnchor: "start" } }, data);
    return [countDatum];
}

export async function stackedBarLagDiff(chartId, op, data, isLast = false) {
    await handleDrawOp(chartId, { action: "clear" }, data);
    const { xField, yField } = getSvgAndSetup(chartId);

    const rawDiffs = dataLagDiff(data, op, null, null, isLast);
    if (!Array.isArray(rawDiffs) || rawDiffs.length === 0) {
        console.warn('[stackedBarLagDiff] no differences computed');
        return [];
    }
    const diffs = normalizeLagDiffResults(rawDiffs, xField || 'target', yField || 'value');

    await handleDrawOp(chartId, { action: "lagdiff", data: diffs }, diffs);
    return diffs;
}
