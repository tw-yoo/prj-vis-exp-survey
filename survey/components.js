import {renderChart, renderPlainVegaLiteChart} from "../util/util.js";
import {executeAtomicOps} from "../router/router.js";
import {getVegaLiteSpec, getOperationSpec} from "./util.js";
import { runOpsSequence, attachOpNavigator, updateNavigatorStates } from "../operations/operationUtil.js";

export function createNavButtons({ prevId, nextId, onPrev, onNext, onSubmit = null, submitFormId = null, isLastPage = false, isAvailable = true, hidePrev = false, totalPages = null, currentPage = null, showProgress = true, align = 'start' }) {
    const w = document.createElement('div');
    w.className = 'survey-nav';
    if (align === 'center') {
        w.classList.add('survey-nav--centered');
    } else {
        w.classList.add('survey-nav--start');
    }
    if (!isAvailable) {
        w.style.display = 'none';
        return w;
    }
    const inner = document.createElement('div');
    inner.className = 'survey-nav__inner';
    let p;
    const n = document.createElement('button');
    n.id = nextId;
    n.className = 'button next-btn';
    n.textContent = isLastPage ? 'Submit' : 'Next';

    const shouldSubmit = isLastPage && (typeof onSubmit === 'function' || !!submitFormId);
    n.type = 'button';
    n.dataset.isSubmit = shouldSubmit ? 'true' : 'false';
    if (shouldSubmit && typeof onSubmit === 'function') {
        n.addEventListener('click', onSubmit);
    } else {
        n.addEventListener('click', onNext);
    }
    if (shouldSubmit && submitFormId) {
        n.setAttribute('form', submitFormId);
    }

    const progressContainer = document.createElement('div');
    progressContainer.className = 'progress-container';
    if (showProgress && totalPages !== null && currentPage !== null) {
        const progress = document.createElement('progress');
        progress.className = 'progress-bar';
        progress.max = totalPages;
        progress.value = currentPage;

        const progressLabel = document.createElement('span');
        const percentage = ((currentPage / totalPages) * 100).toFixed(2);
        progressLabel.textContent = `(${currentPage}/${totalPages}) ${percentage}%`;

        progressContainer.append(progress);
        progressContainer.append(document.createElement('br'));
        progressContainer.append(progressLabel);
    } else {
        progressContainer.style.display = 'none';
    }

    if (!hidePrev) {
        p = document.createElement('button');
        p.id = prevId;
        p.className = 'button prev-btn';
        p.textContent = 'Previous';
        p.disabled = true;
        p.addEventListener('click', onPrev);
        // Order: Previous, progress container, Next
        inner.append(p, progressContainer, n);
    } else {
        // Order: progress container, Next
        inner.append(progressContainer, n);
    }
    w.append(inner);
    return w;
}

const chartInstanceCounts = new Map();

function nextChartDomId(baseId) {
    const current = chartInstanceCounts.get(baseId) || 0;
    const next = current + 1;
    chartInstanceCounts.set(baseId, next);
    return `chart-${baseId}-${next}`;
}

async function fetchSpecFromPath(path) {
    try {
        const res = await fetch(path, { cache: 'no-store' });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
        const spec = await res.json();
        Object.defineProperty(spec, '__resolvedFrom', {
            value: path,
            configurable: true,
            enumerable: false
        });
        return spec;
    } catch (err) {
        console.error(`Failed to load chart spec from ${path}`, err);
        throw err;
    }
}

function normalizeDataUrl(url) {
    if (typeof url !== 'string') return url;
    if (url.startsWith('../') || url.startsWith('./') || url.startsWith('/')) {
        return url;
    }
    if (/^[a-z][a-z0-9+\-.]*:/i.test(url)) {
        return url;
    }
    return `../${url}`;
}

function shouldRenderPlainVegaLite(container) {
    if (!container) return false;
    const rawMode = (container.getAttribute('data-render-mode') || container.dataset.renderMode || '').trim().toLowerCase();
    if (rawMode === 'plain-vega-lite') return true;
    const root = typeof container.closest === 'function'
        ? container.closest('[data-role="main-question-root"]')
        : null;
    if (!root) return false;
    const explanationType = (root.getAttribute('data-explanation-type') || '').trim().toUpperCase();
    return explanationType === 'EXPERT';
}

export async function createChart(cId, host = null) {
    const chartDomId = nextChartDomId(cId);

    const chartDiv = document.createElement('div');
    chartDiv.id = chartDomId;
    chartDiv.className = 'd3chart-container';
    chartDiv.style.margine = "0 auto";

    const container = host || document.querySelector(
        `[data-component="chart"][data-chart="${cId}"]`
    );
    if (!container) {
        console.error(`Chart container for "${cId}" not found`);
        return;
    }
    // Insert chart div
    container.appendChild(chartDiv);

    const explicitSpecPath = (container.getAttribute('data-spec-path') || container.dataset.specPath || '').trim();
    let vegaLiteSpec = null;
    try {
        if (explicitSpecPath) {
            vegaLiteSpec = await fetchSpecFromPath(explicitSpecPath);
        } else {
            vegaLiteSpec = await getVegaLiteSpec(cId);
        }
    } catch (err) {
        chartDiv.innerHTML = `<div class="error">Failed to load chart specification.</div>`;
        return;
    }

    if (!vegaLiteSpec) {
        chartDiv.innerHTML = '<div class="error">Chart specification is empty.</div>';
        return;
    }

    if (vegaLiteSpec.data && typeof vegaLiteSpec.data.url === 'string') {
        vegaLiteSpec.data.url = normalizeDataUrl(vegaLiteSpec.data.url);
    }
    if (Object.prototype.hasOwnProperty.call(vegaLiteSpec, '__resolvedFrom')) {
        delete vegaLiteSpec.__resolvedFrom;
    }
    const usePlainVegaLite = shouldRenderPlainVegaLite(container);
    if (usePlainVegaLite) {
        await renderPlainVegaLiteChart(chartDomId, vegaLiteSpec);
    } else {
        await renderChart(chartDomId, vegaLiteSpec);
    }
    const disableNavigator = usePlainVegaLite || container.getAttribute('data-disable-navigator') === 'true';
    let ctrl = null;
    if (!disableNavigator) {
        ctrl = attachOpNavigator(chartDomId, { mount: 'footer' });
        updateNavigatorStates(ctrl, 0, 1);
    }

    // Enable interactive operation sequence only when opspec is declared on the chart placeholder
    const rawOpSpec = (container.getAttribute('data-opspec') || container.dataset.opspec || '').trim();
    if (!usePlainVegaLite && rawOpSpec) {
        // Resolve path: allow full path (*.json) or a logical key mapping to specs/ops/<key>.json
        const opSpecPath = (/\.json$/i.test(rawOpSpec) || rawOpSpec.includes('/'))
            ? rawOpSpec
            : `./survey/data/opsSpec/op_${rawOpSpec}.json`;

        let operationSpec = null;
        try {
            const resp = await fetch(opSpecPath, { cache: 'no-store' });
            if (!resp.ok) throw new Error(`Failed to load opspec: ${resp.status}`);
            operationSpec = await resp.json();
        } catch (e) {
            console.error('Failed to fetch operation spec', e);
        }

        if (operationSpec) {
            // Hand off the full multiple-key spec (including text/ops/ops2/last) to the router.
            // The router will delegate to the chart-type-specific runner, which manages sequencing/UI.
            await executeAtomicOps(chartDomId, vegaLiteSpec, operationSpec);
        }
    }
}

export function createLikertQuestion({ name, questionText, labels }) {
    const f = document.createElement('fieldset');
    f.className = 'likert-group';
    f.setAttribute('aria-label', questionText);
    f.setAttribute('data-required', 'true');
    f.setAttribute('data-input-name', name);
    f.dataset.name = name;
    f.setAttribute('data-name', name);

    const l = document.createElement('legend');
    l.className = 'question';
    l.textContent = questionText;
    f.append(l);

    const opts = document.createElement('div');
    opts.className = 'options';
    labels.forEach((txt, i) => {
        const lab = document.createElement('label');
        lab.className = 'likert-option';
        const inp = document.createElement('input');
        inp.type = 'radio';
        inp.name = name;
        inp.value = (i+1)+'';
        inp.id = `${name}-opt-${i+1}`;
        const dot = document.createElement('span');
        dot.className = 'custom-radio';
        const txtSpan = document.createElement('span');
        txtSpan.className = 'option-text';
        txtSpan.textContent = txt;
        lab.append(inp, dot, txtSpan);
        opts.append(lab);
    });
    f.append(opts);
    return f;
}

export function createRankingQuestion({ name, questionText, options }) {
    // fieldset wrapper
    const f = document.createElement('fieldset');
    f.className = 'ranking-group';
    f.setAttribute('aria-label', questionText);
    f.setAttribute('data-required', 'true');
    f.setAttribute('data-input-name', name);
    f.dataset.name = name;
    f.setAttribute('data-name', name);

    // legend
    const l = document.createElement('legend');
    l.className = 'question';
    l.textContent = questionText;
    f.append(l);

    // hidden input to store ordered values (CSV; length === options.length)
    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.name = name;
    hidden.value = '';
    f.append(hidden);

    // live region for screen readers (accessibility)
    const live = document.createElement('div');
    live.className = 'sr-only';
    live.setAttribute('aria-live', 'polite');
    f.append(live);

    // state: assignments[rankIndex] = optionIndex | null
    const assignments = new Array(options.length).fill(null);
    let selectedOption = null; // index of currently selected option button


    // ---------- utilities ----------
    const dispatchResponse = () => {
        const orderedValues = assignments.map(idx => (idx === null ? '' : String(options[idx])));
        hidden.value = orderedValues.join(',');
        const responseEvent = new CustomEvent('survey-response', {
            detail: { name, value: orderedValues }
        });
        document.dispatchEvent(responseEvent);
    };

    const ranks = [];     // DOM buttons for rank slots
    const optBtns = [];   // DOM buttons for options

    const updateUI = () => {
        // Update rank slots: number/label, state classes, ARIA label
        ranks.forEach((slot, r) => {
            const assignedIdx = assignments[r];
            if (assignedIdx === null) {
                slot.textContent = String(r + 1);
                slot.classList.add('is-empty');
                slot.classList.remove('has-assignment');
                slot.removeAttribute('data-option-index');
                slot.setAttribute('aria-label', `Rank ${r + 1} (empty)`);
            } else {
                const label = String(options[assignedIdx]);
                slot.textContent = `${r + 1}. ${label}`;
                slot.classList.remove('is-empty');
                slot.classList.add('has-assignment');
                slot.dataset.optionIndex = String(assignedIdx);
                slot.setAttribute('aria-label', `Rank ${r + 1}: ${label}`);
            }
        });

        // Update option buttons: badge shows assigned rank, selected styling
        optBtns.forEach((btn, i) => {
            const badge = btn.querySelector('.rank-badge');
            const pos = assignments.indexOf(i);
            const hasRank = pos !== -1;

            btn.classList.toggle('has-rank', hasRank);
            btn.classList.toggle('is-selected', selectedOption === i);
            btn.setAttribute('aria-pressed', selectedOption === i ? 'true' : 'false');

            if (badge) badge.textContent = hasRank ? String(pos + 1) : '';
        });
    };

    const assign = (optionIndex, rankIndex) => {
        // Remove existing placement of this option
        for (let r = 0; r < assignments.length; r++) {
            if (assignments[r] === optionIndex) assignments[r] = null;
        }
        // Replace whatever was in the target slot
        assignments[rankIndex] = optionIndex;

        // After assignment, clear selection for faster multiple placements
        selectedOption = null;

        dispatchResponse();
        updateUI();
        try { live.textContent = `"${String(options[optionIndex])}" placed at rank ${String(rankIndex + 1)}.`; } catch (e) {}
    };

    const clearRank = (rankIndex) => {
        assignments[rankIndex] = null;
        dispatchResponse();
        updateUI();
        try { live.textContent = `Rank ${String(rankIndex + 1)} cleared.`; } catch (e) {}
    };

    // Microcopy above rank grid (EN)
    const gridHelp = document.createElement('p');
    gridHelp.className = 'ranking-help';
    gridHelp.textContent = 'Place selected options here: click a number or drop a button onto a slot.';
    f.append(gridHelp);

    // ---------- UI: rank slots (top row) ----------
    const grid = document.createElement('div');
    grid.className = 'rank-grid';
    grid.setAttribute('aria-label', 'Ranked order');

    for (let r = 0; r < options.length; r++) {
        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = 'rank-slot is-empty';
        slot.dataset.rank = String(r);
        slot.setAttribute('aria-label', `Rank ${r + 1} (empty)`);
        slot.textContent = String(r + 1);

        // Click: place selected option, or clear if already assigned
        slot.addEventListener('click', () => {
            if (selectedOption !== null) {
                assign(selectedOption, r);
            } else if (assignments[r] !== null) {
                clearRank(r);
            }
        });

        // Drag & Drop
        slot.addEventListener('dragover', (e) => {
            e.preventDefault();
            slot.classList.add('drag-over');
        });

        slot.addEventListener('dragleave', () => {
            slot.classList.remove('drag-over');
        });

        slot.addEventListener('drop', (e) => {
            e.preventDefault();
            slot.classList.remove('drag-over');
            const data = e.dataTransfer.getData('text/plain');
            const i = Number(data);
            if (!Number.isNaN(i) && i >= 0 && i < options.length) {
                assign(i, r);
            }
        });

        // Keyboard: Enter/Space to place/clear
        slot.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
                e.preventDefault();
                if (selectedOption !== null) {
                    assign(selectedOption, r);
                } else if (assignments[r] !== null) {
                    clearRank(r);
                }
            }
        });

        grid.append(slot);
        ranks.push(slot);
    }
    f.append(grid);

    // ---------- UI: option pool (bottom) ----------
    const pool = document.createElement('div');
    pool.className = 'option-pool';

    // Microcopy above option pool (EN)
    const poolHelp = document.createElement('p');
    poolHelp.className = 'ranking-help';
    poolHelp.textContent = 'Drag these buttons onto the numbered slots above, or click a button then a number.';
    f.append(poolHelp);

    options.forEach((label, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rank-option';
        btn.dataset.index = String(i);
        btn.setAttribute('aria-pressed', 'false');
        btn.setAttribute('aria-label', `${label} (Click to select, then click a rank above. Press 1…${options.length} to place.)`);

        // Draggable assignment
        btn.draggable = true;
        btn.addEventListener('dragstart', (e) => {
            try {
                e.dataTransfer.setData('text/plain', String(i));
                e.dataTransfer.effectAllowed = 'move';
            } catch (_) {}
        });

        // Click to select / deselect
        btn.addEventListener('click', () => {
            selectedOption = (selectedOption === i) ? null : i;
            updateUI();
        });

        // Keyboard: Space/Enter to select; numbers 1..N to assign directly
        btn.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                selectedOption = (selectedOption === i) ? null : i;
                updateUI();
                return;
            }
            const digit = Number(e.key);
            if (Number.isInteger(digit) && digit >= 1 && digit <= options.length) {
                e.preventDefault();
                assign(i, digit - 1);
            }
        });

        const text = document.createElement('span');
        text.className = 'option-text';
        text.textContent = label;

        // rank badge (shows current rank if assigned)
        const badge = document.createElement('span');
        badge.className = 'rank-badge';
        badge.setAttribute('aria-hidden', 'true');

        btn.append(text, badge);
        pool.append(btn);
        optBtns.push(btn);
    });

    f.append(pool);

    // Initialize
    dispatchResponse();
    updateUI();

    return f;
}

// --- Auto mount for data-component="ranking" placeholders ---
(function initRankingAutobind(){
    const SELECTOR = '[data-component="ranking"]';

    const mountOne = (host) => {
        if (!host || host.__ranking_mounted__) return;
        host.__ranking_mounted__ = true; // guard against double-mount
        const name = host.getAttribute('data-name') || host.dataset.name || '';
        const questionText = host.getAttribute('data-question') || host.dataset.question || '';
        const raw = host.getAttribute('data-options') || host.dataset.options || '';
        const options = raw.split('|').map(s => s.trim()).filter(Boolean);
        const node = createRankingQuestion({ name, questionText, options });
        host.replaceWith(node);
    };

    const mountAll = (root = document) => {
        const nodes = root.querySelectorAll ? root.querySelectorAll(SELECTOR) : [];
        nodes.forEach(mountOne);
    };

    // Initial mount
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => mountAll());
    } else {
        mountAll();
    }

    // Observe dynamic injections (SPA route changes, async templates, etc.)
    const mo = new MutationObserver((mutations) => {
        for (const m of mutations) {
            if (m.addedNodes && m.addedNodes.length) {
                m.addedNodes.forEach((node) => {
                    if (!(node instanceof Element)) return;
                    if (node.matches && node.matches(SELECTOR)) {
                        mountOne(node);
                    } else {
                        mountAll(node);
                    }
                });
            }
        }
    });
    try { mo.observe(document.documentElement, { childList: true, subtree: true }); } catch (_) {}
})();

export function createOpenEndedInput({ id, labelText, placeholder, multiline }) {
    const w = document.createElement('div');
    w.className = 'text-input-wrapper';
    w.dataset.name = id;
    w.setAttribute('data-name', id);

    // "Optional"이 포함되어 있으면 필수가 아님
    const isOptional = labelText.toLowerCase().includes('optional') ||
        placeholder.toLowerCase().includes('optional');

    if (!isOptional) {
        w.setAttribute('data-required', 'true');
    }

    const l = document.createElement('label');
    l.className = 'question';

    // Optional인 경우 클래스 추가
    if (isOptional) {
        l.classList.add('optional-question');
    }

    l.setAttribute('for', id);
    l.textContent = labelText;

    const inp = multiline
        ? Object.assign(document.createElement('textarea'), {
            id, placeholder, rows: 3, className: 'text-input',
            style: 'resize:vertical;'
        })
        : Object.assign(document.createElement('input'), {
            type:'text', id, placeholder, className:'text-input'
        });

    if (!isOptional) {
        inp.required = true;
    }

    inp.name = id;
    // Dispatch a survey-response event when the input changes
    inp.addEventListener('input', e => {
        const responseEvent = new CustomEvent('survey-response', {
            detail: { name: id, value: e.target.value }
        });
        document.dispatchEvent(responseEvent);
    });
    w.append(l, inp);
    return w;
}

export function createCompletionCode(completionCode) {

    // Persist so other pages (e.g., completion page) can read it
    try { localStorage.setItem('completion_code', completionCode); } catch (_) {}

    // Build DOM: "Completion Code: <strong>XXXXXX</strong>"
    const w = document.createElement('div');
    w.className = 'completion-code';

    const label = document.createElement('span');
    label.textContent = 'Completion Code: ';

    const strong = document.createElement('strong');
    strong.id = 'completion-code';
    strong.textContent = completionCode;

    w.append(label, strong);
    return w;
}

export async function createChartExp(host) {
    if (!host) return;

    if (typeof host.__expertCleanup__ === 'function') {
        try { host.__expertCleanup__(); } catch (_) {}
    }

    const rawFolder = (host.getAttribute('data-chart') || host.dataset.chart || '').trim();
    const rawPrefix = (host.getAttribute('data-expert-prefix') || host.dataset.expertPrefix || '').trim();
    const rawMax = (host.getAttribute('data-expert-max') || host.dataset.expertMax || '').trim();

    const normalizeFolder = (value) => value ? value.replace(/\/+$/, '') : '';
    const folder = normalizeFolder(rawFolder);
    if (!folder) {
        host.innerHTML = '<div class="error">Expert explanation folder not configured.</div>';
        return;
    }

    const fallbackPrefix = (() => {
        const segments = folder.split('/').filter(Boolean);
        return segments.length ? segments[segments.length - 1] : 'expert';
    })();
    const sequencePrefix = rawPrefix || fallbackPrefix || 'expert';
    const maxSteps = Number.parseInt(rawMax, 10);
    const explicitLimit = Number.isFinite(maxSteps) && maxSteps > 0 ? maxSteps : Infinity;

    const chartId = `expert-exp-${sequencePrefix.replace(/[^a-zA-Z0-9_-]/g, '_')}-${Math.floor(Date.now() % 1e7)}`;

    host.innerHTML = '';
    const wrapper = document.createElement('div');
    wrapper.className = 'chart-exp-wrapper';
    const stage = document.createElement('div');
    stage.className = 'chart-exp-stage';
    wrapper.appendChild(stage);
    host.appendChild(wrapper);

    host.__expertCleanup__ = () => {};
    let cleanupBound = false;

    const ensureChartHost = (options = {}) => {
        const { reuse = false } = options || {};
        const existingStack = stage.querySelector(`:scope > .chart-ui-stack[data-owner="${chartId}"]`);
        let container = stage.querySelector(`:scope > .d3chart-container#${chartId}`) || stage.querySelector(':scope > .d3chart-container');

        if (!reuse && container) {
            try { container.remove(); } catch (_) {}
            container = null;
        }

        if (!container) {
            container = document.createElement('div');
            container.id = chartId;
            container.className = 'd3chart-container';
            container.setAttribute('data-chart-id', chartId);
            if (existingStack && existingStack.parentElement === stage) {
                stage.insertBefore(container, existingStack);
            } else {
                stage.appendChild(container);
            }
        } else {
            container.innerHTML = '';
        }

        if (existingStack && existingStack.parentElement !== stage) {
            stage.appendChild(existingStack);
        }

        return container;
    };

    const joinPath = (base, part = '') => {
        if (!base) return part;
        if (/^[a-z]+:\/\//i.test(part)) return part;
        const trimmedBase = base.replace(/\/+$/, '');
        const trimmedPart = part.replace(/^\//, '');
        if (!trimmedPart) return `${trimmedBase}/`;
        return `${trimmedBase}/${trimmedPart}`;
    };

    const escapeRegExp = (input) => input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    async function tryFetchJSON(url) {
        try {
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) return null;
            return await res.json();
        } catch (_) {
            return null;
        }
    }

    async function tryFetchImage(url) {
        try {
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) return null;
            const blob = await res.blob();
            const objectUrl = URL.createObjectURL(blob);
            const cleanup = () => {
                try { URL.revokeObjectURL(objectUrl); } catch (_) {}
            };
            return { url: objectUrl, cleanup };
        } catch (_) {
            return null;
        }
    }

    async function listFolderEntries(baseDir) {
        const dirUrl = joinPath(baseDir, '');
        try {
            const res = await fetch(dirUrl, { cache: 'no-store' });
            if (!res.ok) return null;
            const html = await res.text();
            const hrefRegex = /href="([^"]+)"/gi;
            const fileRegex = new RegExp(`^${escapeRegExp(sequencePrefix)}_(\\d+)\\.(json|png|jpg|jpeg)$`, 'i');
            const acc = [];
            let match;
            while ((match = hrefRegex.exec(html)) !== null) {
                const href = decodeURIComponent(match[1] || '');
                if (!href) continue;
                const normalized = href.split('?')[0].split('#')[0];
                const fileName = normalized.replace(/.*\//, '');
                const fileMatch = fileName.match(fileRegex);
                if (!fileMatch) continue;
                const index = Number.parseInt(fileMatch[1], 10);
                if (!Number.isFinite(index)) continue;
                const ext = fileMatch[2].toLowerCase();
                acc.push({ fileName, index, ext });
            }
            acc.sort((a, b) => a.index - b.index);
            const seen = new Set();
            return acc.filter(entry => {
                if (seen.has(entry.index)) return false;
                seen.add(entry.index);
                return true;
            });
        } catch (_) {
            return null;
        }
    }

    async function collectAssets() {
        const items = [];
        if (!sequencePrefix) return items;

        const listing = await listFolderEntries(folder);
        const candidates = Array.isArray(listing) && listing.length ? listing : null;

        const processEntry = async (index, ext, fileName) => {
            const fullPath = joinPath(folder, fileName);
            if (ext === 'json') {
                const jsonSpec = await tryFetchJSON(fullPath);
                if (!jsonSpec) return false;
                const specClone = JSON.parse(JSON.stringify(jsonSpec));
                if (specClone && specClone.data && typeof specClone.data.url === 'string') {
                    specClone.data.url = normalizeDataUrl(specClone.data.url);
                }
                if (Object.prototype.hasOwnProperty.call(specClone, '__resolvedFrom')) {
                    delete specClone.__resolvedFrom;
                }
                items.push({ type: 'vega', spec: specClone, source: fullPath });
                return true;
            }
            const imageResult = await tryFetchImage(fullPath);
            if (!imageResult) return false;
            items.push({ type: 'image', url: imageResult.url, cleanup: imageResult.cleanup, source: fullPath });
            return true;
        };

        if (candidates) {
            for (const entry of candidates) {
                await processEntry(entry.index, entry.ext, entry.fileName);
            }
            return items;
        }

        const FALLBACK_CAP = Number.isFinite(explicitLimit) ? explicitLimit : 500;
        for (let idx = 1; idx <= FALLBACK_CAP; idx++) {
            const baseName = `${sequencePrefix}_${idx}`;
            const jsonHandled = await processEntry(idx, 'json', `${baseName}.json`);
            if (jsonHandled) continue;

            let imageFound = false;
            for (const ext of ['png', 'jpg', 'jpeg']) {
                const imageHandled = await processEntry(idx, ext, `${baseName}.${ext}`);
                if (imageHandled) {
                    imageFound = true;
                    break;
                }
            }
            if (!imageFound) {
                break;
            }
        }

        return items;
    }

    const assets = await collectAssets();
    if (!assets.length) {
        const container = ensureChartHost();
        container.innerHTML = `<div class="error">No expert explanation assets found in <code>${folder}</code>.</div>`;
        return;
    }

    let currentStep = 0;
    const totalSteps = assets.length + 1;
    let ctrl = null;
    let isTransitioning = false;

    function renderPlaceholder() {
        const container = ensureChartHost({ reuse: Boolean(stage.querySelector(':scope > .d3chart-container')) });
        const canvas = document.createElement('div');
        canvas.className = 'chart-canvas expert-placeholder';
        canvas.style.display = 'flex';
        canvas.style.alignItems = 'center';
        canvas.style.justifyContent = 'center';
        canvas.style.minHeight = '360px';
        const message = document.createElement('p');
        message.className = 'expert-placeholder-message';
        message.textContent = 'Click Start to view the expert explanation.';
        message.style.margin = '0';
        message.style.fontWeight = '600';
        canvas.appendChild(message);
        container.appendChild(canvas);
    }

    async function renderAsset(asset) {
        const shouldReuse = asset.type !== 'vega' && Boolean(stage.querySelector(':scope > .d3chart-container'));
        const container = ensureChartHost({ reuse: shouldReuse });
        if (asset.type === 'vega') {
            const specClone = JSON.parse(JSON.stringify(asset.spec || {}));
            await renderChart(chartId, specClone);
        } else if (asset.type === 'image') {
            const canvas = document.createElement('div');
            canvas.className = 'chart-canvas expert-image-canvas';
            canvas.style.display = 'flex';
            canvas.style.alignItems = 'center';
            canvas.style.justifyContent = 'center';
            canvas.style.minHeight = '360px';
            const img = document.createElement('img');
            img.src = asset.url;
            img.alt = '';
            img.style.display = 'block';
            img.style.maxWidth = '100%';
            img.style.maxHeight = '100%';
            img.style.objectFit = 'contain';
            canvas.appendChild(img);
            container.appendChild(canvas);
        } else {
            container.innerHTML = '<div class="error">Unsupported expert asset type.</div>';
        }
    }

    async function goTo(step) {
        if (isTransitioning) return;
        if (step < 0 || step >= totalSteps) return;
        isTransitioning = true;
        try {
            if (step === 0) {
                renderPlaceholder();
            } else {
                const asset = assets[step - 1];
                await renderAsset(asset);
            }
            ctrl = attachOpNavigator(chartId, { mount: 'footer' });
            bindNavigatorHandlers();
            updateNavigatorStates(ctrl, step, totalSteps);
            currentStep = step;
        } finally {
            isTransitioning = false;
        }
    }

    if (!cleanupBound) {
        host.__expertCleanup__ = () => {
            assets.forEach(asset => {
                if (asset.cleanup) {
                    try { asset.cleanup(); } catch (_) {}
                    asset.cleanup = null;
                }
            });
            stage.innerHTML = '';
        };
        cleanupBound = true;
    }

    async function handleNext() {
        if (currentStep >= totalSteps - 1) return;
        await goTo(currentStep + 1);
    }

    async function handlePrev() {
        if (currentStep <= 0) return;
        await goTo(currentStep - 1);
    }

    function bindNavigatorHandlers() {
        if (!ctrl) return;
        const prevBtn = ctrl.prevButton;
        const nextBtn = ctrl.nextButton;
        if (prevBtn && !prevBtn.dataset.expertBound) {
            prevBtn.addEventListener('click', handlePrev);
            prevBtn.dataset.expertBound = chartId;
        }
        if (nextBtn && !nextBtn.dataset.expertBound) {
            nextBtn.addEventListener('click', handleNext);
            nextBtn.dataset.expertBound = chartId;
        }
    }

    await goTo(0);
}

// --- Auto mount for data-component="chart-exp" placeholders ---
(function initChartExpAutobind(){
    const SELECTOR = '[data-component="chart-exp"]';

    const mountOne = async (host) => {
        if (!host || host.__chart_exp_mounted__) return;
        host.__chart_exp_mounted__ = true;
        await createChartExp(host);
    };

    const mountAll = (root = document) => {
        const nodes = root.querySelectorAll ? root.querySelectorAll(SELECTOR) : [];
        nodes.forEach(mountOne);
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => mountAll());
    } else {
        mountAll();
    }

    const mo = new MutationObserver((mutations) => {
        for (const m of mutations) {
            if (m.addedNodes && m.addedNodes.length) {
                m.addedNodes.forEach((node) => {
                    if (!(node instanceof Element)) return;
                    if (node.matches && node.matches(SELECTOR)) {
                        mountOne(node);
                    } else {
                        mountAll(node);
                    }
                });
            }
        }
    });
    try { mo.observe(document.documentElement, { childList: true, subtree: true }); } catch (_) {}
})();

/* ─────────────────────────────────────────────────────────────
   Availability scheduler
   Lets a participant pick which dates (within a window starting
   today) and which 30-minute time slots (09:00–21:00) they are
   free for the experiment. Mobile-first: a horizontally scrollable
   date strip + a wrapped grid of tappable time chips.

   Integrates with the survey response pipeline the same way the
   ranking component does: a hidden <input name={id}> holds the
   serialized selection, and a bubbling native `input` event makes
   the global listener store it in `responses[id]` + persist it.
   ───────────────────────────────────────────────────────────── */

const AV_WINDOW_DAYS = 14;          // selectable days starting today (inclusive). One-line tunable.
const AV_SLOT_START_MIN = 9 * 60;   // 09:00 — earliest a session may start
const AV_SLOT_END_MIN = 21 * 60;    // 21:00 — a session must FINISH by this time
const AV_SLOT_STEP_MIN = 30;        // start times sit on a 30-minute grid
const AV_SESSION_MIN = 90;          // each main-study session lasts 1 hour 30 minutes
const AV_SESSION_LABEL = '1 hour 30 minutes';

const AV_WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const AV_WEEKDAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const AV_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const avPad2 = n => String(n).padStart(2, '0');
const avYmd = d => `${d.getFullYear()}-${avPad2(d.getMonth() + 1)}-${avPad2(d.getDate())}`;
const avAddDays = (d, n) => { const r = new Date(d.getTime()); r.setDate(r.getDate() + n); return r; };
const avParseYmdNoon = iso => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0, 0); // local noon: DST-safe anchor
};

// Window = [today, today + (AV_WINDOW_DAYS - 1)] inclusive, in LOCAL time.
// opts.overrideISO ("YYYY-MM-DD") is a test hook for driving the window deterministically.
export function computeAvailabilityWindow(today = new Date(), opts = {}) {
    let base;
    if (opts && opts.overrideISO && /^\d{4}-\d{2}-\d{2}$/.test(opts.overrideISO)) {
        base = avParseYmdNoon(opts.overrideISO);
    } else {
        base = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12, 0, 0, 0);
    }
    const end = avAddDays(base, AV_WINDOW_DAYS - 1);
    return { startDate: avYmd(base), endDate: avYmd(end) };
}

function avEnumerateDates({ startDate, endDate }) {
    const out = [];
    let cur = avParseYmdNoon(startDate);
    let guard = 0;
    while (avYmd(cur) <= endDate && guard < 400) {
        out.push({ iso: avYmd(cur), dow: cur.getDay(), dayNum: cur.getDate(), monthShort: AV_MONTHS_SHORT[cur.getMonth()] });
        cur = avAddDays(cur, 1);
        guard++;
    }
    return out;
}

const avMinToHHMM = mins => `${avPad2(Math.floor(mins / 60))}:${avPad2(mins % 60)}`;

// Start times on a 30-min grid, capped so a full sessionMin-long session still finishes by endMin.
function avGenerateSlots(startMin = AV_SLOT_START_MIN, endMin = AV_SLOT_END_MIN, step = AV_SLOT_STEP_MIN, sessionMin = AV_SESSION_MIN) {
    const lastStart = endMin - sessionMin; // e.g. 21:00 − 1h30m = 19:30 (so a 9:00 PM finish is the latest)
    const out = [];
    for (let m = startMin; m <= lastStart; m += step) out.push(avMinToHHMM(m));
    return out;
}

const avTimeToMinutes = hhmm => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const avFormatTimeLabel = hhmm => {
    const [h, m] = hhmm.split(':').map(Number);
    const ampm = h < 12 ? 'AM' : 'PM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${avPad2(m)} ${ampm}`;
};

// End-time label for a session that starts at hhmm and lasts AV_SESSION_MIN.
const avSessionEndLabel = hhmm => avFormatTimeLabel(avMinToHHMM(avTimeToMinutes(hhmm) + AV_SESSION_MIN));

export function createAvailabilityScheduler({
    id,
    labelText = 'Select the dates and times you are available',
    slotMode = 'points',          // 'points' (25 incl. 21:00) | 'blocks' (24)
    disablePastToday = true,
    todayOverride = null,         // "YYYY-MM-DD" test hook
    initialValue = '',            // responses[id]
    required = true,
} = {}) {
    const windowInfo = computeAvailabilityWindow(new Date(), { overrideISO: todayOverride });
    const dates = avEnumerateDates(windowInfo);
    const slots = avGenerateSlots(AV_SLOT_START_MIN, AV_SLOT_END_MIN, AV_SLOT_STEP_MIN, AV_SESSION_MIN);
    const usingOverride = !!todayOverride;
    const startIso = windowInfo.startDate;
    const nowMinutes = (() => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); })();

    function isSlotDisabled(dateIso, hhmm) {
        if (!disablePastToday || usingOverride) return false;
        if (dateIso !== startIso) return false;
        return avTimeToMinutes(hhmm) < nowMinutes;
    }

    // ----- state: Map<iso, Set<"HH:MM">> -----
    const selected = new Map();
    (function hydrate() {
        if (!initialValue) return;
        let parsed;
        try { parsed = JSON.parse(initialValue); } catch (_) { return; }
        if (!parsed || typeof parsed !== 'object') return;
        const validDates = new Set(dates.map(d => d.iso));
        const validSlots = new Set(slots);
        Object.entries(parsed).forEach(([date, times]) => {
            if (!validDates.has(date) || !Array.isArray(times)) return;
            const set = new Set(times.filter(t => validSlots.has(t) && !isSlotDisabled(date, t)));
            if (set.size) selected.set(date, set);
        });
    })();

    let activeDate = (dates.find(d => (selected.get(d.iso) || new Set()).size) || dates[0]).iso;

    // ----- DOM scaffold -----
    const root = document.createElement('section');
    root.className = 'availability-group';
    root.setAttribute('aria-label', labelText);
    if (required) root.setAttribute('data-required', 'true');
    root.setAttribute('data-input-name', id);
    root.dataset.name = id;
    root.setAttribute('data-name', id);

    const legend = document.createElement('p');
    legend.className = 'question';
    legend.textContent = labelText;
    root.append(legend);

    const duration = document.createElement('p');
    duration.className = 'av-duration';
    const durBadge = document.createElement('span');
    durBadge.className = 'av-duration-badge';
    durBadge.textContent = '1h 30m';
    const durText = document.createElement('span');
    durText.innerHTML = `Each session lasts <strong>${AV_SESSION_LABEL}</strong>. You only choose a 30-minute <em>start</em> time — every slot shows when the session would finish.`;
    duration.append(durBadge, durText);
    root.append(duration);

    const hint = document.createElement('p');
    hint.className = 'av-hint';
    hint.textContent = 'Tap a date, then tap every start time you could attend. You can pick several dates.';
    root.append(hint);

    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.name = id;
    root.append(hidden);

    const live = document.createElement('div');
    live.className = 'sr-only';
    live.setAttribute('aria-live', 'polite');
    root.append(live);

    // date strip (tablist)
    const strip = document.createElement('div');
    strip.className = 'av-strip';
    strip.setAttribute('role', 'tablist');
    strip.setAttribute('aria-label', 'Available dates');
    const pillByIso = new Map();
    dates.forEach((d, i) => {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'av-date-pill';
        pill.setAttribute('role', 'tab');
        pill.dataset.date = d.iso;

        const dow = document.createElement('span');
        dow.className = 'av-date-dow';
        dow.textContent = AV_WEEKDAYS_SHORT[d.dow];
        const num = document.createElement('span');
        num.className = 'av-date-num';
        num.textContent = String(d.dayNum);
        const mon = document.createElement('span');
        mon.className = 'av-date-mon';
        mon.textContent = d.monthShort;
        const badge = document.createElement('span');
        badge.className = 'av-date-badge';
        badge.setAttribute('aria-hidden', 'true');

        pill.append(dow, num, mon, badge);
        pill.addEventListener('click', () => setActive(d.iso, true));
        pill.addEventListener('keydown', e => onStripKeydown(e, i));
        strip.append(pill);
        pillByIso.set(d.iso, pill);
    });
    root.append(strip);

    // day panel (tabpanel)
    const panel = document.createElement('div');
    panel.className = 'av-day-panel';
    panel.setAttribute('role', 'tabpanel');

    const head = document.createElement('div');
    head.className = 'av-day-head';
    const title = document.createElement('span');
    title.className = 'av-day-title';
    const actions = document.createElement('div');
    actions.className = 'av-day-actions';
    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'av-day-all';
    allBtn.textContent = 'Select all';
    allBtn.addEventListener('click', selectAllActive);
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'av-day-clear';
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', clearActive);
    actions.append(allBtn, clearBtn);
    head.append(title, actions);
    panel.append(head);

    const grid = document.createElement('div');
    grid.className = 'av-slot-grid';
    grid.setAttribute('role', 'group');
    panel.append(grid);
    root.append(panel);

    // running summary
    const summary = document.createElement('div');
    summary.className = 'av-summary';
    summary.setAttribute('aria-live', 'polite');
    root.append(summary);

    // ----- behavior -----
    function setActive(iso, focus) {
        activeDate = iso;
        dates.forEach(d => {
            const pill = pillByIso.get(d.iso);
            const isActive = d.iso === iso;
            pill.classList.toggle('is-active', isActive);
            pill.setAttribute('aria-selected', isActive ? 'true' : 'false');
            pill.tabIndex = isActive ? 0 : -1;
        });
        renderPanel();
        const pill = pillByIso.get(iso);
        if (pill && focus) {
            pill.focus();
            pill.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
    }

    function renderPanel() {
        const d = dates.find(x => x.iso === activeDate) || dates[0];
        title.textContent = `${AV_WEEKDAYS_FULL[d.dow]}, ${d.monthShort} ${d.dayNum}`;
        panel.setAttribute('aria-label', `Times for ${title.textContent}`);
        grid.innerHTML = '';
        const sel = selected.get(activeDate) || new Set();
        let anyEnabled = false;
        slots.forEach(hhmm => {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'av-slot';
            chip.setAttribute('role', 'checkbox');
            chip.dataset.time = hhmm;
            const startLabel = avFormatTimeLabel(hhmm);
            const endLabel = avSessionEndLabel(hhmm);
            const startSpan = document.createElement('span');
            startSpan.className = 'av-slot-start';
            startSpan.textContent = startLabel;
            const endSpan = document.createElement('span');
            endSpan.className = 'av-slot-end';
            endSpan.textContent = `→ ${endLabel}`;
            chip.append(startSpan, endSpan);
            chip.setAttribute('aria-label', `${startLabel} to ${endLabel}`);
            const disabled = isSlotDisabled(activeDate, hhmm);
            if (disabled) {
                chip.classList.add('is-disabled');
                chip.disabled = true;
                chip.setAttribute('aria-disabled', 'true');
            } else {
                anyEnabled = true;
                chip.addEventListener('click', () => toggleSlot(activeDate, hhmm));
            }
            const on = sel.has(hhmm);
            chip.classList.toggle('is-selected', on && !disabled);
            chip.setAttribute('aria-checked', on ? 'true' : 'false');
            grid.append(chip);
        });
        allBtn.disabled = !anyEnabled;
        clearBtn.disabled = sel.size === 0;
    }

    function toggleSlot(dateIso, hhmm) {
        let set = selected.get(dateIso);
        if (!set) { set = new Set(); selected.set(dateIso, set); }
        const added = !set.has(hhmm);
        if (added) set.add(hhmm); else set.delete(hhmm);
        if (!set.size) selected.delete(dateIso);
        announce(`${avFormatTimeLabel(hhmm)} ${added ? 'selected' : 'removed'}`);
        renderPanel();
        commit();
    }

    function selectAllActive() {
        const set = new Set();
        slots.forEach(hhmm => { if (!isSlotDisabled(activeDate, hhmm)) set.add(hhmm); });
        if (set.size) selected.set(activeDate, set); else selected.delete(activeDate);
        announce(`All available times selected for ${title.textContent}`);
        renderPanel();
        commit();
    }

    function clearActive() {
        selected.delete(activeDate);
        announce(`Cleared all times for ${title.textContent}`);
        renderPanel();
        commit();
    }

    function onStripKeydown(e, index) {
        let next = null;
        if (e.key === 'ArrowRight') next = Math.min(dates.length - 1, index + 1);
        else if (e.key === 'ArrowLeft') next = Math.max(0, index - 1);
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = dates.length - 1;
        else return;
        e.preventDefault();
        setActive(dates[next].iso, true);
    }

    function announce(msg) { live.textContent = msg; }

    function serialize() {
        const obj = {};
        [...selected.keys()].sort().forEach(date => {
            const arr = [...selected.get(date)].sort();
            if (arr.length) obj[date] = arr;
        });
        return Object.keys(obj).length ? JSON.stringify(obj) : '';
    }

    function updateBadges() {
        dates.forEach(d => {
            const pill = pillByIso.get(d.iso);
            const count = (selected.get(d.iso) || new Set()).size;
            const badge = pill.querySelector('.av-date-badge');
            badge.textContent = count ? String(count) : '';
            pill.classList.toggle('has-selection', count > 0);
        });
    }

    function updateSummary() {
        let total = 0;
        selected.forEach(s => { total += s.size; });
        const dateCount = [...selected.values()].filter(s => s.size).length;
        summary.innerHTML = '';
        const headLine = document.createElement('p');
        headLine.className = 'av-summary-head';
        if (!total) {
            headLine.textContent = 'No times selected yet.';
            summary.append(headLine);
            return;
        }
        headLine.innerHTML = `<strong>${dateCount}</strong> date${dateCount !== 1 ? 's' : ''} · <strong>${total}</strong> time slot${total !== 1 ? 's' : ''} selected`;
        summary.append(headLine);
        const list = document.createElement('ul');
        list.className = 'av-summary-list';
        dates.forEach(d => {
            const set = selected.get(d.iso);
            if (!set || !set.size) return;
            const li = document.createElement('li');
            const dateSpan = document.createElement('span');
            dateSpan.className = 'av-summary-date';
            dateSpan.textContent = `${AV_WEEKDAYS_SHORT[d.dow]} ${d.monthShort} ${d.dayNum}`;
            const timesSpan = document.createElement('span');
            timesSpan.className = 'av-summary-times';
            timesSpan.textContent = [...set].sort().map(avFormatTimeLabel).join(', ');
            li.append(dateSpan, timesSpan);
            list.append(li);
        });
        summary.append(list);
    }

    function commit() {
        hidden.value = serialize();
        updateBadges();
        updateSummary();
        hidden.dispatchEvent(new Event('input', { bubbles: true })); // -> responses[id] + persist
        document.dispatchEvent(new CustomEvent('survey-response', { detail: { name: id, value: hidden.value } }));
    }

    // ----- init -----
    setActive(activeDate, false);
    hidden.value = serialize();
    updateBadges();
    updateSummary();
    // After the node is attached (and after the generic restoreResponses runs), push the
    // possibly-pruned initial value into `responses` so submission reflects the visible grid.
    queueMicrotask(commit);

    return root;
}

// --- Auto mount for data-component="availability" placeholders ---
(function initAvailabilityAutobind() {
    const SELECTOR = '[data-component="availability"]';

    const mountOne = (host) => {
        if (!host || host.__availability_mounted__) return;
        host.__availability_mounted__ = true;
        const node = createAvailabilityScheduler({
            id: host.getAttribute('data-id') || host.dataset.id || 'availability_slots',
            labelText: host.getAttribute('data-label') || host.dataset.label || undefined,
            slotMode: host.getAttribute('data-slot-mode') || host.dataset.slotMode || 'points',
            todayOverride: host.getAttribute('data-today') || host.dataset.today || null,
            disablePastToday: (host.getAttribute('data-disable-past') || host.dataset.disablePast) !== 'false',
            initialValue: host.getAttribute('data-initial') || '',
            required: (host.getAttribute('data-required') || 'true') !== 'false',
        });
        host.replaceWith(node);
    };

    const mountAll = (root = document) => {
        const nodes = root.querySelectorAll ? root.querySelectorAll(SELECTOR) : [];
        nodes.forEach(mountOne);
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => mountAll());
    } else {
        mountAll();
    }

    const mo = new MutationObserver((mutations) => {
        for (const m of mutations) {
            if (m.addedNodes && m.addedNodes.length) {
                m.addedNodes.forEach((node) => {
                    if (!(node instanceof Element)) return;
                    if (node.matches && node.matches(SELECTOR)) {
                        mountOne(node);
                    } else {
                        mountAll(node);
                    }
                });
            }
        }
    });
    try { mo.observe(document.documentElement, { childList: true, subtree: true }); } catch (_) {}
})();
