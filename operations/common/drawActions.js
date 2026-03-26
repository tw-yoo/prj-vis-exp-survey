import { clearAnnotations } from "./annotations.js";
import { getChartContext } from "./chartContext.js";
import { drawCrosshair, highlightPoint, createGhostPoint, addValueLabel as addPointLabel } from "../line/common/lineRenderHelpers.js";
import { drawValueGuideline, drawDiffBridge } from "../bar/simple/simpleBarActionPrimitives.js";
import { markKeepInput } from "./snapshotOps.js";
import { renderLagDiffBars, drawLagDiffZeroLine, labelLagDiffBars, summarizeLagDiff } from "../bar/simple/simpleBarActionPrimitives.js";

const toArray = (v) => Array.isArray(v) ? v : (v != null ? [v] : []);
const toStringSet = (arr) => new Set(toArray(arr).map((v) => String(v)));

function getAttr(node, name) {
    return node?.getAttribute ? node.getAttribute(name) : null;
}

function getDatum(node) {
    if (!node) return null;
    const sel = d3.select(node);
    return sel && typeof sel.datum === "function" ? sel.datum() : null;
}

function matchByKey(node, keys) {
    const keySet = toStringSet(keys);
    const attrs = [
        getAttr(node, "data-id"),
        getAttr(node, "data-target"),
        getAttr(node, "data-key"),
        getAttr(node, "data-name"),
        getAttr(node, "data-category"),
        getAttr(node, "id")
    ].filter(Boolean);
    const datum = getDatum(node);
    if (datum) {
        if (datum.id != null) attrs.push(String(datum.id));
        if (datum.target != null) attrs.push(String(datum.target));
        if (datum.category != null) attrs.push(String(datum.category));
    }
    return attrs.some((a) => keySet.has(String(a)));
}

function matchByTargetGroup(node, target, group) {
    const tSet = toStringSet(target);
    const gSet = toStringSet(group);
    const datum = getDatum(node) || {};
    const attrTarget = getAttr(node, "data-target") || getAttr(node, "data-id") || datum.target || datum.category;
    const attrGroup = getAttr(node, "data-group") || datum.group || datum.subgroup || datum.seriesKey;
    if (!tSet.has(String(attrTarget))) return false;
    if (gSet.size > 0 && !gSet.has(String(attrGroup))) return false;
    return true;
}

function matchByTargetSeries(node, target, series) {
    const tSet = toStringSet(target);
    const sSet = toStringSet(series);
    const datum = getDatum(node) || {};
    const attrTarget = getAttr(node, "data-target") || getAttr(node, "data-id") || datum.target || datum.category;
    const attrSeries = getAttr(node, "data-series") || datum.series || datum.group || datum.color;
    if (!tSet.has(String(attrTarget))) return false;
    if (sSet.size > 0 && !sSet.has(String(attrSeries))) return false;
    return true;
}

function selectMarks(chartId, select) {
    const selector = select?.mark || "rect";
    const ctx = getChartContext(chartId, { preferPlotArea: true });
    const all = ctx.g ? ctx.g.selectAll(selector) : d3.select(null);

    let filtered = all;
    if (select?.by === "targetGroup") {
        filtered = all.filter(function () { return matchByTargetGroup(this, select.target, select.group); });
    } else if (select?.by === "targetSeries") {
        filtered = all.filter(function () { return matchByTargetSeries(this, select.target, select.series); });
    } else if (select?.by === "key" || select?.keys) {
        filtered = all.filter(function () { return matchByKey(this, select.keys || select.key); });
    } else if (select?.target || select?.id) {
        filtered = all.filter(function () { return matchByKey(this, select.target || select.id); });
    }

    return { selection: filtered, ctx };
}

function getCenterFromNode(node) {
    if (!node) return null;
    const bbox = node.getBBox ? node.getBBox() : null;
    if (bbox) {
        return { cx: bbox.x + bbox.width / 2, cy: bbox.y + bbox.height / 2 };
    }
    const sel = d3.select(node);
    const cx = +sel.attr("cx");
    const cy = +sel.attr("cy");
    if (Number.isFinite(cx) && Number.isFinite(cy)) return { cx, cy };
    return null;
}

function getValueFromNode(node) {
    const attr = getAttr(node, "data-value");
    if (attr != null && attr !== "") {
        const n = Number(attr);
        if (Number.isFinite(n)) return n;
    }
    const datum = getDatum(node);
    if (datum && Number.isFinite(+datum.value)) return +datum.value;
    return null;
}

async function actionHighlight(selection, style = {}) {
    if (!selection || selection.empty()) return;
    const { color = "#ef4444", opacity = 1, stroke, strokeWidth, radius } = style;
    await selection.transition().duration(200)
        .attr("fill", function () { return color; })
        .attr("opacity", opacity)
        .attr("stroke", stroke || null)
        .attr("stroke-width", strokeWidth || null)
        .attr("r", function () {
            const r = +d3.select(this).attr("r");
            return Number.isFinite(radius) ? radius : (Number.isFinite(r) ? r : null);
        })
        .end()
        .catch(() => {});
}

async function actionDimExcept(ctx, selection, style = {}) {
    if (!ctx?.g) return;
    const all = ctx.g.selectAll(selection?._groups?.[0]?.length ? selection._groups[0][0].tagName : "rect");
    const dimOpacity = Number.isFinite(style.opacity) ? style.opacity : 0.2;
    const color = style.color || null;
    const keepSet = new Set(selection.nodes());
    all.each(function () {
        const sel = d3.select(this);
        if (keepSet.has(this)) {
            sel.attr("opacity", 1);
            if (color) sel.attr("fill", color);
        } else {
            sel.attr("opacity", dimOpacity);
        }
    });
}

async function actionLabel(ctx, selection, style = {}) {
    if (!selection || selection.empty()) return;
    const color = style.color || "#111";
    const fontSize = style.fontSize || "12px";
    const fontWeight = style.fontWeight || "bold";
    selection.each(function () {
        const node = this;
        const value = style.text ?? getValueFromNode(node) ?? getAttr(node, "data-target") ?? "";
        const pos = getCenterFromNode(node);
        if (!pos) return;
        const yOffset = Number.isFinite(style.offsetY) ? style.offsetY : -8;
        const xOffset = Number.isFinite(style.offsetX) ? style.offsetX : 0;
        d3.select(node.ownerSVGElement)
            .append("text")
            .attr("class", "annotation")
            .attr("x", pos.cx + xOffset)
            .attr("y", pos.cy + yOffset)
            .attr("fill", color)
            .attr("font-size", fontSize)
            .attr("font-weight", fontWeight)
            .attr("text-anchor", "middle")
            .text(value);
    });
}

async function actionCrosshair(ctx, selection, style = {}) {
    if (!selection || selection.empty()) return;
    const node = selection.nodes()[0];
    const pos = getCenterFromNode(node);
    if (!pos || !ctx?.plot) return;
    const color = style.color || "#ef4444";
    const duration = Number.isFinite(style.duration) ? style.duration : 400;
    await drawCrosshair(ctx.g, pos.cx, pos.cy, ctx.plot, color, duration);
}

async function actionClear(ctx) {
    if (!ctx?.svg) return;
    clearAnnotations(ctx.svg);
}

async function actionValueGuideline(ctx, currentData, style = {}) {
    const v = style?.value ?? style?.threshold ?? style?.y ?? null;
    if (!Number.isFinite(+v)) {
        console.warn("draw:valueGuideline requires numeric 'value'");
        return;
    }
    await drawValueGuideline(
        { ...ctx, orientation: ctx.orientation || "vertical" },
        { data: currentData || [], value: +v, color: style.color || "#111" }
    );
}

async function actionCenterGuideline(ctx, selection, currentData, style = {}) {
    const values = selection ? selection.nodes().map(getValueFromNode).filter(Number.isFinite) : [];
    if (!values.length) return;
    for (const v of values) {
        await actionValueGuideline(ctx, currentData, { ...style, value: v });
    }
}

async function actionDiffBridge(ctx, op) {
    const selectA = op?.selectA || op?.select?.A || null;
    const selectB = op?.selectB || op?.select?.B || null;
    if (!selectA || !selectB) {
        console.warn("draw:diffBridge requires selectA/selectB");
        return;
    }
    const { selection: selA } = selectMarks(op.chartId, selectA);
    const { selection: selB } = selectMarks(op.chartId, selectB);
    const nodeA = selA?.nodes?.()[0];
    const nodeB = selB?.nodes?.()[0];
    if (!nodeA || !nodeB) return;
    const posA = getCenterFromNode(nodeA);
    const posB = getCenterFromNode(nodeB);
    if (!posA || !posB) return;

    const orientation = ctx.orientation || "vertical";
    const valueA = getValueFromNode(nodeA);
    const valueB = getValueFromNode(nodeB);
    const posCoordA = orientation === "horizontal" ? posA.cx : posA.cy;
    const posCoordB = orientation === "horizontal" ? posB.cx : posB.cy;

    await drawDiffBridge(ctx, {
        posA: posCoordA,
        posB: posCoordB,
        orientation,
        color: op?.style?.color || "#111",
        label: op?.style?.label || null,
        valueA,
        valueB
    });
}

async function actionHighlightPath(selection, style = {}) {
    if (!selection || selection.empty()) return;
    const { color = "#ef4444", opacity = 1, strokeWidth = 3 } = style;
    await selection.transition().duration(200)
        .attr("stroke", color)
        .attr("stroke-width", strokeWidth)
        .attr("opacity", opacity)
        .end()
        .catch(() => {});
}

async function actionGhostPoint(ctx, selection, style = {}) {
    if (!selection || selection.empty()) return;
    const node = selection.nodes()[0];
    const pos = getCenterFromNode(node);
    if (!pos) return;
    await createGhostPoint(ctx.g, pos.cx, pos.cy, style.color || "#ef4444", style);
}

async function actionPointLabel(ctx, selection, style = {}) {
    if (!selection || selection.empty()) return;
    const node = selection.nodes()[0];
    const pos = getCenterFromNode(node);
    if (!pos) return;
    const text = style.text ?? getValueFromNode(node) ?? getAttr(node, "data-target") ?? "";
    await addPointLabel(ctx.g, pos.cx, pos.cy, text, style.color || "#111", style);
}

async function actionAddText(ctx, op) {
    const text = op?.text ?? op?.style?.text ?? "";
    if (!ctx?.svg || !text) return;
    const x = Number.isFinite(op?.x) ? op.x : (ctx.margins.left + (ctx.plot?.w || 0) / 2);
    const y = Number.isFinite(op?.y) ? op.y : (ctx.margins.top + 16);
    ctx.svg.append("text")
        .attr("class", "annotation")
        .attr("x", x)
        .attr("y", y)
        .attr("text-anchor", op?.style?.textAnchor || "middle")
        .attr("font-size", op?.style?.fontSize || "14px")
        .attr("font-weight", op?.style?.fontWeight || "bold")
        .attr("fill", op?.style?.color || "#111")
        .text(text);
}

async function actionLagDiff(ctx, op) {
    const data = Array.isArray(op?.data) ? op.data : [];
    if (!ctx?.svg || data.length === 0) return;
    const scales = await renderLagDiffBars(ctx, data);
    await drawLagDiffZeroLine(ctx, scales?.zeroPos);
    await labelLagDiffBars(ctx, data, scales);
    await summarizeLagDiff(ctx, data);
}

async function performDrawAction(chartId, op) {
    const select = op?.select || {};
    const action = (op?.action || "").toLowerCase();
    const { selection, ctx } = selectMarks(chartId, select);

    if (action === "highlightmarks" || action === "highlight") {
        await actionHighlight(selection, op?.style);
        return true;
    }
    if (action === "dimexcept" || action === "dim") {
        await actionDimExcept(ctx, selection, op?.style);
        return true;
    }
    if (action === "labelmarks" || action === "label") {
        await actionLabel(ctx, selection, op?.style || {});
        return true;
    }
    if (action === "crosshairat" || action === "crosshair") {
        await actionCrosshair(ctx, selection, op?.style || {});
        return true;
    }
    if (action === "clearannotations" || action === "clear") {
        await actionClear(ctx);
        return true;
    }
    if (action === "valueguideline" || action === "guideline" || action === "threshold") {
        const style = op?.style || {};
        const v = op?.value ?? op?.threshold ?? op?.y ?? undefined;
        await actionValueGuideline(ctx, op.__currentData, v === undefined ? style : { ...style, value: v });
        return true;
    }
    if (action === "centerguideline" || action === "centerguide") {
        await actionCenterGuideline(ctx, selection, op.__currentData, op?.style || {});
        return true;
    }
    if (action === "diffbridge" || action === "bridge") {
        await actionDiffBridge({ ...ctx, chartId }, op);
        return true;
    }
    if (action === "highlightpath" || action === "path") {
        await actionHighlightPath(selection, op?.style || {});
        return true;
    }
    if (action === "highlighttopn" || action === "topn") {
        const n = Number.isFinite(op?.n) ? op.n : (Array.isArray(op?.n) ? op.n.length : 0);
        if (n > 0 && selection && !selection.empty()) {
            const nodes = selection.nodes();
            nodes.slice(0, n).forEach(node => d3.select(node).attr("opacity", 1));
            nodes.slice(n).forEach(node => d3.select(node).attr("opacity", op?.style?.opacity ?? 0.2));
        }
        return true;
    }
    if (action === "reorderbyids" || action === "reorder") {
        const ids = Array.isArray(op?.sortedIds) ? op.sortedIds.map(String) : [];
        if (ids.length === 0 || !ctx?.g || !ctx?.plot) return true;
        const isHorizontal = (ctx.orientation || "").toLowerCase() === "horizontal";
        const scale = isHorizontal
            ? d3.scaleBand().domain(ids).range([0, ctx.plot.h]).padding(0.2)
            : d3.scaleBand().domain(ids).range([0, ctx.plot.w]).padding(0.2);
        const attr = isHorizontal ? "y" : "x";
        ctx.g.selectAll("rect")
            .transition().duration(300)
            .attr(attr, d => scale(String(d?.target ?? d?.id ?? d?.category ?? "")));
        return true;
    }
    if (action === "ghostpoint" || action === "ghost") {
        await actionGhostPoint(ctx, selection, op?.style || {});
        return true;
    }
    if (action === "pointlabel" || action === "labelpoint" || action === "labelpointat") {
        const style = op?.style || {};
        const text = op?.text;
        await actionPointLabel(ctx, selection, text === undefined ? style : { ...style, text });
        return true;
    }
    if (action === "highlightpoint" || action === "highlightpointat") {
        const color = op?.style?.color || "#ef4444";
        await highlightPoint(selection, color, op?.style || {});
        return true;
    }
    if (action === "addtext" || action === "text") {
        await actionAddText(ctx, op);
        return true;
    }
    if (action === "lagdiff") {
        await actionLagDiff(ctx, op);
        return true;
    }
    console.warn("draw: unsupported action", action, op);
    return false;
}

export async function handleDrawOp(chartId, op, currentData) {
    const opWithData = { ...op, chartId, __currentData: currentData };
    await performDrawAction(chartId, opWithData);
    return markKeepInput(currentData);
}
