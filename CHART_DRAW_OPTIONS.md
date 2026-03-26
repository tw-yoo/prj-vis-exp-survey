# JSON OpsSpec 작성 가이드 (차트 위에 “그려지는” 모든 동작)

이 문서는 `survey/data/opsSpec/op_*.json`을 쓰는 사람을 위한 **실전 작성법**입니다.  
목표: 자연어 질문 → opsSpec JSON → 차트 위에서 하이라이트/주석/재배치가 순차적으로 그려짐.

지원 차트: simple bar, stacked bar, grouped bar, simple line, multiple line.

---

## 1. 가장 빠른 작성 순서
1) **차트 스펙**을 정한다: `survey/data/vlSpec/ch_*.json`.
2) **연산 리스트**를 만든다: `ops`, 필요한 경우 `ops2`, …, `last`.
3) **사람용 설명**을 쓴다: `text` 객체에 `ops` 키와 동일한 키로 작성.
4) 필요하면 **상태 저장/불러오기**(`save`/`load`)로 여러 상태를 비교한다.
5) 최종 결론을 깔끔히 만들려면 **요약 보드에 올릴 값만 `emit`** 하고, `last`에서 계산한다.

예시(최솟값 찾기):
```json
{
  "ops": [ { "op": "findExtremum", "field": "metres", "which": "min" } ],
  "text": { "ops": "막대 중 가장 작은 값은 Cima di Posta 2235m이다." }
}
```

---

## 2. 꼭 지켜야 할 규칙
- **최상위 키**: `ops`, `ops2`, `ops3`, …(시퀀스) + `last`(선택) + `text`(필수).
- **ID 자동 생성**: 각 시퀀스의 i번째 결과는 `ops_0`, `ops2_0`처럼 자동 ID를 가짐. `last`에서 `targetA/B`로 참조.
- **`emit` ID**: `emit`을 쓰면 `id`가 **`last`에서 직접 참조하는 안정적인 키**가 된다(예: `"targetA": "sum_baseline"`).
- **`text`는 사람 설명**: 실행 절차가 아니라 **데이터가 말하는 내용**을 짧게 적는다. 키 이름은 시퀀스 키와 정확히 맞춰야 함.
- **chartIndex**: 다중 스냅샷을 띄워둔 경우, `chartIndex: 1`처럼 지정하면 그 인덱스의 차트에만 op가 적용된다(0부터 시작).

---

## 3. 핵심 개념 간단 정리
- `field`: 계산할 값(대개 측정값/y축). 파생 결과는 보통 `"value"`로 다룸.
- `target`: 어디를 찍을지(카테고리나 시점). bar는 x축 라벨, line은 날짜/연도 등.
- `group`: 시리즈 라벨(legend 값). 필드명이 아니라 **실제 라벨 값**이어야 함(예: "Romanian", "MSFT").

---

## 4. 자주 쓰는 오퍼레이션(짧은 예시 포함)
- `retrieveValue` — 한 항목 강조  
  `{ "op": "retrieveValue", "field": "Year", "target": "1913", "group": "Romanian" }`
- `filter` — 조건 걸기  
  `{ "op": "filter", "field": "rating", "operator": ">=", "value": 70 }`
- `findExtremum` — 최대/최소 찾기  
  `{ "op": "findExtremum", "field": "metres", "which": "min" }`
- `determineRange` — min~max 범위  
  `{ "op": "determineRange", "field": "sales" }`
- `compare` — A vs B 중 큰/작은 쪽  
  `{ "op": "compare", "field": "rating", "targetA": "KOR", "targetB": "JPN", "which": "max" }`
- `compareBool` — A ? B (>, <, == 등)  
  `{ "op": "compareBool", "field": "rating", "targetA": "ops_0", "targetB": "ops2_0", "operator": ">" }`
- `sort` — 정렬 후 재배치  
  `{ "op": "sort", "field": "value", "order": "desc" }`
- `sum` / `average` / `count` — 집계  
  `{ "op": "sum", "field": "Population" }`
- `diff` — 차이/비율/퍼센트  
  ```json
  { "op": "diff", "field": "value", "targetA": "ops_0", "targetB": "ops2_0", "mode": "ratio", "precision": 2 }
  ```
  - 옵션: `signed`, `precision`, `aggregate:"percentage_of_total"`, `mode:"ratio"`, `scale`/`percent`
  - `targetA/targetB`는 문자열 배열도 가능(합산 후 비교)
- `lagDiff` — 인접 시점 변화량  
  `{ "op": "lagDiff", "field": "Average audience share (m)", "orderField": "Year" }`
- `nth` — n번째(또는 여러 개) 선택  
  `{ "op": "nth", "n": [2,5], "from": "right" }`
- `save` — 현재 SVG 상태를 이름으로 저장  
  `{ "op": "save", "id": "v1" }`
- `load` — 초기화 또는 스냅샷 불러오기  
  ```json
  { "op": "load", "id": "new" }                          // 초기 Vega-Lite로 리셋
  { "op": "load", "id": "v1" }                           // 스냅샷 1개
  { "op": "load", "id": ["v1","v2"], "orientation": "horizontal" } // 스냅샷 여러 개
  ```
  - ID 배열이면 0,1,2,… 순서로 렌더됨. 이후 op에서 `chartIndex`로 각 차트를 지정.
- `emit` — `last` 요약 보드에 올릴 “결과 1개” 저장  
  ```json
  { "op": "emit", "id": "sum_baseline", "label": "원본 합" }
  ```
  - `emit`을 한 번이라도 쓰면, `last`는 **기본적으로 emit된 값들만** 모아서 요약 차트를 만든다(권장 동작).
  - 그래서 `last`에서는 `ops_0` 같은 자동 ID 대신, 보통 `emit`의 `id`(예: `"sum_baseline"`)를 직접 참조하는 것을 권장한다.
  - `id`는 필수이며, `last`에서 `"sum_baseline"`처럼 직접 참조한다.
  - 앞 단계 결과가 배열이면 `index`로 고를 수 있다(기본 0): `{ "op":"emit","id":"x","index":0 }`
  - `chartIndex`를 쓴 연산 직후라면 `emit`에도 같은 `chartIndex`를 적는 것을 권장한다.

---

## 5. 여러 스냅샷을 한 화면에서 조작하기 (필수 패턴)
1) 저장: `{ "op": "save", "id": "v1" }`
2) 여러 개 불러오기: `{ "op": "load", "id": ["v1","v2","v3"], "orientation": "vertical" }`
3) 각 차트를 인덱스로 지정해 조작:
```json
{ "op": "retrieveValue", "field": "value", "target": "USA", "chartIndex": 1 }
{ "op": "filter", "field": "year", "operator": ">=", "value": 2000, "chartIndex": 2 }
```
4) 여러 상태를 “숫자 결론”으로 요약하려면 `emit` → `last` 패턴:
```json
{ "op": "sum", "field": "value", "chartIndex": 0 }
{ "op": "emit", "id": "v0_total", "label": "상태0 총합", "chartIndex": 0 }
```
- `chartIndex`가 없으면 기본(첫 번째/단일) 차트가 대상입니다.

---

## 6. 차트 타입별 한 줄 가이드
- **Simple bar**: 카테고리별 단일 시리즈. 대부분의 op 지원.
- **Stacked bar**: `group` = 스택 세그먼트 라벨. 스택 합/세그먼트별 비교 모두 가능.
- **Grouped bar**: `target` = facet(묶음) 라벨, `group` = 그룹(legend) 라벨. dual 대상 비교 시 `{category, series}` 형태 사용.
- **Simple line**: `target` = x축 시점. `lagDiff`로 변화량 생성 후 `findExtremum` 같은 패턴 유용.
- **Multiple line**: `group` = 시리즈 라벨. `{category, series}`로 정확히 지정하면 혼선을 줄일 수 있음. 필요한 경우 `chartIndex`로 여러 스냅샷을 분리 조작.

---

## 7. 차트 타입별 예시 (실제 스펙 기반)

### 7.1 Simple Bar — `data/test/spec/bar_simple_ver.json` (country vs rating)
- 필드: `country`(nominal), `rating`(quantitative)
- 간단 조회: USA 값 강조
```json
{
  "ops": [
    { "op": "retrieveValue", "field": "country", "target": "USA" }
  ],
  "text": { "ops": "USA 막대를 강조하고 rating=53을 읽는다." }
}
```
- 순위 & 차이: 최고값 vs 최저값 비교(시퀀스를 나눠서 값 2개를 만든 뒤 `last`에서 계산)
```json
{
  "ops": [
    { "op": "findExtremum", "field": "rating", "which": "max" }
  ],
  "ops2": [
    { "op": "findExtremum", "field": "rating", "which": "min" }
  ],
  "last": [
    { "op": "diff", "field": "value", "targetA": "ops_0", "targetB": "ops2_0", "signed": true }
  ],
  "text": {
    "ops": "rating이 가장 큰 나라(예: NLD 76)를 찾는다.",
    "ops2": "rating이 가장 작은 나라(예: JPN 42)를 찾는다.",
    "last": "두 값의 차이를 표시한다."
  }
}
```
- `emit` + `last`(권장): “요약 보드에 올릴 값”만 선별해서 결론 계산
```json
{
  "ops": [
    { "op": "findExtremum", "field": "rating", "which": "max" },
    { "op": "emit", "id": "max_rating", "label": "최고 rating" }
  ],
  "ops2": [
    { "op": "findExtremum", "field": "rating", "which": "min" },
    { "op": "emit", "id": "min_rating", "label": "최저 rating" }
  ],
  "last": [
    { "op": "diff", "field": "value", "targetA": "max_rating", "targetB": "min_rating", "signed": true }
  ],
  "text": {
    "ops": "최고 rating 값을 찾고 요약 보드에 저장한다.",
    "ops2": "최저 rating 값을 찾고 요약 보드에 저장한다.",
    "last": "요약 보드에서 최고-최저 차이를 계산한다."
  }
}
```
- 정렬+Nth: 3번째로 높은 나라 찾기
```json
{
  "ops": [
    { "op": "sort", "field": "rating", "order": "desc" },
    { "op": "nth", "n": 3, "from": "left" }
  ],
  "text": { "ops": "rating 내림차순 정렬 후 3위를 강조한다." }
}
```

### 7.2 Stacked Bar — `data/test/spec/bar_stacked_ver.json` (month vs weather count)
- 필드: `month`(nominal), `weather`(nominal, stack), `count`(quantitative)
- 특정 세그먼트 값: 1월 sun
```json
{
  "ops": [
    { "op": "retrieveValue", "field": "month", "target": "1", "group": "sun" }
  ],
  "text": { "ops": "1월 sun 세그먼트를 강조해 count=33을 읽는다." }
}
```
- 세그먼트별 극값: rain 중 최대 달 찾기
```json
{
  "ops": [
    { "op": "findExtremum", "field": "count", "which": "max", "group": "rain" }
  ],
  "text": { "ops": "rain 세그먼트에서 가장 많은 달을 찾는다." }
}
```
- 전체 합 대비 특정 달 비중: 1월 전체 vs 2월 전체
```json
{
  "ops": [
    { "op": "filter", "field": "month", "operator": "in", "value": ["1","2"] },
    { "op": "sum", "field": "count" }
  ],
  "ops2": [
    { "op": "retrieveValue", "field": "month", "target": "1" }
  ],
  "last": [
    { "op": "diff", "field": "value", "targetA": "ops2_0", "targetB": "ops_1", "aggregate": "percentage_of_total", "precision": 1 }
  ],
  "text": {
    "ops": "1·2월 스택 총합을 구한다.",
    "ops2": "1월 스택 합을 가져온다.",
    "last": "1월 합이 전체(1·2월)에서 차지하는 비중을 계산한다."
  }
}
```

### 7.3 Grouped Bar — `data/test/spec/bar_grouped_ver.json` (facet=age, group=gender, value=people)
- 필드: `age`(facet), `gender`(group), `people`(sum)
- facet 내 비교: 0세 남/여 차이
```json
{
  "ops": [
    {
      "op": "diff",
      "field": "people",
      "targetA": { "category": "0", "series": "Male" },
      "targetB": { "category": "0", "series": "Female" },
      "signed": true
    }
  ],
  "text": { "ops": "0세에서 남녀 인구 차이를 계산해 표시한다." }
}
```
- 전체 극값: 어떤 age facet이 가장 많은지
```json
{
  "ops": [
    { "op": "findExtremum", "field": "value", "which": "max" }
  ],
  "text": { "ops": "모든 age facet 중 총합이 가장 큰 구간을 찾는다." }
}
```
- 두 facet 비교: 5세 vs 10세 합계 차이
```json
{
  "ops": [
    { "op": "filter", "field": "age", "operator": "in", "value": ["5","10"] },
    { "op": "sum", "field": "people" }
  ],
  "ops2": [
    { "op": "retrieveValue", "field": "age", "target": "5" }
  ],
  "ops3": [
    { "op": "retrieveValue", "field": "age", "target": "10" }
  ],
  "last": [
    { "op": "diff", "field": "value", "targetA": "ops2_0", "targetB": "ops3_0", "signed": true }
  ],
  "text": {
    "ops": "5·10세 구간만 남기고 총합을 계산한다.",
    "ops2": "5세 총합을 읽는다.",
    "ops3": "10세 총합을 읽는다.",
    "last": "두 구간 총합 차이를 계산한다."
  }
}
```

### 7.4 Simple Line — `data/test/spec/line_simple.json` (year vs research_and_development_expenditure)
- 필드: `year`(temporal), `research_and_development_expenditure`(value)
- 특정 연도 값: 1995-01-01
```json
{
  "ops": [
    { "op": "retrieveValue", "field": "year", "target": "1995-01-01" }
  ],
  "text": { "ops": "1995년 R&D 지출(1366.56)을 강조한다." }
}
```
- 증가분 최대 찾기: lagDiff → 양수만 → 최대
```json
{
  "ops": [
    { "op": "lagDiff", "field": "research_and_development_expenditure", "orderField": "year" },
    { "op": "filter", "field": "value", "operator": ">", "value": 0 },
    { "op": "findExtremum", "field": "value", "which": "max" }
  ],
  "text": { "ops": "연도별 증가량만 남기고, 가장 크게 뛴 해를 찾는다." }
}
```
- 범위: 전체 min~max 범위 표시
```json
{
  "ops": [
    { "op": "determineRange", "field": "research_and_development_expenditure" }
  ],
  "text": { "ops": "전체 시계열의 최소~최대 지출 범위를 보여준다." }
}
```

### 7.5 Multiple Line — `data/test/spec/line_multiple.json` (date vs price, symbol)
- 필드: `date`(temporal), `price`(quantitative), `symbol`(group)
- 같은 날짜 비교: 2000-01-01 MSFT vs AMZN
```json
{
  "ops": [
    {
      "op": "compare",
      "field": "price",
      "targetA": { "category": "2000-01-01", "series": "MSFT" },
      "targetB": { "category": "2000-01-01", "series": "AMZN" },
      "which": "max"
    }
  ],
  "text": { "ops": "2000-01-01에 MSFT(39.81)와 AMZN(64.56)을 비교해 더 큰 값을 강조한다." }
}
```
- 시리즈별 증가량 비교: MSFT 라인만 필터 후 lagDiff
```json
{
  "ops": [
    { "op": "filter", "field": "date", "operator": ">=", "value": "2000-01-01", "group": "MSFT" },
    { "op": "lagDiff", "field": "price", "orderField": "date", "group": "MSFT" },
    { "op": "findExtremum", "field": "value", "which": "max" }
  ],
  "text": { "ops": "MSFT의 날짜 순 변화량 중 가장 큰 상승 구간을 찾는다." }
}
```
- 두 시리즈 차이(비율): 2000-03-01 AMZN vs AAPL
```json
{
  "ops": [
    {
      "op": "diff",
      "field": "price",
      "targetA": { "category": "2000-03-01", "series": "AMZN" },
      "targetB": { "category": "2000-03-01", "series": "AAPL" },
      "mode": "ratio",
      "precision": 3
    }
  ],
  "text": { "ops": "2000-03-01에 AMZN(67)과 AAPL(33.95) 비율을 계산해 표시한다." }
}
```

---

## 8. 여러 스냅샷 + chartIndex 조합 예시

### 8.1 Simple Bar: 상태 3개 저장 후 가로 비교
```json
{
  "ops": [
    { "op": "save", "id": "v1" },
    { "op": "filter", "field": "country", "operator": "in", "value": ["USA","NLD","AUS"] },
    { "op": "save", "id": "v2" },
    { "op": "sort", "field": "rating", "order": "desc" },
    { "op": "save", "id": "v3" },
    { "op": "load", "id": ["v1","v2","v3"], "orientation": "horizontal" }
  ],
  "ops2": [
    { "op": "retrieveValue", "field": "country", "target": "USA", "chartIndex": 1 },
    { "op": "retrieveValue", "field": "country", "target": "NLD", "chartIndex": 2 }
  ],
  "text": {
    "ops": "원본 / 상위 3개 필터 / 정렬 상태를 저장해 가로로 배치한다.",
    "ops2": "두 번째 상태에서 USA, 세 번째 상태에서 NLD 값을 강조한다."
  }
}
```

### 8.2 Grouped Bar: 초기 vs 필터 상태 비교
```json
{
  "ops": [
    { "op": "save", "id": "baseline" },
    { "op": "filter", "field": "age", "operator": "in", "value": ["0","5","10"] },
    { "op": "save", "id": "filtered" },
    { "op": "load", "id": ["baseline","filtered"], "orientation": "vertical" }
  ],
  "ops2": [
    { "op": "findExtremum", "field": "value", "which": "max", "chartIndex": 0 },
    { "op": "emit", "id": "baseline_max", "label": "원본 최대", "chartIndex": 0 },
    { "op": "findExtremum", "field": "value", "which": "max", "chartIndex": 1 },
    { "op": "emit", "id": "filtered_max", "label": "필터 최대", "chartIndex": 1 }
  ],
  "last": [
    { "op": "compareBool", "field": "value", "targetA": "filtered_max", "targetB": "baseline_max", "operator": ">" }
  ],
  "text": {
    "ops": "원본과 0/5/10세 필터 상태를 세로로 쌓아 보여준다.",
    "ops2": "각 상태에서 최대값을 찾고 요약 보드에 저장한다.",
    "last": "요약 보드에서 필터 후 최대값이 원본보다 큰지 비교한다."
  }
}
```

### 8.3 Multiple Line: 원본 vs 최근 구간
```json
{
  "ops": [
    { "op": "save", "id": "msft_all" },
    { "op": "filter", "field": "date", "operator": ">=", "value": "2007-01-01", "group": "MSFT" },
    { "op": "save", "id": "msft_recent" },
    { "op": "load", "id": ["msft_all","msft_recent"] }
  ],
  "ops2": [
    { "op": "lagDiff", "field": "price", "orderField": "date", "chartIndex": 0 },
    { "op": "lagDiff", "field": "price", "orderField": "date", "chartIndex": 1 },
    { "op": "findExtremum", "field": "value", "which": "max", "chartIndex": 1 }
  ],
  "text": {
    "ops": "MSFT 전체 구간과 최근 구간만 필터한 뷰를 두 개로 나눈다.",
    "ops2": "각 뷰의 변화량을 계산하고, 최근 구간 최대 상승을 강조한다."
  }
}
```

### 8.4 Stacked Bar: 비/맑음 시나리오 비교
```json
{
  "ops": [
    { "op": "save", "id": "all" },
    { "op": "filter", "field": "weather", "operator": "in", "value": ["rain","drizzle"] },
    { "op": "save", "id": "wet" },
    { "op": "filter", "field": "weather", "operator": "==", "value": "sun" },
    { "op": "save", "id": "sunny" },
    { "op": "load", "id": ["all","wet","sunny"], "orientation": "horizontal" }
  ],
  "ops2": [
    { "op": "sum", "field": "count", "chartIndex": 1 },
    { "op": "emit", "id": "wet_total", "label": "wet 총합", "chartIndex": 1 },
    { "op": "sum", "field": "count", "chartIndex": 2 },
    { "op": "emit", "id": "sunny_total", "label": "sunny 총합", "chartIndex": 2 }
  ],
  "last": [
    { "op": "compare", "field": "value", "targetA": "wet_total", "targetB": "sunny_total", "which": "max" }
  ],
  "text": {
    "ops": "전체/비 포함/맑음만 상태를 저장해 가로 배치한다.",
    "ops2": "비 포함(wet)과 맑음(sunny) 총합을 각각 구해 요약 보드에 저장한다.",
    "last": "두 합 중 더 큰 쪽을 강조한다."
  }
}
```

---

## 9. 자주 하는 실수와 예방 팁
- `group`에는 **필드명 말고 라벨 값**을 넣기(legend에 보이는 값).
- `text` 키 누락/불일치 금지: 존재하는 시퀀스(`ops`, `ops2`, `last` 등)에만 맞춰 작성.
- 여러 스냅샷 후 op 실행 시 **chartIndex** 확인(0부터 시작).
- `diff` 퍼센트: `aggregate:"percentage_of_total"` 또는 `mode:"ratio"+percent/scale` 중 하나만 사용.
- `nth`에 배열을 쓰면 한 번에 여러 순위를 꺼낼 수 있음(추가 sort 불필요).
