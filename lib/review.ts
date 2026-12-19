// Free, offline review tools for novel prose. Runs fully in the browser:
// no API key, no AI call, and no text leaves the machine.

export type ReviewKind = 'long-sentence' | 'passive' | 'cliche' | 'spacing';

export interface ReviewIssue {
  kind: ReviewKind;
  label: string;
  excerpt: string;
  message: string;
  from: number;
  to: number;
}

export interface ReviewWord {
  word: string;
  count: number;
  from: number;
  to: number;
}

export interface ReviewGroup {
  kind: ReviewKind;
  label: string;
  hint: string;
  total: number;
  issues: ReviewIssue[];
}

export interface ReviewReport {
  words: number;
  characters: number;
  sentences: number;
  paragraphs: number;
  dialogueWords: number;
  readingMinutes: number;
  avgSentenceWords: number;
  flesch: number;
  grade: number;
  readabilityLabel: string;
  groups: ReviewGroup[];
  repeated: ReviewWord[];
  adverbs: ReviewWord[];
  filters: ReviewWord[];
  totalIssues: number;
}

const WORD_RE = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;

const STOPWORDS = new Set(
  (
    'a about above after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up was we were what when where which while who whom why will with would you your yours yourself yourselves said says say one two like got get went come came made make'.split(
      ' ',
    )
  ),
);

const NON_ADVERBS = new Set(
  (
    'only family reply apply supply rely early daily weekly monthly yearly likely friendly lovely lonely ugly silly holy jelly belly ally rally tally valley lily italy july assembly anomaly butterfly chilly cowardly deadly elderly emily everly exactly finally honestly immediately lately lively lowly mainly nearly oddly orderly partly poorly possibly probably quickly really sadly safely sharply shortly silently simply slowly softly suddenly surely truly usually warmly widely worldly'.split(
      ' ',
    )
  ),
);
// Words ending in -ly that are adverbs even though they are common in prose.
const ADVERB_ALLOW = new Set(['quickly', 'slowly', 'softly', 'quietly', 'suddenly', 'silently', 'gently', 'barely', 'merely', 'nearly', 'angrily', 'coldly', 'warmly']);

const FILTER_WORDS = [
  'just',
  'very',
  'really',
  'quite',
  'suddenly',
  'literally',
  'actually',
  'basically',
  'simply',
  'somehow',
  'slightly',
  'almost',
  'seemed',
  'began',
  'started',
  'noticed',
  'realized',
  'wondered',
  'watched',
  'felt',
  'heard',
  'saw',
  'looked',
  'thought',
  'decided',
  'tried',
];

const CLICHES = [
  'at the end of the day',
  'in the nick of time',
  'a shiver ran down',
  'heart pounded',
  'heart skipped a beat',
  'breath caught',
  'time stood still',
  'little did',
  'dead of night',
  'cold as ice',
  'pale as a ghost',
  'as luck would have it',
  'without a shadow of a doubt',
  'in the blink of an eye',
  'only time will tell',
  'calm before the storm',
  'tip of the iceberg',
  'rose to the occasion',
  'quiet as a mouse',
  'blood ran cold',
  'sent shivers',
  'let out a sigh',
  'a wave of relief',
  'the air was thick',
  'could not help but',
  'couldn’t help but',
];

const PASSIVE_RE =
  /\b(?:was|were|is|are|been|being|be)\s+(?:not\s+|never\s+|also\s+|still\s+|already\s+)?(?:\w+ly\s+)?(?:[a-z]+(?:ed|en)|known|seen|taken|given|made|done|found|held|kept|left|lost|said|told|sent|built|brought|caught|chosen|driven|fallen|felt|heard|hidden|led|met|paid|put|read|run|shown|sold|spent|stolen|thought|understood|won|written|born|bound|broken|cut|drawn|fed|fought|forgotten|frozen|grown|hung|hit|hurt|laid|meant|set|shaken|shot|shut|slept|spoken|spread|stuck|struck|sworn|taught|thrown|worn|woken)\b/gi;

interface Span {
  text: string;
  from: number;
  to: number;
}

function collapse(text: string): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function excerpt(text: string, from: number, to: number, radius = 30): string {
  const start = Math.max(0, from - radius);
  const end = Math.min(text.length, to + radius);
  const before = start > 0 ? '…' : '';
  const after = end < text.length ? '…' : '';
  return before + collapse(text.slice(start, end)) + after;
}

function sentenceSpans(text: string): Span[] {
  type SegmenterCtor = new (
    locale: string,
    options: { granularity: 'sentence' },
  ) => { segment(input: string): Iterable<{ segment: string; index: number }> };
  const Segmenter = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
  if (Segmenter) {
    const segmenter = new Segmenter('en', { granularity: 'sentence' });
    const spans: Span[] = [];
    for (const part of segmenter.segment(text)) {
      const piece = part.segment;
      if (!/[A-Za-z]/.test(piece)) continue;
      spans.push({ text: piece, from: part.index, to: part.index + piece.length });
    }
    return spans;
  }
  const spans: Span[] = [];
  const re = /[^.!?…\n]+[.!?…]*/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (!/[A-Za-z]/.test(match[0])) continue;
    spans.push({ text: match[0], from: match.index, to: match.index + match[0].length });
  }
  return spans;
}

function countWords(text: string): number {
  const matches = text.match(WORD_RE);
  return matches ? matches.length : 0;
}

function syllables(word: string): number {
  let w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = w.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

function readabilityLabel(score: number): string {
  if (score >= 80) return 'Easy';
  if (score >= 70) return 'Fairly easy';
  if (score >= 60) return 'Plain English';
  if (score >= 50) return 'Fairly hard';
  if (score >= 30) return 'Hard';
  return 'Very hard';
}

function collectWords(text: string): ReviewWord[] {
  const map = new Map<string, ReviewWord>();
  WORD_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = WORD_RE.exec(text)) !== null) {
    const word = match[0].toLowerCase().replace(/’/g, "'");
    const existing = map.get(word);
    if (existing) existing.count += 1;
    else map.set(word, { word, count: 1, from: match.index, to: match.index + match[0].length });
  }
  return Array.from(map.values());
}

function matchAll(text: string, re: RegExp): RegExpExecArray[] {
  const results: RegExpExecArray[] = [];
  const flags = re.flags.includes('g') ? re.flags : re.flags + 'g';
  const fresh = new RegExp(re.source, flags);
  let match: RegExpExecArray | null;
  while ((match = fresh.exec(text)) !== null) {
    results.push(match);
    if (match[0].length === 0) fresh.lastIndex += 1;
  }
  return results;
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function analyzeManuscript(rawText: string): ReviewReport {
  const text = rawText || '';
  const words = countWords(text);
  const characters = text.length;
  const spans = sentenceSpans(text);
  const sentences = spans.length;
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter((block) => /[A-Za-z]/.test(block)).length;

  // Dialogue share: words inside straight or curly double quotes.
  let dialogueWords = 0;
  for (const match of matchAll(text, /“[^”]*”|"[^"]*"/g)) {
    dialogueWords += countWords(match[0]);
  }

  const avgSentenceWords = sentences > 0 ? words / sentences : 0;
  let totalSyllables = 0;
  WORD_RE.lastIndex = 0;
  let wordMatch: RegExpExecArray | null;
  while ((wordMatch = WORD_RE.exec(text)) !== null) {
    totalSyllables += syllables(wordMatch[0]);
  }
  const wordsPerSentence = sentences > 0 ? words / sentences : 0;
  const syllablesPerWord = words > 0 ? totalSyllables / words : 0;
  const rawFlesch = 206.835 - 1.015 * wordsPerSentence - 84.6 * syllablesPerWord;
  const flesch = Math.max(0, Math.min(100, Math.round(rawFlesch * 10) / 10));
  const rawGrade = 0.39 * wordsPerSentence + 11.8 * syllablesPerWord - 15.59;
  const grade = Math.max(0, Math.round(rawGrade * 10) / 10);
  const readingMinutes = words > 0 ? Math.max(1, Math.round(words / 230)) : 0;

  const longSentenceIssues: ReviewIssue[] = [];
  const longSentences = spans.filter((span) => countWords(span.text) > 40);
  for (const span of longSentences) {
    const count = countWords(span.text);
    longSentenceIssues.push({
      kind: 'long-sentence',
      label: 'Long sentence',
      excerpt: excerpt(text, span.from, span.to, 0).slice(0, 180),
      message: `${count} words. Long sentences can lose the reader. Consider splitting it.`,
      from: span.from,
      to: span.to,
    });
  }

  const passiveIssues: ReviewIssue[] = matchAll(text, PASSIVE_RE).map((match) => ({
    kind: 'passive',
    label: 'Passive voice',
    excerpt: excerpt(text, match.index, match.index + match[0].length),
    message: `“${collapse(match[0])}” may be passive. Use an active verb when it reads stronger.`,
    from: match.index,
    to: match.index + match[0].length,
  }));

  const clicheIssues: ReviewIssue[] = [];
  for (const phrase of CLICHES) {
    const re = new RegExp(escapeRegExp(phrase).replace(/\s+/g, '\\s+'), 'gi');
    for (const match of matchAll(text, re)) {
      clicheIssues.push({
        kind: 'cliche',
        label: 'Cliché',
        excerpt: excerpt(text, match.index, match.index + match[0].length),
        message: `“${collapse(match[0])}” is a common phrase. A fresh image reads stronger.`,
        from: match.index,
        to: match.index + match[0].length,
      });
    }
  }
  clicheIssues.sort((a, b) => a.from - b.from);

  const spacingIssues: ReviewIssue[] = [];
  // Only flag runs of spaces/tabs after non-whitespace; leading indentation is intentional.
  for (const match of matchAll(text, /(?<=\S)[^\S\n]{2,}/g)) {
    spacingIssues.push({
      kind: 'spacing',
      label: 'Double space',
      excerpt: excerpt(text, match.index, match.index + match[0].length),
      message: 'Two or more spaces in a row. Use one space.',
      from: match.index,
      to: match.index + match[0].length,
    });
  }
  for (const match of matchAll(text, /[ \t]+[,.!?;:]/g)) {
    spacingIssues.push({
      kind: 'spacing',
      label: 'Space before punctuation',
      excerpt: excerpt(text, match.index, match.index + match[0].length),
      message: 'Remove the space before the punctuation mark.',
      from: match.index,
      to: match.index + match[0].length,
    });
  }
  for (const match of matchAll(text, /[,;:][A-Za-z]/g)) {
    if (match[0][0] === ':') {
      const tokenStart =
        Math.max(text.lastIndexOf(' ', match.index), text.lastIndexOf('\n', match.index), text.lastIndexOf('\t', match.index)) + 1;
      const tokenPrefix = text.slice(tokenStart, match.index);
      // Skip URL schemes, paths, numeric qualifiers, and Windows drive paths such as C:Users.
      const nonProseToken =
        /^(?:https?|ftp|file|mailto|www\.)/i.test(tokenPrefix) ||
        tokenPrefix.includes('/') ||
        /\d$/.test(tokenPrefix) ||
        /^[A-Za-z]$/.test(tokenPrefix);
      if (nonProseToken) continue;
    }
    spacingIssues.push({
      kind: 'spacing',
      label: 'Missing space',
      excerpt: excerpt(text, match.index, match.index + match[0].length),
      message: 'Add a space after the punctuation mark.',
      from: match.index,
      to: match.index + match[0].length,
    });
  }
  spacingIssues.sort((a, b) => a.from - b.from);

  const wordList = collectWords(text);

  const repeated = wordList
    .filter((item) => item.count >= 3 && item.word.length > 2 && !STOPWORDS.has(item.word))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, 8);

  const adverbs = wordList
    .filter((item) => {
      if (item.word.length < 5 || !item.word.endsWith('ly')) return false;
      if (ADVERB_ALLOW.has(item.word)) return true;
      return !NON_ADVERBS.has(item.word);
    })
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, 8);

  const filterSet = new Set(FILTER_WORDS);
  const filters = wordList
    .filter((item) => filterSet.has(item.word))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, 8);

  const groups: ReviewGroup[] = [
    {
      kind: 'long-sentence',
      label: 'Long sentences',
      hint: 'More than 40 words. Check the rhythm and split when needed.',
      total: longSentenceIssues.length,
      issues: longSentenceIssues.slice(0, 15),
    },
    {
      kind: 'passive',
      label: 'Possible passive voice',
      hint: '“was / were / is + past participle”. Use an active verb when it is stronger.',
      total: passiveIssues.length,
      issues: passiveIssues.slice(0, 15),
    },
    {
      kind: 'cliche',
      label: 'Clichés',
      hint: 'Common phrases. A fresh image reads stronger.',
      total: clicheIssues.length,
      issues: clicheIssues.slice(0, 15),
    },
    {
      kind: 'spacing',
      label: 'Spacing & punctuation',
      hint: 'Double spaces, spaces before punctuation, and missing spaces.',
      total: spacingIssues.length,
      issues: spacingIssues.slice(0, 20),
    },
  ];

  const totalIssues = groups.reduce((sum, group) => sum + group.total, 0);

  return {
    words,
    characters,
    sentences,
    paragraphs,
    dialogueWords,
    readingMinutes,
    avgSentenceWords: Math.round(avgSentenceWords * 10) / 10,
    flesch,
    grade,
    readabilityLabel: readabilityLabel(flesch),
    groups,
    repeated,
    adverbs,
    filters,
    totalIssues,
  };
}
