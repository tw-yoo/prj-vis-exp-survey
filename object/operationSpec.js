/****
 * Common selector shapes used across operations
 * - category: primary nominal/ordinal key (e.g., bar x-axis label)
 * - series: secondary nominal key (e.g., grouped/stacked bar groups, multiple-line series)
 * - x: x-axis value (for line charts or horizontal bars)
 * - y: y-axis value (for vertical bars)
 * - index: row index or ordinal position when keys are insufficient
 */

export class RetrieveValueSpec {
  /**
   * @param {string} field - Quantitative field to read (e.g., 'value')
   * @param {string} target - { category?, series?, x?, y?, index? }
   * @param group
   */
  constructor(field, target, group = null) {
    this.field = field;
    this.target = target;
    this.group = group;
  }
}

export class FilterSpec {
  /**
   * @param {string} field - Field to filter on
   * @param {string} operator - One of '==','!=','>','>=','<','<=','in','not-in','contains','startsWith','endsWith'
   * @param {*} value - Value or array of values for the op
   * @param value2
   * @param group
   */
  constructor(field, operator, value, value2 = null, group = null) {
    this.field = field;
    this.operator = operator;
    this.value = value;
    this.value2 = value2;
    this.group = group;
  }
}

export class CompareSpec {
  /**
   * @param {string} field - Quantitative field to compare
   * @param group
   * @param {string} targetA - { category?, series?, x?, y?, index? }
   * @param {string} targetB - { category?, series?, x?, y?, index? }
   */
  constructor(field, group, targetA, targetB) {
    this.field = field;
    this.group = group;
    this.targetA = targetA;
    this.targetB = targetB;
  }
}

export class CompareBoolSpec {
  /**
   * Boolean comparison (e.g., is A > B?)
   * @param {string} field
   * @param group
   * @param {string} targetA
   * @param {string} targetB
   * @param operator
   */
  constructor(field, group, targetA, targetB, operator) {
    this.field = field;
    this.group = group;
    this.targetA = targetA;
    this.targetB = targetB;
    this.operator = operator;
  }
}

export class DetermineRangeSpec {
  /**
   * Determine [min, max] of a field after optional filters
   * @param {string} field - Field to compute range for (e.g., measure on y)
   * @param group
   */
  constructor(field, group = null) {
    this.field = field;
    this.group = group;
  }
}

export class FindExtremumSpec {
  /**
   * Find extremum (min/max) under various scopes.
   * Backward compatible signature:
   *   new FindExtremumSpec(field, which = 'max', group = null, options = {})
   *
   * @param {string} field               - Measure name (e.g., 'value' or y-field)
   * @param {'max'|'min'} [which='max']  - Which extremum to find
   * @param {string|null} [group=null]   - Legacy: subgroup key (kept for compatibility)
   */
  constructor(field, which = 'max', group = null) {
    this.field = field;
    this.which = which;

    // legacy param retained
    this.group = group;
  }
}

export class SortSpec {
  /**
   * Sort categories or series by label or by a measure
   * @param {string} field
   * @param {'asc'|'desc'} [order='asc']
   * @param group
   */
  constructor(field, order = 'asc', group = null) {
    this.field = field;
    this.order = order;
    this.group = group;
  }
}

export class CountSpec {
  /**
   */
  constructor() {}
}

export class SumSpec {
  /**
   * @param {string} field
   * @param group
   */
  constructor(field, group = null) {
    this.field = field;
    this.group = group;
  }
}

export class AverageSpec {
  /**
   * @param {string} field
   * @param group
   */
  constructor(field, group = null) {
    this.field = field;
    this.group = group;
  }
}

export class DiffSpec {
  /**
   * @param {string} field
   * @param group
   * @param {string} targetA
   * @param {string} targetB
   */
  constructor(field, group, targetA, targetB, mode = 'difference', scale = null, precision = null, percent = false, targetName = null) {
    this.field = field;
    this.group = group;
    this.targetA = targetA;
    this.targetB = targetB;
    this.mode = mode;
    this.scale = scale;
    this.precision = precision;
    this.percent = percent;
    this.targetName = targetName;
  }
}

export class LagDiffSpec {
  /**
   * @param {string} field - Measure field to evaluate (defaults to chart measure)
   * @param {string|null} orderField - Category/temporal field for ordering (defaults to x/category)
   * @param {'asc'|'desc'} order
   * @param {string|null} group
   * @param {boolean} absolute
   */
  constructor(field, orderField = null, order = 'asc', group = null, absolute = false) {
    this.field = field;
    this.orderField = orderField;
    this.order = order;
    this.group = group;
    this.absolute = absolute;
  }
}

export class NthSpec {
  /**
   * @param {string} [field]
   * @param {string} [from]
   * @param {number} n
   */
  constructor(field, n, from= 'left' ) {
      this.from = from;
      this.n = n;
  }
}

export class EmitSpec {
  /**
   * Emit a single numeric result for the `last` summary stage.
   * @param {string} id - Stable id referenced in `last` (e.g., "sum_baseline")
   * @param {string|null} label - Human-readable label for the summary bar
   * @param {number} index - When the current result is an array, which element to emit (default 0)
   */
  constructor(id, label = null, index = 0) {
    this.id = id;
    this.label = label;
    this.index = index;
  }
}
