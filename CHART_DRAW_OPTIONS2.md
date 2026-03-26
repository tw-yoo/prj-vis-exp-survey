# `op: "draw"` 가이드라인 (시각적 효과 단위 액션)

## 0) 결론부터: 이제 `op:"draw"`가 ChartOps JSON에서 동작합니다

- `OperationType.DRAW` 추가 + 모든 차트 util(simple/stacked/grouped bar, simple/multiple line)에 `draw` 핸들러 연결 완료.
- 이 문서의 예시 JSON을 그대로 넣으면 실행됩니다(실패 시 Unsupported operation 메시지 없음).

---

## 1) `draw`를 왜 별도 op로 분리하려는가

현재 구조는 `retrieveValue`, `compare`, `diff` 같은 op가 **(1) 데이터 계산 + (2) draw(하이라이트/주석)** 를 같이 합니다.  
질문에서 원하는 방향은:
- “계산 op”는 계산만 하고,
- “draw op”는 차트 위 시각적 효과만 담당

이렇게 분리하면:
- 재사용성↑ (여러 op에서 같은 하이라이트/가이드라인/라벨)
- 코드 가독성↑ (각 함수가 ‘무슨 효과를 그리는지’가 명확)
- 설문/설명 설계가 쉬움 (같은 결론을 여러 스타일로 표현 가능)

---

## 2) `draw` JSON 스펙(현재 구현 기준)

### 2.1 기본 형태
```json
{
  "op": "draw",
  "action": "<액션이름>",
  "chartIndex": 0,
  "select": { "by": "key", "keys": ["..."], "mark": "rect" },
  "style": { "color": "#ef4444", "opacity": 1, "strokeWidth": 2, "dash": "4 4" },
  "duration": 400
}
```

### 2.2 “무엇을” 대상으로 할지: `select`
차트마다 mark 구조가 달라서, `draw`에는 “대상 선택”을 별도로 넣는 것을 권장합니다.

지원 `select` 모드:
- `by:"key"`: DOM mark의 `data-id`/`data-target`/`id` 등을 키로 선택
  ```json
  { "by": "key", "keys": ["USA","NLD"], "mark": "rect" }
  ```
- `by:"targetGroup"`: (stacked/grouped bar)처럼 “카테고리+그룹”이 필요한 경우
  ```json
  { "by": "targetGroup", "target": "1", "group": "sun", "mark": "rect" }
  ```
- `by:"targetSeries"`: (multiple line)처럼 “x값+시리즈”가 필요한 경우
  ```json
  { "by": "targetSeries", "target": "2000-01-01", "series": "MSFT", "mark": "circle.datapoint" }
  ```

팁:
- bar/line 모두 `data-id`, `data-target`를 이미 쓰고 있으므로(`operations/common/markAccessors.js`) 이 값으로 대부분 선택 가능합니다.
- multiple line의 series는 점에 `data-series`, 라인에 `data-series`가 있습니다. (`mark`: `circle.datapoint` 또는 `path.series-line`)

---

## 3) 액션 카탈로그(현재 구현 기준)

여기서는 “이미 존재하는 단위 함수”를 기준으로 `draw.action` 후보를 정리합니다.
실제 구현 시에는 `draw.action -> (함수 호출)` 매핑 테이블만 추가하면 됩니다.

### 3.1 공통
- `clear` / `clearAnnotations`: annotation 제거
- `highlight` / `highlightMarks`: 선택한 mark의 색/opacity 변경(막대/점 모두 가능)
- `dim` / `dimExcept`: 선택 제외 dim 처리
- `label` / `labelMarks`: 선택한 mark 근처에 텍스트 추가(기본: `data-value`)
- `valueGuideline` / `guideline` / `threshold`: `value` 위치에 기준선(막대 차트의 스케일 기반)
  - 입력: `value`는 `op.value` 또는 `style.value`
- `centerGuideline`: 선택한 mark의 “자기 값(value)” 위치에 기준선(= `valueGuideline`을 여러 번 호출하는 합성 액션)
- `diffBridge` / `bridge`: `selectA`와 `selectB`를 브릿지로 연결
- `highlightTopN` / `topN`: 선택한 집합에서 상위 N개만 강조하고 나머지를 희미하게
  - 입력: `n` (숫자), `style.opacity`로 나머지 투명도 조절
- `reorder` / `reorderByIds`: `sortedIds` 순서대로 rect 위치 재배치(정렬된 결과를 시각적으로 반영)
- `addText` / `text`: 차트 위 임의 위치에 텍스트 추가(기본 중앙 상단)

### 3.2 Line 계열
- `crosshair` / `crosshairAt`: 선택한 point 중심에 crosshair
- `highlightPoint` / `highlightPointAt`: 선택 point를 “라인 스타일”로 강조(white stroke 등)
- `ghostPoint` / `ghostPointAt`: 선택 point 위치에 ghost point 생성
- `pointLabel` / `labelPoint` / `labelPointAt`: 선택 point에 라벨(텍스트는 `op.text` 또는 `style.text`)
- `highlightPath` / `path`: 선택한 line path 강조(`mark:"path.series-line"` + `by:"targetSeries"`에서 `series`로 선택)

---

## 4) 차트 타입별 예시(5개 차트 타입, 바로 실행 가능)

아래 예시는 “각 차트에서 draw가 커버해야 하는 대표 케이스”를 하나씩 포함합니다.  
각 예시는 제공된 Vega-Lite spec 파일을 기준으로 `field/target/group/series` 값을 맞춰놨습니다.

아래 JSON은 `index.html`의 ops 실행기에 그대로 넣어서 테스트할 수 있습니다.

---

### 4.1 Simple Bar (`data/test/spec/bar_simple_ver.json`)
목표 A: “USA 막대 강조 + 값 라벨 + rating=70 기준선”
```json
{
  "ops": [
    { "op": "draw", "action": "clear" },
    { "op": "draw", "action": "highlight", "select": { "by": "key", "keys": ["USA"], "mark": "rect" }, "style": { "color": "#ef4444" } },
    { "op": "draw", "action": "label", "select": { "by": "key", "keys": ["USA"], "mark": "rect" }, "style": { "color": "#111" } },
    { "op": "draw", "action": "valueGuideline", "value": 70, "style": { "color": "#111" } }
  ],
  "text": { "ops": "USA를 강조하고 값 라벨을 붙인 뒤, rating=70 기준선을 그린다." }
}
```

목표 B: “상위 3개 막대만 남기고 나머지 dim + 정렬 반영”
```json
{
  "ops": [
    { "op": "sort", "field": "rating", "order": "desc" },
    { "op": "draw", "action": "reorder", "select": { "by": "key", "keys": ["USA","NLD","AUS","KOR","JPN"] }, "sortedIds": ["NLD","AUS","USA","KOR","JPN"] },
    { "op": "draw", "action": "highlightTopN", "select": { "by": "key", "keys": ["NLD","AUS","USA","KOR","JPN"], "mark": "rect" }, "n": 3, "style": { "opacity": 0.2, "color": "#f59e0b" } },
    { "op": "draw", "action": "label", "select": { "by": "key", "keys": ["NLD","AUS","USA"], "mark": "rect" }, "style": { "color": "#111" } }
  ]
}
```

---

### 4.2 Stacked Bar (`data/test/spec/bar_stacked_ver.json`)
목표: “1월 sun 세그먼트만 강조 + 라벨”
```json
{
  "ops": [
    { "op": "draw", "action": "clear" },
    {
      "op": "draw",
      "action": "highlight",
      "select": { "by": "targetGroup", "target": "1", "group": "sun", "mark": "rect" },
      "style": { "color": "#f97316" }
    },
    {
      "op": "draw",
      "action": "label",
      "select": { "by": "targetGroup", "target": "1", "group": "sun", "mark": "rect" },
      "style": { "color": "#111" }
    }
  ],
  "text": { "ops": "1월 sun 세그먼트를 강조하고 count 값을 표시한다." }
}
```

---

### 4.3 Grouped Bar (`data/test/spec/bar_grouped_ver.json`)
목표: “age=0에서 Male과 Female을 각각 다른 색으로 강조 + diff 브릿지”
```json
{
  "ops": [
    { "op": "draw", "action": "clear" },
    {
      "op": "draw",
      "action": "highlight",
      "select": { "by": "targetGroup", "target": "0", "group": "Male", "mark": "rect" },
      "style": { "color": "#3b82f6" }
    },
    {
      "op": "draw",
      "action": "highlight",
      "select": { "by": "targetGroup", "target": "0", "group": "Female", "mark": "rect" },
      "style": { "color": "#ef4444" }
    },
    {
      "op": "draw",
      "action": "diffBridge",
      "selectA": { "by": "targetGroup", "target": "0", "group": "Male", "mark": "rect" },
      "selectB": { "by": "targetGroup", "target": "0", "group": "Female", "mark": "rect" },
      "style": { "color": "#111", "label": "Diff" }
    }
  ],
  "text": { "ops": "0세에서 남/여 막대를 각각 강조하고 두 값 차이를 브릿지로 연결한다." }
}
```

---

### 4.4 Simple Line (`data/test/spec/line_simple.json`)
목표: “1995-01-01 포인트에 crosshair + 포인트 강조 + 라벨”
```json
{
  "ops": [
    { "op": "draw", "action": "clear" },
    {
      "op": "draw",
      "action": "crosshair",
      "select": { "by": "key", "keys": ["1995-01-01"], "mark": "circle.datapoint" },
      "style": { "color": "#3b82f6" }
    },
    {
      "op": "draw",
      "action": "highlightPoint",
      "select": { "by": "key", "keys": ["1995-01-01"], "mark": "circle.datapoint" },
      "style": { "color": "#3b82f6" }
    },
    {
      "op": "draw",
      "action": "labelPoint",
      "select": { "by": "key", "keys": ["1995-01-01"], "mark": "circle.datapoint" },
      "text": "1995: 1366.56",
      "style": { "color": "#111" }
    }
  ],
  "text": { "ops": "1995-01-01 지점에 교차선/강조/라벨을 표시한다." }
}
```

---

### 4.5 Multiple Line (`data/test/spec/line_multiple.json`)
목표: “2000-01-01의 MSFT 포인트만 선택해서 강조 + crosshair + 라인 강조”
```json
{
  "ops": [
    { "op": "draw", "action": "clear" },
    {
      "op": "draw",
      "action": "crosshair",
      "select": { "by": "targetSeries", "target": "2000-01-01", "series": "MSFT", "mark": "circle.datapoint" },
      "style": { "color": "#10b981" }
    },
    {
      "op": "draw",
      "action": "highlightPoint",
      "select": { "by": "targetSeries", "target": "2000-01-01", "series": "MSFT", "mark": "circle.datapoint" },
      "style": { "color": "#10b981" }
    },
    {
      "op": "draw",
      "action": "highlightPath",
      "select": { "by": "targetSeries", "series": "MSFT", "mark": "path.series-line" },
      "style": { "color": "#10b981", "strokeWidth": 3 }
    }
  ],
  "text": { "ops": "2000-01-01의 MSFT 포인트를 강조하고 crosshair를 그린다. 동시에 MSFT 라인을 강조한다." }
}
```

---

## 5) 다중 스냅샷(load) + chartIndex에서의 draw 테스트 케이스

목표: `load`로 2개 상태를 나란히 띄우고, 각각 다른 draw를 적용한다.

```json
{
  "ops": [
    { "op": "save", "id": "v1" },
    { "op": "filter", "field": "country", "operator": "in", "value": ["USA","NLD","AUS"] },
    { "op": "save", "id": "v2" },
    { "op": "load", "id": ["v1","v2"], "orientation": "horizontal" },

    { "op": "draw", "action": "highlightMarks", "chartIndex": 0, "select": { "by": "key", "keys": ["USA"], "mark": "rect" }, "style": { "color": "#ef4444" } },
    { "op": "draw", "action": "highlightMarks", "chartIndex": 1, "select": { "by": "key", "keys": ["NLD"], "mark": "rect" }, "style": { "color": "#3b82f6" } }
  ],
  "text": { "ops": "원본/필터 상태를 나란히 띄우고, 각 뷰에서 다른 막대를 강조한다." }
}
```

---

## 6) 구현 로드맵(원하면 내가 바로 코드로 적용 가능)

이 문서의 0~5 섹션 내용은 이미 구현되어 있습니다.
