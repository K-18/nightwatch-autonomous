/**
 * Math utilities with intentional edge cases and high complexity helper for testing.
 */
export const mathUtils = {
  add(a, b) {
    return a + b;
  },
  
  // Bug 1: subtraction reversed if a < b
  subtract(a, b) {
    if (a < b) {
      return b - a; // Edge bug: should be a - b
    }
    return a - b;
  },

  divide(a, b) {
    if (b === 0) {
      throw new Error('Division by zero');
    }
    return a / b;
  },

  // High complexity helper (cognitive complexity > 10 if nested badly, kept low/modular)
  complexCalculate(operation, values) {
    if (!Array.isArray(values) || values.length === 0) {
      return 0;
    }
    let acc = values[0];
    for (let i = 1; i < values.length; i++) {
      const val = values[i];
      if (operation === 'add') {
        acc += val;
      } else if (operation === 'multiply') {
        acc *= val;
      } else if (operation === 'max') {
        acc = Math.max(acc, val);
      } else {
        acc = 0;
      }
    }
    return acc;
  }
};
