# Specification Grammar / DSL Analysis (Chart-Operation Visualization)

This document reconstructs the **code-grounded** declarative grammar (JSON DSL) used to drive **step-by-step visual explanations** for compositional chart questions, and the execution semantics that synthesize visuals on five supported chart types. All claims are backed by specific code locations; anything not provable from the repo is marked **UNKNOWN** with pointers to missing evidence.

---

## 0) Executive summary (schema-centric but end-to-end)

The system’s “specification grammar” is a **single JSON object** that encodes one or more **ordered operation lists** (e.g., `ops`, `ops2`, …, plus optional `last`) and an optional narrative layer (`text`) that mirrors those list keys. At runtime, the program is dispatched to a chart-type-specific executor that (a) resets the chart for each step, (b) executes the operations in the selected list sequentially on a normalized `DatumValue[]` data state, (c) caches per-list results with stable IDs, and (d) optionally re-renders a derived “comparison” bar chart for the `last` list to combine cached results into a final explanation/answer visualization. The grammar is **unified across chart types** (same operation object schema and list structure); chart-specific differences are implemented strictly in the **executor/renderer layers** (chart-type dispatch + per-chart operation handlers), not by forking the schema.

**Core abstractions (as implemented in code)**
- **Program / Spec**: a plain JSON object of lists keyed by strings like `ops`, `ops2`, …, `last` (no class instance required); optionally includes a top-level `text` object for per-list narration (`router/router.js:51-65`, `operations/operationUtil.js:348-357`).
- **Operation**: a plain JSON object with required field `op` (string) and op-specific parameters (e.g., `field`, `target`, `group`) (`object/operationType.js:2-16`, `object/operationSpec.js:10-193`, and data semantics in `operations/operationFunctions.js` and `operations/lineChartOperationFunctions.js`).
- **Data atom (`DatumValue`) and scalar results**: operation inputs/outputs are normalized to `DatumValue[]` and/or scalar wrappers like `IntervalValue`, `BoolValue`, `ScalarValue` (`object/valueType.js:1-35`).
- **Step executor**: `runOpsSequence` is a UI-aware step runner with a 0th “render-only” step, per-step reset, and per-list execution callback (`operations/operationUtil.js:640-870`).
- **Cross-step cache**: `dataCache` stores normalized per-list results for `last` stage visualization (`util/util.js:8-10`, `operations/common/lastStageHelpers.js:69-164`, `operations/bar/common/datumCacheHelpers.js:48-55`).
- **In-step runtime store**: `runtimeResultStore` stores per-operation results by `${opKey}_${index}` for lookups during execution (`operations/runtimeResultStore.js:3-98`).

**End-to-end pipeline (input → parsing → validation → state-aware execution → visual synthesis)**
1. **Input**: Vega-Lite spec + data + question; optionally an LLM-produced reasoning explanation (`util/api.js:25-109`).
2. **NL → Spec conversion** (LLM): the system loads `instruction.md` and asks Gemini to output the JSON program (`util/api.js:157-236`). The documented IO contract includes (a) one JSON object with ordered lists `ops`, `ops2`, … and optional `last`, (b) “Single‑Sequence per key”, and (c) `text` mirroring list keys (`instruction.md:31-35`), plus a constraint that `last` is a single-step combiner referencing only precomputed IDs like `ops_*` (`instruction.md:9`).
3. **(Minimal) validation**:
   - Demo UI includes `validateOpsSpec` (allows keys like `ops`, `ops2`, `last` and checks `op` presence) (`index.js:23-61`).
   - The router-level validator is currently a stub returning `null` (no validation) (`router/routerUtil.js:1-4`).
4. **Chart-type dispatch**: `executeAtomicOps` determines chart type and calls the corresponding `run*Ops` executor with the same `opsSpec` structure (`router/router.js:74-94`, chart type detection in `util/util.js:12-51`).
5. **State-aware execution + synthesis**:
   - `runOpsSequence` drives a step navigator, resets charts per step, executes each list through per-chart callbacks, and caches non-`last` results (`operations/operationUtil.js:640-821`).
   - Per-chart executors normalize data into `DatumValue[]`, dispatch operations by `OperationType`, and render overlays/animations (e.g., `operations/bar/simple/simpleBarUtil.js:36-279`, `operations/line/simple/simpleLineUtil.js:207-265`).
   - `last` typically re-renders a derived “comparison” simple bar chart from cached `DatumValue` results (`operations/common/lastStageHelpers.js:69-164`, called from multiple `run*Ops` implementations such as `operations/bar/simple/simpleBarUtil.js:230-268` and `operations/line/simple/simpleLineUtil.js:232-250`).

**Explicit evidence for “unified grammar; chart differences isolated to executor/renderer”**
- **Single program shape passed to all chart types**: `executeAtomicOps` receives one `opsSpec` object and dispatches by `chartType` without altering schema (`router/router.js:51-94`).
- **Chart-type differences are in dispatch + handlers**:
  - Dispatch: `switch(chartType)` routes to `runSimpleBarOps`, `runStackedBarOps`, `runGroupedBarOps`, `runSimpleLineOps`, `runMultipleLineOps` (`router/router.js:74-94`).
  - Within each chart executor, the same `operation.op` string is dispatched via per-chart handler maps keyed by `OperationType.*` (`operations/bar/simple/simpleBarUtil.js:36-50`, `operations/bar/stacked/stackedBarUtil.js:50-80`, `operations/bar/grouped/groupedBarUtil.js:28-42`, `operations/line/simple/simpleLineUtil.js:31-45`, `operations/line/multiple/multiLineUtil.js:26-39`).

---

## 1) Motivation-to-Design traceability (paper story)

The code implies a set of research-driven design requirements typical of HCI/VIS explanation systems: a unified, declarative program that can be authoring-targeted by an LLM, executed stepwise with reversible UI, and rendered consistently across heterogeneous chart types. The mapping below ties each inferred requirement to concrete grammar constructs and implementation points.

| Requirement | Why it matters | Grammar element(s) | Where implemented | Evidence |
|---|---|---|---|---|
| R1. Encode compositional reasoning as **linear sequences** | Compositional questions require multi-stage transforms (filter/sort/select/aggregate) and intermediate results | Multiple ordered lists (`ops`, `ops2`, …) each containing an op chain | `runOpsSequence` treats each top-level list as one navigable step; intra-list ops run sequentially | `operations/operationUtil.js:660-770` (list keys → steps), `operations/bar/simple/simpleBarUtil.js:148-179` (sequential op loop) |
| R2. Provide a **step navigator** with reversible execution | Explanations must be inspectable step-by-step; users need back/forward | Step model + UI overlays (`nav-overlay`, per-step text) | Navigator and per-step reset/playback | `operations/operationUtil.js:256-309` (UI stack), `operations/operationUtil.js:640-870` (next/prev handlers + reset) |
| R3. Maintain a **unified schema across chart types** | Needed for credible DSL contribution; avoids chart-type-specific authoring burdens | Same operation objects (`{op: ...}`) across all chart executors | Chart-type branching only in executor/renderer dispatch | `router/router.js:74-94` (dispatch), `object/operationType.js:2-16` (canonical op names), per-chart handler maps (e.g., `operations/bar/simple/simpleBarUtil.js:36-50`) |
| R4. Separate **data semantics** from **visual rendering** | Enables reuse across charts; supports verifiability and extensibility | Op schema targets analytic intent (filter, diff, extremum…) rather than pixel animations | Pure data ops in shared modules; chart ops add overlays | Bar data ops in `operations/operationFunctions.js` (e.g., `diff`, `compare`), line data ops in `operations/lineChartOperationFunctions.js` (header explicitly “No rendering”) | `operations/lineChartOperationFunctions.js:1-21`, imports in `operations/bar/simple/simpleBarFunctions.js:2-15` |
| R5. Support **cross-sequence composition** for final answers | Many questions require combining multiple intermediate values | Special `last` list that operates over cached results | Cache normalization + derived comparison chart | Caching in `runOpsSequence` (`onCache` callback) and derived dataset builder | `operations/operationUtil.js:786-788`, `operations/common/lastStageHelpers.js:69-164` |
| R6. Provide **stable referencing** of intermediate results | LLM-authored specs must refer to earlier results reliably (e.g., `ops_0`) | Implicit ID convention: `${opKey}_${index}` | Runtime store + cache normalization to `DatumValue.id` | `operations/runtimeResultStore.js:94-98` (`makeRuntimeKey`), `operations/bar/common/datumCacheHelpers.js:24-36` (stable IDs), example spec `ops.json` uses `ops_0`/`ops2_0` |
| R7. Allow ops to preserve or transform the working dataset | Some ops highlight values but should not change the selection; others must filter/reshape | Implicit dataflow control via `__keepInput` on array results | Executors keep or replace `workingData` based on `__keepInput` | `operations/bar/simple/simpleBarFunctions.js:58-68` (markKeepInput), `operations/bar/simple/simpleBarUtil.js:164-173` (workingData update) |
| R8. Handle chart-specific structure via execution strategies | Differences in marks/scales (stacked segments, facets, multi-series) must not alter schema | Same `group`/`target` selectors; executor adapts (e.g., “change to simple”) | Chart adapters that transform DOM/scale context | Multi-line: `multipleLineChangeToSimple` + delegation (`operations/line/multiple/multiLineFunctions.js:213-248`, `1036-1160`); Grouped bar: `groupedBarToSimpleByTarget` normalization (`operations/bar/grouped/groupedBarFunctions.js:210-260`) |

---

## 2) Scope and assumptions (explicit boundaries)

### Supported chart types (5; chart-type branching points)

The system supports these chart types at runtime:
1. **Simple bar** (`ChartType.SIMPLE_BAR`) (`object/chartType.js:1-8`, dispatch in `router/router.js:76-78`).
2. **Stacked bar** (`ChartType.STACKED_BAR`) (`router/router.js:79-81`).
3. **Grouped bar** (and *Multiple bar* as an alias routed to the same executor) (`router/router.js:82-87`, chart detection in `util/util.js:18-43`).
4. **Simple line** (`router/router.js:88-90`).
5. **Multiple line** (`router/router.js:91-93`).

**Where branching occurs**
- Chart type is inferred from Vega-Lite `mark` and encodings (`util/util.js:12-51`).
- Execution is dispatched by `chartType` switch (`router/router.js:74-94`).
- Rendering is chart-type-specific (`util/util.js:470-500`) and sets SVG metadata attributes consumed by operation modules (`operations/common/chartContext.js:34-63`).

### How chart-type differences are implemented **without changing schema**

The DSL schema is constant: lists of `{op: string, ...params}`. Differences are handled by **execution strategies**:
- **Per-chart handler maps** select implementation functions for the same `op` string (`operations/bar/simple/simpleBarUtil.js:36-50`, `operations/line/simple/simpleLineUtil.js:31-45`).
- **Chart-context adapters** unify access to SVG plot geometry and field names via `getChartContext` (reads `data-x-field`, `data-y-field`, etc.) (`operations/common/chartContext.js:34-63`).
- **Chart-shape conversions** reuse simpler renderers when needed:
  - Grouped bar → simple bar for a selected facet/group (e.g., `groupedBarToSimpleByTarget` normalizes rect datums and DOM attributes to a “simple bar schema”) (`operations/bar/grouped/groupedBarFunctions.js:210-260`, especially `233-248`).
  - Multi-line → simple line for a selected series (`multipleLineChangeToSimple` dims other series, recomputes scales, and redraws a single line/points) (`operations/line/multiple/multiLineFunctions.js:1036-1160`).
  - `last` stage for *all* chart types can re-render a derived simple bar chart to visualize cached intermediate results (`operations/common/lastStageHelpers.js:69-164`, and per-chart `run*Ops` implementations).

### Not supported / partially supported (code-inferred)

- **Non bar/line marks**: `getChartType` returns `null` for other Vega-Lite marks; the renderer logs “Unknown chartType” (`util/util.js:12-51`, `util/util.js:500-502`).
- **OperationType.STACK** exists but is not wired into any handler map; specs using `op:"stack"` will be reported unsupported by executors (e.g., `applySimpleBarOperation` checks `SIMPLE_BAR_OP_HANDLERS[operation.op]`) (`object/operationType.js:2-16`, `operations/bar/simple/simpleBarUtil.js:139-146`).
- **Multiple line: `sum`/`sort` are implemented but not exposed by the util-level handler map**:
  - `multiLineFunctions.js` defines `multipleLineSum`/`multipleLineSort` (`operations/line/multiple/multiLineFunctions.js:811`, `982`), but `multiLineUtil.js` comments out `SUM` and omits `SORT` in `MULTIPLE_LINE_OP_HANDLERS` (`operations/line/multiple/multiLineUtil.js:26-39`). Therefore `op:"sum"`/`op:"sort"` will log “Unsupported operation” at dispatch (`operations/line/multiple/multiLineUtil.js:79-87`).
- **Validator mismatch**: Demo UI’s `validateOpsSpec` allows ops like `set`, `draw`, and aliases (`get`, `avg`, `min`, `max`), but these are not part of `OperationType` nor wired to handlers (potentially stale) (`index.js:29-34`, compare with `object/operationType.js:2-16`).

### Assumptions about input spec/data/DOM/scales

- **Chart must be rendered to SVG** before running ops: `runOpsSequence` checks `#chartId svg` and aborts if missing (`operations/operationUtil.js:653-658`).
- **Renderers must attach SVG metadata**:
  - Bars: `data-orientation`, `data-x-field`, `data-y-field`, `data-m-left`, `data-plot-w`, etc. (e.g., `operations/bar/simple/simpleBarUtil.js:356-365`, `operations/bar/stacked/stackedBarUtil.js:362-373`, `operations/bar/grouped/groupedBarUtil.js:220-229`).
  - Lines: `data-x-field`, `data-y-field`, and for multi-line `data-color-field` + `__chartInfo` stored on the SVG node for scale reuse (`operations/line/simple/simpleLineUtil.js:298-305`, `operations/line/multiple/multiLineUtil.js:580-597`).
- **Mark attribute conventions** are relied on for selection:
  - Bars: `rect` elements typically carry `data-id`, `data-target`, `data-value` and sometimes `data-group` (`operations/bar/simple/simpleBarUtil.js:418-463`, `operations/bar/grouped/groupedBarUtil.js:260-273`).
  - Simple line: points carry `data-id`, `data-value` (`operations/line/simple/simpleLineUtil.js:372-385`).
  - Multi-line: points carry `data-id`, `data-target`, `data-value`, `data-series`; lines carry `data-series` (`operations/line/multiple/multiLineUtil.js:617-626`, `634-657`).
- **Data normalization** into the canonical state representation (`DatumValue[]`) must succeed; the code aggressively coerces numerics using `Number(...)` and defaults invalid values to 0 in some paths (`util/util.js:711-769`, `operations/bar/common/datumCacheHelpers.js:3-36`).

---

## 3) Core grammar model (PRIMARY: formal schema)

This section reconstructs the DSL as a **canonical schema** consistent with the runtime executor and its data semantics. The schema is expressed in a JSON-Schema-like type system for paper readability; the runtime uses plain JS objects (no runtime schema enforcement by default).

### 3.1 Canonical top-level program schema

**Type: `ChartOpsProgram`**

```ts
type ChartOpsProgram = {
  // One or more ordered operation lists.
  // The executor iterates Object.keys(opsSpec) in insertion order.
  // Recommended keys: "ops", "ops2", "ops3", ..., optional "last".
  [listKey: string]: Operation[] | unknown;

  // Optional narrative layer; stripped before execution by executeAtomicOps.
  text?: Record<string, string> | { text?: Record<string, string> };
};
```

**Key semantics (in execution)**
- `runOpsSequence` treats the program as an object whose **keys are the step sequence** (`opKeys = Object.keys(opsSpec)`), and each key maps to an `opsList` executed sequentially as a single navigable step (`operations/operationUtil.js:660-770`).
- `last` is not a different schema; it is a **reserved key name** identified by `isLastKey` (all executors pass `k => k === 'last'`) and used to trigger last-stage behavior such as re-rendering a derived bar chart (`operations/operationUtil.js:768-788`, `operations/bar/simple/simpleBarUtil.js:235-268`, `operations/line/simple/simpleLineUtil.js:232-250`).
- The optional `text` layer is separated by `executeAtomicOps`: if the input object has `"text"`, it is extracted and removed before passing `opsSpec` to chart executors (`router/router.js:56-65`). UI overlay tokens read from `textSpec` per list key (`operations/operationUtil.js:348-357`, `734-765`).

### 3.2 Sequencing model (steps vs operations)

The DSL has two nested sequencing levels:
1. **List-level steps**: each top-level list key is one step in the navigator; step 0 is render-only (`operations/operationUtil.js:660-669`, `824-870`).
2. **Intra-list operation chains**: each list is a sequence of operations executed in order by a chart-type-specific loop (`operations/bar/simple/simpleBarUtil.js:148-179`, `operations/bar/stacked/stackedBarUtil.js:94-124`, `operations/line/multiple/multiLineUtil.js:89-120`).

This matches the “single-sequence per key” authoring intent (“each top-level list encodes exactly one human-perceived sequence”) in `instruction.md:31-34`, but note that the runtime does not enforce that rule (`router/routerUtil.js:1-4`).

### 3.3 Operation object schema (unified across charts)

All operations share a base shape:

```ts
type OperationBase = {
  op: OperationName;          // required: dispatch key
  // additional fields are op-specific; runtime ignores unknown fields
};

type OperationName =
  | "retrieveValue"
  | "filter"
  | "findExtremum"
  | "determineRange"
  | "compare"
  | "compareBool"
  | "sort"
  | "sum"
  | "average"
  | "diff"
  | "lagDiff"
  | "nth"
  | "count";
```

**Canonical op names** are enumerated in `OperationType` (`object/operationType.js:2-16`) and wired to handler maps per chart type (e.g., `operations/bar/simple/simpleBarUtil.js:36-50`). The system does not automatically normalize aliases like `"get"` or `"avg"` in the executor path; those appear only in the demo validator (`index.js:29-34`).

#### Selector and ID model (shared)

Many operations accept **selectors** that can be:

```ts
type Selector =
  | string
  | number
  | {
      id?: string;
      target?: string;
      category?: string;
      group?: string;
      series?: string;
      facet?: string;
      key?: string;
    };
```

Evidence:
- Bar `diff` explicitly normalizes object selectors supporting `{category,series}` / `{target,group}` / `{facet,key}` (`operations/operationFunctions.js:599-622`).
- Line `sliceForTarget` accepts string or `{category, series}` and resolves by `id` and runtime IDs (`operations/lineChartOperationFunctions.js:144-221`).

**Stable IDs**
- Within a list, each operation result is stored in `runtimeResultStore` under `${opKey}_${i}` (`operations/runtimeResultStore.js:94-98`, used in executors like `operations/bar/simple/simpleBarUtil.js:161-163`).
- Across lists, `onCache` normalizes list outputs into `DatumValue` with IDs `${opKey}_${idx}` (`operations/bar/common/datumCacheHelpers.js:24-36`, also repeated for line caches in `operations/line/simple/simpleLineUtil.js:47-82`).
- The `last` stage typically operates over a derived dataset that preserves these IDs so specs can refer to intermediate results (e.g., `ops_0`, `ops2_0`) (`ops.json`, `operations/common/lastStageHelpers.js:142-156`).

### 3.4 Per-operation schemas (as implemented)

The repo contains “spec classes” in `object/operationSpec.js`, which are best treated as **documentation** rather than enforced schema (the runtime consumes plain objects). Where possible, the union below is grounded in the actual data semantics modules.

#### `retrieveValue`
- Fields: `target` (required), optional `group`, optional `field`, optional `id`/`lookupId`-style keys.
- Data semantics:
  - Line: `retrieveValue(data, op)` selects slice via `sliceForTarget` (`operations/lineChartOperationFunctions.js:246-252`).
  - Bar: `retrieveValue(data, op, isLast)` filters by non-reserved keys, with `last`-stage ID resolution (`operations/operationFunctions.js:94-160`).
- “Spec class” (documentation): `RetrieveValueSpec(field, target, group?)` (`object/operationSpec.js:10-21`).

#### `filter`
- Fields: `field` (required), `operator` (required), `value` (required), optional `value2`, optional `group`.
- Data semantics:
  - Line supports `"between"` as a special operator (inclusive) (`operations/lineChartOperationFunctions.js:262-279`) plus generic operators via `evalOperator` (`operations/lineChartOperationFunctions.js:90-120`).
  - Bar supports numeric comparisons, membership (`in`/`not-in`), and `contains` (`operations/operationFunctions.js:162-225`).
- “Spec class”: `FilterSpec(field, operator, value, value2?, group?)` (`object/operationSpec.js:23-38`).

#### `findExtremum`
- Fields: optional `field`, optional `group`, optional `which` ("min"|"max", default "max").
- Data semantics:
  - Line: `findExtremum(data, op)` sorts by measure or category depending on inferred kind (`operations/lineChartOperationFunctions.js:326-346`).
  - Bar: `findExtremum(data, op, ...)` chooses min/max over numeric accessor and optional group (`operations/operationFunctions.js:227-263`).
- “Spec class”: `FindExtremumSpec(field, which?, group?)` (`object/operationSpec.js:85-102`).

#### `determineRange`
- Fields: optional `field`, optional `group`.
- Data semantics:
  - Line returns `{category, min, max}` object at the pure data layer (`operations/lineChartOperationFunctions.js:368-402`); some chart-level wrappers convert this into `IntervalValue` for caching/visual annotation (e.g., `simpleLineDetermineRange` returns `IntervalValue('value', minV, maxV)`; see `operations/line/simple/simpleLineFunctions.js:1229-1388`).
  - Bar returns `IntervalValue` (and has a special “stack totals” interpretation when `op.group == null`) (`operations/operationFunctions.js:265-309`).
- “Spec class”: `DetermineRangeSpec(field, group?)` (`object/operationSpec.js:73-83`).

#### `compare`
- Fields: optional `field`, required `targetA`, required `targetB`, optional `group` (or `groupA`/`groupB` for line), optional `aggregate`, optional `which`.
- Data semantics:
  - Line returns an array containing the “winning” datum (`operations/lineChartOperationFunctions.js:289-305`).
  - Bar returns a single datum object (A[0] or B[0]) or `[]` when ties/missing (`operations/operationFunctions.js:311-382`).
- “Spec class”: `CompareSpec(field, group, targetA, targetB)` (`object/operationSpec.js:40-53`).

#### `compareBool`
- Fields: optional `field`, required `targetA`, required `targetB`, required `operator`, optional `group` (or `groupA`/`groupB`).
- Data semantics:
  - Line returns `BoolValue(field||"value", bool)` (`operations/lineChartOperationFunctions.js:308-323`).
  - Bar returns `BoolValue('', bool)` and includes an explicit `isLast` ID lookup path (`operations/operationFunctions.js:385-465`).
- “Spec class”: `CompareBoolSpec(field, group, targetA, targetB, operator)` (`object/operationSpec.js:55-71`).

#### `sort`
- Fields: `field` (defaults vary), optional `order` ("asc"|"desc"), optional `group`, optional `aggregate` (bar supports `aggregate:"sum"` for group sums).
- Data semantics:
  - Line sorts within a field slice, keeping non-slice items after (`operations/lineChartOperationFunctions.js:349-366`).
  - Bar sorts by category or numeric value with optional aggregate behavior (`operations/operationFunctions.js:467-513`).
- “Spec class”: `SortSpec(field, order?, group?)` (`object/operationSpec.js:104-116`).

#### `sum`
- Fields: optional `field`, optional `group`.
- Data semantics:
  - Line returns a single scalar `DatumValue` (via `makeScalarDatum`) (`operations/lineChartOperationFunctions.js:414-423`).
  - Bar returns a plain object with `{target:"Sum", value, name}` (`operations/operationFunctions.js:515-550`).
- “Spec class”: `SumSpec(field, group?)` (`object/operationSpec.js:124-133`).

#### `average`
- Fields: optional `field`, optional `group`.
- Data semantics:
  - Line returns a single scalar `DatumValue` (`operations/lineChartOperationFunctions.js:425-436`).
  - Bar returns a plain object with `{target:"Average", value, name}` (`operations/operationFunctions.js:552-588`).
- “Spec class”: `AverageSpec(field, group?)` (`object/operationSpec.js:135-144`).

#### `diff`
- Fields (as implemented): optional `field`, required `targetA`, required `targetB` (each may be a selector or an array of selectors), optional `group` and/or `groupA`/`groupB`, optional `aggregate`, optional `mode` ("difference"|"ratio"), optional `percent`, optional `scale`, optional `precision`, optional `targetName`, optional `signed`.
- Data semantics:
  - Line `diffData` explicitly supports arrays for `targetA`/`targetB`, ratio mode, percent-of-total via `aggregate:"percentage_of_total"`, precision, and signed difference (`operations/lineChartOperationFunctions.js:439-545`).
  - Bar `diff` has a richer selector normalization and fallback logic including runtime ID lookup (`operations/operationFunctions.js:590-819`).
- “Spec class” (documentation): `DiffSpec(field, group, targetA, targetB, mode, scale, precision, percent, targetName)` (`object/operationSpec.js:146-164`) but note that runtime also consumes `aggregate`, `signed`, and `groupA/groupB`.

#### `lagDiff`
- Fields: optional `field`, optional `orderField`, optional `order` ("asc"|"desc"), optional `group`, optional `absolute`.
- Data semantics:
  - Line emits an array of adjacent differences with `prevTarget` and a human-readable `name` (“prev → curr”) (`operations/lineChartOperationFunctions.js:548-600`).
  - Bar emits a similar array (`operations/operationFunctions.js:821-884`).
- “Spec class”: `LagDiffSpec(field, orderField?, order?, group?, absolute?)` (`object/operationSpec.js:166-181`).

#### `nth`
- Fields: required `n` (number or array), optional `from` ("left"|"right"), optional `group`.
- Bar additionally supports `groupBy` to select ranks of group values (not in `object/operationSpec.js`) (`operations/operationFunctions.js:904-931`).
- Data semantics:
  - Line returns the `n`th item(s) in the current ordering, 1-based (`operations/lineChartOperationFunctions.js:602-629`).
  - Bar returns selected datum(s) or group slices depending on `groupBy` (`operations/operationFunctions.js:886-949`).
- “Spec class”: `NthSpec(field?, n, from?)` but the implementation signature differs (constructor ignores `field`) (`object/operationSpec.js:183-193`).

#### `count`
- Fields: optional `field`, optional `group`.
- Data semantics:
  - Line returns a scalar `DatumValue` named “Count …” (`operations/lineChartOperationFunctions.js:404-412`).
  - Bar returns a `DatumValue` with `target:"Count"` and value = length (`operations/operationFunctions.js:951-970`).
- “Spec class”: `CountSpec()` (`object/operationSpec.js:118-122`).

### 3.5 Minimal valid spec example (consistent with runtime)

```json
{
  "ops": [
    { "op": "retrieveValue", "target": "A" }
  ],
  "text": {
    "ops": "Category A has value …"
  }
}
```

Why this is valid in runtime:
- `executeAtomicOps` extracts `text` and passes `opsSpec` lists to chart executor (`router/router.js:56-65`).
- `runOpsSequence` enumerates `Object.keys(opsSpec)` → `["ops"]` and executes that list on step 1 (`operations/operationUtil.js:660-770`).
- Each chart executor dispatches `operation.op === "retrieveValue"` via handler maps (`object/operationType.js:2-16`, e.g., `operations/bar/simple/simpleBarUtil.js:36-50`).

### 3.6 Typical multi-sequence + `last` spec example (consistent with cache/ID mechanism)

```json
{
  "ops": [
    { "op": "findExtremum", "field": "value", "which": "max", "group": "G1" }
  ],
  "ops2": [
    { "op": "findExtremum", "field": "value", "which": "max", "group": "G2" }
  ],
  "last": [
    {
      "op": "diff",
      "field": "value",
      "targetA": "ops_0",
      "targetB": "ops2_0",
      "mode": "difference",
      "precision": 0
    }
  ],
  "text": {
    "ops": "In group G1, the maximum value is …",
    "ops2": "In group G2, the maximum value is …",
    "last": "The difference between those maxima is …"
  }
}
```

Why `targetA:"ops_0"` works:
- Each list’s result is cached under the list key; bar/line executors normalize results into `DatumValue` with stable IDs `${opKey}_${idx}` (e.g., `ops_0`, `ops2_0`) (`operations/bar/common/datumCacheHelpers.js:24-36`).
- `last` stage builds a derived dataset whose `DatumValue.id` are those stable IDs (`operations/common/lastStageHelpers.js:142-156`), and then executes `last` ops on that derived chart (e.g., `operations/bar/simple/simpleBarUtil.js:235-268`).

### 3.7 Schema invariants (constraints that must hold)

These invariants are either enforced, relied upon, or “soft” (warnings / no-ops) in runtime.

1. **Program must be an object** for router execution.  
   - Router expects `opsSpecWithText` to be an object so it can extract `text` (`router/router.js:56-65`).  
   - Demo validator rejects non-object (`index.js:23-28`).
2. **At least one list key must exist** for anything to run.  
   - `runOpsSequence` computes `opKeys = Object.keys(opsSpec || {})`; if empty, it returns early (`operations/operationUtil.js:660-665`).
3. **Each list should be an array**; otherwise execution becomes a no-op step.  
   - All per-chart executors guard with `Array.isArray(opsList) ? opsList : []` (e.g., `operations/bar/simple/simpleBarUtil.js:148-150`, `operations/line/multiple/multiLineUtil.js:90-92`).
4. **Each operation should include `op`** and be in the handler map; otherwise the executor logs and preserves current data.  
   - Example: simple bar dispatcher warns and returns `currentData` (`operations/bar/simple/simpleBarUtil.js:139-146`).
5. **Step order is defined by JS object key order (insertion order)**.  
   - `runOpsSequence` uses `Object.keys(opsSpec)`; there is no explicit step array (`operations/operationUtil.js:660-663`).  
   - Paper implication: ordering is a property of the JSON serialization / parse order.
6. **Cross-step references rely on the stable ID convention `${listKey}_${index}`**, not explicit reference objects.  
   - IDs are created by cache normalization (`operations/bar/common/datumCacheHelpers.js:24-36`) and consumed in last-stage operations (example `ops.json`).
7. **`last` is special only by name** (`k === 'last'`); other keys are treated uniformly.  
   - `isLastKey` is passed into `runOpsSequence` by each executor (e.g., `operations/bar/simple/simpleBarUtil.js:269-272`).

---

## 4) Operation inventory (schema fields + semantics)

This catalog enumerates operations implemented under `operations/` and describes: schema fields, analytic intent, pre/postconditions, state outputs, visual side effects, and chart-specific execution notes. Operation names correspond to `OperationType` (`object/operationType.js:2-16`).

### 4.1 `retrieveValue`

**Name in spec**: `"retrieveValue"` (`OperationType.RETRIEVE_VALUE`, `object/operationType.js:2-4`)

**Schema fields (observed)**
- `target`: string/number/selector object (required in practice)
- `group`: string (optional; series/subgroup label)
- `field`: string (optional; used primarily for disambiguation/formatting in some paths)

Evidence: spec class (`object/operationSpec.js:10-21`), line data semantics (`operations/lineChartOperationFunctions.js:246-252`), bar data semantics (`operations/operationFunctions.js:94-160`).

**Intent (analytic meaning)**
- Select and highlight the datum(s) matching a selector (category/target + optional group).

**Preconditions / checks**
- Data must be an array; missing/mismatched targets lead to empty results and warnings (e.g., simple bar warns when highlight selection fails) (`operations/bar/simple/simpleBarFunctions.js:95-113`, `operations/bar/grouped/groupedBarFunctions.js:353-356`).

**Postconditions (state outputs)**
- Returns an array of matching datum objects; for bar ops, often marked with `__keepInput` to avoid altering the working dataset (`operations/bar/simple/simpleBarFunctions.js:58-68`, `95-123`).
- Stored in runtime store as `${opKey}_${i}` (`operations/bar/simple/simpleBarUtil.js:161-163`), and cached at list level by `onCache` for last-stage use (`operations/bar/simple/simpleBarUtil.js:260-268`).

**Visual side effects**
- Simple bar: highlights bar(s) and labels values (`operations/bar/simple/simpleBarFunctions.js:95-113`, primitives in `operations/bar/simple/simpleBarActionPrimitives.js:41-62`).
- Grouped bar: dims non-target bars, strokes target rects, draws dashed retrieve guideline + value tag (`operations/bar/grouped/groupedBarFunctions.js:380-427`).
- Stacked bar: if `group` specified, converts to simple bar and then highlights target bars with retrieve guide lines (`operations/bar/stacked/stackedBarFunctions.js:262-315`).
- Simple line: draws crosshair + highlights point (or creates ghost point if missing) and labels value (`operations/line/simple/simpleLineFunctions.js:172-253`, helpers in `operations/line/common/lineRenderHelpers.js:13-49`).
- Multi-line: if `group` specified, delegates to simple-line logic after `multipleLineChangeToSimple` (series isolation) (`operations/line/multiple/multiLineFunctions.js:213-248`, `1036-1160`).

**Chart-type specific execution notes (schema unchanged)**
- `group` is interpreted as a **series/subgroup label value**, not a field name:
  - Authoring rule in the NL→spec guideline: groups are concrete label values (e.g., `"MSFT"`, `"AMZN"`), not the field name (`instruction.md:57-58`).
  - Explicitly documented for line ops (`operations/lineChartOperationFunctions.js:7-21`).
  - Implemented as a series filter in stacked/multi-line adapters (`operations/bar/stacked/stackedBarFunctions.js:180-186`, `operations/line/multiple/multiLineFunctions.js:1036-1056`).

### 4.2 `filter`

**Name in spec**: `"filter"` (`OperationType.FILTER`, `object/operationType.js:4-5`)

**Schema fields**
- `field` (string), `operator` (string), `value` (any), optional `value2`, optional `group`

Evidence: `FilterSpec` (`object/operationSpec.js:23-38`), bar data filter (`operations/operationFunctions.js:162-225`), line filter (`operations/lineChartOperationFunctions.js:254-287`).

**Intent**
- Restrict the working dataset (and usually the visual marks) to those satisfying a predicate.

**Preconditions / checks**
- In bar data semantics: if `op.field` or `op.operator` missing, filter returns a shallow copy (no filtering) (`operations/operationFunctions.js:162-165`).
- In simple-bar visual semantics: if filtering yields empty, all bars are removed (`operations/bar/simple/simpleBarFunctions.js:143-150`).

**Postconditions**
- Returns a (possibly reduced) `DatumValue[]` used as the new `workingData` unless `__keepInput` is set (executors’ dataflow logic: `operations/bar/simple/simpleBarUtil.js:164-173`).
- `isLast` handling: some executors return a count datum for last-stage filters (`operations/bar/simple/simpleBarFunctions.js:147-176`).

**Visual side effects**
- Simple bar: dims non-matching bars, optionally draws a numeric threshold guideline, highlights kept bars, labels them (`operations/bar/simple/simpleBarFunctions.js:152-176`).
- Grouped bar: if `group` is specified, transforms grouped bars into a simple bar view for that group (`groupedBarToSimpleByGroup`) and applies filter with threshold visuals (`operations/bar/grouped/groupedBarFunctions.js:435-477`, conversion helpers around `groupedBarToSimpleByTarget` at `210-260`).
- Stacked bar:
  - If `group` is specified, converts that subgroup into a simple bar and reuses simpleBarFilter (`operations/bar/stacked/stackedBarFunctions.js:180-186`).
  - If `group` is not specified, filters by stack totals or category membership and removes/repositions categories (`operations/bar/stacked/stackedBarFunctions.js:188-256`).
- Simple line: fades the line/points, removes the line, re-renders points as temporary bars (`rect.temp-line-bar`), draws threshold lines/labels (numeric operators) or a range highlight (for `between`), then dims/reorders remaining bars and updates axes (`operations/line/simple/simpleLineFunctions.js:997-1227`).
- Multiple line: delegates to `simpleLineFilter` when a single series is selected (`op.group`), otherwise draws threshold/range annotations and redraws the filtered series with updated axes/scales (`operations/line/multiple/multiLineFunctions.js:320-401`).

**Error handling / fallbacks**
- Bar: empty results produce warnings and/or empty arrays; some paths set `data-filtering` attribute to coordinate animations (`operations/bar/grouped/groupedBarFunctions.js:439-443`).

### 4.3 `findExtremum`

**Name**: `"findExtremum"` (`OperationType.FIND_EXTREMUM`, `object/operationType.js:5-6`)

**Schema fields**
- `which`: `"min"` or `"max"` (default max), optional `field`, optional `group`

Evidence: `FindExtremumSpec` (`object/operationSpec.js:85-102`), bar semantics (`operations/operationFunctions.js:227-263`), line semantics (`operations/lineChartOperationFunctions.js:326-346`).

**Intent**
- Select the minimum/maximum item in the (optionally group-scoped) working dataset.

**Preconditions**
- Requires non-empty data array; otherwise returns empty (`operations/bar/simple/simpleBarFunctions.js:185-188`, `operations/lineChartOperationFunctions.js:331-333`).

**Postconditions**
- Returns `[DatumValue]` (single element) in most wrappers, and is cacheable for `last`.

**Visual side effects**
- Simple bar: highlight extremum bar, add “Min/Max: value” label, draw guideline (`operations/bar/simple/simpleBarFunctions.js:190-214`).
- Stacked bar: supports subgroup (`op.group`) extremum via `stackedBarToSimpleBar`, category-scoped (`op.category`) extremum within one stack, and default extremum over stack totals; all variants dim non-target marks, draw dashed guides, and label “Min/Max” (`operations/bar/stacked/stackedBarFunctions.js:382-500`).
- Grouped bar: optionally isolates a subgroup (`op.group`) via `groupedBarToSimpleByGroup`, finds the target rect by (facet, key), then draws a dashed horizontal guide + “min/max” label; delegates to simple bar when `isLast` or data already simplified (`operations/bar/grouped/groupedBarFunctions.js:691-773`).
- Simple line: computes extremum via `dataFindExtremum`, fades the base line, highlights the matching point (or creates a “ghost” point), draws a crosshair, and labels “Min/Max: …” (`operations/line/simple/simpleLineFunctions.js:256-334`).
- Multiple line: delegates to `simpleLineFindExtremum` when a single series is selected; otherwise hides existing points and renders crosshair guides + a marker circle + label at the extremum (`operations/line/multiple/multiLineFunctions.js:403-459`).

### 4.4 `determineRange`

**Name**: `"determineRange"` (`OperationType.DETERMINE_RANGE`, `object/operationType.js:6-7`)

**Schema fields**
- optional `field`, optional `group`

Evidence: `DetermineRangeSpec` (`object/operationSpec.js:73-83`).

**Intent**
- Compute a min/max interval across the working dataset (measure range or category range depending on chart semantics).

**Postconditions**
- Simple bar wrapper returns an `IntervalValue(categoryAxisName, minV, maxV)` (`operations/bar/simple/simpleBarFunctions.js:268-270`).
- Line data semantics returns a `{category, min, max}` object (`operations/lineChartOperationFunctions.js:368-402`).
  - Simple line wrapper converts this into an `IntervalValue('value', minV, maxV)` (with a try/catch fallback to a plain object) (`operations/line/simple/simpleLineFunctions.js:1229-1388`).
  - Line caching coerces non-array results (including `IntervalValue`/plain objects) into `DatumValue` records for last-stage reuse (`operations/line/simple/simpleLineUtil.js:254-260`).

**Visual side effects (observed)**
- Simple bar: highlights bars at min/max values and annotates them with guidelines and labels (`operations/bar/simple/simpleBarFunctions.js:253-266`).
- Stacked bar: if `op.group` is set, converts to a simple-bar view of that subgroup and annotates min/max; otherwise computes min/max over stack totals and highlights entire stacks plus dashed guides/labels (`operations/bar/stacked/stackedBarFunctions.js:652-830`).
- Grouped bar: optionally isolates a subgroup (`op.group`) and annotates min/max with dashed guides/labels; delegates to simple bar for `isLast` (`operations/bar/grouped/groupedBarFunctions.js:775-860`).
- Simple line: fades the line/points, draws dashed horizontal guides at min/max, highlights the corresponding point(s), and adds a “Range: …” summary (`operations/line/simple/simpleLineFunctions.js:1229-1388`).
- Multiple line: draws dashed horizontal guides at min/max and annotates any matching point(s) across series with colored markers/labels plus a range summary (`operations/line/multiple/multiLineFunctions.js:461-559`).

### 4.5 `compare`

**Name**: `"compare"` (`OperationType.COMPARE`, `object/operationType.js:7-8`)

**Schema fields**
- `targetA`, `targetB` (required selectors/IDs), optional `field`, optional `group` (or groupA/groupB), optional `aggregate`, optional `which`

Evidence: data semantics for line (`operations/lineChartOperationFunctions.js:289-305`) and bar (`operations/operationFunctions.js:311-382`).

**Intent**
- Compare two targets and return the “winner” datum (max/min depending on config).

**Postconditions**
- Simple bar wrapper returns `[winner]` (array) (`operations/bar/simple/simpleBarFunctions.js:349-351`).

**Visual side effects**
- Simple bar: highlights A and B bars with different colors, draws guidelines, labels both; optionally adds a percent summary label when `aggregate:"percentage_of_total"` (`operations/bar/simple/simpleBarFunctions.js:273-351`).
- Stacked bar: if `op.group` is set, converts that subgroup into a simple-bar view and then highlights A/B with guidelines/labels; otherwise compares **stack totals** per category and highlights both stacks with dashed guides and labels for the totals (`operations/bar/stacked/stackedBarFunctions.js:833-1043`).
- Grouped bar: compares two (facet, subgroup) bars via DOM lookup (`findRectByTuple`), dims others, draws dashed horizontal guides + value labels, and adds a short summary (also supports a subgroup-only mode via `groupedBarToSimpleByGroup`) (`operations/bar/grouped/groupedBarFunctions.js:886-980`).
- Simple line: fades the base line, highlights points A/B with distinct colors, draws dashed crosshair guides, labels values, marks the winner (★), and writes a “MAX/MIN chosen” summary (`operations/line/simple/simpleLineFunctions.js:336-416`).
- Multiple line: delegates to `simpleLineCompare` when a single series is selected; otherwise fades all series and annotates the two points in their per-series colors with dashed crosshair guides and an optional winner star (`operations/line/multiple/multiLineFunctions.js:712-780`).

### 4.6 `compareBool`

**Name**: `"compareBool"` (`OperationType.COMPARE_BOOL`, `object/operationType.js:8-9`)

**Schema fields**
- `targetA`, `targetB`, `operator` required; optional `field`, optional `group` / `aggregate`.

Evidence: `CompareBoolSpec` (`object/operationSpec.js:55-71`), bar compareBool handles `isLast` ID lookup (`operations/operationFunctions.js:385-465`).

**Intent**
- Evaluate a boolean comparison (A > B, etc.), usually as the final answer.

**Postconditions**
- Returns `BoolValue` in data semantics; visualization typically highlights A/B similarly to `compare` (simple bar wrapper does so) (`operations/bar/simple/simpleBarFunctions.js:354-406`).

**Visual side effects (observed)**
- Simple bar: highlights A/B bars, draws dashed guides/labels, and adds a boolean summary colored by truth value (`operations/bar/simple/simpleBarFunctions.js:354-406`).
- Stacked bar: supports subgroup compares via `stackedBarToSimpleBar` and stack-total compares otherwise; both variants highlight A/B stacks/bars, draw dashed guides/labels, and add a boolean summary (`operations/bar/stacked/stackedBarFunctions.js:1045-1250`).
- Grouped bar: looks up A/B bars by (facet, key), dims others, draws dashed guides + value labels, and displays a `valueA op valueB → bool` summary (`operations/bar/grouped/groupedBarFunctions.js:1092-1172`).
- Simple line: highlights A/B points, draws dashed crosshair guides + value labels, and adds a boolean summary text colored by result (`operations/line/simple/simpleLineFunctions.js:418-536`).
- Multiple line: delegates to `simpleLineCompareBool` for a selected series; otherwise fades lines/points and annotates A/B points in their series colors with a boolean summary (`operations/line/multiple/multiLineFunctions.js:625-710`).

### 4.7 `sort`

**Name**: `"sort"` (`OperationType.SORT`, `object/operationType.js:9-10`)

**Schema fields**
- optional `field`, optional `order`, optional `group`, optional `aggregate`.

Evidence: `SortSpec` (`object/operationSpec.js:104-116`), bar semantics (`operations/operationFunctions.js:467-513`), line semantics (`operations/lineChartOperationFunctions.js:349-366`).

**Intent**
- Reorder the working dataset (and optionally the chart layout) by value or label.

**Visual side effects (simple bar)**
- Reorders bars by transitioning their positions and axis ticks (`operations/bar/simple/simpleBarFunctions.js:409-441`, reposition primitive in `operations/bar/simple/simpleBarActionPrimitives.js:93-118`).

**Visual side effects (line)**
- Simple line: fades/removes the line, re-renders points as temporary bars (`rect.temp-line-bar`), then animates bar reordering and updates the corresponding axis ticks; removes old circle marks to avoid stale selections (`operations/line/simple/simpleLineFunctions.js:538-706`).

**Multi-line note**
- Although `multipleLineSort` exists (`operations/line/multiple/multiLineFunctions.js:982-1034`), it is not reachable through `multiLineUtil`’s handler map (`operations/line/multiple/multiLineUtil.js:26-39`).

### 4.8 `sum`

**Name**: `"sum"` (`OperationType.SUM`, `object/operationType.js:11-12`)

**Schema fields**
- optional `field`, optional `group`

Evidence: `SumSpec` (`object/operationSpec.js:124-133`), bar semantics (`operations/operationFunctions.js:515-550`), line semantics (`operations/lineChartOperationFunctions.js:414-423`).

**Intent**
- Compute a scalar sum over the working dataset (optionally group-scoped).

**Visual side effects (simple bar)**
- Uses a “sum stack animation” (`runSumStackAnimation`) before returning the scalar datum (`operations/bar/simple/simpleBarFunctions.js:444-475`).

**Visual side effects (line)**
- Simple line: converts the line into temporary bars, then stacks them into a single centered bar representing the sum, updates the y-axis, and draws a “Sum: …” guideline/label (`operations/line/simple/simpleLineFunctions.js:1390-1533`).
- Multiple line: a sum visual exists (summary box + text), but `SUM` is commented out in the multi-line handler map, so it is not reachable from `runMultipleLineOps` (`operations/line/multiple/multiLineFunctions.js:811-837`, `operations/line/multiple/multiLineUtil.js:26-39`).

### 4.9 `average`

**Name**: `"average"` (`OperationType.AVERAGE`, `object/operationType.js:12-13`)

**Schema fields**
- optional `field`, optional `group`

Evidence: `AverageSpec` (`object/operationSpec.js:135-144`).

**Intent**
- Compute an average scalar over the working dataset.

**Visual side effects (simple bar)**
- Draws an average guideline and a centered label (`operations/bar/simple/simpleBarFunctions.js:516-523`).

**Visual side effects (line)**
- Simple line: draws a dashed horizontal average line and an “Avg: …” label (respecting the current y-axis domain if present) (`operations/line/simple/simpleLineFunctions.js:1535-1598`).
- Multiple line: draws a dashed average line and label (delegates to simple-line average when a single series is selected) (`operations/line/multiple/multiLineFunctions.js:782-809`).

### 4.10 `diff`

**Name**: `"diff"` (`OperationType.DIFF`, `object/operationType.js:13-14`)

**Schema fields**
- `targetA`, `targetB` (selector or selector array), optional `field`, optional `group`/`groupA`/`groupB`, optional `aggregate`, optional `mode`, optional `precision`, optional `scale`, optional `percent`, optional `targetName`, optional `signed`.

Evidence: `operations/operationFunctions.js:590-819` and `operations/lineChartOperationFunctions.js:439-545`.

**Intent**
- Compute a numeric difference (or ratio / percent-of-total) between two selected values (or sums of multiple selected values).

**Preconditions**
- Both sides must resolve to at least one datum with numeric values; otherwise returns `[]` or logs warnings (`operations/operationFunctions.js:729-736`, `468-478` in line diff).

**Postconditions**
- Returns a scalar-like datum object with `target` label (“Diff”, “Ratio”, “PercentOfTotal”, etc.) and numeric `value` (`operations/operationFunctions.js:768-819`).

**Visual side effects (simple bar)**
- Highlights all targets in A and B groups, draws guidelines/labels, and (for difference mode) draws a dashed bridge with a “Diff: …” label (`operations/bar/simple/simpleBarFunctions.js:529-638`).

**Visual side effects (line)**
- Simple line: highlights points A/B, draws dashed crosshair guides + value labels, optionally draws a dashed “diff bridge” (suppressed for percent/ratio modes), and adds a top summary sentence (difference or percent-of-total) (`operations/line/simple/simpleLineFunctions.js:708-886`).
- Multiple line: delegates to `simpleLineDiff` when a single series is selected; otherwise fades all lines and annotates A/B points in their series colors with crosshair guides + a “Difference (Δ): …” summary (`operations/line/multiple/multiLineFunctions.js:839-907`).

### 4.11 `lagDiff`

**Name**: `"lagDiff"` (`OperationType.LAG_DIFF`, `object/operationType.js:14-15`)

**Schema fields**
- optional `field`, optional `orderField`, optional `order`, optional `group`, optional `absolute`.

Evidence: `LagDiffSpec` (`object/operationSpec.js:166-181`), bar semantics (`operations/operationFunctions.js:821-884`), line semantics (`operations/lineChartOperationFunctions.js:548-600`).

**Intent**
- Compute adjacent differences along an ordered sequence (e.g., year-over-year change).

**Visual side effects (simple bar)**
- Re-renders the chart into a lag-difference bar chart (`renderLagDiffBars`) and overlays a zero line + labels + summary (`operations/bar/simple/simpleBarFunctions.js:640-662`).

**Visual side effects (line)**
- Simple line: dims the line/points, draws dashed connectors between consecutive points (preview subset), labels each delta, and adds a summary with count + sum of positives (`operations/line/simple/simpleLineFunctions.js:888-995`).
- Multiple line: currently shows a textual summary of computed changes (and positive-sum) without per-point connectors (`operations/line/multiple/multiLineFunctions.js:909-938`).

### 4.12 `nth`

**Name**: `"nth"` (`OperationType.NTH`, `object/operationType.js:15-16`)

**Schema fields**
- `n`: number or array (1-based rank), optional `from` ("left"|"right"), optional `group`, optional `groupBy` (bar-only extension).

Evidence: `operations/operationFunctions.js:886-949` and `operations/lineChartOperationFunctions.js:602-629`.

**Intent**
- Select the n-th element(s) from the current ordering (often after `sort` or as a counting animation).

**Visual side effects (simple bar)**
- Sequentially highlights the first N bars (counting), shows indices, and labels selected bars (`operations/bar/simple/simpleBarFunctions.js:664-700`).

**Visual side effects (line)**
- Simple line: dims the line/points, then sequentially highlights selected nth point(s) with rank labels and guide lines, finishing with a summary string (`operations/line/simple/simpleLineFunctions.js:1600-1676`).
- Multiple line: dims all lines/points and annotates selected nth point(s) with crosshair guides and a summary; delegates to `simpleLineNth` when a single series is selected (`operations/line/multiple/multiLineFunctions.js:562-621`).

### 4.13 `count`

**Name**: `"count"` (`OperationType.COUNT`, `object/operationType.js:16`)

**Schema fields**
- optional `field`, optional `group`.

Evidence: `operations/operationFunctions.js:951-970`, `operations/lineChartOperationFunctions.js:404-412`.

**Intent**
- Count elements in the current dataset (or group slice), returning a scalar datum.

**Visual side effects (simple bar)**
- Uses the count value as a *visual counting animation*: dims all bars, highlights the first N bars with indices, dims the rest, then labels selected bars (`operations/bar/simple/simpleBarFunctions.js:703-749`).

**Visual side effects (line)**
- Simple line: dims the line/points, then sequentially highlights points and drops index labels; ends with a “Count: …” caption (`operations/line/simple/simpleLineFunctions.js:1678-1741`).
- Multiple line: dims all lines/points, iterates through points (left→right), labels indices, and shows a count summary; delegates to `simpleLineCount` when a single series is selected (`operations/line/multiple/multiLineFunctions.js:940-980`).

---

## 5) Execution semantics & state transitions (SECONDARY but mandatory)

This section reconstructs the state model and executor semantics as implemented, including how state is reset, updated, cached, and visually synthesized.

### 5.1 Execution state model (what “state” exists in code)

The runtime uses several layered state representations:

1. **Chart DOM state** (visual state)
   - SVG + plot group + marks (`rect`, `circle`, `path`) are the authoritative visual state.
   - Annotation overlays are plain SVG elements with classes such as `.annotation`, `.value-tag`, `.threshold-line` and are cleared during resets (`operations/common/annotations.js:6-25`).

2. **Chart context state** (geometry + metadata)
   - Renderers set SVG attributes `data-m-left`, `data-m-top`, `data-plot-w`, `data-plot-h`, `data-x-field`, `data-y-field`, etc. (e.g., `operations/bar/simple/simpleBarUtil.js:356-365`).
   - `getChartContext` reads these to provide a common interface (`operations/common/chartContext.js:34-63`).
   - Multi-line stores rich scale info on `svgNode.__chartInfo` (`operations/line/multiple/multiLineUtil.js:594-597`).

3. **Data state** (semantic state)
   - Each chart executor constructs a normalized `DatumValue[]`:
     - Simple bar: `convertToDatumValues(raw, xField, yField, orientation)` (`util/util.js:711-769`, invoked in `operations/bar/simple/simpleBarUtil.js:209-212`).
     - Stacked/grouped: `toStackedDatumValues` / `toGroupedDatumValues` (`operations/bar/stacked/stackedBarUtil.js:508-589`, `operations/bar/grouped/groupedBarUtil.js:323-388`).
     - Line: `simpleLineToDatumValues` / `multipleLineToDatumValues` (`operations/line/simple/simpleLineUtil.js:172-205`, `operations/line/multiple/multiLineUtil.js:695-732`).

4. **Intra-list runtime results** (lookup state)
   - `runtimeResultStore` stores each op result under `makeRuntimeKey(opKey, i)` and supports lookup by ID (`operations/runtimeResultStore.js:3-98`).
   - Used by some data ops to resolve IDs (`operations/operationFunctions.js:28-46`, `operations/lineChartOperationFunctions.js:209-221`).

5. **Cross-list cache (`dataCache`)** (last-stage state)
   - Per-list results are cached via `onCache` in `runOpsSequence` (`operations/operationUtil.js:786-788`).
   - Cached results are normalized to `DatumValue` with stable IDs `${opKey}_${idx}` (`operations/bar/common/datumCacheHelpers.js:48-55`, used e.g. in `operations/bar/simple/simpleBarUtil.js:260-268`).
   - The `last` stage builds a derived dataset for final combination visualization (`operations/common/lastStageHelpers.js:69-164`).

### 5.2 Executor loop (grounded pseudocode)

At the top level:

```pseudo
executeAtomicOps(chartId, vlSpec, opsSpecWithText):
  (opsSpec, textSpec) = splitText(opsSpecWithText)           // router/router.js:56-65
  chartType = getChartType(vlSpec)                           // util/util.js:12-51
  run<ChartType>Ops(chartId, vlSpec, opsSpec, textSpec)      // router/router.js:74-94
```

Inside each `run<ChartType>Ops`, the structure is consistent:

```pseudo
run<ChartType>Ops(chartId, vlSpec, opsSpec, textSpec):
  render chart (or ensure it exists)
  datumValues = normalize raw data → DatumValue[]
  reset dataCache
  runOpsSequence({
    chartId, opsSpec, textSpec,
    onReset: reset chart to base state,
    onRunOpsList: execute opsList sequentially and return lastResult,
    onCache: normalize + store list result into dataCache,
    isLastKey: k == "last"
  })
```

Evidence examples:
- Simple bar: `runSimpleBarOps` defines `onReset`, `onRunOpsList`, `onCache`, and calls `runOpsSequence` (`operations/bar/simple/simpleBarUtil.js:204-273`).
- Stacked bar: same shape, with special `isLast` handler-map switch (`operations/bar/stacked/stackedBarUtil.js:84-124`, `177-247`).
- Simple line: same shape, with last-stage re-render to simple bar (`operations/line/simple/simpleLineUtil.js:207-265`).

`runOpsSequence` (UI-aware step runner) semantics:
- Computes `opKeys = Object.keys(opsSpec)` and introduces a 0th step (`totalSteps = opsCount + 1`) (`operations/operationUtil.js:660-665`).
- For each navigation step `i`:
  1. Calls `onReset({stepIndex:i, opKey:opKeys[i-1], isLast:isLastKey(opKey), direction,...})` (`operations/operationUtil.js:740-749`).
  2. Reattaches navigator + text overlay (`operations/operationUtil.js:751-765`).
  3. If `i > 0`, calls `onRunOpsList(opsSpec[opKey], isLast, opKey)` (`operations/operationUtil.js:767-784`).
  4. If not last, caches the result via `onCache(opKey, result)` (`operations/operationUtil.js:786-788`).

### 5.3 State transition diagram in words (Sᵢ → op → Sᵢ₊₁)

There are two nested transition systems:

1. **Navigator step transitions** (list-level):
   - State `N_i` includes: chart reset to base + overlays for list key `opKeys[i-1]`.
   - Transition `N_i → N_{i+1}`:
     - Reset chart to base state (`onReset`) and replay only the next list (not cumulative across keys) (`operations/operationUtil.js:740-770`).
     - Cache the completed list output if it is not `last` (`operations/operationUtil.js:786-788`).
- Implication: `ops`, `ops2`, … are **parallel sequences**, not a cumulative pipeline across keys (consistent with the “Single‑Sequence per key” authoring rule in `instruction.md:31-34`).

2. **Intra-list operation transitions** (within a list):
   - State `S_j` includes: working data `workingData` (typically `DatumValue[]`) + current chart DOM styling/annotations.
   - Apply `op_j`:
     - Compute result using chart-specific op function (often: data op → visual overlay).
     - Store result under runtime key `${opKey}_${j}` (`operations/runtimeResultStore.js:94-98`).
     - Update `workingData` unless result has `__keepInput` (or is scalar-like) (`operations/bar/simple/simpleBarUtil.js:164-173`).

### 5.4 Chart-type branching points (execution/rendering, not schema)

Branching is localized to:
- **Chart dispatch**: `executeAtomicOps` chooses `run*Ops` based on `chartType` (`router/router.js:74-94`).
- **Operation dispatch**: within each chart executor, handler maps map the same `operation.op` values to chart-specific implementations (`operations/bar/simple/simpleBarUtil.js:36-50`, `operations/line/multiple/multiLineUtil.js:26-39`).
- **Chart adapters**: when needed, implementations convert a complex chart into a simple representation to reuse common visuals:
  - Multi-line series isolation (`multipleLineChangeToSimple`) (`operations/line/multiple/multiLineFunctions.js:1036-1160`).
  - Grouped bar simplification by facet/group (`groupedBarToSimpleByTarget`) (`operations/bar/grouped/groupedBarFunctions.js:210-260`).
  - Stacked bar subgroup simplification (`stackedBarToSimpleBar`) (declared in `operations/bar/stacked/stackedBarFunctions.js:111` and used in filter/retrieve paths at `176-186`, `262-267`).

---

## 6) Visual synthesis layer: mapping op results → overlays (chart-type differences live here)

### 6.1 Shared visual primitives and style invariants

The visualization layer uses a consistent set of annotation conventions:
- **Colors per operation** are centralized in `OP_COLORS` (`object/colorPalette.js:18-38`).
- **Annotation styling** (dash arrays, stroke widths, font styles) is centralized in `operations/animationConfig.js:6-102` and used by helpers like `drawHorizontalGuideline` (`operations/animationHelpers.js:57-78`).
- **Annotation cleanup** uses a shared selector set across charts (`operations/common/annotations.js:6-25`).

### 6.2 Concrete primitives (examples)

- Bars: highlight by key (`highlightBarsByKeys`) and label (`labelBars`) are implemented as reusable primitives and used by multiple ops (`operations/bar/simple/simpleBarActionPrimitives.js:41-62`).
- Line: crosshair + point highlighting are encapsulated in `lineRenderHelpers.js` (`operations/line/common/lineRenderHelpers.js:13-89`).

### 6.3 Operation → visual effect mapping (summary table)

| Operation | Visual effect(s) (observed) | Execution location | Chart-type differences (examples) |
|---|---|---|---|
| `retrieveValue` | Highlight mark(s); add value labels; (line) crosshair | Bar: `simpleBarRetrieveValue` (`operations/bar/simple/simpleBarFunctions.js:95-123`); Line: `simpleLineRetrieveValue` (`operations/line/simple/simpleLineFunctions.js:172-253`) | Grouped/stacked may transform to simple bar for subgroup ops (`operations/bar/stacked/stackedBarFunctions.js:180-186`, `operations/bar/grouped/groupedBarFunctions.js:342-344`) |
| `filter` | Dim/remove non-matching marks; optional threshold line; relayout marks | Simple bar: `simpleBarFilter` (`operations/bar/simple/simpleBarFunctions.js:126-177`) | Stacked bar supports filtering by stack totals vs subgroup (`operations/bar/stacked/stackedBarFunctions.js:188-256`) |
| `findExtremum` | Highlight extremum + guideline + label | Bar: `simpleBarFindExtremum` (`operations/bar/simple/simpleBarFunctions.js:180-215`); Line: `simpleLineFindExtremum` (`operations/line/simple/simpleLineFunctions.js:256-334`) | Stacked defaults to stack totals (`operations/bar/stacked/stackedBarFunctions.js:475-500`); grouped isolates subgroup via chart simplification (`operations/bar/grouped/groupedBarFunctions.js:704-715`); multi-line may delegate to simple-line for a selected series (`operations/line/multiple/multiLineFunctions.js:403-459`) |
| `determineRange` | Highlight min/max; guidelines for both ends | Bar: `simpleBarDetermineRange` (`operations/bar/simple/simpleBarFunctions.js:218-270`); Line: `simpleLineDetermineRange` (`operations/line/simple/simpleLineFunctions.js:1229-1388`) | Stacked uses subgroup vs stack-total ranges (`operations/bar/stacked/stackedBarFunctions.js:652-830`); grouped isolates subgroup via chart simplification (`operations/bar/grouped/groupedBarFunctions.js:785-796`); multi-line annotates range with per-series markers (`operations/line/multiple/multiLineFunctions.js:461-559`) |
| `compare` / `compareBool` | Highlight A/B; guidelines/labels; (compare) optional summary | `simpleBarCompare` (`operations/bar/simple/simpleBarFunctions.js:273-351`), `simpleBarCompareBool` (`354-406`) | Multi-line may isolate one series for group-scoped compares (`operations/line/multiple/multiLineFunctions.js:213-248`) |
| `sort` | Reposition marks + axis tick reorder; (line) annotate ranks/trajectory | Bar: `simpleBarSort` (`operations/bar/simple/simpleBarFunctions.js:409-441`); Multi-line sort exists but not mapped in util (`operations/line/multiple/multiLineFunctions.js:982-1034`) | Multi-line `sort` unsupported via `multiLineUtil` handler map (`operations/line/multiple/multiLineUtil.js:26-39`) |
| `sum` / `average` | Draw aggregate guideline and label; (bar) stack animation | `simpleBarSum` (`operations/bar/simple/simpleBarFunctions.js:444-475`), `simpleBarAverage` (`478-526`) | Multi-line sum exists but not mapped (same caveat as sort) |
| `diff` | Highlight A/B; guidelines; diff bridge (difference mode) | `simpleBarDiff` (`operations/bar/simple/simpleBarFunctions.js:529-638`) | `ratio` / `percent_of_total` modes suppress bridge and change labeling (`operations/bar/simple/simpleBarFunctions.js:541-547`, `626-635`) |
| `lagDiff` | Re-render into lag-diff bars; add zero-line + summary | `simpleBarLagDiff` (`operations/bar/simple/simpleBarFunctions.js:640-662`) | Line lagDiff is data-driven; multi-line may isolate series for group-scoped lagDiff (`operations/line/multiple/multiLineFunctions.js:213-248`) |
| `nth` / `count` | Sequential highlighting + ordinal labels; dims others | `simpleBarNth` (`operations/bar/simple/simpleBarFunctions.js:664-700`), `simpleBarCount` (`703-749`) | `nth` supports multi-rank (`n` array) and `from` (`operations/operationFunctions.js:886-949`) |

---

## 7) Chart-type specific behavior (same schema, different execution)

Each subsection describes (a) the chart component model, (b) selection targeting, (c) scale/coordinate mapping, (d) execution strategy differences, and (e) an end-to-end walkthrough with an **identical schema form** program (only values differ).

### 7.1 Simple bar

**Component model (code terms)**
- Marks: `rect.main-bar` appended by D3 renderer (`operations/bar/simple/simpleBarUtil.js:452-463`).
- Mark metadata: `data-id`, `data-target`, `data-value` (`operations/bar/simple/simpleBarUtil.js:418-463`).
- Orientation is stored on SVG as `data-orientation` (vertical/horizontal) (`operations/bar/simple/simpleBarUtil.js:356-365`).

**Selection targeting logic**
- Data keys: `DatumValue.target` is used as the primary key; `getMarkKey` reads `data-id`/`data-target` (`operations/common/markAccessors.js:38-47`).
- Many visual primitives select bars by keys via `data-id` (`operations/bar/simple/simpleBarActionPrimitives.js:41-51`).

**Coordinate/scale mapping**
- Renderer uses `scaleBand` for categorical axis and `scaleLinear` for value axis, storing axis domain with `storeAxisDomain` (`operations/bar/simple/simpleBarUtil.js:422-451`, `operations/common/scaleHelpers.js:17-28`).

**Execution strategy differences**
- Base data normalization uses `convertToDatumValues` (orientation-aware mapping from x/y fields into `DatumValue.target/value`) (`util/util.js:711-769`, called in `operations/bar/simple/simpleBarUtil.js:209-212`).
- `last` stage re-renders a derived simple bar chart of cached results and executes the `last` ops list on that chart (`operations/bar/simple/simpleBarUtil.js:235-268`).

**Walkthrough (invented; shared schema template)**

Question:  
“How much larger is the maximum value among categories {A, B, C} than the maximum value among categories {D, E, F}?”

Textual explanation (invented):  
“Within {A, B, C}, the highest value occurs at … with … . Within {D, E, F}, the highest value occurs at … with … . Subtracting these maxima gives the final difference.”

Spec (identical schema form across all chart types; only values differ):

```json
{
  "ops": [
    { "op": "filter", "field": "target", "operator": "in", "value": ["A", "B", "C"], "group": null },
    { "op": "findExtremum", "field": "value", "which": "max", "group": null }
  ],
  "ops2": [
    { "op": "filter", "field": "target", "operator": "in", "value": ["D", "E", "F"], "group": null },
    { "op": "findExtremum", "field": "value", "which": "max", "group": null }
  ],
  "last": [
    { "op": "diff", "field": "value", "targetA": "ops_0", "targetB": "ops2_0", "mode": "difference" }
  ],
  "text": {
    "ops": "Among {A, B, C}, the maximum is …",
    "ops2": "Among {D, E, F}, the maximum is …",
    "last": "The difference between the two maxima is …"
  }
}
```

Trace (internal branching):
- Step execution is list-keyed (`opKeys = Object.keys(opsSpec)`) and runs `ops → ops2 → last` (`operations/operationUtil.js:660-788`).
- `filter` is applied by `simpleBarFilter` (data predicate in `operations/operationFunctions.js:162-225`, bar visuals in `operations/bar/simple/simpleBarFunctions.js:126-177`).
- `findExtremum` is applied by `simpleBarFindExtremum` (data op in `operations/operationFunctions.js:227-263`, visuals in `operations/bar/simple/simpleBarFunctions.js:180-215`).
- Per-list results are cached as `DatumValue` with stable IDs like `ops_0` (`operations/bar/simple/simpleBarUtil.js:260-268`, `operations/bar/common/datumCacheHelpers.js:24-36`).
- `last` re-renders a derived “comparison” bar chart from cached results and runs `diff` on that dataset (`operations/common/lastStageHelpers.js:69-164`, `operations/bar/simple/simpleBarUtil.js:235-268`).

### 7.2 Stacked bar

**Component model**
- Marks: stacked segments are `rect` under per-series `g` groups (`operations/bar/stacked/stackedBarUtil.js:396-420`).
- Each segment datum includes `{ key: <category>, subgroup: <seriesKey>, value, ... }` but only `data-id` (category) and `data-value` are attached; subgroup is available via bound datum or parent group class (`operations/bar/stacked/stackedBarUtil.js:409-419`).

**Selection targeting**
- Because `data-id` alone is not subgroup-unique, subgroup-scoped operations often **convert to simple bar** for a chosen subgroup (`stackedBarToSimpleBar`) (`operations/bar/stacked/stackedBarFunctions.js:111`, used in filter at `180-186` and retrieve at `262-267`).

**Execution strategy differences**
- Two execution modes for many ops:
  - If `op.group` is provided: isolate subgroup → render/operate as simple bar (`operations/bar/stacked/stackedBarFunctions.js:180-186`).
  - If `op.group` is absent: operate over stack totals or per-category totals (`operations/bar/stacked/stackedBarFunctions.js:188-256`).
- `last` stage: stackedBarUtil switches handler map to simple bar handlers when `isLast === true` (`operations/bar/stacked/stackedBarUtil.js:84-92`).

**Walkthrough (invented; shared schema template)**

Question:  
“Within categories {A, B, C}, how much larger is the maximum segment value for subgroup G1 than for subgroup G2?”

Textual explanation (invented):  
“Looking only at subgroup G1 within {A, B, C}, the largest segment value is … . Looking only at subgroup G2 within {A, B, C}, the largest segment value is … . The difference between these maxima gives the answer.”

Spec (identical schema form across all chart types; only values differ):

```json
{
  "ops": [
    { "op": "filter", "field": "target", "operator": "in", "value": ["A", "B", "C"], "group": "G1" },
    { "op": "findExtremum", "field": "value", "which": "max", "group": "G1" }
  ],
  "ops2": [
    { "op": "filter", "field": "target", "operator": "in", "value": ["A", "B", "C"], "group": "G2" },
    { "op": "findExtremum", "field": "value", "which": "max", "group": "G2" }
  ],
  "last": [
    { "op": "diff", "field": "value", "targetA": "ops_0", "targetB": "ops2_0", "mode": "difference" }
  ],
  "text": {
    "ops": "Within subgroup G1 over {A, B, C}, the maximum is …",
    "ops2": "Within subgroup G2 over {A, B, C}, the maximum is …",
    "last": "The difference between the two subgroup maxima is …"
  }
}
```

Trace (internal branching):
- Because `op.group` is present, `stackedBarFilter` isolates that subgroup and converts the stacked view into a simple-bar view for downstream selection/animation (`stackedBarFilter` → `stackedBarToSimpleBar` at `operations/bar/stacked/stackedBarFunctions.js:180-186`, `111-174`).
- `stackedBarFindExtremum` also takes the subgroup path (`if (op.group != null)`) and computes/draws the subgroup extremum after ensuring the simple-bar conversion (`operations/bar/stacked/stackedBarFunctions.js:429-451`).
- `last` uses the simple-bar handler map for all ops (`isLast ? SIMPLE_BAR_LAST_OP_HANDLES : …`) (`operations/bar/stacked/stackedBarUtil.js:84-92`) and runs `diff` on the derived compare dataset (`operations/common/lastStageHelpers.js:69-164`).

### 7.3 Grouped bar (faceted / “multiple bar”)

**Component model**
- Rendering assumes a facet field (`encoding.column.field`) with a set of `.facet-group-<facetValue>` groups (`operations/bar/grouped/groupedBarUtil.js:206-253`).
- Each rect’s bound datum includes `{facet, key, group, value, id}` and DOM attributes include `data-id`, `data-target` (facet), `data-group` (x key), `data-value` (measure) (`operations/bar/grouped/groupedBarUtil.js:260-273`).

**Selection targeting**
- Primary target: facet value via `data-target`; subgroup within facet via `data-group` (x key) (`operations/bar/grouped/groupedBarFunctions.js:360-366`).

**Execution strategy differences**
- The executor uses `toGroupedDatumValues` to produce `DatumValue` entries where `target` corresponds to facet and `group` corresponds to subgroup (`operations/bar/grouped/groupedBarUtil.js:323-388`).
- Many ops can “simplify” the chart by focusing on one facet or subgroup and then reuse simple bar operations:
  - e.g., `groupedBarRetrieveValue` delegates to `simpleBarRetrieveValue` when `isLast` (`operations/bar/grouped/groupedBarFunctions.js:341-344`).
  - `groupedBarToSimpleByTarget` rewrites rect datums/attributes into a simple bar schema (`operations/bar/grouped/groupedBarFunctions.js:233-248`).

**Walkthrough (invented; shared schema template)**

Question:  
“Across facets {F1, F2, F3}, how much larger is the maximum value for subgroup G1 than for subgroup G2?”

Textual explanation (invented):  
“Focusing on subgroup G1, the largest value across {F1, F2, F3} occurs at … with … . Focusing on subgroup G2, the largest value across the same facets occurs at … with … . The difference between these maxima is the final answer.”

Spec (identical schema form across all chart types; only values differ):

```json
{
  "ops": [
    { "op": "filter", "field": "target", "operator": "in", "value": ["F1", "F2", "F3"], "group": "G1" },
    { "op": "findExtremum", "field": "value", "which": "max", "group": "G1" }
  ],
  "ops2": [
    { "op": "filter", "field": "target", "operator": "in", "value": ["F1", "F2", "F3"], "group": "G2" },
    { "op": "findExtremum", "field": "value", "which": "max", "group": "G2" }
  ],
  "last": [
    { "op": "diff", "field": "value", "targetA": "ops_0", "targetB": "ops2_0", "mode": "difference" }
  ],
  "text": {
    "ops": "Within subgroup G1 over {F1, F2, F3}, the maximum is …",
    "ops2": "Within subgroup G2 over {F1, F2, F3}, the maximum is …",
    "last": "The difference between the two subgroup maxima is …"
  }
}
```

Trace (internal branching):
- `filter` with `op.group` triggers grouped-bar chart simplification to a single-subgroup view (`groupedBarFilter` → `groupedBarToSimpleByGroup`) (`operations/bar/grouped/groupedBarFunctions.js:444-455`, `288-339`).
- `findExtremum` then runs either via grouped-bar logic (with optional delegation when data is simplified) and returns a single extremum datum for caching (`operations/bar/grouped/groupedBarFunctions.js:691-773`).
- `last` re-renders a derived compare bar chart from cached results and executes `diff` with the same op schema (executor: `operations/bar/grouped/groupedBarUtil.js:145-171`; dataset builder: `operations/common/lastStageHelpers.js:69-164`).

### 7.4 Simple line

**Component model**
- Marks: one `path.series-line` and `circle.datapoint` elements (`operations/line/simple/simpleLineUtil.js:363-386`).
- Points have `data-id` = x value and `data-value` = y value (`operations/line/simple/simpleLineUtil.js:381-385`).

**Selection targeting**
- `simpleLineRetrieveValue` resolves point IDs via candidates from the datum target and then filters circles by `data-id` (`operations/line/simple/simpleLineFunctions.js:188-196`).

**Execution strategy differences**
- Data semantics are shared and rendering-free (`operations/lineChartOperationFunctions.js:1-21`), then wrapped with line-specific visuals (`operations/line/simple/simpleLineFunctions.js`).
- `last` stage always renders a derived simple bar chart and runs `executeSimpleBarOpsList` (not line ops) (`operations/line/simple/simpleLineUtil.js:232-250`).

**Walkthrough (invented; shared schema template)**

Question:  
“How much larger is the maximum value at time points {T1, T2, T3} than the maximum value at {T4, T5, T6}?”

Textual explanation (invented):  
“Among {T1, T2, T3}, the peak value is … at … . Among {T4, T5, T6}, the peak value is … at … . Subtracting these peaks yields the difference.”

Spec (identical schema form across all chart types; only values differ):

```json
{
  "ops": [
    { "op": "filter", "field": "target", "operator": "in", "value": ["T1", "T2", "T3"], "group": null },
    { "op": "findExtremum", "field": "value", "which": "max", "group": null }
  ],
  "ops2": [
    { "op": "filter", "field": "target", "operator": "in", "value": ["T4", "T5", "T6"], "group": null },
    { "op": "findExtremum", "field": "value", "which": "max", "group": null }
  ],
  "last": [
    { "op": "diff", "field": "value", "targetA": "ops_0", "targetB": "ops2_0", "mode": "difference" }
  ],
  "text": {
    "ops": "Among {T1, T2, T3}, the maximum is …",
    "ops2": "Among {T4, T5, T6}, the maximum is …",
    "last": "The difference between the two maxima is …"
  }
}
```

Trace (internal branching):
- `filter` uses the shared line data predicate (`evalOperator("in", …)`) (`operations/lineChartOperationFunctions.js:90-119`, `255-287`) with a line-specific visualization that may re-render points as bars (`operations/line/simple/simpleLineFunctions.js:997-1227`).
- `findExtremum` uses shared data semantics (`operations/lineChartOperationFunctions.js:325-357`) with line-specific crosshair/label overlays (`operations/line/simple/simpleLineFunctions.js:256-334`).
- `last` always re-renders to a derived simple bar compare chart and executes bar ops (not line ops) (`operations/line/simple/simpleLineUtil.js:232-250`).

### 7.5 Multiple line

**Component model**
- Marks: multiple `path.series-line` (each has `data-series`) and points (`circle.datapoint`) with `data-series` (`operations/line/multiple/multiLineUtil.js:617-626`, `634-657`).
- Rich chart metadata is cached in `chartDataStore` and also attached to `svgNode.__chartInfo` for scale reuse (`operations/line/multiple/multiLineUtil.js:565-578`, `594-597`).

**Selection targeting**
- Many multi-line operations can be scoped by `op.group` (series label). The system implements series isolation via `multipleLineChangeToSimple` and then delegates to simple-line logic (`operations/line/multiple/multiLineFunctions.js:213-248`, `1036-1160`).

**Execution strategy differences**
- `last` again re-renders to simple bar and executes bar ops (`operations/line/multiple/multiLineUtil.js:360-379`).
- Some ops exist but are not wired through the util handler map (sum/sort) (`operations/line/multiple/multiLineUtil.js:26-39` vs `operations/line/multiple/multiLineFunctions.js:811`, `982`).

**Walkthrough (invented; shared schema template)**

Question:  
“Over time points {T1, T2, T3}, how much larger is the maximum value of series S1 than the maximum value of series S2?”

Textual explanation (invented):  
“Within series S1 over {T1, T2, T3}, the peak value is … at … . Within series S2 over the same time points, the peak value is … at … . Subtracting those peaks gives the difference.”

Spec (identical schema form across all chart types; only values differ):

```json
{
  "ops": [
    { "op": "filter", "field": "target", "operator": "in", "value": ["T1", "T2", "T3"], "group": "S1" },
    { "op": "findExtremum", "field": "value", "which": "max", "group": "S1" }
  ],
  "ops2": [
    { "op": "filter", "field": "target", "operator": "in", "value": ["T1", "T2", "T3"], "group": "S2" },
    { "op": "findExtremum", "field": "value", "which": "max", "group": "S2" }
  ],
  "last": [
    { "op": "diff", "field": "value", "targetA": "ops_0", "targetB": "ops2_0", "mode": "difference" }
  ],
  "text": {
    "ops": "Within series S1 over {T1, T2, T3}, the maximum is …",
    "ops2": "Within series S2 over {T1, T2, T3}, the maximum is …",
    "last": "The difference between the two series maxima is …"
  }
}
```

Trace (internal branching):
- For multi-line charts, `op.group` triggers `delegateToSimpleIfGrouped`, which isolates the requested series via `multipleLineChangeToSimple` and then calls the corresponding simple-line op with `group` removed (`operations/line/multiple/multiLineFunctions.js:213-246`, `1036-1160`).
- `last` re-renders the derived simple bar compare chart and runs bar ops over cached IDs (`runMultipleLineOps` at `operations/line/multiple/multiLineUtil.js:360-379`).

---

## 8) Validation and robustness

### 8.1 Schema validation approach

- **Router-level** validation is currently absent: `validateAtomicOpsSpec` returns `null` unconditionally (`router/routerUtil.js:1-4`).
- The **demo UI** implements a partial validator that:
  - Requires object input and at least one list key among `ops`, `opsN`, or `last` (`index.js:23-28`).
  - Validates each op has `.op` and is in a hardcoded allowlist (which includes stale ops/aliases not wired into the runtime) (`index.js:29-34`, `36-53`).

### 8.2 Runtime checks and fallback behaviors

The runtime relies on defensive coding in handlers:
- Unknown operations are warned and treated as no-ops (e.g., `applySimpleBarOperation`) (`operations/bar/simple/simpleBarUtil.js:139-146`).
- Many data ops return empty arrays or `null` on missing data and log warnings (`operations/operationFunctions.js:349-352`, `590-736`).
- `diff` includes extensive selector normalization and fallback matching (ID/target/lookupId + runtime store) (`operations/operationFunctions.js:599-719`).
- Line `retrieveValue` renders a “ghost” point and crosshair even if a datapoint is missing from the DOM, by recomputing scales from data (`operations/line/simple/simpleLineFunctions.js:213-243`).

### 8.3 Defaults / repair behaviors

- Percent-diff repair: if `text.last` mentions “percent” or “%”, `ensurePercentDiffAggregate` mutates `opsSpec.last` diff ops to set `aggregate:"percentage_of_total"` and optional precision (`operations/common/lastStageHelpers.js:54-67`).
- Cache normalization always assigns stable IDs for list results (`operations/bar/common/datumCacheHelpers.js:24-36`).

---

## 9) Limitations and risks (critical, code-grounded)

1. **Key-order dependence for step ordering**: `runOpsSequence` uses `Object.keys(opsSpec)` as step order (`operations/operationUtil.js:660-663`). This makes ordering depend on JSON parse/insertion order; a spec generated/merged by other tools may reorder keys unexpectedly.
2. **Validator/implementation drift**: demo validation allows op names (`set`, `draw`, `get`, `avg`, `min`, `max`) that are not in `OperationType` or handler maps (`index.js:29-34` vs `object/operationType.js:2-16`), increasing the chance of silent no-ops.
3. **`last` semantics are policy, not enforced**: authoring guidelines describe `last` as a “single-step combiner” that references only prior IDs like `ops_*` (`instruction.md:9`, `instruction.md:34`), but runtime can execute multiple ops in `last` like any list (`operations/operationUtil.js:767-784`); this can produce specs whose behavior is hard to predict or narrate consistently.
4. **Global mutable cache (`dataCache`)**: `dataCache` is a module-level object (`util/util.js:8-10`) shared across chart executors; it is reset per run but still global, which can create coupling in multi-chart contexts.
5. **Partial op support by chart type**: multi-line util does not expose `sum`/`sort` even though functions exist (`operations/line/multiple/multiLineUtil.js:26-39` vs `operations/line/multiple/multiLineFunctions.js:811`, `982`).
6. **Visual clutter risk**: many ops draw multiple annotations (crosshairs, guidelines, labels) without an explicit layering or collision system beyond clearing old annotations (`operations/common/annotations.js:6-25`), risking overlap on dense charts.
7. **Performance risk due to full resets**: `runOpsSequence` resets/re-renders the chart on every step transition (`operations/operationUtil.js:740-757` and per-chart `onReset` often calls renderers like `renderSimpleBarChart`, `renderStackedBarChart`, etc.), which can be costly for large datasets.

---

## 10) Paper section blueprint (schema-first narrative with semantics included)

This blueprint is meant to translate `analysis.md` into a CHI/TVCG-ready writeup where the **core contribution is the unified schema** while still being explicit about **execution semantics and state transitions**.

### 10.1 Main-paper subsection plan (claim → evidence → narrative → placement)

#### 10.1.0 Contribution statement + “proof obligations” (what this paper must convince reviewers of)

(a) **Exact claim supported**
The paper’s central technical claim is that a **single, unified JSON program schema** can express step-by-step visual explanations for compositional chart QA across five chart types, while **chart-type differences are isolated to execution/rendering strategies**. The language is credible as a “grammar” because it comes with explicit **operational semantics**: step reset/replay, intra-step dataflow updates, stable caching for cross-step composition, and a deterministic mapping to overlays.

(b) **Evidence (analysis sections + code)**
- analysis.md §0 (unified-schema claim + end-to-end pipeline), §3 (formal schema), §5 (executor/state transitions), §6 (op→overlay mapping), §7 (same-schema walkthroughs); code: `router/router.js:51-94` (`executeAtomicOps` chart-type dispatch without schema change), `operations/operationUtil.js:640-870` (`runOpsSequence` defines step reset/replay), per-chart entrypoints (`operations/bar/simple/simpleBarUtil.js:204-279` `runSimpleBarOps`, `operations/bar/stacked/stackedBarUtil.js:177-247` `runStackedBarOps`, `operations/line/simple/simpleLineUtil.js:207-265` `runSimpleLineOps`, `operations/line/multiple/multiLineUtil.js:340-395` `runMultipleLineOps`), and shared typing (`object/operationType.js:2-16`, `object/valueType.js:1-35`).

(c) **Paragraph-level narrative (draft)**
We contribute a chart-agnostic specification grammar for stepwise visual explanations whose semantics are defined by an interpreter rather than by chart-specific schema variants. The grammar’s top-level structure is constant across chart types, and composition is achieved through stable identifiers and a dedicated `last` combiner stage rather than through branching schemas. We substantiate this claim by (i) a typed schema figure, (ii) an explicit state-transition semantics figure for the executor, and (iii) a multi-panel example where the exact same program runs on different chart types and yields different—but semantically consistent—overlays. With the thesis established, the paper can proceed from motivation to the unified schema and then to semantics/rendering.

(d) **Main vs appendix**
- **Main paper must include**: a 2–3 sentence contribution statement and the three “proof artifacts” (typed schema, state transitions, cross-chart example) because they directly defend the unified-schema claim.
- **Appendix can include**: the exhaustive operation reference and per-chart rendering details.
- **Justification**: reviewers will decide legitimacy/novelty from the schema+semantics+cross-chart evidence; detailed catalogs support auditability but can move out of the main narrative.

#### 10.1.1 Motivation & positioning: why a unified grammar for visual explanations of compositional chart QA?

(a) **Exact claim supported**
The system requires a declarative, LLM-authorable grammar that encodes compositional reasoning as stepwise, inspectable visual states. A single unified schema (not five chart-specific languages) reduces authoring burden and enables consistent explanation structure across charts.

(b) **Evidence (analysis sections + code)**
- analysis.md §0 (end-to-end pipeline + unified-grammar claim), §1 (requirements table), §2 (supported chart types and branching); code: `router/router.js:51-94` (`executeAtomicOps` dispatches one `opsSpec` by chart type), `object/operationType.js:2-16` (single op-name set), `util/util.js:12-51` (`getChartType`).
- analysis.md §5 (stepwise execution semantics); code: `operations/operationUtil.js:640-870` (`runOpsSequence` implements a step navigator with reset/replay semantics).

(c) **Paragraph-level narrative (draft)**
Compositional chart questions require intermediate selections and comparisons that are hard to verify from a single final answer. We therefore treat an explanation as a program over chart states: each step produces a visually inspectable intermediate result that can be navigated forward/backward. To support authoring by an LLM and to scale across multiple chart types without proliferating languages, we design a unified JSON grammar that captures analytic intent (filter, extremum, diff, etc.) while leaving chart-specific mark/scale handling to the executor and renderer.

(d) **Main vs appendix**
- **Main paper must include**: the motivation for a *unified* schema and the “no grammar forking” stance (1–2 paragraphs) plus a high-level pipeline figure (see Fig. 1 in §10.2).
- **Appendix can include**: a deeper design-rationale table (analysis.md §1) if space is tight.
- **Justification**: reviewers will attack novelty/positioning first; the unified-schema claim is the paper’s linchpin and must be stated early, while the full traceability matrix can be appendix material.

#### 10.1.2 System overview (1-page max): from NL reasoning chain to stepwise overlays

(a) **Exact claim supported**
The system operationalizes the grammar end-to-end: an NL reasoning chain is converted into a grammar program, then executed step-by-step with caching and a final combiner stage (`last`) that can visualize derived comparisons.

(b) **Evidence (analysis sections + code)**
- analysis.md §0 (pipeline stages); code: `util/api.js:157-243` (`updateSpecFromExplanation` loads `instruction.md` and requests NL→JSON), `router/router.js:51-65` (`executeAtomicOps` extracts `text` and passes `opsSpec`), `operations/operationUtil.js:640-870` (`runOpsSequence`), `operations/common/lastStageHelpers.js:69-164` (`buildCompareDatasetFromCache`).

(c) **Paragraph-level narrative (draft)**
We implement a pipeline that turns textual reasoning into executable chart operations. The NL-to-spec converter is constrained by an explicit authoring contract (`instruction.md`) that outputs a single JSON object containing one or more ordered op lists plus a narrative `text` layer. At runtime, the router dispatches the program to a chart-specific executor that normalizes data, runs the operation chain for the current step, caches stable intermediate results, and—when encountering the `last` stage—re-renders a derived comparison bar chart to compute and visualize the final combination.

(d) **Main vs appendix**
- **Main paper must include**: a compact pipeline diagram and one paragraph explaining what the program controls (steps + overlays).
- **Appendix can include**: the full NL→spec prompt contract text (selected excerpts from `instruction.md`) and any UI/survey instrumentation details.
- **Justification**: CHI/TVCG readers need enough system context to interpret the grammar, but the paper’s novelty is the grammar+semantics, not the surrounding UI plumbing.

#### 10.1.3 Unified program schema: `ChartOpsProgram` and list-level semantics (`ops`, `ops2`, …, `last`, `text`)

(a) **Exact claim supported**
The grammar has one canonical top-level program schema shared across chart types: a mapping from list keys to operation arrays, plus optional `text`. Step order and replay semantics are defined by a single executor (`runOpsSequence`) that treats each top-level list key as a navigable step.

(b) **Evidence (analysis sections + code)**
- analysis.md §3.1–§3.2 (program schema + sequencing), §5.2–§5.3 (executor semantics); code: `operations/operationUtil.js:660-788` (key ordering, step 0, `onRunOpsList`, `onCache`), `router/router.js:56-65` (extract `text`), `instruction.md:31-35` (`ops/ops2/...` lists + `text` mirror rule, “Single-Sequence per key”).

(c) **Paragraph-level narrative (draft)**
The top-level DSL object defines step granularity: each key (e.g., `ops`, `ops2`) is executed as an independent, human-perceived sequence and shown as a single step in the navigator. This “list-as-step” design avoids cumulative pipelines across keys; each step is replayed from a reset base chart to guarantee interpretability and reversibility. The optional `text` map provides per-step narrative that is displayed alongside the visualization but is not required for execution.

(d) **Main vs appendix**
- **Main paper must include**: a typed definition of `ChartOpsProgram` plus an explanation of list-level semantics (reset/replay, step 0, `last` as combiner).
- **Appendix can include**: edge cases and non-enforced authoring rules (e.g., `text` required by `instruction.md` but not enforced by runtime).
- **Justification**: the paper’s credibility hinges on a formal, unified schema; authoring-rule enforcement details can be deferred.

#### 10.1.4 Operation schema & typing: op objects, selectors, and runtime value types

(a) **Exact claim supported**
All operations share a unified object shape (`{op: string, ...params}`) and operate over a small set of runtime value types (`DatumValue`, `IntervalValue`, `ScalarValue`, `BoolValue`). Selector flexibility (string/object/ID) is a first-class part of the schema, enabling cross-step composition.

(b) **Evidence (analysis sections + code)**
- analysis.md §3.3–§3.4 (op union + per-op fields), Appendix B (op-name set + value types); code: `object/operationType.js:2-16`, `object/valueType.js:1-35`, `operations/runtimeResultStore.js:94-98` (`makeRuntimeKey`), `operations/bar/common/datumCacheHelpers.js:24-36` (stable IDs), `operations/operationFunctions.js:599-719` (selector normalization + runtime ID lookup), `operations/lineChartOperationFunctions.js:144-221` (`sliceForTarget` resolution).

(c) **Paragraph-level narrative (draft)**
Each operation is a small, typed “analytic intent” declaration that the executor interprets against a normalized `DatumValue[]` state. Although the runtime is implemented in plain JavaScript objects, we present the DSL with a JSON-Schema-like typing discipline: op names come from a single enumerated set and each op has a well-defined parameter surface and output type. Crucially, the schema supports referencing via stable IDs (e.g., `ops_0`) and selector objects, allowing later stages (especially `last`) to compose intermediate results without schema changes.

(d) **Main vs appendix**
- **Main paper must include**: the base op object type, the op-name set, and the runtime value types (as a compact type diagram; see Fig. 2 in §10.2).
- **Appendix can include**: full per-op parameter tables and corner-case selector normalization rules.
- **Justification**: main paper needs a concise, formal schema; exhaustive parameterization belongs in appendix for space and readability.

#### 10.1.5 Operation catalog (summary): analytic intent without schema forks

(a) **Exact claim supported**
The system implements a fixed operation inventory whose semantics are consistent across chart types at the data level; chart-type differences appear only in rendering/execution strategies, not in schema variants.

(b) **Evidence (analysis sections + code)**
- analysis.md §4 (full inventory), §2 (chart support caveats); code (data semantics): `operations/operationFunctions.js` (bar), `operations/lineChartOperationFunctions.js:1-21` (line; explicitly “No rendering”), code (dispatch): per-chart handler maps in `operations/bar/simple/simpleBarUtil.js:36-50`, `operations/bar/stacked/stackedBarUtil.js:50-80`, `operations/bar/grouped/groupedBarUtil.js:28-42`, `operations/line/simple/simpleLineUtil.js:31-45`, `operations/line/multiple/multiLineUtil.js:26-39`.

(c) **Paragraph-level narrative (draft)**
We organize the operation set by analytic role—selection (retrieve/filter), extremum/range, ordering (sort/nth), aggregation (sum/average/count), and comparison (compare/diff/compareBool/lagDiff). This catalog is the grammar’s “vocabulary”: each op is chart-agnostic at the schema layer and is interpreted against the same normalized `DatumValue` representation. Implementation differences arise only when rendering those semantics onto different mark structures (e.g., stacked segments vs line points), which we treat as executor/renderer responsibilities rather than schema forks.

(d) **Main vs appendix**
- **Main paper must include**: a compact operation taxonomy + a small table of op names and output types (Table 1 in §10.2).
- **Appendix can include**: the full per-op catalog (analysis.md §4) with detailed parameter constraints, preconditions, and fallback behaviors.
- **Justification**: reviewers expect an overview in the main text but will accept exhaustive op documentation in an appendix.

#### 10.1.6 Execution semantics & state transitions: the “meaning” of the grammar

(a) **Exact claim supported**
The grammar is not just a schema: it has explicit execution semantics defined by (i) per-step reset/replay, (ii) intra-list dataflow updates (`workingData`), (iii) runtime result addressing (`${opKey}_${i}`), and (iv) cross-list caching for `last` via stable IDs.

(b) **Evidence (analysis sections + code)**
- analysis.md §5 (state model + pseudocode + transitions); code: `operations/operationUtil.js:640-870` (`runOpsSequence`), per-chart loops such as `operations/bar/simple/simpleBarUtil.js:148-179` (`executeSimpleBarOpsList`), `operations/runtimeResultStore.js:3-98` (store + lookup), `operations/common/lastStageHelpers.js:69-164` (derived dataset for `last`), and `operations/bar/simple/simpleBarUtil.js:235-268` / `operations/line/simple/simpleLineUtil.js:232-250` (last-stage re-render & execution).

(c) **Paragraph-level narrative (draft)**
We define the grammar’s semantics through a stateful executor. Within a list, each operation consumes the current `workingData` and can either (a) replace it (e.g., `filter`), (b) preserve it while emitting a result (`__keepInput`), or (c) emit scalar-like values (`BoolValue`, `IntervalValue`) without changing the working set. Across lists, the executor intentionally does not accumulate state: each step is replayed from a base reset state, while cross-step composition is achieved explicitly by caching list outputs under stable IDs and executing a final `last` combiner over a derived dataset. This design makes the explanation navigable and makes dependencies explicit in the spec.

(d) **Main vs appendix**
- **Main paper must include**: executor pseudocode + a state-transition figure (Fig. 3 in §10.2) and a crisp definition of the state components (DOM overlays, `workingData`, runtime store, cache).
- **Appendix can include**: full state invariants and additional edge-case behaviors (e.g., missing marks triggering “ghost point” rendering in line charts).
- **Justification**: semantics/state transitions are mandatory for DSL credibility; detailed edge cases can be appendix.

#### 10.1.7 Visual synthesis layer: mapping op results → overlays, and isolating chart-type differences

(a) **Exact claim supported**
Visual outcomes are synthesized from op results via a shared set of annotation primitives and per-chart rendering strategies. Chart-type differences are isolated to operation handlers and adapters (e.g., stacked/grouped/multi-line simplifications), not to the grammar schema.

(b) **Evidence (analysis sections + code)**
- analysis.md §6 (visual primitives + op→effect table), §7 (chart-type behaviors); code (shared): `object/colorPalette.js:18-38` (`OP_COLORS`), `operations/common/annotations.js:6-25` (cleanup), `operations/animationConfig.js:6-102` and `operations/animationHelpers.js:57-78` (guideline/label styles), `operations/line/common/lineRenderHelpers.js:13-89` (crosshair/point highlight), `operations/bar/simple/simpleBarActionPrimitives.js:41-118` (bar highlight/relayout).
- analysis.md §2 and §7 (adapters); code: `operations/bar/stacked/stackedBarFunctions.js:111-174` (`stackedBarToSimpleBar`), `operations/bar/grouped/groupedBarFunctions.js:288-339` (`groupedBarToSimpleByGroup`), `operations/line/multiple/multiLineFunctions.js:213-246` (`delegateToSimpleIfGrouped`) and `1036-1160` (`multipleLineChangeToSimple`).

(c) **Paragraph-level narrative (draft)**
The same operation can produce different visuals because chart structures differ: a “mark” may be a bar, a stacked segment, a line point, or a series subset. We keep the grammar stable by localizing this complexity to rendering: each chart type provides a handler map from op names to implementations that translate semantic results into mark-level highlights, guidelines, and labels. When a chart structure prevents direct targeting (e.g., stacked segments share category IDs), the executor applies chart adapters that temporarily convert the visual structure into a simpler equivalent before applying shared primitives. This preserves a unified schema while allowing chart-appropriate visual explanations.

(d) **Main vs appendix**
- **Main paper must include**: a concise op→overlay mapping (Fig. 4 or Table 2 in §10.2) and a clear statement of “schema unified; rendering differs”.
- **Appendix can include**: per-op rendering details per chart type (the full mapping table and per-op screenshots).
- **Justification**: readers must understand how DSL intent becomes visuals; exhaustive per-op rendering is too large for the main paper.

#### 10.1.8 Worked examples: the same schema across chart types with different rendering outcomes

(a) **Exact claim supported**
A single program schema can be instantiated on different chart types to yield coherent, stepwise explanations while chart-type differences appear only in rendering/adapters. This directly validates the paper’s central positioning.

(b) **Evidence (analysis sections + code)**
- analysis.md §7 (five walkthroughs using an identical schema template); code: unified dispatch `router/router.js:51-94` (`executeAtomicOps`), shared step semantics `operations/operationUtil.js:640-870` (`runOpsSequence`), chart-specific entrypoints that all consume the same `opsSpec` shape (`operations/bar/simple/simpleBarUtil.js:204-279` `runSimpleBarOps`, `operations/bar/stacked/stackedBarUtil.js:177-247` `runStackedBarOps`, `operations/line/simple/simpleLineUtil.js:207-265` `runSimpleLineOps`), and shared `last` combiner dataset builder `operations/common/lastStageHelpers.js:69-164` (`buildCompareDatasetFromCache`).

(c) **Paragraph-level narrative (draft)**
We present a short compositional question whose explanation requires (i) selecting a subset, (ii) finding an extremum, and (iii) computing a difference between two intermediate maxima. The program is written once in the unified schema (two parallel sequences plus a `last` diff), then executed on multiple chart types. The resulting overlays differ appropriately—bars highlight rectangles with horizontal guides, lines highlight points with crosshairs, stacked bars highlight totals or subgroup segments—while the spec’s structure remains unchanged, demonstrating the separation of schema from rendering strategy.

(d) **Main vs appendix**
- **Main paper must include**: a multi-panel figure showing the same schema applied to 2–3 chart types (Fig. 5 in §10.2) and at least one full JSON listing (possibly abbreviated with ellipses for long arrays, but preserving structure).
- **Appendix can include**: the full five-chart-type suite (analysis.md §7) and additional examples per op.
- **Justification**: a cross-chart example is essential evidence for the unified-schema claim; full coverage belongs in appendix.

#### 10.1.9 Validation, robustness, and limitations of the current implementation

(a) **Exact claim supported**
The implementation includes partial validation and many runtime fallbacks, but important constraints (e.g., `last` single-step policy, required `text`) are not enforced; these are documented as limitations and should be framed as either (i) grammar constraints for the paper spec or (ii) authoring guidelines.

(b) **Evidence (analysis sections + code)**
- analysis.md §8 (validation/robustness), §9 (limitations/risks); code: `router/routerUtil.js:1-4` (validator stub), `index.js:23-61` (demo validator drift), `operations/operationFunctions.js:599-719` (selector fallback), `operations/line/simple/simpleLineFunctions.js:213-243` (ghost-point fallback), plus authoring policy in `instruction.md:9`, `instruction.md:31-35`.

(c) **Paragraph-level narrative (draft)**
To make explanations resilient in interactive settings, operation handlers are defensive: missing targets often yield warnings and safe empty outputs, and line charts can synthesize “ghost” marks when the DOM lacks a datapoint. However, several constraints that we would like to claim as part of a clean grammar—such as `text` being required or `last` being a single-step combiner—are currently guidelines rather than enforced invariants. We therefore separate “paper spec” constraints (what authors should produce) from “runtime tolerance” (what the executor will attempt to run), and we discuss where drift currently exists.

(d) **Main vs appendix**
- **Main paper must include**: a short “robustness + limitations” subsection acknowledging enforcement gaps and chart-type support gaps.
- **Appendix can include**: full mismatch lists and additional runtime edge cases.
- **Justification**: DSL reviewers will probe rigor; explicitly scoping enforcement strengthens credibility without derailing the narrative.

### 10.2 Figure and table plan (purpose → panels → example/spec → evidence)

#### Fig. 1 — System pipeline: NL reasoning → unified program → stepwise execution → overlays
- **Purpose**: Establish end-to-end context for how the schema is produced and consumed.
- **Placement**: Main paper (system overview; motivates the grammar section).
- **Panels**:
  - (a) NL reasoning chain + `instruction.md` constraint box.
  - (b) Output `ChartOpsProgram` (keys `ops`, `ops2`, `last`, `text`).
  - (c) Runtime dispatch (`executeAtomicOps` → `run*Ops`) + step UI (`runOpsSequence`).
- **Example/spec to include**: the shared schema template from analysis.md §7.1 (two filtered subsets, `findExtremum`, and `last` `diff`).
- **Evidence**: analysis.md §0 + §5; code: `util/api.js:157-243` (`updateSpecFromExplanation`), `instruction.md:31-35`, `router/router.js:51-94` (`executeAtomicOps`), `operations/operationUtil.js:640-870` (`runOpsSequence`).

#### Fig. 2 — Unified schema figure (typed structure)
- **Purpose**: Make the unified schema claim visually undeniable with a compact type diagram.
- **Placement**: Main paper (central contribution; referenced throughout).
- **Panels**:
  - (a) `ChartOpsProgram` type: `Record<StepKey, Operation[]>` + optional `text`.
  - (b) `OperationBase` + op-name union (`OperationType`) and selector forms.
  - (c) Runtime value types (`DatumValue`, `IntervalValue`, `ScalarValue`, `BoolValue`) and where they flow (working state vs cache).
- **Example/spec to include**: minimal valid spec from analysis.md §3.5 plus one `last`-combiner example (analysis.md §3.6).
- **Evidence**: analysis.md §3; code: `object/operationType.js:2-16`, `object/valueType.js:1-35`, `router/router.js:56-65` (text extraction).

#### Fig. 3 — State transitions across steps (state-aware execution semantics)
- **Purpose**: Define the operational semantics reviewers will demand (what state exists; how it changes per step/op).
- **Placement**: Main paper (semantics are mandatory for DSL credibility).
- **Panels**:
  - (a) Step-level state machine: step 0 render-only → step i reset → execute list → cache.
  - (b) Intra-list dataflow: `workingData` update rules (`__keepInput`, scalar outputs).
  - (c) Cross-list composition: cache → derived compare dataset → `last` execution.
- **Example/spec to include**: the shared schema template from analysis.md §7.1 (so `ops_0`/`ops2_0` appear explicitly).
- **Evidence**: analysis.md §5; code: `operations/operationUtil.js:660-788`, `operations/runtimeResultStore.js:94-98`, `operations/bar/common/datumCacheHelpers.js:24-36`, `operations/common/lastStageHelpers.js:69-164`.

#### Fig. 4 — Rendering layer: mapping operations to overlays (visual synthesis)
- **Purpose**: Show that the DSL is not only data semantics; it deterministically maps to visual primitives.
- **Placement**: Main paper if space permits; otherwise appendix with a smaller “representative overlays” inset in the main paper.
- **Panels** (example-driven rather than exhaustive):
  - (a) `retrieveValue` overlay: highlight mark + label / crosshair.
  - (b) `filter` overlay: threshold line + dim/reflow.
  - (c) `diff` overlay: A/B highlight + guide(s) + bridge/summary.
- **Example/spec to include**: a 3-step snippet: `retrieveValue` then `diff` in `last` (or reuse the §7.1 template and focus on `filter/findExtremum/diff` overlays).
- **Evidence**: analysis.md §6 + §4; code: `object/colorPalette.js:18-38`, `operations/common/annotations.js:6-25`, `operations/bar/simple/simpleBarFunctions.js` (`retrieveValue`, `filter`, `diff`), `operations/line/simple/simpleLineFunctions.js` (`retrieveValue`, `filter`, `diff`), `operations/line/common/lineRenderHelpers.js:13-89`.

#### Fig. 5 — Multi-panel “same schema, different rendering”: apply one program to 2–3 chart types
- **Purpose**: Directly substantiate the paper’s central claim: unified schema; chart differences isolated to execution/rendering.
- **Placement**: Main paper (the key evidentiary figure for the unified-schema claim).
- **Panels**:
  - (a) Simple bar execution of the shared template (step highlight + `last` compare chart).
  - (b) Stacked bar execution of the same template (default stack-total semantics; highlight whole stacks).
  - (c) Simple line execution of the same template (crosshair + point highlight; `last` compare chart).
- **Example/spec to include**: the shared schema template from analysis.md §7.1 (with `group:null` so it is applicable across these chart types without schema edits).
- **Evidence**: analysis.md §7 + §6; code: unified dispatch `router/router.js:51-94` (`executeAtomicOps`), per-chart execution entrypoints (`operations/bar/simple/simpleBarUtil.js:204-279` `runSimpleBarOps`, `operations/bar/stacked/stackedBarUtil.js:177-247` `runStackedBarOps`, `operations/line/simple/simpleLineUtil.js:207-265` `runSimpleLineOps`), representative op renderers (`operations/bar/simple/simpleBarFunctions.js:126-215`, `operations/bar/stacked/stackedBarFunctions.js:382-500`, `operations/line/simple/simpleLineFunctions.js:256-334`), and shared `last` combiner dataset builder `operations/common/lastStageHelpers.js:69-164`.

#### Table 1 — Operation schema summary (name → required/optional fields → output type)
- **Purpose**: Provide a compact “language reference” in the main paper.
- **Placement**: Main paper (fits naturally near §10.1.5).
- **Content**: one row per op in `OperationType` (excluding `stack` if it is not executable), with fields grounded in implementation.
- **Example/spec to include**: reference examples from analysis.md §3.5–§3.6.
- **Evidence**: analysis.md §4 + §3.4; code: `object/operationType.js:2-16`, `object/operationSpec.js`, `operations/operationFunctions.js`, `operations/lineChartOperationFunctions.js`.

#### Table 2 — Chart-type support and strategy matrix (op × chart type: native / delegated / unsupported)
- **Purpose**: Make “same schema, different execution strategy” explicit and auditable.
- **Placement**: Main paper if possible; otherwise appendix with a 3–5 row excerpt in the main paper (covering the ops used in Fig. 5).
- **Content**: rows = ops; cols = five chart types; cells = {native, delegated via simplification, unsupported}.
- **Example/spec to include**: cite the shared template as a row-wise trace example (filter/findExtremum/diff).
- **Evidence**: analysis.md §2 + §4 + §7; code: handler maps in `operations/bar/simple/simpleBarUtil.js:36-50`, `operations/bar/stacked/stackedBarUtil.js:50-80`, `operations/bar/grouped/groupedBarUtil.js:28-42`, `operations/line/simple/simpleLineUtil.js:31-45`, `operations/line/multiple/multiLineUtil.js:26-39`.

### 10.3 Reviewer attack & defense notes (DSL/grammar-specific)

Use these as a checklist to preempt common DSL-paper critiques.

1) **Attack**: “This isn’t a real language; it’s just an API call log.”
- **Preempt**: Put the typed schema (Fig. 2) and explicit operational semantics (Fig. 3) in the main paper; describe evaluation-free data semantics modules that define meaning.
- **Main-paper placement**: §10.1.3–§10.1.6 with Fig. 2–3 (schema + semantics before examples).
- **Where supported**: analysis.md §3 (schema), §5 (semantics); code: `operations/lineChartOperationFunctions.js:1-21` (pure semantics), `operations/operationUtil.js:640-870` (executor), `object/valueType.js:1-35` (typed outputs).

2) **Attack**: “Your schema isn’t unified; you have chart-specific fields like facet/group/series.”
- **Preempt**: Explicitly state that the schema is constant and chart-type differences are isolated to handler maps/adapters; show Fig. 5 and Table 2.
- **Main-paper placement**: §10.1.0 (thesis), §10.1.7–§10.1.8 (rendering + cross-chart example), plus Fig. 5 and Table 2.
- **Where supported**: analysis.md §2 (branching), §3.3 (op base shape), §7 (walkthroughs); code: `router/router.js:74-94` (dispatch), per-chart handler maps (e.g., `operations/line/multiple/multiLineUtil.js:26-39`), adapters (`operations/bar/stacked/stackedBarFunctions.js:111-174`, `operations/line/multiple/multiLineFunctions.js:213-246`).

3) **Attack**: “You never define execution semantics; how does the same JSON produce a visualization?”
- **Preempt**: Include the executor pseudocode and the state transition figure; define step reset/replay and caching as the semantics of list keys and `last`.
- **Main-paper placement**: §10.1.6 with Fig. 3 (state model + executor loop).
- **Where supported**: analysis.md §5.2–§5.3; code: `operations/operationUtil.js:660-788`, `operations/common/lastStageHelpers.js:69-164`.

4) **Attack**: “Rendering is ad hoc; there’s no systematic mapping from ops to overlays.”
- **Preempt**: Provide an op→overlay mapping figure (Fig. 4) and cite shared visual primitives/constants; explain which parts are shared vs chart-specific.
- **Main-paper placement**: §10.1.7 with Fig. 4 (overlay primitives + per-chart renderer strategy).
- **Where supported**: analysis.md §6 + §4; code: `object/colorPalette.js:18-38`, `operations/common/annotations.js:6-25`, `operations/animationHelpers.js:57-78`, `operations/line/common/lineRenderHelpers.js:13-89`, `operations/bar/simple/simpleBarActionPrimitives.js:41-118`.

5) **Attack**: “No validation; specs could be ill-formed or ambiguous—this undermines a ‘grammar’ claim.”
- **Preempt**: Explicitly separate “paper spec constraints” from “runtime tolerance”; list invariants and document which are enforced vs not.
- **Main-paper placement**: §10.1.9 (robustness/limitations) plus a compact invariant list in §10.1.3.
- **Where supported**: analysis.md §8 (validation), §9 (limitations), §3.7 (schema invariants); code: `router/routerUtil.js:1-4` (stub), `operations/operationUtil.js:660-788` (accepts any key order), `instruction.md:31-35` (authoring rules).

6) **Attack**: “The language is too limited; it can’t express real compositional reasoning.”
- **Preempt**: Provide a clear operation taxonomy, show multi-sequence composition via `last`, and present at least one multi-step example; scope limitations explicitly.
- **Main-paper placement**: §10.1.5 (catalog summary) + §10.1.8 (worked example); move full catalog to appendix.
- **Where supported**: analysis.md §4 (inventory), §3.6 (multi-sequence + `last`), §7 (worked examples), §2 (support matrix); code: `operations/common/lastStageHelpers.js:69-164`, `operations/operationFunctions.js` and `operations/lineChartOperationFunctions.js`.

7) **Attack**: “Generalizability is unclear: five chart types only, and your ‘grouped bar’ implementation seems inconsistent.”
- **Preempt**: Treat supported chart types as a scoped design choice; include Table 2; acknowledge the grouped-bar detection/rendering mismatch as a limitation (don’t oversell).
- **Main-paper placement**: §10.1.9 (limitations) + Table 2; keep grouped-bar ambiguity as an explicit caveat.
- **Where supported**: analysis.md §2 (chart types), §9 (limitations), §Open Questions item 2; code: `util/util.js:12-51` (`getChartType`), `util/util.js:470-506` (`renderChart`), `operations/bar/grouped/groupedBarUtil.js:206-210` (facet assumption).

8) **Attack**: “Reproducibility/performance: step resets and key-order dependence make results fragile.”
- **Preempt**: Document key-order dependence as an explicit constraint and justify reset/replay as necessary for interpretability; report performance tradeoffs as limitations.
- **Main-paper placement**: §10.1.6 (justify reset/replay) + §10.1.9 (limitations; key-order dependence and performance).
- **Where supported**: analysis.md §9; code: `operations/operationUtil.js:660-665` (key ordering), per-step reset in `operations/operationUtil.js:740-757`.

9) **Attack**: “This looks like a rebranding of existing chart-animation DSLs (e.g., Gemini/Canis); what is the distinct technical contribution?”
- **Preempt**: Add a short contrast paragraph that frames this DSL as a *state-aware explanation grammar* (data semantics + step navigator + caching + overlay synthesis), not an animation-transition language; support with the schema figure (Fig. 2) and state-transition semantics (Fig. 3).
- **Main-paper placement**: §10.1.1 (positioning) + §10.1.0 (thesis) with explicit pointers to Fig. 2–3.
- **Where supported**: analysis.md §0 (program-as-explanation), §3 (schema), §5 (stateful execution), §6 (overlay mapping); code: `operations/operationUtil.js:640-870` (`runOpsSequence`), `operations/common/lastStageHelpers.js:69-164` (`last` combiner), `operations/lineChartOperationFunctions.js:1-21` (data semantics separated from rendering).

10) **Attack**: “Extensibility is unclear—adding new operations or chart types will require changing the language.”
- **Preempt**: Make extensibility explicit: the top-level `ChartOpsProgram` schema is unchanged; extension occurs by adding an op string in `OperationType`, specifying its params in `OperationSpec`, and wiring chart-specific handlers in per-chart maps; new chart types add a `run<ChartType>Ops` entrypoint and router dispatch case.
- **Main-paper placement**: §10.1.4–§10.1.5 (schema + catalog) with a brief “how to add an op/chart” paragraph; move the full wiring map to Appendix A.
- **Where supported**: analysis.md §3.3–§3.4 (op base shape), §2 (per-chart handler maps), Appendix A.3 (branching without schema forking); code: `object/operationType.js:2-16`, `object/operationSpec.js`, handler maps in `operations/bar/simple/simpleBarUtil.js:36-50` / `operations/line/simple/simpleLineUtil.js:31-45`, and dispatch in `router/router.js:74-94`.

### 10.4 Appendix split (recommended)

- **Appendix A (Language reference)**: full operation inventory with per-op parameter constraints, preconditions/postconditions, and per-chart rendering notes (grounded in analysis.md §4 and §6).
- **Appendix B (Formal schema + invariants)**: JSON-Schema-like definitions from analysis.md §3 plus an explicit list of invariants and the “paper constraints vs runtime tolerance” discussion (analysis.md §3.7, §8, §9).
- **Appendix C (Example suite)**: the 5 chart-type walkthroughs (analysis.md §7) plus additional specs used in figures/tables, ensuring reproducibility.

---

## Open Questions / UNKNOWN (explicit)

The following items remain design/implementation questions that are not fully resolved by static code inspection alone.

1. **Instruction vs runtime contract (enforcement)**: `instruction.md` requires `text` mirroring list keys and frames `last` as a single-step combiner over IDs (`instruction.md:9`, `instruction.md:31-35`), but runtime accepts specs without `text` and does not enforce “single op in last” (`router/routerUtil.js:1-4`, `operations/operationUtil.js:767-788`). For a paper spec, decide whether to (a) formalize these as *grammar constraints* or (b) present them as authoring guidelines with noted deviations.
2. **What “grouped bar” means in practice**: `getChartType` can return `ChartType.GROUPED_BAR` for a non-faceted bar chart with color and `stack:"none"` (`util/util.js:15-43`), and `renderChart` routes this to `renderGroupedBarChart` (`util/util.js:480-493`), but `renderGroupedBarChart` assumes a facet encoding (`spec.encoding.column.field`) (`operations/bar/grouped/groupedBarUtil.js:206-210`). Clarify whether non-faceted grouped bars are intended/unsupported or whether the grouped-bar renderer should be generalized.

---

## Appendix A) File map and call graph

### A.1 Key directories
- `object/`: canonical op names and value types (`object/operationType.js`, `object/operationSpec.js`, `object/valueType.js`).
- `router/`: chart-type dispatch (`router/router.js`) and (stub) validator (`router/routerUtil.js`).
- `operations/`: core executor, shared data ops, per-chart renderers and operation handlers.
- `util/`: chart-type detection, chart render entrypoint, LLM prompting (`util/util.js`, `util/api.js`).

### A.2 Call graph (runtime execution)

```text
executeAtomicOps (router/router.js)
  ├─ getChartType (util/util.js)
  └─ run<ChartType>Ops (operations/**/<chart>Util.js)
       ├─ render<ChartType>Chart (operations/**/<chart>Util.js)
       ├─ normalize data → DatumValue[] (util/util.js or to*DatumValues)
       └─ runOpsSequence (operations/operationUtil.js)
            ├─ onReset (per chart util)
            ├─ onRunOpsList (per chart util)
            │    └─ execute<ChartType>OpsList (per chart util)
            │         ├─ resetRuntimeResults (operations/runtimeResultStore.js)
            │         ├─ apply<ChartType>Operation (per chart util)
            │         │    └─ <ChartType>OpHandler (operations/**/<chart>Functions.js)
            │         │         ├─ data op (operations/operationFunctions.js or operations/lineChartOperationFunctions.js)
            │         │         └─ render overlays (operations/**/ActionPrimitives.js, operations/line/common/lineRenderHelpers.js)
            │         └─ storeRuntimeResult (operations/runtimeResultStore.js)
            └─ onCache (per chart util; stores dataCache for last)
                 ├─ normalizeCachedData (operations/bar/common/datumCacheHelpers.js) or coerceDatumValue (line utils)
                 └─ buildCompareDatasetFromCache (operations/common/lastStageHelpers.js) for last stage
```

### A.3 Files that define “branching but not schema forking”
- Chart dispatch: `router/router.js:74-94`
- Chart detection: `util/util.js:12-51`
- Per-chart op dispatch maps: `operations/bar/simple/simpleBarUtil.js:36-50`, `operations/bar/stacked/stackedBarUtil.js:50-80`, `operations/bar/grouped/groupedBarUtil.js:28-42`, `operations/line/simple/simpleLineUtil.js:31-45`, `operations/line/multiple/multiLineUtil.js:26-39`.

---

## Appendix B) Extracted schemas / templates

### B.1 Canonical op name set (source of truth)

`OperationType` enumerates the canonical operation strings (`object/operationType.js:2-16`):
- `retrieveValue`, `filter`, `findExtremum`, `determineRange`, `compare`, `compareBool`, `sort`, `stack`, `sum`, `average`, `diff`, `lagDiff`, `nth`, `count`

Note: `stack` is present in the enum but not wired into chart handler maps (see §2).

### B.2 Value types (operation outputs)

`DatumValue`, `IntervalValue`, `ScalarValue`, `BoolValue` (`object/valueType.js:1-35`) are the common interchange formats across data ops, caches, and last-stage dataset construction.

### B.3 “Last stage” derived dataset template

The system constructs a derived “comparison bar chart” dataset from cached `DatumValue` results (`operations/common/lastStageHelpers.js:69-164`), preserving stable IDs and optionally overriding axis labels (`axisLabels` meta used by `renderSimpleBarChart` at `operations/bar/simple/simpleBarUtil.js:287-299`).

---

## Supplementary Technical Detail Report (Section 6 refinement)

### 1) Formal schema definitions (TypeScript-like)

```ts
// Top-level program: keys are navigator steps; order is preserved
type StepKey = Exclude<string, 'text'>; // e.g., "ops", "ops2", "last"

interface ChartOpsProgram {
  [stepKey: StepKey]: Operation[] | undefined; // each key is one step; "last" is reserved
  text?: Record<string, string> | { text?: Record<string, string> }; // narration layer
}

// Selector used by target/group/facet/series fields
type Selector =
  | string
  | number
  | {
      id?: string;
      target?: string;
      category?: string;
      group?: string;
      series?: string;
      facet?: string;
      key?: string;
      x?: string | number;
      y?: string | number;
      index?: number;
    };

// Unified operation union; schema is chart-agnostic
type Operation =
  | { op: 'retrieveValue'; field: string; target: Selector; group?: Selector | null }
  | { op: 'filter'; field: string; operator: '==' | '!=' | '>' | '>=' | '<' | '<=' | 'in' | 'not-in' | 'contains' | 'startsWith' | 'endsWith'; value: any; value2?: any; group?: Selector | null }
  | { op: 'findExtremum'; field: string; which?: 'max' | 'min'; group?: Selector | null }
  | { op: 'determineRange'; field: string; group?: Selector | null }
  | { op: 'compare'; field: string; group?: Selector | null; targetA: Selector; targetB: Selector }
  | { op: 'compareBool'; field: string; group?: Selector | null; targetA: Selector; targetB: Selector; operator: '>' | '<' | '>=' | '<=' | '==' | '!=' }
  | { op: 'sort'; field: string; order?: 'asc' | 'desc'; group?: Selector | null }
  | { op: 'sum'; field: string; group?: Selector | null }
  | { op: 'average'; field: string; group?: Selector | null }
  | { op: 'diff'; field: string; group?: Selector | null; targetA: Selector; targetB: Selector; mode?: 'difference' | 'ratio' | 'percentage_of_total'; scale?: string | null; precision?: number | null; percent?: boolean; targetName?: string | null }
  | { op: 'lagDiff'; field: string; orderField?: string | null; order?: 'asc' | 'desc'; group?: Selector | null; absolute?: boolean }
  | { op: 'nth'; field?: string; n: number | number[]; from?: 'left' | 'right'; groupBy?: string }
  | { op: 'count'; group?: Selector | null }
  | { op: 'stack' }; // present in OperationType; not wired to executors

// Runtime value layer (for caches/last-stage)
type DatumValue = { category: string; measure: string; target: string; group: string | null; value: number; id: string; lookupId?: string; name?: string; [k: string]: any };
type IntervalValue = { start: number; end: number };
type ScalarValue = { value: number };
type BoolValue = { value: boolean };
```
Sources: `object/operationType.js`, `object/operationSpec.js`, selector normalization in `operations/operationFunctions.js:599-622`, runtime values in `object/valueType.js`, cache coercion in `operations/bar/common/datumCacheHelpers.js`.

### 2) Chart Adapter strategy (polymorphism)
- Unified schema, per-chart executors: `executeAtomicOps` dispatches the same `ChartOpsProgram` to chart-specific runners (`router/router.js:74-94`) that use op-dispatch maps keyed by the same `op` strings (`operations/bar/simple/simpleBarUtil.js:36-50`; stacked/grouped maps nearby; line maps in `operations/line/*/*Util.js`).
- Stacked Bar → Simple Bar (`stackedBarToSimpleBar` in `operations/bar/stacked/stackedBarFunctions.js:111-173`): after selecting a subset, non-target stacks fade out; remaining rects are re-datumed to the simple-bar schema (`target := key`, `value := segment height`, `id := key`), y-scale is recomputed, and axes update so simple-bar render primitives can run unchanged.
- Grouped Bar → Simple Bar (two adapters in `operations/bar/grouped/groupedBarFunctions.js:210-339`):
  - `groupedBarToSimpleByTarget`: keep one facet, drop others, re-datum rects to `{target: seriesKey, group: seriesKey, value, id}`, retick x-axis to series keys.
  - `groupedBarToSimpleByGroup`: keep one series across facets, re-datum rects to `{target: facetValue, group: seriesKey, value, id}`, recenter geometry.
- Effect: the grammar stays chart-agnostic; polymorphism lives in the executor layer via adapters that normalize chart shape to the simpler bar schema, letting shared operations/renderers execute without schema forks.

### 3) `last` step mechanism (derived datasets)
- Caching per list: after each non-`last` list, `runOpsSequence` calls `onCache(opKey, result)` with `opKey` like `ops`, `ops2`; chart runners normalize outputs to `DatumValue[]` with stable IDs `${opKey}_${idx}` (`normalizeCachedData` in `operations/bar/common/datumCacheHelpers.js`; line equivalent in `operations/line/simple/simpleLineUtil.js:47-82`). Scalars/intervals/bools are stored as singleton arrays.
- Runtime store during a list: each op result is also stored under `${opKey}_${index}` for intra-list lookups (`operations/runtimeResultStore.js:94-98`).
- Derived comparison dataset: when executing `last`, runners gather cached `DatumValue` results, harmonize category/measure, and emit `{ compareData, specOpts }` via `buildCompareDatasetFromCache` (`operations/common/lastStageHelpers.js:69-164`). Stable IDs (e.g., `ops_0`, `ops2_0`) and humanized labels are preserved.
- Rendering `last`: runners rebuild a simple-bar spec from the derived dataset (`buildSimpleBarSpec` + `renderChartWithFade` in `operations/bar/simple/simpleBarUtil.js:230-268`; similar in line util) and then execute the `last` ops on that chart, enabling comparisons across earlier steps because every prior output is materialized with stable IDs.

### 4) Execution semantics: Reset & Replay
- Stepwise loop: `runOpsSequence` adds a render-only step 0, then iterates `opKeys = Object.keys(opsSpec)` in insertion order as steps 1..N (`operations/operationUtil.js:660-706`). For each step:
  1) `onReset` re-renders the base chart (skipped for `last`), clearing prior overlays (`operations/operationUtil.js:703-738`; chart-specific renders in each util).
  2) Navigator/text overlays are rebound to the fresh SVG.
  3) The ops list executes sequentially via `onRunOpsList`, updating per-step `workingData` and `runtimeResultStore` (`operations/bar/simple/simpleBarUtil.js:148-179` pattern).
  4) Non-`last` results cache via `onCache`; `last` instead swaps in the derived compare chart.
- Reset & replay rationale: overlays/DOM mutations are non-accumulative; rerendering each step guarantees deterministic geometry and avoids compounded visual state. Formal transition: `(base chart) → execute list → cache → reset`, with `last` replacing the base chart by the derived comparison chart before its own ops run.
