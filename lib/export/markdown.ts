import type { NovelExportData } from './data';
import { subtitleFor } from './data';

export function buildMarkdown(book: NovelExportData): string {
  const { project, chapters } = book;
  const lines: string[] = [];
  lines.push(`# ${project.title}`);
  lines.push('');
  lines.push(`### ${subtitleFor(project)}`);
  lines.push('');
  if (project.tone) lines.push(`*${project.tone}*`);
  lines.push('');
  lines.push(`**${chapters.length} chapter${chapters.length === 1 ? '' : 's'} · ${book.totalWords.toLocaleString('en-US')} words**`);
  lines.push('');
  lines.push('---');
  lines.push('');
  lines.push('## Contents');
  lines.push('');
  chapters.forEach((chapter) => {
    lines.push(`${chapter.chapterNumber}. Chapter ${chapter.chapterNumber} — ${chapter.title}`);
  });
  lines.push('');
  lines.push('---');
  lines.push('');
  chapters.forEach((chapter) => {
    lines.push(`## Chapter ${chapter.chapterNumber}`);
    lines.push('');
    lines.push(`### ${chapter.title}`);
    lines.push('');
    lines.push(chapter.content.trim());
    lines.push('');
    lines.push('---');
    lines.push('');
  });
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
