import { getProject } from '@/lib/db/projects';
import { getChapterByNumber } from '@/lib/db/chapters';
import { getStoryBible } from '@/lib/db/story';
import { recordUsage } from '@/lib/db/jobs';
import { callText, LLMError, type LLMUsage } from '@/lib/llm';
import { demoBrainstorm, demoInlineEdit } from '@/lib/llm/demo';
import {
  brainstormSystemPrompt,
  brainstormUserPrompt,
  capMaxTokens,
  inlineActionInstruction,
  inlineSystemPrompt,
  inlineUserPrompt,
  modelForStage,
  type InlineActionId,
} from './prompts';
import type { InlineAction, ModelConfig } from '@/lib/types';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function cleanInlineOutput(text: string): string {
  let output = (text || '').trim();
  output = output.replace(/^```(?:markdown|md|text)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim();
  // Some models wrap the whole replacement in matching quotes; strip only a single outer pair.
  if (
    output.length > 1 &&
    ((output.startsWith('"') && output.endsWith('"')) || (output.startsWith('“') && output.endsWith('”'))) &&
    !output.slice(1, -1).includes('"')
  ) {
    output = output.slice(1, -1).trim();
  }
  return output;
}

export async function brainstormPremise(input: {
  genre: string;
  subGenre: string;
  tone: string;
  title?: string;
  seedIdea?: string;
  config: ModelConfig;
}): Promise<string> {
  const model = input.config.blueprintModel;
  try {
    const result = await callText({
      config: input.config,
      model,
      system: brainstormSystemPrompt(),
      user: brainstormUserPrompt({
        genre: input.genre,
        subGenre: input.subGenre,
        tone: input.tone,
        title: input.title,
        seedIdea: input.seedIdea,
      }),
      temperature: 0.95,
      maxTokens: capMaxTokens(input.config, 4000),
      stage: 'brainstorm',
      demo: () =>
        demoBrainstorm({
          genre: input.genre,
          subGenre: input.subGenre,
          tone: input.tone,
          title: input.title,
          seed: Date.now() + Math.floor(Math.random() * 100000),
        }),
    });
    const text = cleanInlineOutput(result.text);
    if (!text) throw new Error('The model returned an empty premise. Try again.');
    return text;
  } catch (error) {
    if (error instanceof LLMError) throw error;
    throw new Error(`Premise brainstorm failed: ${errorMessage(error)}`);
  }
}

export async function inlineEditChapter(input: {
  projectId: string;
  chapterNumber: number;
  action: InlineAction;
  selectedText: string;
  before?: string;
  after?: string;
  tone?: string;
}): Promise<{ replacement: string }> {
  const project = getProject(input.projectId);
  if (!project) throw new Error('Project not found.');
  const chapter = getChapterByNumber(input.projectId, input.chapterNumber);
  if (!chapter) throw new Error(`Chapter ${input.chapterNumber} not found.`);
  if (!chapter.beatSheet) throw new Error('Chapter has no beat sheet.');
  const bible = getStoryBible(input.projectId);
  const validActions: InlineActionId[] = ['rewrite', 'expand', 'deepen-dialogue', 'fix-pacing', 'change-tone'];
  if (!validActions.includes(input.action)) throw new Error('Unknown inline edit action.');
  const selected = (input.selectedText || '').trim();
  if (!selected) throw new Error('Select some text in the chapter first.');
  if (selected.length > 12000) throw new Error('The selection is too long for an inline edit. Select a shorter passage.');
  if (input.action === 'change-tone' && !(input.tone || '').trim()) {
    throw new Error('Describe the tone you want (for example: darker, warmer, more suspenseful).');
  }

  const model = modelForStage(project.modelConfig, 'inline');
  const onUsage = (usage: LLMUsage) => {
    recordUsage({
      projectId: project.id,
      chapterNumber: input.chapterNumber,
      stage: 'inline',
      provider: project.modelConfig.provider,
      model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costUsd: usage.costUsd,
    });
  };

  const selectedWords = selected.split(/\s+/).filter(Boolean).length;
  const desiredTokens =
    input.action === 'expand'
      ? Math.max(1200, selectedWords * 3 + 600)
      : Math.max(700, selectedWords * 2 + 400);

  const result = await callText({
    config: project.modelConfig,
    model,
    system: inlineSystemPrompt(),
    user: inlineUserPrompt({
      action: input.action,
      tone: input.tone,
      selectedText: selected,
      before: (input.before || '').slice(-1500),
      after: (input.after || '').slice(0, 1500),
      chapterTitle: chapter.title,
      project,
      styleGuidelines: bible?.styleGuidelines,
      beatSheet: chapter.beatSheet,
    }),
    temperature: input.action === 'fix-pacing' ? 0.4 : 0.75,
    maxTokens: capMaxTokens(project.modelConfig, desiredTokens),
    stage: 'inline',
    onUsage,
    demo: () =>
      demoInlineEdit({
        action: input.action,
        selectedText: selected,
        tone: input.tone,
        genre: project.genre,
      }),
  });

  const replacement = cleanInlineOutput(result.text);
  if (!replacement) throw new Error('The model returned an empty edit. Your text was not changed.');
  return { replacement };
}

/** Kept as a named export so the UI can explain what each action does. */
export function describeInlineAction(action: InlineAction, tone?: string): string {
  return inlineActionInstruction(action, tone);
}
