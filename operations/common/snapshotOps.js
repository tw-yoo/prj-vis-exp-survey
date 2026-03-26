import { DatumValue } from "../../object/valueType.js";

const snapshotStore = new Map();   // saveId -> { svg, data }
const initialStore = new Map();    // chartId -> { spec, data }
const layoutStore = new Map();     // chartId -> { childIds: [], dataList: [], working: [] }

const toArray = (v) => Array.isArray(v) ? v : (v != null ? [v] : []);

function cloneDatumValue(dv) {
    if (dv instanceof DatumValue) {
        const copy = new DatumValue(dv.category, dv.measure, dv.target, dv.group ?? null, dv.value, dv.id);
        if (dv.lookupId != null) copy.lookupId = String(dv.lookupId);
        if (dv.name != null) copy.name = dv.name;
        return copy;
    }
    if (dv && typeof dv === "object") {
        return { ...dv };
    }
    return dv;
}

function cloneData(data) {
    if (Array.isArray(data)) return data.map(cloneDatumValue);
    if (data && typeof data === "object") return { ...data };
    return data;
}

function deepCloneSpec(spec) {
    try {
        return JSON.parse(JSON.stringify(spec));
    } catch {
        return spec;
    }
}

export function rememberInitialState(chartId, spec, datumValues = []) {
    if (!chartId) return;
    initialStore.set(String(chartId), {
        spec: deepCloneSpec(spec),
        data: cloneData(datumValues)
    });
}

export function getInitialState(chartId) {
    const entry = chartId ? initialStore.get(String(chartId)) : null;
    if (!entry) return null;
    return {
        spec: deepCloneSpec(entry.spec),
        data: cloneData(entry.data)
    };
}

export function saveSnapshot(chartId, saveId, data = null) {
    const id = saveId != null ? String(saveId) : null;
    if (!chartId || !id) {
        console.warn("saveSnapshot: missing chartId or saveId");
        return false;
    }
    const svgNode = document.querySelector(`#${chartId} svg`);
    if (!svgNode) {
        console.warn("saveSnapshot: svg not found", { chartId });
        return false;
    }
    snapshotStore.set(id, {
        svg: svgNode.outerHTML,
        data: cloneData(data)
    });
    return true;
}

function registerLayout(chartId, childIds, dataList) {
    if (!chartId) return;
    layoutStore.set(String(chartId), {
        childIds: childIds.slice(),
        dataList: dataList.map(cloneData),
        working: dataList.map(cloneData)
    });
}

function clearLayout(chartId) {
    if (!chartId) return;
    layoutStore.delete(String(chartId));
}

export function resolveChartDomId(chartId, op) {
    const idx = op?.chartIndex;
    if (idx === undefined || idx === null) return chartId;
    const layout = layoutStore.get(String(chartId));
    if (!layout) return chartId;
    const child = layout.childIds?.[Number(idx)];
    return child || chartId;
}

export function getWorkingDataForOp(chartId, op, fallbackData) {
    const idx = op?.chartIndex;
    if (idx === undefined || idx === null) return fallbackData;
    const layout = layoutStore.get(String(chartId));
    if (!layout) return fallbackData;
    const data = layout.working?.[Number(idx)] ?? layout.dataList?.[Number(idx)];
    return data ? cloneData(data) : fallbackData;
}

export function setWorkingDataForOp(chartId, op, data) {
    const idx = op?.chartIndex;
    if (idx === undefined || idx === null) return;
    const layout = layoutStore.get(String(chartId));
    if (!layout) return;
    if (!layout.working) layout.working = [];
    layout.working[Number(idx)] = cloneData(data);
}

export function restoreSnapshotInto(chartId, idOrList, orientation = "vertical") {
    const container = document.getElementById(chartId);
    if (!container) {
        console.warn("restoreSnapshotInto: container not found", { chartId });
        return { data: null, ok: false };
    }

    const ids = toArray(idOrList).map(String);
    const dir = (orientation === "horizontal") ? "row" : "column";

    container.innerHTML = "";
    const wrapper = document.createElement("div");
    wrapper.style.display = "flex";
    wrapper.style.flexDirection = dir;
    wrapper.style.gap = "8px";
    wrapper.style.alignItems = "flex-start";
    container.appendChild(wrapper);

    const childIds = [];
    const dataList = [];

    ids.forEach((id, idx) => {
        const snap = snapshotStore.get(id);
        if (!snap) {
            console.warn("restoreSnapshotInto: snapshot not found", { id });
            return;
        }
        const holder = document.createElement("div");
        holder.className = "snapshot-holder";
        holder.id = `${chartId}__snap${idx}`;
        holder.innerHTML = snap.svg;
        wrapper.appendChild(holder);
        childIds.push(holder.id);
        dataList.push(cloneData(snap.data));
    });

    registerLayout(chartId, childIds, dataList);

    const firstData = dataList.find(Boolean) || null;
    return { data: firstData, ok: true, childIds, dataList };
}

export function markKeepInput(result) {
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

export async function handleSaveOp(chartId, op, currentData) {
    const saveId = op?.id ?? op?.target ?? op?.name ?? op?.key ?? "snapshot";
    saveSnapshot(chartId, saveId, currentData);
    return markKeepInput(currentData);
}

export async function handleLoadOp({
    chartId,
    op,
    currentData,
    renderInitial,
    initialDataProvider
}) {
    const target = op?.id ?? op?.target ?? op?.key ?? "new";
    const orientation = op?.orientation || "vertical";

    // 1) 초기 상태로 되돌리기
    if (String(target).toLowerCase() === "new") {
        clearLayout(chartId);
        const initial = initialDataProvider ? initialDataProvider() : null;
        if (initial?.spec && typeof renderInitial === "function") {
            await renderInitial(initial.spec);
        }
        if (initial?.data) return cloneData(initial.data);
        return cloneData(currentData);
    }

    // 2) 저장된 스냅샷 불러오기 (단일/리스트)
    const { data, dataList } = restoreSnapshotInto(chartId, target, orientation);
    if (data) return data;
    if (dataList && dataList.length) return cloneData(dataList[0]);
    return markKeepInput(currentData);
}
