// Small helpers shared by server and client code. Keep this file free of Node-only imports.

/** Label of a chapter version saved when a write was interrupted before finalizing. */
export const INTERRUPTED_DRAFT_LABEL = 'Interrupted draft';

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function wordCount(text: string): number {
  if (!text) return 0;
  const matches = text.trim().match(/\S+/g);
  return matches ? matches.length : 0;
}

export function clampWords(text: string, maxWords: number): string {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return words.slice(0, maxWords).join(' ') + '…';
}

/**
 * Returns the exact final `count` words of `text`, preserving the original
 * whitespace and punctuation. Used for the prose handoff block in Stage 2.
 */
export function takeTailWords(text: string, count: number): string {
  if (!text) return '';
  const matches = Array.from(text.matchAll(/\S+\s*/g));
  if (matches.length <= count) return text.trim();
  const start = matches[matches.length - count].index ?? 0;
  return text.slice(start).trim();
}

export function safeJsonParse<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export function slugify(input: string): string {
  return (
    input
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'novel'
  );
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(Math.round(value || 0));
}

export function formatCost(value: number): string {
  if (!value) return '$0.00';
  if (value < 0.01) return '<$0.01';
  return '$' + value.toFixed(2);
}

export function escapeXml(input: string): string {
  return (input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function titleCase(input: string): string {
  return (input || '')
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function truncate(text: string, max = 160): string {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, max - 1).trimEnd() + '…';
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Date.now() - then;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(iso);
}

/** Remove an accidental markdown chapter heading that a model may prepend. */
export function normalizeChapterProse(raw: string): string {
  let text = (raw || '').replace(/\r\n/g, '\n').trim();
  text = text.replace(/^```(?:markdown|md|text)?\s*\n/i, '').replace(/\n```\s*$/i, '');
  text = text.replace(/^(?:#+\s*)?(?:Chapter|CHAPTER)\s+(\d+)\s*[:\-–—]?\s*[^\n]*\n+/i, (match, num) => {
    // Only strip when the heading does not start the actual prose on the same line.
    return match.trim().length < 140 ? '' : match;
  });
  text = text.replace(/^\*{2,3}\s*Chapter\s+\d+[^*\n]*\*{2,3}\s*\n+/i, '');
  return text.trim();
}

/** Split prose into paragraphs for export formats. */
export function splitParagraphs(text: string): string[] {
  return (text || '')
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\n+/g, ' ').trim())
    .filter(Boolean);
}

export function stripMarkdown(text: string): string {
  return (text || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/_(.+?)_/g, '$1')
    .replace(/`(.+?)`/g, '$1')
    .replace(/^>\s?/gm, '')
    .replace(/^[-*]\s+/gm, '• ')
    .trim();
}
