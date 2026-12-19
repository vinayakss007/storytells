const STAGE_LABELS: Record<string, string> = {
  brainstorm: 'Brainstorm',
  blueprint: 'Blueprint',
  writing: 'Writing',
  expand: 'Length expansion',
  audit: 'Continuity audit',
  rewrite: 'Auto-fix rewrite',
  memory: 'Memory extraction',
  research: 'Web research',
  inline: 'Inline edit',
  assistant: 'Assistant',
};

export function stageLabel(stage: string): string {
  return STAGE_LABELS[stage] || stage;
}
