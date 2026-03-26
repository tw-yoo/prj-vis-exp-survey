import { ChartType } from "../object/chartType.js";
import {renderSimpleBarChart} from "../operations/bar/simple/simpleBarUtil.js";
import {renderStackedBarChart} from "../operations/bar/stacked/stackedBarUtil.js";
import {renderGroupedBarChart} from "../operations/bar/grouped/groupedBarUtil.js";
import {renderSimpleLineChart} from "../operations/line/simple/simpleLineUtil.js";
import {renderMultipleLineChart} from "../operations/line/multiple/multiLineUtil.js";
import {DatumValue} from "../object/valueType.js";
export const dataCache = {};
export const lastCategory = "x";
export const lastMeasure = "y";

function normalizeMarkType(mark) {
  if (!mark) return null;
  if (typeof mark === "string") return mark;
  if (typeof mark === "object" && typeof mark.type === "string") {
    return mark.type;
  }
  return null;
}

function hasFieldChannel(channel) {
  if (!channel) return false;
  if (typeof channel === "string") return true;
  if (typeof channel === "object") {
    if (channel.field) return true;
    if (Array.isArray(channel.condition)) {
      return channel.condition.some(c => !!c?.field);
    }
    if (channel.condition && channel.condition.field) return true;
  }
  return false;
}

function normalizeLayers(spec = {}) {
  const baseEncoding = spec.encoding || {};
  if (Array.isArray(spec.layer) && spec.layer.length > 0) {
    return spec.layer.map(layer => ({
      mark: normalizeMarkType(layer?.mark ?? spec.mark),
      encoding: { ...baseEncoding, ...(layer?.encoding || {}) }
    }));
  }
  return [{
    mark: normalizeMarkType(spec.mark),
    encoding: baseEncoding
  }];
}

export function getChartType(spec) {
  if (!spec || typeof spec !== "object") return null;

  const layers    = normalizeLayers(spec);
  const baseEnc   = spec.encoding || {};
  const hasFacet  = !!(baseEnc.column || baseEnc.row || spec.facet || spec.repeat);

  const barLayer = layers.find(layer => layer.mark === "bar");
  if (barLayer) {
    const encoding  = barLayer.encoding || {};
    const hasColor  = !!encoding.color;

    // 1) facet이 있으면 multiple-bar
    if (hasFacet) {
      return ChartType.MULTIPLE_BAR;
    }

    // 2) color만 쓰인 single-series 수평/수직 바 차트인지 검사
    const isSingleSeriesColor =
      // color 필드가 y축(field)이거나 x축(field)이면서
      encoding.color?.field === encoding.y?.field &&
      encoding.x?.type === "quantitative" &&
      encoding.y?.type === "nominal";

    // color가 없거나, 위 단일 시리즈 색상 맵핑이면 simple-bar
    if (!hasColor || isSingleSeriesColor) {
      return ChartType.SIMPLE_BAR;
    }

    // 3) 그 밖에, stack 속성에 따라 stacked vs. grouped
    const stackType = encoding.y?.stack || encoding.x?.stack || null;
    if (stackType !== "none") {
      return ChartType.STACKED_BAR;
    } else {
      return ChartType.GROUPED_BAR;
    }
  }
  const lineLayers = layers.filter(layer => layer.mark === "line");
  if (lineLayers.length > 0) {
    const colorInLayers = layers.some(layer => hasFieldChannel(layer.encoding?.color));
    const colorInBase   = hasFieldChannel(baseEnc.color);
    if (colorInLayers || colorInBase) {
      return ChartType.MULTI_LINE;
    }
    return ChartType.SIMPLE_LINE;
  }

  return null;
}

function getHostContainer(chartId) {
  return document.querySelector(`[data-host-for="${chartId}"]`) ||
         document.getElementById(chartId + '__host') ||
         null;
}

function remapIdsForRenderer(chartId) {
  const orig = document.getElementById(chartId);
  if (!orig) return { host: null, canvas: null };
  if (orig.classList && orig.classList.contains('chart-canvas')) {
    const host = getHostContainer(chartId) || orig.parentElement;
    return { host, canvas: orig };
  }

  let host = orig;
  let canvas = host.querySelector(':scope > .chart-canvas');
  if (!canvas) return { host, canvas: null };

  host.setAttribute('data-host-for', chartId);
  host.id = chartId + '__host';
  canvas.id = chartId; // canvas becomes the public target id
  return { host, canvas };
}

function ensureTempTableBelow(chartId, spec) {
  const hostEl = getHostContainer(chartId) || document.getElementById(chartId);
  const chartEl = hostEl; // keep the original variable name below for minimal diffs
  if (!chartEl || !chartEl.parentNode) return;

  let table = chartEl.querySelector(':scope > .temp-chart-table');
  const hadExisting = !!table;
  if (!table) {
    table = document.createElement('div');
    table.className = 'temp-chart-table';
  }

  const renderedWidth = chartEl.getBoundingClientRect ? chartEl.getBoundingClientRect().width : 0;
  const fallbackWidth = (typeof spec?.width === 'number') ? spec.width : 600;
  const targetWidth = Math.round(renderedWidth || fallbackWidth);

  let renderedHeight = 0;
  const canvasEl = document.getElementById(chartId) && document.getElementById(chartId).classList.contains('chart-canvas')
      ? document.getElementById(chartId)
      : chartEl.querySelector(':scope > .chart-canvas');
  const svgEl = (canvasEl && canvasEl.querySelector('svg')) || (document.getElementById(chartId) && document.getElementById(chartId).querySelector('svg')) || chartEl.querySelector('svg');
  if (svgEl && svgEl.getBoundingClientRect) {
    renderedHeight = svgEl.getBoundingClientRect().height || 0;
  } else if (canvasEl && canvasEl.getBoundingClientRect) {
    renderedHeight = canvasEl.getBoundingClientRect().height || 0;
  } else if (chartEl.getBoundingClientRect) {
    renderedHeight = chartEl.getBoundingClientRect().height || 0;
  }
  const fallbackHeight = (typeof spec?.height === 'number') ? spec.height : 300;
  const targetHeight = Math.max(1, Math.round((renderedHeight || fallbackHeight) * 0.2));

  const hostWidth = chartEl.getBoundingClientRect ? Math.round(chartEl.getBoundingClientRect().width) : null;
  const widthFromSvg = svgEl ? Math.round(svgEl.getBoundingClientRect().width) : null;

  table.style.width = `${widthFromSvg || hostWidth || targetWidth}px`;
  table.style.height = `${targetHeight}px`;

  const currentCells = table.querySelectorAll(':scope > .temp-chart-cell').length;
  for (let col = currentCells; col < 5; col++) {
    const cell = document.createElement('div');
    cell.className = 'temp-chart-cell';
    cell.setAttribute('data-row', '0');
    cell.setAttribute('data-col', String(col));
    table.appendChild(cell);
  }

  if (!hadExisting) {
    chartEl.appendChild(table);
  }
}

function ensureChartCanvas(chartId) {
  const container = document.getElementById(chartId) || getHostContainer(chartId);
  if (!container) return null;
  if (container.classList && container.classList.contains('chart-canvas')) {
    return container;
  }
  let canvas = container.querySelector(':scope > .chart-canvas');
  if (!canvas) {
    canvas = document.createElement('div');
    canvas.className = 'chart-canvas';
    container.insertBefore(canvas, container.firstChild);
    const directSvg = container.querySelector(':scope > svg');
    if (directSvg) {
      canvas.appendChild(directSvg);
    }
  }
  return canvas;
}

function resolveChartSvg(chartId) {
  const host = getHostContainer(chartId) || document.getElementById(chartId);
  if (!host) return null;
  const canvas = host.classList && host.classList.contains('chart-canvas')
    ? host
    : host.querySelector(':scope > .chart-canvas');
  const root = canvas || host;
  return root ? root.querySelector('svg') : null;
}

function measureSvgSize(svg) {
  const rect = svg.getBoundingClientRect ? svg.getBoundingClientRect() : null;
  const viewBox = svg.viewBox && svg.viewBox.baseVal ? svg.viewBox.baseVal : null;
  const width = Math.max(1, Math.round(rect?.width || viewBox?.width || 800));
  const height = Math.max(1, Math.round(rect?.height || viewBox?.height || 600));
  return { width, height };
}

export async function downloadChartAsPng(chartId, options = {}) {
  const svg = resolveChartSvg(chartId);
  if (!svg) {
    console.warn(`downloadChartAsPng: no SVG found for chartId="${chartId}"`);
    return false;
  }

  const { width, height } = measureSvgSize(svg);
  const fileName = (options?.fileName && String(options.fileName).trim()) || 'chart.png';
  const scale = Number.isFinite(options?.scale) && options.scale > 0
    ? options.scale
    : (window.devicePixelRatio || 1);
  const exportWidth = Math.round(width * scale);
  const exportHeight = Math.round(height * scale);

  const clone = svg.cloneNode(true);
  if (!clone.getAttribute('xmlns')) {
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }
  clone.setAttribute('width', width);
  clone.setAttribute('height', height);

  const svgText = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = exportWidth;
        canvas.height = exportHeight;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, exportWidth, exportHeight);
        ctx.drawImage(img, 0, 0, exportWidth, exportHeight);
        canvas.toBlob((blob) => {
          if (!blob) {
            resolve(false);
            return;
          }
          const downloadUrl = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = downloadUrl;
          link.download = fileName;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(downloadUrl);
          resolve(true);
        }, 'image/png');
      } catch (err) {
        console.warn('downloadChartAsPng: export failed', err);
        resolve(false);
      } finally {
        URL.revokeObjectURL(svgUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(svgUrl);
      resolve(false);
    };
    img.src = svgUrl;
  });
}

export async function stackChartToTempTable(chartId, vlSpec) {
  const host = getHostContainer(chartId) || document.getElementById(chartId);
  if (!host) return false;

  const canvas = ensureChartCanvas(chartId);
  remapIdsForRenderer(chartId);

  const svg = (document.getElementById(chartId) && document.getElementById(chartId).querySelector('svg')) || (canvas && canvas.querySelector('svg')) || host.querySelector('svg');
  const table = host.querySelector(':scope > .temp-chart-table');
  if (!svg || !table) return false;

  const cells = table.querySelectorAll(':scope > .temp-chart-cell');
  if (!cells || cells.length === 0) return false;

  const limit = Math.min(5, cells.length);
  for (let i = 0; i < limit; i++) {
    const cell = cells[i];
    if (!cell) continue;

    const hasChildElement = Array.from(cell.childNodes).some(n => n.nodeType === 1);
    if (!hasChildElement) {
      const clone = svg.cloneNode(true);

      if (clone.removeAttribute) clone.removeAttribute('id');
      clone.querySelectorAll && clone.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));

      cell.textContent = '';
      cell.appendChild(clone);

      if (vlSpec) {
        await renderChart(chartId, vlSpec);
      }
      return true;
    }
  }
  return false;
}

const TOOLTIP_ELEMENT_ID = 'vg-tooltip-element';

function ensureHoverTooltipElement() {
  if (typeof document === 'undefined') return null;
  let el = document.getElementById(TOOLTIP_ELEMENT_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = TOOLTIP_ELEMENT_ID;
    el.className = 'vega-tooltip';
    el.style.opacity = '0';
    el.style.visibility = 'hidden';
    el.style.position = 'absolute';
    el.style.pointerEvents = 'none';
    document.body.appendChild(el);
  }
  return el;
}

function formatTooltipValue(value) {
  if (value == null) return '';
  if (value instanceof Date) return value.toLocaleString();
  if (typeof value === 'number' && Number.isFinite(value)) return value.toLocaleString();
  if (typeof value === 'string') {
    const num = Number(value);
    if (value.trim() !== '' && Number.isFinite(num)) return num.toLocaleString();
    return value;
  }
  if (Number.isFinite(Number(value))) return Number(value).toLocaleString();
  try {
    return String(value);
  } catch (_) {
    return '';
  }
}

function escapeHtml(val) {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildTooltipRows(target) {
  if (!target) return [];

  const rows = [];
  const seenLabels = new Set();
  const svg = target.closest && target.closest('svg');
  const orientation = svg?.getAttribute('data-orientation') || null;
  const xField = svg?.getAttribute('data-x-field') || null;
  const yField = svg?.getAttribute('data-y-field') || null;
  const groupField = svg?.getAttribute('data-group-field') || svg?.getAttribute('data-color-field') || null;
  const facetField = svg?.getAttribute('data-facet-field') || null;

  const categoryLabel = orientation === 'horizontal' ? (yField || 'category') : (xField || 'category');
  const measureLabel = orientation === 'horizontal' ? (xField || 'value') : (yField || 'value');

  const addRow = (label, value) => {
    if (label == null || label === '') return;
    if (value === undefined || value === null || value === '') return;
    const key = String(label);
    if (seenLabels.has(key)) return;
    const formatted = formatTooltipValue(value);
    if (formatted === '') return;
    seenLabels.add(key);
    rows.push({ label: key, value: formatted });
  };

  const targetValue = target.getAttribute?.('data-target');
  const valueAttr = target.getAttribute?.('data-value');
  const groupValue = target.getAttribute?.('data-group') || target.getAttribute?.('data-series');
  const facetValue = target.getAttribute?.('data-facet');
  const keyYear = target.getAttribute?.('data-key-year');

  addRow(categoryLabel, targetValue);
  addRow(measureLabel, valueAttr);
  addRow(groupField || 'group', groupValue);
  addRow(facetField || 'facet', facetValue);
  addRow('year', keyYear);

  const datum = target.__data__;
  if (datum && typeof datum === 'object' && !Array.isArray(datum)) {
    Object.entries(datum).forEach(([k, v]) => {
      if (v === undefined || v === null) return;
      if (typeof v === 'function') return;
      if (k.startsWith('__')) return;
      addRow(k, v);
    });
  }

  return rows;
}

function rowsToTooltipHtml(rows = []) {
  if (!rows.length) return '';
  const cells = rows.map(({ label, value }) => {
    return `<tr><td class="key">${escapeHtml(label)}</td><td class="val">${escapeHtml(value)}</td></tr>`;
  }).join('');
  return `<table>${cells}</table>`;
}

function positionTooltip(event, tooltipEl) {
  if (!event || !tooltipEl) return;
  const offset = 12;
  const pageX = Number.isFinite(event.pageX) ? event.pageX : (event.clientX + window.scrollX);
  const pageY = Number.isFinite(event.pageY) ? event.pageY : (event.clientY + window.scrollY);
  const tooltipRect = tooltipEl.getBoundingClientRect ? tooltipEl.getBoundingClientRect() : { width: 0, height: 0 };
  const viewportWidth = document.documentElement?.clientWidth || window.innerWidth;
  const viewportHeight = document.documentElement?.clientHeight || window.innerHeight;

  let left = pageX + offset;
  let top = pageY + offset;

  const maxLeft = window.scrollX + viewportWidth - tooltipRect.width - 8;
  const maxTop = window.scrollY + viewportHeight - tooltipRect.height - 8;

  if (left > maxLeft) left = Math.max(window.scrollX + 8, maxLeft);
  if (top > maxTop) top = Math.max(window.scrollY + 8, pageY - tooltipRect.height - offset);

  tooltipEl.style.left = `${left}px`;
  tooltipEl.style.top = `${top}px`;
}

export function bindHoverTooltip(chartId) {
  if (typeof document === 'undefined') return;
  const host = getHostContainer(chartId) || document.getElementById(chartId);
  if (!host) return;

  const canvas = ensureChartCanvas(chartId);
  const root = canvas || host;

  if (!root || root.dataset.tooltipBound === 'true') return;

  const tooltipEl = ensureHoverTooltipElement();
  if (!tooltipEl) return;

  const hideTooltip = () => {
    tooltipEl.style.opacity = '0';
    tooltipEl.style.visibility = 'hidden';
    tooltipEl.style.transform = 'translateY(-2px)';
  };

  const handleMove = (event) => {
    const target = event.target?.closest?.('[data-value],[data-target],[data-group]');
    if (!target || !root.contains(target)) {
      hideTooltip();
      return;
    }
    const rows = buildTooltipRows(target);
    if (!rows || rows.length === 0) {
      hideTooltip();
      return;
    }
    tooltipEl.innerHTML = rowsToTooltipHtml(rows);
    tooltipEl.style.opacity = '1';
    tooltipEl.style.visibility = 'visible';
    tooltipEl.style.transform = 'translateY(0)';
    positionTooltip(event, tooltipEl);
  };

  root.addEventListener('pointermove', handleMove);
  root.addEventListener('pointerleave', hideTooltip);
  root.addEventListener('wheel', hideTooltip, { passive: true });
  root.dataset.tooltipBound = 'true';
}

function stripAxisTitles(canvas) {
  if (!canvas) return;
  // vega/vega-lite commonly uses these roles/classes for axis titles
  const selectors = [
    '.role-axis-title',
    '.axis-title',
    'text[aria-label*="title"]',
    'text.vega-axis-title',
  ];
  selectors.forEach(sel => {
    canvas.querySelectorAll(sel).forEach(el => {
      // remove only axis titles; keep ticks/labels intact
      try { el.remove(); } catch (_) {}
    });
  });
}

function adjustSvgXAxisLabelClearance(svg, opts = {}) {
  const axisLabel = svg.querySelector('.x-axis-label');
  if (!axisLabel) return true;

  const axisGroup = svg.querySelector('.x-axis');
  if (!axisGroup) return false;

  const tickNodes = axisGroup.querySelectorAll('text');
  if (!tickNodes || tickNodes.length === 0) return false;

  const labelRect = axisLabel.getBoundingClientRect();
  if (!labelRect || !Number.isFinite(labelRect.top)) return false;

  let maxTickBottom = -Infinity;
  tickNodes.forEach(node => {
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect && Number.isFinite(rect.bottom)) {
      maxTickBottom = Math.max(maxTickBottom, rect.bottom);
    }
  });

  if (!Number.isFinite(maxTickBottom)) return false;

  const minGapPx = Number.isFinite(opts.minGap) ? opts.minGap : 12;
  const maxShiftPx = Number.isFinite(opts.maxShift) ? opts.maxShift : 120;
  const overlapPx = (maxTickBottom + minGapPx) - labelRect.top;
  if (overlapPx <= 0) return true;

  const svgRect = svg.getBoundingClientRect();
  const viewBox = svg.viewBox && svg.viewBox.baseVal ? svg.viewBox.baseVal : null;
  const currentY = parseFloat(axisLabel.getAttribute('y') || '0');
  if (!Number.isFinite(currentY)) return true;

  const pxDelta = Math.min(overlapPx, maxShiftPx);
  let scaleY = 1;
  if (viewBox && Number.isFinite(viewBox.height) && svgRect && Number.isFinite(svgRect.height) && svgRect.height > 0) {
    scaleY = viewBox.height / svgRect.height;
  }
  axisLabel.setAttribute('y', String(currentY + pxDelta * scaleY));
  return true;
}

function adjustSvgYAxisLabelClearance(svg, opts = {}) {
  const axisLabel = svg.querySelector('.y-axis-label');
  if (!axisLabel) return true;

  const axisGroup = svg.querySelector('.y-axis');
  if (!axisGroup) return false;

  const axisRect = axisGroup.getBoundingClientRect?.();
  const labelRect = axisLabel.getBoundingClientRect?.();
  if (!axisRect || !labelRect || !Number.isFinite(axisRect.left) || !Number.isFinite(labelRect.right)) {
    return false;
  }

  const minGapPx = Number.isFinite(opts.minGap) ? opts.minGap : 12;
  const maxShiftPx = Number.isFinite(opts.maxShift) ? opts.maxShift : 120;
  const desiredRight = axisRect.left - minGapPx;
  const overlapPx = labelRect.right - desiredRight;
  if (overlapPx <= 0) return true;

  const svgRect = svg.getBoundingClientRect();
  const viewBox = svg.viewBox && svg.viewBox.baseVal ? svg.viewBox.baseVal : null;
  const currentY = parseFloat(axisLabel.getAttribute('y') || '0');
  if (!Number.isFinite(currentY)) return true;

  const pxDelta = Math.min(overlapPx, maxShiftPx);
  let scaleX = 1;
  if (viewBox && Number.isFinite(viewBox.width) && svgRect && Number.isFinite(svgRect.width) && svgRect.width > 0) {
    scaleX = viewBox.width / svgRect.width;
  }
  axisLabel.setAttribute('y', String(currentY - pxDelta * scaleX));
  return true;
}

export function ensureXAxisLabelClearance(chartId, opts = {}) {
  const attempts = Math.max(1, Math.floor(opts.attempts ?? 3));
  let remaining = attempts;
  const schedule = typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame
    : (cb) => setTimeout(cb, 16);

  const resolveAxisOpts = (axisKey) => {
    const axisOverrides = (opts && typeof opts === 'object' && opts[axisKey] && typeof opts[axisKey] === 'object')
      ? opts[axisKey]
      : null;
    return {
      minGap: axisOverrides?.minGap ?? opts.minGap,
      maxShift: axisOverrides?.maxShift ?? opts.maxShift
    };
  };

  const step = () => {
    if (remaining <= 0) return;
    remaining -= 1;

    schedule(() => {
      const container = document.getElementById(chartId);
      if (!container) {
        if (remaining > 0) step();
        return;
      }
      const svg = container.querySelector('svg');
      if (!svg) {
        if (remaining > 0) step();
        return;
      }
      const handledX = adjustSvgXAxisLabelClearance(svg, resolveAxisOpts('x'));
      const handledY = adjustSvgYAxisLabelClearance(svg, resolveAxisOpts('y'));
      if ((!handledX || !handledY) && remaining > 0) {
        step();
      }
    });
  };

  step();
}

function resolveVegaEmbed() {
  try {
    if (typeof vegaEmbed === 'function') {
      return vegaEmbed;
    }
  } catch (_) {
    // Ignore ReferenceError when vegaEmbed is not defined globally
  }
  const globalObj = typeof window !== 'undefined'
    ? window
    : (typeof globalThis !== 'undefined' ? globalThis : null);
  if (globalObj && typeof globalObj.vegaEmbed === 'function') {
    return globalObj.vegaEmbed.bind(globalObj);
  }
  if (globalObj && globalObj.vega && typeof globalObj.vega.embed === 'function') {
    return (container, spec, options) => globalObj.vega.embed(container, spec, options);
  }
  return null;
}

function isLineMark(mark) {
  if (!mark) return false;
  if (typeof mark === 'string') return mark === 'line';
  if (typeof mark === 'object' && typeof mark.type === 'string') {
    return mark.type === 'line';
  }
  return false;
}

function collectLineEncodings(spec = {}) {
  const encodings = [];
  if (isLineMark(spec.mark) && spec.encoding) {
    encodings.push(spec.encoding);
  }
  if (Array.isArray(spec.layer)) {
    spec.layer.forEach((layer) => {
      if (isLineMark(layer?.mark) && layer.encoding) {
        encodings.push(layer.encoding);
      }
    });
  }
  return encodings;
}

function parseCsvRows(text) {
  if (!text || typeof text !== "string") return [];
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length <= 1) return [];
  const headers = lines[0].split(",").map(h => h.trim());
  return lines.slice(1).map(line => {
    const cols = line.split(",");
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = (cols[idx] ?? "").trim();
    });
    return row;
  });
}

async function loadRowsForSpecData(dataRef) {
  if (!dataRef) return [];
  if (Array.isArray(dataRef.values)) {
    return dataRef.values;
  }
  if (typeof dataRef.url === "string") {
    try {
      const res = await fetch(dataRef.url);
      if (!res?.ok) return [];
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("json")) {
        return await res.json();
      }
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch (_) {
        return parseCsvRows(text);
      }
    } catch (err) {
      console.warn('loadRowsForSpecData: failed to fetch data', err);
      return [];
    }
  }
  return [];
}

function computePaddedDomain(minVal, maxVal) {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return null;
  let domainMin = minVal >= 0 ? minVal * 0.8 : minVal * 1.2;
  let domainMax = maxVal >= 0 ? maxVal * 1.2 : maxVal * 0.8;
  if (!Number.isFinite(domainMin) || !Number.isFinite(domainMax)) return null;
  if (domainMin === domainMax) {
    domainMin = domainMin - 5;
    domainMax = domainMax + 5;
  }
  return [domainMin, domainMax];
}

async function applyAutoLineDomain(spec) {
  if (!spec || typeof spec !== "object") return spec;

  const lineEncodings = collectLineEncodings(spec);
  if (lineEncodings.length === 0) return spec;

  const hasExplicitDomain = lineEncodings.some(enc => enc?.y?.scale?.domain !== undefined);
  if (hasExplicitDomain) return spec;

  const yFields = Array.from(new Set(
    lineEncodings
      .map(enc => enc?.y?.field)
      .filter(Boolean)
  ));
  if (yFields.length === 0) return spec;

  const dataRef = spec.data || (Array.isArray(spec.layer) ? spec.layer.find(l => l?.data)?.data : null);
  const rows = await loadRowsForSpecData(dataRef);
  if (!Array.isArray(rows) || rows.length === 0) return spec;

  let minVal = Infinity;
  let maxVal = -Infinity;
  rows.forEach(row => {
    yFields.forEach(field => {
      const v = Number(row?.[field]);
      if (Number.isFinite(v)) {
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
    });
  });

  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return spec;

  const padded = computePaddedDomain(minVal, maxVal);
  if (!padded) return spec;

  lineEncodings.forEach((enc) => {
    if (!enc?.y) return;
    const scale = enc.y.scale || {};
    enc.y = {
      ...enc.y,
      scale: {
        ...scale,
        domain: padded,
        ...(scale.zero === undefined ? { zero: false } : {})
      }
    };
  });

  return spec;
}

export async function renderChart(chartId, spec) {
    const canvas = ensureChartCanvas(chartId);
    remapIdsForRenderer(chartId);

    // Clear previous chart output to avoid stale axis titles persisting across renders
    if (canvas) {
        while (canvas.firstChild) canvas.removeChild(canvas.firstChild);
    }
    

    const chartType = await getChartType(spec);
    switch (chartType) {
        case ChartType.SIMPLE_BAR:
            await renderSimpleBarChart(chartId, spec);
            break
        case ChartType.STACKED_BAR:
            await renderStackedBarChart(chartId, spec);
            break;
        case ChartType.GROUPED_BAR:
            await renderGroupedBarChart(chartId, spec);
            break;
        case ChartType.MULTIPLE_BAR:
            await renderGroupedBarChart(chartId, spec);
            break;
        case ChartType.SIMPLE_LINE:
            await renderSimpleLineChart(chartId, spec);
            break;
        case ChartType.MULTI_LINE:
            await renderMultipleLineChart(chartId, spec);
            break;
        default:
            console.warn(`Unknown chartType type: ${chartType}`);
    }
    stripAxisTitles(canvas);
    ensureXAxisLabelClearance(chartId, { attempts: 5, minGap: 14, maxShift: 140 });
    // ensureTempTableBelow(chartId, spec);
}


export async function renderPlainVegaLiteChart(chartId, spec, options = {}) {
    const canvas = ensureChartCanvas(chartId);
    const { canvas: normalizedCanvas } = remapIdsForRenderer(chartId);
    const target = normalizedCanvas || canvas;

    if (!target) {
        console.warn(`renderPlainVegaLiteChart: unable to resolve canvas for chartId="${chartId}"`);
        return null;
    }

    while (target.firstChild) {
        target.removeChild(target.firstChild);
    }

    if (!spec || typeof spec !== 'object') {
        console.warn('renderPlainVegaLiteChart: expected a Vega-Lite specification object');
        return null;
    }

    const embed = resolveVegaEmbed();
    if (typeof embed !== 'function') {
        console.warn('renderPlainVegaLiteChart: vegaEmbed is not available on the global scope');
        return null;
    }

    // 스펙 그대로 사용 - config만 보강
    const enhancedSpec = {
        ...spec,
        config: {
            ...(spec.config || {}),
            axis: {
                labelFontSize: 11,
                titleFontSize: 13,
                titlePadding: 10,
                labelPadding: 5,
                labelLimit: 0,
                ...(spec.config?.axis || {})
            }
        }
    };

    await applyAutoLineDomain(enhancedSpec);

    const embedOptions = {
        actions: false,
        renderer: 'svg',
        padding: { left: 70, right: 30, top: 30, bottom: 70 },
        ...options
    };

    const result = await embed(target, enhancedSpec, embedOptions);
    
    // stripAxisTitles 주석 처리 - 축 제목 유지
    // stripAxisTitles(target);
    
    // 자동으로 라벨 각도 조정 (faceted chart도 처리)
    adjustXAxisLabelAngle(chartId);
    
    ensureXAxisLabelClearance(chartId, { attempts: 5, minGap: 14, maxShift: 140 });
    return result;
}

function adjustXAxisLabelAngle(chartId) {
    // DOM이 렌더링될 때까지 대기
    setTimeout(() => {
        const container = document.getElementById(chartId);
        if (!container) return;
        
        const svg = container.querySelector('svg');
        if (!svg) return;
        
        // x축 라벨들 찾기
        const xAxisLabels = svg.querySelectorAll('.mark-text.role-axis-label[aria-hidden="true"]');
        if (!xAxisLabels || xAxisLabels.length === 0) return;
        
        // 라벨들의 텍스트 길이 분석
        let maxLabelLength = 0;
        let totalOverlap = 0;
        const labels = Array.from(xAxisLabels);
        
        labels.forEach(label => {
            const text = label.textContent || '';
            maxLabelLength = Math.max(maxLabelLength, text.length);
        });
        
        // 라벨 간 겹침 확인
        for (let i = 0; i < labels.length - 1; i++) {
            const rect1 = labels[i].getBoundingClientRect();
            const rect2 = labels[i + 1].getBoundingClientRect();
            if (rect1.right > rect2.left) {
                totalOverlap += (rect1.right - rect2.left);
            }
        }
        
        // 각도 결정 로직
        let targetAngle = 0;
        
        if (totalOverlap > 20 || maxLabelLength > 12) {
            // 심하게 겹치거나 긴 텍스트인 경우
            if (maxLabelLength > 20) {
                targetAngle = -90; // 세로로 눕히기
            } else {
                targetAngle = -45; // 45도 기울이기
            }
        }
        
        // 각도 적용
        if (targetAngle !== 0) {
            labels.forEach(label => {
                const currentTransform = label.getAttribute('transform') || '';
                const match = currentTransform.match(/translate\(([^,]+),([^)]+)\)/);
                
                if (match) {
                    const x = parseFloat(match[1]);
                    const y = parseFloat(match[2]);
                    
                    // 각도에 따른 앵커 조정
                    if (targetAngle === -90) {
                        label.setAttribute('text-anchor', 'end');
                        label.setAttribute('transform', `translate(${x},${y}) rotate(${targetAngle})`);
                    } else {
                        label.setAttribute('text-anchor', 'end');
                        label.setAttribute('transform', `translate(${x},${y}) rotate(${targetAngle})`);
                    }
                }
            });
            
            // 차트 하단 패딩 조정
            const chartRect = svg.getBoundingClientRect();
            const currentHeight = parseFloat(svg.getAttribute('height')) || chartRect.height;
            const additionalPadding = targetAngle === -90 ? 80 : 40;
            svg.setAttribute('height', currentHeight + additionalPadding);
        }
    }, 100);
}


export function buildSimpleBarSpec(dvList, opts = {}) {
    if (!Array.isArray(dvList) || dvList.length === 0) {
        throw new Error("dvList is empty");
    }

    const {
        orientation = 'vertical',
        width = 600,
        height = 300,
        title,
        axisLabels = null
    } = opts;

    // 모든 DatumValue가 동일한 category/measure 이름을 공유한다고 가정
    const categoryField = dvList[0].category; // 예: 'country'
    const measureField  = dvList[0].measure;  // 예: 'rating'

    // Vega-Lite data values: [{ [categoryField]: target, [measureField]: value }, ...]
    const values = dvList.map(d => ({
        [categoryField]: d.target,
        [measureField]: d.value,
        id: d.id ?? null,
        group: d.group ?? null
    }));

    const base = {
        $schema: "https://vega.github.io/schema/vega-lite/v5.json",
        width,
        height,
        data: { values },
        title: title ?? undefined,
        mark: "bar",
        config: {
            axis: { title: null, labels: null, domain: null, ticks: null },
            axisX: { title: null },
            axisY: { title: null }
        }
    };

    const spec = (orientation === 'vertical')
        ? {
            ...base,
            encoding: {
                x: { field: categoryField, type: "nominal", axis: { title: null } },
                y: { field: measureField,  type: "quantitative", axis: { title: null } }
            }
        }
        : {
            ...base,
            encoding: {
                y: { field: categoryField, type: "nominal", axis: { title: null } },
                x: { field: measureField,  type: "quantitative", axis: { title: null } }
            }
        };

    if (axisLabels && (Object.prototype.hasOwnProperty.call(axisLabels, 'x') || Object.prototype.hasOwnProperty.call(axisLabels, 'y'))) {
        spec.meta = {
            ...(spec.meta || {}),
            axisLabels: { ...axisLabels }
        };
    }

    return spec;
}

export function convertToDatumValues(fullData, xField, yField, orientation, fallbackGroup = null) {
    const rows = Array.isArray(fullData) ? fullData : [];
    const isHorizontal = orientation === 'horizontal';
    const categoryField = isHorizontal ? (yField || 'category') : (xField || 'category');
    const measureField = isHorizontal ? (xField || 'value') : (yField || 'value');

    return rows.map((row = {}, idx) => {
        const baseCategory = row.category || categoryField;
        const baseMeasure = row.measure || measureField;

        if (row instanceof DatumValue) {
            const resolvedCloneId = row.id ?? row.lookupId ?? row.target ?? `${baseCategory}_${idx}`;
            const cloneId = resolvedCloneId != null ? String(resolvedCloneId) : `${baseCategory}_${idx}`;
            const cloned = new DatumValue(
                baseCategory,
                baseMeasure,
                row.target,
                row.group ?? fallbackGroup ?? null,
                row.value,
                cloneId
            );
            if (row.lookupId != null) {
                cloned.lookupId = String(row.lookupId);
            } else {
                cloned.lookupId = cloneId;
            }
            return cloned;
        }

        const targetRaw = (row?.[categoryField] ?? row?.target ?? row?.category ?? idx);
        const target = targetRaw != null ? String(targetRaw) : `item_${idx}`;

        const rawValue = row?.[measureField] ?? row?.value;
        const numericValue = Number(rawValue);
        const value = Number.isFinite(numericValue) ? numericValue : rawValue;

        const groupValue = row?.group ?? fallbackGroup ?? null;
        const stableIdRaw = row?.id ?? row?.lookupId ?? null;
        const stableId = stableIdRaw != null ? String(stableIdRaw) : undefined;

        const datum = new DatumValue(
            baseCategory,
            baseMeasure,
            target,
            groupValue,
            value,
            stableId
        );

        const lookupIdRaw = row?.lookupId ?? stableId ?? target;
        if (lookupIdRaw != null) {
            datum.lookupId = String(lookupIdRaw);
        }
        if (row?.tooltip != null) {
            datum.tooltip = row.tooltip;
        }
        return datum;
    });
}

export function addChartOpsText(chartOpsTextId, text = null) {
    if (text != null || text !== undefined) {
        const chartOpsTextDiv = document.getElementById(chartOpsTextId);
        chartOpsTextDiv.innerHTML = text;
    }
}
