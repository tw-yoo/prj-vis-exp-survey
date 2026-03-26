import { executeAtomicOps } from './router/router.js';
import { updateAnswerFromGemini } from "./util/api.js";
import { renderChart, bindHoverTooltip, downloadChartAsPng } from "./util/util.js";
import { OperationType } from "./object/operationType.js";

const answerButton = document.getElementById('answer-button');
const runOpsButton = document.getElementById('run-ops-button');
const downloadPngButton = document.getElementById('download-png-button');

const setStatus = (el, text, isError = false) => {
    if (!el) return;
    el.textContent = text || '';
    if (isError) el.classList.add('error');
    else el.classList.remove('error');
};

const setAnswerStatus = (text, isError = false) => {
    setStatus(document.getElementById('answer-status'), text, isError);
};

const setOpsStatus = (text, isError = false) => {
    setStatus(document.getElementById('ops-status'), text, isError);
};

function validateOpsSpec(spec) {
    const obj = spec && typeof spec === 'object' ? spec : null;
    if (!obj) return 'Spec must be a JSON object';
    const pipelineKeys = Object.keys(obj).filter(k => k === 'ops' || /^ops\d+$/.test(k) || k === 'last');
    if (pipelineKeys.length === 0) return "Spec must contain 'ops' array";

    const allowed = new Set([
        ...Object.values(OperationType),
        // legacy/alias tokens that may appear in hand-written or LLM-generated specs
        'set', 'draw', 'get', 'avg', 'min', 'max'
    ]);

    const validateList = (list, keyName) => {
        if (!Array.isArray(list)) return `'${keyName}' must be an array`;
        for (let i = 0; i < list.length; i++) {
            const op = list[i] || {};
            if (!op.op) return `Operation at index ${i} in '${keyName}' is missing 'op' property`;
            if (!allowed.has(op.op)) return `Operation '${op.op}' at index ${i} in '${keyName}' is not supported`;
            if (op.op === 'diff') {
                const hasTargetsArray = Array.isArray(op.targets) && op.targets.length >= 2;
                const hasTargetAB = op.targetA != null && op.targetB != null;
                if (!hasTargetsArray && !hasTargetAB) {
                    return `diff at index ${i} in '${keyName}' requires targets array (length>=2) or targetA/targetB`;
                }
                if (op.targets && !Array.isArray(op.targets)) {
                    return `diff at index ${i} in '${keyName}' has invalid 'targets' (must be array of 2 items)`;
                }
            }
        }
        return null;
    };

    for (const key of pipelineKeys) {
        const err = validateList(obj[key], key);
        if (err) return err;
    }
    return null;
}

document.getElementById('render-chart-button').addEventListener('click', async () => {
    const vlText  = window.vlEditor.getValue();
    const vlSpec = JSON.parse(vlText);
    await renderChart("chart", vlSpec);
});

downloadPngButton?.addEventListener('click', async () => {
    const button = downloadPngButton;
    if (button) {
        button.disabled = true;
    }
    try {
        const success = await downloadChartAsPng('chart', { fileName: 'chart.png' });
        if (!success) {
            console.warn('Save PNG: no chart detected. Render the chart first.');
        }
    } catch (err) {
        console.error('Failed to save chart as PNG', err);
    } finally {
        if (button) {
            button.disabled = false;
        }
    }
});

answerButton.addEventListener('click', async () => {
    const vlText  = window.vlEditor.getValue();
    const vlSpec = JSON.parse(vlText);
    const questionText = window.questionEditor.getValue();
    try {
        await updateAnswerFromGemini(vlSpec, questionText, {
            onAnswerStart: () => {
                setAnswerStatus('⏳ Generating answer…');
                setOpsStatus('');
                answerButton.disabled = true;
            },
            onAnswerEnd: ({ success }) => {
                if (success) setAnswerStatus('');
                else setAnswerStatus('⚠ Failed to generate answer', true);
                answerButton.disabled = false;
            },
            onOpsStart: () => {
                setOpsStatus('⏳ Generating ChartOps spec…');
            },
            onOpsEnd: ({ success }) => {
                if (success) setOpsStatus('');
                else setOpsStatus('⚠ Failed to generate ChartOps spec', true);
            }
        });
    } catch (error) {
        console.error(error);
        const answerEl = document.getElementById('explanation');
        if (answerEl) answerEl.value = 'Unable to generate answer.\nSee console for details.';
    }
});

runOpsButton.addEventListener('click', async () => {
    const vlText  = window.vlEditor.getValue();
    const vlSpec = JSON.parse(vlText);
    const rawOps = (window.opsEditor && typeof window.opsEditor.getValue === 'function')
        ? window.opsEditor.getValue()
        : (document.getElementById('ops-spec')?.value || '');
    const opsErrorEl = document.getElementById('ops-error');
    if (opsErrorEl) opsErrorEl.innerText = '';

    let opsSpec = null;
    if (typeof rawOps === 'string') {
        const trimmed = rawOps.trim();
        if (trimmed.length === 0) {
            if (opsErrorEl) opsErrorEl.innerText = 'Atomic-Ops Spec Error: empty input';
            return;
        }
        if (!(trimmed.startsWith('{') || trimmed.startsWith('['))) {
            if (opsErrorEl) opsErrorEl.innerText = 'Atomic-Ops Spec Error: 입력은 JSON 문자열이어야 합니다.';
            return;
        }
        try {
            opsSpec = JSON.parse(trimmed);
        } catch (e) {
            if (opsErrorEl) opsErrorEl.innerText = 'Atomic-Ops Spec Error: ' + e.message + '\n원본: ' + trimmed;
            return;
        }
    } else if (rawOps && typeof rawOps === 'object') {
        opsSpec = rawOps;
    }

    const validationError = validateOpsSpec(opsSpec);
    if (validationError) {
        if (opsErrorEl) opsErrorEl.innerText = 'Atomic-Ops Spec Error: ' + validationError;
        return;
    }
    await executeAtomicOps("chart", vlSpec, opsSpec);
});

// Auto-render on load if vl-spec textarea already has content
window.addEventListener('DOMContentLoaded', () => {
    bindHoverTooltip('chart');
    const raw = document.getElementById('vl-spec')?.value || '';
    const trimmed = raw.trim();
    if (trimmed.length > 0) {
        try {
            const vlSpec = JSON.parse(trimmed);
            renderChart("chart", vlSpec);
        } catch (err) {
            console.warn('Auto-render skipped: invalid JSON in vl-spec', err);
        }
    }
});
