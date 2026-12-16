export function capitalizeFirst(text: string): string {
  const value = (text || '').trim();
  if (!value) return '';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function lowerFirst(text: string): string {
  const value = (text || '').trim();
  if (!value) return '';
  // Do not lowercase proper nouns or the pronoun "I".
  if (/^I(\b|')/.test(value)) return value;
  return value.charAt(0).toLowerCase() + value.slice(1);
}

export function titleCase(input: string): string {
  const small = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to']);
  const words = (input || '').trim().split(/\s+/).filter(Boolean);
  return words
    .map((word, index) => (index > 0 && index < words.length - 1 && small.has(word.toLowerCase()) ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ');
}

export function wordCount(text: string): number {
  const matches = (text || '').trim().match(/\S+/g);
  return matches ? matches.length : 0;
}

export function clampWords(text: string, maxWords: number): string {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return words.slice(0, maxWords).join(' ') + '…';
}
