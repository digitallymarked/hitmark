export const REVIEWER_COLORS = Object.freeze({
  blue: '#1d4ed8', violet: '#6d28d9', teal: '#0f766e', green: '#15803d',
  orange: '#c2410c', pink: '#be185d', amber: '#a16207', slate: '#334155',
});
export const OWNER_COLOR = '#dc2626';

export function initials(name) {
  const words = name.trim().split(/\s+/);
  const letters = words.length > 1 ? [...words[0]][0] + [...words.at(-1)][0] : words[0];
  return [...letters.toUpperCase()].slice(0, 2).join('') || '?';
}

export function validIdentity(name, color) {
  return typeof name === 'string' && name.length >= 1 && name.length <= 80 && name === name.trim()
    && typeof color === 'string' && Object.hasOwn(REVIEWER_COLORS, color);
}
