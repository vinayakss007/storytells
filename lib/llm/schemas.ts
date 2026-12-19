import { z } from 'zod';

// ---------------------------------------------------------------------------
// Shared preprocessors
// ---------------------------------------------------------------------------

function lowerEnum<T extends string>(values: readonly T[]): z.ZodType<T> {
  return z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
    z.enum(values as unknown as [T, ...T[]]),
  ) as unknown as z.ZodType<T>;
}

const requiredText = (label: string, min = 1, max = 12000) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() : value),
    z.string().min(min, `${label} must not be empty`).max(max, `${label} is too long`),
  );

const stringArray = z.preprocess(
  (value) => (Array.isArray(value) ? value.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim()) : value),
  z.array(z.string()),
);

const nullableInt = z.preprocess((value) => {
  if (value === null || value === undefined || value === '') return null;
  return typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
}, z.number().int().nullable());

// ---------------------------------------------------------------------------
// Stage 1 — Master Blueprint
// ---------------------------------------------------------------------------

export const storyBibleSchema = z.object({
  world_rules: requiredText('world_rules', 20),
  magic_or_tech_system: requiredText('magic_or_tech_system', 10),
  geography_and_locations: requiredText('geography_and_locations', 10),
  factions_and_culture: requiredText('factions_and_culture', 10),
  core_themes: requiredText('core_themes', 5),
  style_guidelines: requiredText('style_guidelines', 10),
});

const relationshipSchema = z.object({
  name: requiredText('relationship name', 1, 160),
  relationship: requiredText('relationship description', 1, 600),
});

const subplotSchema = z.object({
  title: requiredText('subplot title', 1, 200),
  description: requiredText('subplot description', 1, 1200),
});

const chekhovSchema = z.object({
  item: requiredText('Chekhov item', 1, 200),
  setup: requiredText('Chekhov setup', 1, 1000),
  payoff: requiredText('Chekhov payoff', 1, 1000),
});

export const plotOutlineSchema = z.object({
  setup: requiredText('setup', 1),
  inciting_incident: requiredText('inciting_incident', 1),
  rising_action: requiredText('rising_action', 1),
  midpoint_twist: requiredText('midpoint_twist', 1),
  dark_night_of_the_soul: requiredText('dark_night_of_the_soul', 1),
  climax: requiredText('climax', 1),
  resolution: requiredText('resolution', 1),
  subplots: z.array(subplotSchema).max(10).default([]),
  chekhovs_guns: z.array(chekhovSchema).max(15).default([]),
});

export const blueprintCharacterSchema = z.object({
  name: requiredText('character name', 1, 120),
  role: lowerEnum(['protagonist', 'antagonist', 'supporting']),
  personality: requiredText('personality', 1, 2000),
  core_desire: requiredText('core_desire', 1, 2000),
  fatal_flaw: requiredText('fatal_flaw', 1, 2000),
  secret: requiredText('secret', 1, 2000),
  voice_and_speech_pattern: requiredText('voice_and_speech_pattern', 1, 2000),
  arc_beginning: requiredText('arc_beginning', 1, 2000),
  arc_turning_point: requiredText('arc_turning_point', 1, 2000),
  arc_climax: requiredText('arc_climax', 1, 2000),
  arc_resolution: requiredText('arc_resolution', 1, 2000),
  relationships: z.array(relationshipSchema).max(20).default([]),
});

export const sceneBeatSchema = z.object({
  goal: requiredText('goal', 1, 1500),
  conflict: requiredText('conflict', 1, 1500),
  outcome: requiredText('outcome', 1, 1500),
});

export const chapterBeatSchema = z.object({
  chapter_number: z.coerce.number().int().min(1),
  title: requiredText('chapter title', 1, 200),
  pov_character: requiredText('pov_character', 1, 160),
  timeline_marker: requiredText('timeline_marker', 1, 300),
  beats: z.array(sceneBeatSchema).min(3, 'Each chapter needs 3–5 scene beats').max(5, 'Each chapter needs 3–5 scene beats'),
  character_arc_progression: requiredText('character_arc_progression', 1, 2000),
  plot_threads_advanced: stringArray.default([]),
  plot_threads_resolved: stringArray.default([]),
  ending_hook: requiredText('ending_hook', 1, 1500),
});

const plotThreadSeedSchema = z.object({
  title: requiredText('plot thread title', 1, 240),
  description: requiredText('plot thread description', 1, 2000),
  introduced_in_chapter: z.coerce.number().int().min(1),
  target_resolution_chapter: z.coerce.number().int().min(1),
});

export const blueprintBaseSchema = z.object({
  story_bible: storyBibleSchema,
  characters: z.array(blueprintCharacterSchema).min(2, 'At least two characters are required').max(12),
  plot_outline: plotOutlineSchema,
  plot_threads: z.array(plotThreadSeedSchema).min(1, 'At least one plot thread is required').max(16),
  chapter_beats: z.array(chapterBeatSchema),
});

export function buildBlueprintSchema(totalChapters: number) {
  return blueprintBaseSchema.superRefine((value, ctx) => {
    if (value.chapter_beats.length !== totalChapters) {
      ctx.addIssue({
        code: 'custom',
        path: ['chapter_beats'],
        message: `chapter_beats must contain exactly ${totalChapters} entries (got ${value.chapter_beats.length})`,
      });
    }
    value.chapter_beats.forEach((beat, index) => {
      if (beat.chapter_number !== index + 1) {
        ctx.addIssue({
          code: 'custom',
          path: ['chapter_beats', index, 'chapter_number'],
          message: `chapter_beats[${index}].chapter_number must be ${index + 1}`,
        });
      }
    });
    const names = new Set(value.characters.map((c) => c.name.trim().toLowerCase()));
    if (names.size !== value.characters.length) {
      ctx.addIssue({ code: 'custom', path: ['characters'], message: 'Character names must be unique' });
    }
    if (!value.characters.some((c) => c.role === 'protagonist')) {
      ctx.addIssue({ code: 'custom', path: ['characters'], message: 'At least one character must have role "protagonist"' });
    }
    const threadTitles = new Set(value.plot_threads.map((t) => t.title.trim().toLowerCase()));
    if (threadTitles.size !== value.plot_threads.length) {
      ctx.addIssue({ code: 'custom', path: ['plot_threads'], message: 'Plot thread titles must be unique' });
    }
    value.characters.forEach((character, index) => {
      if (!character.relationships) return;
      character.relationships.forEach((rel, relIndex) => {
        if (rel.name.trim().toLowerCase() === character.name.trim().toLowerCase()) {
          ctx.addIssue({
            code: 'custom',
            path: ['characters', index, 'relationships', relIndex, 'name'],
            message: 'A character cannot have a relationship with themselves',
          });
        }
        if (!names.has(rel.name.trim().toLowerCase())) {
          ctx.addIssue({
            code: 'custom',
            path: ['characters', index, 'relationships', relIndex, 'name'],
            message: `Relationship target "${rel.name}" must be a character in the cast`,
          });
        }
      });
    });
    value.chapter_beats.forEach((beat, index) => {
      if (!names.has(beat.pov_character.trim().toLowerCase())) {
        ctx.addIssue({
          code: 'custom',
          path: ['chapter_beats', index, 'pov_character'],
          message: `pov_character "${beat.pov_character}" must be a character in the cast`,
        });
      }
    });
    value.plot_threads.forEach((thread, index) => {
      if (thread.introduced_in_chapter > totalChapters) {
        ctx.addIssue({
          code: 'custom',
          path: ['plot_threads', index, 'introduced_in_chapter'],
          message: `introduced_in_chapter must be between 1 and ${totalChapters}`,
        });
      }
      if (thread.target_resolution_chapter > totalChapters) {
        ctx.addIssue({
          code: 'custom',
          path: ['plot_threads', index, 'target_resolution_chapter'],
          message: `target_resolution_chapter must be between 1 and ${totalChapters}`,
        });
      }
      if (thread.target_resolution_chapter < thread.introduced_in_chapter) {
        ctx.addIssue({
          code: 'custom',
          path: ['plot_threads', index, 'target_resolution_chapter'],
          message: 'target_resolution_chapter cannot be before introduced_in_chapter',
        });
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Stage 1 (chunked) — Blueprint core and chapter-beat batches
// ---------------------------------------------------------------------------

/**
 * The non-chapter parts of the blueprint. Used when a large book's blueprint is
 * generated in several smaller calls so one request never has to produce the
 * whole document.
 */
export const blueprintCoreSchema = blueprintBaseSchema.omit({ chapter_beats: true }).superRefine((value, ctx) => {
  const names = new Set(value.characters.map((c) => c.name.trim().toLowerCase()));
  if (names.size !== value.characters.length) {
    ctx.addIssue({ code: 'custom', path: ['characters'], message: 'Character names must be unique' });
  }
  if (!value.characters.some((c) => c.role === 'protagonist')) {
    ctx.addIssue({ code: 'custom', path: ['characters'], message: 'At least one character must have role "protagonist"' });
  }
  const threadTitles = new Set(value.plot_threads.map((t) => t.title.trim().toLowerCase()));
  if (threadTitles.size !== value.plot_threads.length) {
    ctx.addIssue({ code: 'custom', path: ['plot_threads'], message: 'Plot thread titles must be unique' });
  }
  value.characters.forEach((character, index) => {
    (character.relationships || []).forEach((rel, relIndex) => {
      if (rel.name.trim().toLowerCase() === character.name.trim().toLowerCase()) {
        ctx.addIssue({
          code: 'custom',
          path: ['characters', index, 'relationships', relIndex, 'name'],
          message: 'A character cannot have a relationship with themselves',
        });
      } else if (!names.has(rel.name.trim().toLowerCase())) {
        ctx.addIssue({
          code: 'custom',
          path: ['characters', index, 'relationships', relIndex, 'name'],
          message: `Relationship target "${rel.name}" must be a character in the cast`,
        });
      }
    });
  });
});

/** One batch of chapter beats; chapter numbers must match the requested range. */
export function buildChapterBeatsBatchSchema(from: number, to: number) {
  const expected = to - from + 1;
  return z.object({ chapter_beats: z.array(chapterBeatSchema) }).superRefine((value, ctx) => {
    if (value.chapter_beats.length !== expected) {
      ctx.addIssue({
        code: 'custom',
        path: ['chapter_beats'],
        message: `chapter_beats must contain exactly ${expected} entries for Chapters ${from}-${to} (got ${value.chapter_beats.length})`,
      });
    }
    value.chapter_beats.forEach((beat, index) => {
      if (beat.chapter_number !== from + index) {
        ctx.addIssue({
          code: 'custom',
          path: ['chapter_beats', index, 'chapter_number'],
          message: `chapter_beats[${index}].chapter_number must be ${from + index}`,
        });
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Stage 3 — Continuity Auditor
// ---------------------------------------------------------------------------

export const continuityIssueSchema = z.object({
  severity: lowerEnum(['critical', 'minor']),
  category: lowerEnum(['plot_hole', 'character_knowledge', 'timeline', 'world_rule', 'tone']),
  quote: z.preprocess((v) => (typeof v === 'string' ? v.trim() : ''), z.string().max(2000)).default(''),
  explanation: requiredText('explanation', 1, 3000),
  suggested_fix: requiredText('suggested_fix', 1, 3000),
});

export const auditSchema = z.object({
  passed: z.boolean(),
  issues: z.array(continuityIssueSchema).max(30).default([]),
});

export const revisionSchema = z.object({
  revised_passages: z
    .array(
      z.object({
        quote: requiredText('quote', 3, 4000),
        replacement: requiredText('replacement', 1, 8000),
        reason: z.preprocess((v) => (typeof v === 'string' ? v.trim() : ''), z.string().max(1000)).default(''),
      }),
    )
    .min(1, 'At least one revised passage is required')
    .max(12),
});

// ---------------------------------------------------------------------------
// Stage 4 — Memory Extractor
// ---------------------------------------------------------------------------

const inventoryDeltaSchema = z.preprocess(
  (value) => {
    if (Array.isArray(value)) return { add: value, remove: [] };
    if (value === null || value === undefined) return { add: [], remove: [] };
    if (typeof value === 'object') {
      const obj = value as Record<string, unknown>;
      return {
        add: Array.isArray(obj.add) ? obj.add : Array.isArray(obj.inventory_add) ? obj.inventory_add : [],
        remove: Array.isArray(obj.remove) ? obj.remove : Array.isArray(obj.inventory_remove) ? obj.inventory_remove : [],
      };
    }
    return value;
  },
  z.object({ add: z.array(z.string()).default([]), remove: z.array(z.string()).default([]) }),
);

export const characterUpdateSchema = z.object({
  character_id: z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined), z.string().optional()),
  name: requiredText('character name', 1, 160),
  location: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v === null || v === undefined ? undefined : v), z.string().max(400).optional()),
  physical_state: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v === null || v === undefined ? undefined : v), z.string().max(1000).optional()),
  emotional_state: z.preprocess((v) => (typeof v === 'string' ? v.trim() : v === null || v === undefined ? undefined : v), z.string().max(1000).optional()),
  inventory: inventoryDeltaSchema.optional(),
  relationships: z.array(relationshipSchema).max(20).optional(),
  new_knowledge_gained: z.preprocess(
    (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : v),
    z.array(z.string()).optional(),
  ),
  is_alive: z.boolean().optional(),
});

export const memoryExtractionSchema = z.object({
  chapter_summary: requiredText('chapter_summary', 20, 3000),
  timeline_marker: requiredText('timeline_marker', 1, 300),
  character_updates: z.array(characterUpdateSchema).max(20).default([]),
  new_lore: z
    .array(
      z.object({
        category: lowerEnum(['fact', 'object', 'event', 'location', 'rule']),
        title: requiredText('lore title', 1, 240),
        details: requiredText('lore details', 1, 4000),
      }),
    )
    .max(12)
    .default([]),
  plot_threads_opened: z
    .array(
      z.object({
        title: requiredText('opened thread title', 1, 240),
        description: requiredText('opened thread description', 1, 2000),
        target_resolution_chapter: nullableInt.optional().default(null),
      }),
    )
    .max(8)
    .default([]),
  plot_threads_resolved: stringArray.default([]),
  // Whole-book guide updates. Missing or oversized values are normalized, not rejected.
  guide_additions: z.preprocess(
    (value) =>
      Array.isArray(value)
        ? value
            .filter((v) => typeof v === 'string' && v.trim())
            .map((v) => (v as string).trim().slice(0, 300))
            .slice(0, 5)
        : [],
    z.array(z.string()).max(5),
  ),
  next_chapter_seed: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().slice(0, 600) : ''),
    z.string().max(600),
  ),
});

export type BlueprintParsed = z.infer<typeof blueprintBaseSchema>;
export type AuditParsed = z.infer<typeof auditSchema>;
export type RevisionParsed = z.infer<typeof revisionSchema>;
export type MemoryExtractionParsed = z.infer<typeof memoryExtractionSchema>;
