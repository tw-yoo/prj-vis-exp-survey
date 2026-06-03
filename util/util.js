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

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function cloneJson(value) {
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(value);
    } catch (_) {
      // Fall back to JSON cloning for plain Vega-Lite specs.
    }
  }
  return JSON.parse(JSON.stringify(value));
}

function hasFacetSpec(spec = {}) {
  const encoding = isPlainObject(spec.encoding) ? spec.encoding : {};
  return !!(encoding.column || encoding.row || spec.facet || spec.repeat);
}

function normalizeSurveyChartConfig(spec, options = {}) {
  const clone = cloneJson(spec);
  const renderer = options.renderer || "d3";
  const hasExplicitWidth = Object.prototype.hasOwnProperty.call(clone, "width");
  const hasExplicitAutosize = Object.prototype.hasOwnProperty.call(clone, "autosize");
  const isFacet = hasFacetSpec(clone);

  clone.width = clone.width ?? 600;
  clone.height = clone.height ?? 300;
  clone.padding = clone.padding ?? { left: 60, right: 20, top: 40, bottom: 70 };

  if (isFacet) {
    if (renderer === "vega-lite") {
      if (!hasExplicitWidth) {
        clone.width = 140;
      }
      if (!hasExplicitAutosize && clone.autosize?.type === "none") {
        delete clone.autosize;
      }
    } else {
      clone.width = clone.width && clone.width < 200 ? clone.width : 140;
      clone.autosize = { type: "none", contains: "padding" };
    }
  }

  const config = clone.config || {};
  clone.config = {
    ...config,
    axis: {
      labelFontSize: 11,
      titleFontSize: 13,
      titlePadding: 10,
      labelPadding: 5,
      labelLimit: 0,
      domainColor: "#000000",
      tickColor: "#000000",
      labelColor: "#000000",
      titleColor: "#000000",
      ...(config.axis || {})
    },
    axisX: {
      domainColor: "#000000",
      tickColor: "#000000",
      labelColor: "#000000",
      titleColor: "#000000",
      ...(config.axisX || {})
    },
    axisY: {
      domainColor: "#000000",
      tickColor: "#000000",
      labelColor: "#000000",
      titleColor: "#000000",
      ...(config.axisY || {})
    },
    legend: {
      labelColor: "#000000",
      titleColor: "#000000",
      labelFontSize: 11,
      titleFontSize: 12,
      ...(config.legend || {})
    },
    view: {
      stroke: "transparent",
      ...(config.view || {})
    },
    range: {
      category: [
        "#60a5fa",
        "#fb7185",
        "#f59e0b",
        "#10b981",
        "#c084fc",
        "#f472b6",
        "#22d3ee",
        "#a3e635",
        "#f97316"
      ],
      ...(config.range || {})
    }
  };

  return clone;
}

function applyAxisLabelOverrides(spec) {
  const axisLabels = spec?.meta?.axisLabels;
  if (!isPlainObject(axisLabels)) return spec;

  const applyToEncoding = (encoding) => {
    if (!isPlainObject(encoding)) return;
    [["x", axisLabels.x], ["y", axisLabels.y]].forEach(([channelName, labelValue]) => {
      if (!Object.prototype.hasOwnProperty.call(axisLabels, channelName)) return;
      const channel = encoding[channelName];
      if (!isPlainObject(channel)) return;
      channel.axis = {
        ...(isPlainObject(channel.axis) ? channel.axis : {}),
        title: labelValue == null ? null : String(labelValue)
      };
    });
  };

  applyToEncoding(spec.encoding);
  if (Array.isArray(spec.layer)) {
    spec.layer.forEach((layer) => applyToEncoding(layer?.encoding));
  }
  if (isPlainObject(spec.spec)) {
    applyToEncoding(spec.spec.encoding);
  }
  return spec;
}

function toComparableNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function evalDatumExpression(datum, expr) {
  const js = String(expr).replace(/\bdatum\./g, "d.");
  // Specs are local research assets; this mirrors the NV renderer's trusted-spec behavior.
  // eslint-disable-next-line no-new-func
  const fn = new Function("d", `return (${js});`);
  return fn(datum);
}

function evalFilterObject(datum, filter) {
  const raw = datum?.[filter.field];
  if (Object.prototype.hasOwnProperty.call(filter, "equal")) return raw === filter.equal;
  if (Array.isArray(filter.oneOf)) return filter.oneOf.some((value) => value === raw);
  if (Array.isArray(filter.range)) {
    const num = toComparableNumber(raw);
    const min = toComparableNumber(filter.range[0]);
    const max = toComparableNumber(filter.range[1]);
    return num != null && min != null && max != null ? num >= min && num <= max : false;
  }
  const numeric = toComparableNumber(raw);
  if (Object.prototype.hasOwnProperty.call(filter, "lt")) {
    const threshold = toComparableNumber(filter.lt);
    return numeric != null && threshold != null ? numeric < threshold : false;
  }
  if (Object.prototype.hasOwnProperty.call(filter, "lte")) {
    const threshold = toComparableNumber(filter.lte);
    return numeric != null && threshold != null ? numeric <= threshold : false;
  }
  if (Object.prototype.hasOwnProperty.call(filter, "gt")) {
    const threshold = toComparableNumber(filter.gt);
    return numeric != null && threshold != null ? numeric > threshold : false;
  }
  if (Object.prototype.hasOwnProperty.call(filter, "gte")) {
    const threshold = toComparableNumber(filter.gte);
    return numeric != null && threshold != null ? numeric >= threshold : false;
  }
  return true;
}

function evalFilterExpr(datum, filter) {
  if (typeof filter === "string") {
    try {
      return !!evalDatumExpression(datum, filter);
    } catch (_) {
      return true;
    }
  }
  if (!isPlainObject(filter)) return true;
  if (Array.isArray(filter.and)) return filter.and.every((entry) => evalFilterExpr(datum, entry));
  if (Array.isArray(filter.or)) return filter.or.some((entry) => evalFilterExpr(datum, entry));
  if (Object.prototype.hasOwnProperty.call(filter, "not")) return !evalFilterExpr(datum, filter.not);
  if (typeof filter.field === "string") return evalFilterObject(datum, filter);
  return true;
}

function applySupportedTransforms(rows, transforms) {
  if (!Array.isArray(rows) || !Array.isArray(transforms)) return rows;
  let next = rows;
  transforms.forEach((transform) => {
    if (!isPlainObject(transform)) return;
    if (Object.prototype.hasOwnProperty.call(transform, "filter")) {
      next = next.filter((row) => evalFilterExpr(row, transform.filter));
      return;
    }
    if (typeof transform.calculate === "string" && typeof transform.as === "string" && transform.as.trim()) {
      const asKey = transform.as;
      next = next.map((row) => {
        try {
          return { ...row, [asKey]: evalDatumExpression(row, transform.calculate) };
        } catch (_) {
          return row;
        }
      });
    }
  });
  return next;
}

function uniqueDomain(values) {
  const out = [];
  const seen = new Set();
  values.forEach((value) => {
    if (value == null) return;
    const key = String(value);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(value);
  });
  return out;
}

function compareDomainValue(a, b) {
  const numA = Number(a);
  const numB = Number(b);
  if (Number.isFinite(numA) && Number.isFinite(numB)) return numA - numB;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

function aggregateForSurveySort(rows, sortField, op = "sum") {
  const normalizedOp = typeof op === "string" ? op.toLowerCase() : "sum";
  if (normalizedOp === "count" || normalizedOp === "valid" || !sortField) return rows.length;
  const numericValues = rows.map((row) => Number(row?.[sortField])).filter(Number.isFinite);
  if (numericValues.length === 0) return 0;
  switch (normalizedOp) {
    case "mean":
    case "average":
    case "avg":
      return numericValues.reduce((sum, value) => sum + value, 0) / numericValues.length;
    case "median": {
      const sorted = numericValues.slice().sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }
    case "min":
      return Math.min(...numericValues);
    case "max":
      return Math.max(...numericValues);
    case "sum":
    default:
      return numericValues.reduce((sum, value) => sum + value, 0);
  }
}

function resolveSurveyDomain(rows, field, sortSpec, sortField) {
  const fallbackDomain = uniqueDomain(rows.map((row) => row?.[field]));
  if (!sortSpec) return fallbackDomain;
  if (Array.isArray(sortSpec)) return sortSpec.map((entry) => String(entry));
  if (typeof sortSpec === "string") {
    const sorted = fallbackDomain.slice();
    if (sortSpec === "ascending") return sorted.sort(compareDomainValue);
    if (sortSpec === "descending") return sorted.sort((a, b) => compareDomainValue(b, a));
    return sorted;
  }
  if (isPlainObject(sortSpec)) {
    const grouped = new Map();
    rows.forEach((row) => {
      const raw = row?.[field];
      if (raw == null) return;
      const key = String(raw);
      if (!grouped.has(key)) grouped.set(key, { display: raw, rows: [] });
      grouped.get(key).rows.push(row);
    });
    const direction = String(sortSpec.order ?? "ascending").toLowerCase() === "descending" ? -1 : 1;
    const resolvedSortField = typeof sortSpec.field === "string" ? sortSpec.field : sortField;
    return Array.from(grouped.values())
      .map((entry) => ({
        display: entry.display,
        value: aggregateForSurveySort(entry.rows, resolvedSortField, sortSpec.op)
      }))
      .sort((a, b) => {
        const diff = a.value - b.value;
        if (Number.isFinite(diff) && diff !== 0) return diff * direction;
        return compareDomainValue(a.display, b.display);
      })
      .map((entry) => entry.display);
  }
  return fallbackDomain;
}

function extractSurveyField(channel) {
  return isPlainObject(channel) && typeof channel.field === "string" && channel.field.trim()
    ? channel.field.trim()
    : null;
}

function resolveScaleDomainArray(scale) {
  if (!isPlainObject(scale) || !Array.isArray(scale.domain)) return null;
  return scale.domain.filter((entry) => entry != null);
}

function setScaleDomain(channel, domain) {
  if (!isPlainObject(channel) || !Array.isArray(domain) || domain.length === 0) return;
  channel.scale = {
    ...(isPlainObject(channel.scale) ? channel.scale : {}),
    domain
  };
}

function resolveDiscreteDomainFromExplicitScaleOrRows(rows, field, scale) {
  const explicitDomain = resolveScaleDomainArray(scale);
  if (explicitDomain && explicitDomain.length > 0) return explicitDomain;
  if (!field) return [];
  return uniqueDomain(rows.map((row) => row?.[field]));
}

function applyColorDomainForSurvey(colorChannel, domain, palette) {
  if (!isPlainObject(colorChannel) || !Array.isArray(domain) || domain.length === 0) return;
  const existingScale = isPlainObject(colorChannel.scale) ? colorChannel.scale : {};
  const range = Array.isArray(existingScale.range) && existingScale.range.length > 0
    ? existingScale.range
    : domain.map((_, index) => palette[index % palette.length]);
  colorChannel.scale = {
    ...existingScale,
    domain,
    range
  };
  if (colorChannel.legend !== null) {
    colorChannel.legend = {
      ...(isPlainObject(colorChannel.legend) ? colorChannel.legend : {}),
      values: domain
    };
  }
}

function sanitizeFacetChannelsForSurvey(encoding) {
  if (!isPlainObject(encoding)) return;
  ["column", "row"].forEach((channelName) => {
    const channel = encoding[channelName];
    if (isPlainObject(channel)) {
      delete channel.scale;
    }
  });
}

function surveyStackOrderField(colorField) {
  const safeField = String(colorField || "series").replace(/[^A-Za-z0-9_]/g, "_");
  return `__survey_stack_order_${safeField}`;
}

function buildStackOrderExpression(colorField, domain) {
  const fieldExpr = `datum[${JSON.stringify(colorField)}]`;
  return domain
    .map((value, index) => `${fieldExpr} === ${JSON.stringify(value)} ? ${index} : `)
    .join("") + domain.length;
}

function applyStackOrderForSurvey(spec, encoding, runtime, colorDomain) {
  if (!runtime.colorField || !Array.isArray(colorDomain) || colorDomain.length === 0) return;
  const orderField = surveyStackOrderField(runtime.colorField);
  const transforms = Array.isArray(spec.transform) ? spec.transform.slice() : [];
  const nextTransforms = transforms.filter((transform) => !(isPlainObject(transform) && transform.as === orderField));
  nextTransforms.push({
    calculate: buildStackOrderExpression(runtime.colorField, colorDomain),
    as: orderField
  });
  spec.transform = nextTransforms;
  encoding.order = {
    field: orderField,
    type: "quantitative",
    sort: "descending"
  };
  encoding.tooltip = [
    { field: runtime.xField, type: runtime.xChannel.type || "nominal" },
    { field: runtime.yField, type: runtime.yChannel.type || "quantitative" },
    { field: runtime.colorField, type: runtime.colorChannel?.type || "nominal" }
  ];
}

function resolveStackedRuntimeForSurvey(encoding) {
  const xChannel = isPlainObject(encoding.x) ? encoding.x : null;
  const yChannel = isPlainObject(encoding.y) ? encoding.y : null;
  const colorChannel = isPlainObject(encoding.color) ? encoding.color : null;
  const xField = extractSurveyField(xChannel);
  const yField = extractSurveyField(yChannel);
  if (!xField || !yField) return null;
  return { kind: "stacked", encoding, xChannel, yChannel, colorChannel, xField, yField, colorField: extractSurveyField(colorChannel) };
}

function resolveGroupedRuntimeForSurvey(encoding) {
  const xChannel = isPlainObject(encoding.x) ? encoding.x : null;
  const yChannel = isPlainObject(encoding.y) ? encoding.y : null;
  const colorChannel = isPlainObject(encoding.color) ? encoding.color : null;
  const xOffsetChannel = isPlainObject(encoding.xOffset) ? encoding.xOffset : null;
  const columnChannel = isPlainObject(encoding.column) ? encoding.column : null;
  const rowChannel = isPlainObject(encoding.row) ? encoding.row : null;
  const facetChannel = extractSurveyField(columnChannel) ? columnChannel : (extractSurveyField(rowChannel) ? rowChannel : null);
  const xField = extractSurveyField(xChannel);
  const yField = extractSurveyField(yChannel);
  if (!xField || !yField) return null;
  const xOffsetField = extractSurveyField(xOffsetChannel);
  const colorField = extractSurveyField(colorChannel);
  return {
    kind: "grouped",
    xChannel,
    yChannel,
    colorChannel,
    xOffsetChannel,
    facetChannel,
    xField,
    yField,
    colorField,
    seriesField: xOffsetField && xOffsetField !== xField ? xOffsetField : (colorField && colorField !== xField ? colorField : null)
  };
}

function applyBarOrderingForSurvey(spec, rows, runtime, palette) {
  if (!runtime || !Array.isArray(rows) || rows.length === 0) return false;

  if (runtime.kind === "stacked") {
    const xDomain = resolveSurveyDomain(rows, runtime.xField, runtime.xChannel.sort, runtime.yField);
    setScaleDomain(runtime.xChannel, xDomain);
    if (runtime.colorChannel && runtime.colorField) {
      const colorDomain = resolveDiscreteDomainFromExplicitScaleOrRows(rows, runtime.colorField, runtime.colorChannel.scale);
      applyColorDomainForSurvey(runtime.colorChannel, colorDomain, palette);
      applyStackOrderForSurvey(spec, runtime.encoding, runtime, colorDomain);
    }
    return true;
  }

  if (runtime.kind === "grouped") {
    if (runtime.facetChannel) {
      const facetField = extractSurveyField(runtime.facetChannel);
      const hasExplicitFacetSort = Object.prototype.hasOwnProperty.call(runtime.facetChannel, "sort");
      const facetDomain = resolveSurveyDomain(rows, facetField, runtime.facetChannel.sort, runtime.yField);
      delete runtime.facetChannel.scale;
      if (hasExplicitFacetSort && facetDomain.length > 0) {
        runtime.facetChannel.sort = facetDomain;
      }
    }

    const xDomain = resolveSurveyDomain(rows, runtime.xField, runtime.xChannel.sort, runtime.yField);
    setScaleDomain(runtime.xChannel, xDomain);

    if (runtime.seriesField) {
      const seriesChannel = runtime.xOffsetChannel && extractSurveyField(runtime.xOffsetChannel) === runtime.seriesField
        ? runtime.xOffsetChannel
        : runtime.colorChannel;
      const seriesDomain = resolveDiscreteDomainFromExplicitScaleOrRows(rows, runtime.seriesField, seriesChannel?.scale);
      if (runtime.xOffsetChannel && extractSurveyField(runtime.xOffsetChannel) === runtime.seriesField) {
        setScaleDomain(runtime.xOffsetChannel, seriesDomain);
      }
      if (runtime.colorChannel && runtime.colorField === runtime.seriesField) {
        applyColorDomainForSurvey(runtime.colorChannel, seriesDomain, palette);
      } else if (runtime.colorChannel && runtime.colorField) {
        const colorDomain = resolveDiscreteDomainFromExplicitScaleOrRows(rows, runtime.colorField, runtime.colorChannel.scale);
        applyColorDomainForSurvey(runtime.colorChannel, colorDomain, palette);
      }
    } else if (runtime.colorChannel && runtime.colorField) {
      const colorDomain = resolveDiscreteDomainFromExplicitScaleOrRows(rows, runtime.colorField, runtime.colorChannel.scale);
      applyColorDomainForSurvey(runtime.colorChannel, colorDomain, palette);
    }
    return true;
  }

  return false;
}

function getMarkTypeForNode(node, fallbackMark) {
  return normalizeMarkType(node?.mark ?? fallbackMark);
}

function collectSurveyRenderNodes(spec) {
  const baseEncoding = isPlainObject(spec.encoding) ? spec.encoding : {};
  const baseTransform = Array.isArray(spec.transform) ? spec.transform : [];
  const nodes = [];

  if (Array.isArray(spec.layer) && spec.layer.length > 0) {
    spec.layer.forEach((layer) => {
      nodes.push({
        node: layer,
        mark: getMarkTypeForNode(layer, spec.mark),
        encoding: { ...baseEncoding, ...(isPlainObject(layer?.encoding) ? layer.encoding : {}) },
        data: layer?.data || spec.data,
        transforms: [...baseTransform, ...(Array.isArray(layer?.transform) ? layer.transform : [])]
      });
    });
    return nodes;
  }

  if (isPlainObject(spec.spec)) {
    const nestedEncoding = isPlainObject(spec.spec.encoding) ? spec.spec.encoding : {};
    nodes.push({
      node: spec.spec,
      mark: getMarkTypeForNode(spec.spec, spec.mark),
      encoding: { ...baseEncoding, ...nestedEncoding },
      data: spec.spec.data || spec.data,
      transforms: [
        ...baseTransform,
        ...(Array.isArray(spec.spec.transform) ? spec.spec.transform : [])
      ]
    });
    return nodes;
  }

  nodes.push({
    node: spec,
    mark: getMarkTypeForNode(spec, spec.mark),
    encoding: baseEncoding,
    data: spec.data,
    transforms: baseTransform
  });
  return nodes;
}

function getSurveyCategoryPalette(spec) {
  const category = spec?.config?.range?.category;
  return Array.isArray(category) && category.length > 0 ? category : [
    "#60a5fa",
    "#fb7185",
    "#f59e0b",
    "#10b981",
    "#c084fc",
    "#f472b6",
    "#22d3ee",
    "#a3e635",
    "#f97316"
  ];
}

async function applySurveyOrderingAndColorStability(spec) {
  const nodes = collectSurveyRenderNodes(spec);
  const palette = getSurveyCategoryPalette(spec);
  const chartType = getChartType(spec);

  for (const item of nodes) {
    sanitizeFacetChannelsForSurvey(item.encoding);
    const rows = applySupportedTransforms(
      (await loadRowsForSpecData(item.data)).map((row) => ({ ...row })),
      item.transforms
    );
    if (!Array.isArray(rows) || rows.length === 0) continue;

    const xChannel = isPlainObject(item.encoding.x) ? item.encoding.x : null;
    const yChannel = isPlainObject(item.encoding.y) ? item.encoding.y : null;
    const colorChannel = isPlainObject(item.encoding.color) ? item.encoding.color : null;

    if (item.mark === "bar" && chartType === ChartType.STACKED_BAR) {
      if (applyBarOrderingForSurvey(spec, rows, resolveStackedRuntimeForSurvey(item.encoding), palette)) continue;
    }

    if (item.mark === "bar" && (chartType === ChartType.GROUPED_BAR || chartType === ChartType.MULTIPLE_BAR)) {
      if (applyBarOrderingForSurvey(spec, rows, resolveGroupedRuntimeForSurvey(item.encoding), palette)) continue;
    }

    if (xChannel && typeof xChannel.field === "string") {
      const xType = typeof xChannel.type === "string" ? xChannel.type : "nominal";
      const shouldPreserveBarOrder = item.mark === "bar" && xType !== "quantitative" && xType !== "temporal";
      const shouldApplyLineSort = item.mark === "line" && xType !== "quantitative" && xType !== "temporal" &&
        Object.prototype.hasOwnProperty.call(xChannel, "sort");
      if (shouldPreserveBarOrder || shouldApplyLineSort) {
        const domain = resolveSurveyDomain(rows, xChannel.field, xChannel.sort, yChannel?.field);
        if (domain.length > 0) {
          xChannel.scale = {
            ...(isPlainObject(xChannel.scale) ? xChannel.scale : {}),
            domain
          };
        }
      }
    }

    if (colorChannel && typeof colorChannel.field === "string") {
      const domain = resolveDiscreteDomainFromExplicitScaleOrRows(rows, colorChannel.field, colorChannel.scale);
      if (domain.length > 0) {
        applyColorDomainForSurvey(colorChannel, domain, palette);
      }
    }
  }

  return spec;
}

function applySurveyTooltipDefaults(spec) {
  const config = spec.config || {};
  ["mark", "bar", "line", "area", "point"].forEach((key) => {
    const existing = isPlainObject(config[key]) ? config[key] : {};
    config[key] = {
      ...existing,
      ...(existing.tooltip === undefined ? { tooltip: true } : {})
    };
  });
  spec.config = config;

  const applyToNode = (node) => {
    if (!isPlainObject(node)) return;
    if (Array.isArray(node.layer)) node.layer.forEach(applyToNode);
    const encoding = isPlainObject(node.encoding) ? node.encoding : {};
    if (encoding.tooltip === undefined) {
      node.encoding = {
        ...encoding,
        tooltip: { content: "data" }
      };
    }
    if (node.mark !== undefined) {
      if (typeof node.mark === "string") {
        node.mark = { type: node.mark, tooltip: true };
      } else if (isPlainObject(node.mark) && node.mark.tooltip === undefined) {
        node.mark = { ...node.mark, tooltip: true };
      }
    }
  };

  applyToNode(spec);
  if (isPlainObject(spec.spec)) applyToNode(spec.spec);
  return spec;
}

export async function normalizeChartSpecForSurvey(spec, options = {}) {
  if (!spec || typeof spec !== "object") return spec;
  const normalized = normalizeSurveyChartConfig(spec, options);
  applySurveyTooltipDefaults(normalized);
  applyAxisLabelOverrides(normalized);
  await applySurveyOrderingAndColorStability(normalized);
  return normalized;
}

function parseCsvLine(line) {
  const values = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    const next = line[i + 1];

    if (char === '"' && inQuotes && next === '"') {
      current += '"';
      i += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }

    if (char === "," && !inQuotes) {
      values.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  values.push(current.trim());
  return values;
}

function parseCsvRows(text) {
  if (!text || typeof text !== "string") return [];
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length <= 1) return [];
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map(line => {
    const cols = parseCsvLine(line);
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
  const rows = applySupportedTransforms(await loadRowsForSpecData(dataRef), spec.transform);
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
    

    const normalizedSpec = await normalizeChartSpecForSurvey(spec, { renderer: "d3" });
    const chartType = await getChartType(normalizedSpec);
    switch (chartType) {
        case ChartType.SIMPLE_BAR:
            await renderSimpleBarChart(chartId, normalizedSpec);
            break
        case ChartType.STACKED_BAR:
            await renderStackedBarChart(chartId, normalizedSpec);
            break;
        case ChartType.GROUPED_BAR:
            await renderGroupedBarChart(chartId, normalizedSpec);
            break;
        case ChartType.MULTIPLE_BAR:
            await renderGroupedBarChart(chartId, normalizedSpec);
            break;
        case ChartType.SIMPLE_LINE:
            await renderSimpleLineChart(chartId, normalizedSpec);
            break;
        case ChartType.MULTI_LINE:
            await renderMultipleLineChart(chartId, normalizedSpec);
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

    const enhancedSpec = await normalizeChartSpecForSurvey(spec, { renderer: "vega-lite" });

    await applyAutoLineDomain(enhancedSpec);

    const embedOptions = {
        actions: false,
        renderer: 'svg',
        padding: { left: 70, right: 30, top: 30, bottom: 70 },
        ...options
    };

    let result;
    try {
        result = await embed(target, enhancedSpec, embedOptions);
    } catch (err) {
        console.error('renderPlainVegaLiteChart: Vega-Lite render failed', err, enhancedSpec);
        target.innerHTML = `<div class="chart-placeholder" style="color:red;">Failed to render chart: ${err?.message || err}</div>`;
        throw err;
    }
    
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
