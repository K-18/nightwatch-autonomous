/**
 * String parser with intentional edge cases.
 */
export const stringParser = {
  capitalize(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1);
  },

  // Bug 2: returns empty string when input has whitespace only instead of trimmed
  parseWords(str) {
    if (!str) return [];
    if (str.trim() === '') {
      return ['']; // Bug: should return []
    }
    return str.trim().split(/\s+/);
  },

  slugify(str) {
    if (!str) return '';
    return str
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }
};
