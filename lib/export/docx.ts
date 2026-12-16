import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  PageBreak,
  Paragraph,
  TextRun,
} from 'docx';
import type { DossierData, NovelExportData } from './data';
import { subtitleFor } from './data';
import { splitParagraphs, stripMarkdown } from '@/lib/utils';

const PAGE_MARGIN = { top: 1440, bottom: 1440, left: 1440, right: 1440 };

function centered(text: string, options: { size?: number; bold?: boolean; italics?: boolean; spacingAfter?: number } = {}): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: options.spacingAfter ?? 240, line: 360 },
    children: [
      new TextRun({
        text,
        size: options.size ?? 24,
        bold: options.bold,
        italics: options.italics,
        font: 'Georgia',
      }),
    ],
  });
}

function bodyParagraph(text: string): Paragraph {
  const clean = stripMarkdown(text).replace(/\s+/g, ' ').trim();
  if (/^(\*\s*){3,}$|^-{3,}$|^#{1,6}$/.test(clean)) {
    return centered('* * *', { size: 22, spacingAfter: 240 });
  }
  return new Paragraph({
    alignment: AlignmentType.JUSTIFIED,
    spacing: { after: 220, line: 360 },
    indent: { firstLine: 480 },
    children: [new TextRun({ text: clean, size: 23, font: 'Georgia' })],
  });
}

export async function buildDocx(book: NovelExportData): Promise<Buffer> {
  const { project, chapters } = book;
  const children: Array<Paragraph> = [];

  // Title page
  children.push(new Paragraph({ spacing: { before: 2400 }, children: [] }));
  children.push(centered(project.title, { size: 56, bold: true, spacingAfter: 360 }));
  children.push(centered(subtitleFor(project), { size: 26, italics: true, spacingAfter: 200 }));
  if (project.tone) children.push(centered(project.tone, { size: 21, italics: true, spacingAfter: 480 }));
  children.push(centered(`${chapters.length} chapter${chapters.length === 1 ? '' : 's'} · ${book.totalWords.toLocaleString('en-US')} words`, { size: 20, spacingAfter: 120 }));
  children.push(new Paragraph({ children: [new PageBreak()] }));

  // Table of contents
  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 320 },
      children: [new TextRun({ text: 'Contents', font: 'Georgia', size: 36, bold: true })],
    }),
  );
  for (const chapter of chapters) {
    children.push(
      new Paragraph({
        spacing: { after: 140, line: 300 },
        children: [
          new TextRun({ text: `Chapter ${chapter.chapterNumber}`, bold: true, font: 'Georgia', size: 22 }),
          new TextRun({ text: `  ·  ${chapter.title}`, font: 'Georgia', size: 22 }),
        ],
      }),
    );
  }
  children.push(new Paragraph({ children: [new PageBreak()] }));

  // Chapters
  chapters.forEach((chapter, index) => {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        alignment: AlignmentType.CENTER,
        spacing: { before: 360, after: 80 },
        children: [new TextRun({ text: `Chapter ${chapter.chapterNumber}`, font: 'Georgia', size: 30, bold: true, color: '5B4A2F' })],
      }),
    );
    children.push(centered(chapter.title, { size: 38, bold: true, spacingAfter: 520 }));
    const paragraphs = splitParagraphs(chapter.content);
    if (paragraphs.length === 0) paragraphs.push('(This chapter is empty.)');
    paragraphs.forEach((p) => children.push(bodyParagraph(p)));
    if (index < chapters.length - 1) children.push(new Paragraph({ children: [new PageBreak()] }));
  });

  const doc = new Document({
    creator: 'Storyloom',
    title: project.title,
    description: `${subtitleFor(project)} — ${project.premise}`,
    sections: [
      {
        properties: {
          page: { margin: PAGE_MARGIN },
        },
        children,
      },
    ],
  });
  return Packer.toBuffer(doc);
}

function sectionHeading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 320, after: 200 },
    children: [new TextRun({ text, font: 'Georgia', size: 32, bold: true, color: '5B4A2F' })],
  });
}

function labelled(label: string, value: string): Paragraph[] {
  return [
    new Paragraph({
      spacing: { before: 120, after: 40 },
      children: [new TextRun({ text: label, bold: true, font: 'Georgia', size: 21 })],
    }),
    new Paragraph({
      spacing: { after: 160, line: 300 },
      children: [new TextRun({ text: value || '—', font: 'Georgia', size: 21 })],
    }),
  ];
}

export async function buildDossierDocx(data: DossierData): Promise<Buffer> {
  const { project, storyBible, characters, plotThreads, loreEntries, chapters } = data;
  const children: Array<Paragraph> = [];
  children.push(new Paragraph({ spacing: { before: 1600 }, children: [] }));
  children.push(centered(project.title, { size: 48, bold: true, spacingAfter: 300 }));
  children.push(centered('Story Bible & Character Dossier', { size: 28, italics: true, spacingAfter: 200 }));
  children.push(centered(`${project.genre}${project.subGenre ? ` · ${project.subGenre}` : ''} · ${project.pov} · ${project.tense} tense`, { size: 20 }));
  children.push(new Paragraph({ children: [new PageBreak()] }));

  children.push(sectionHeading('Premise'));
  children.push(bodyParagraph(project.premise));

  children.push(sectionHeading('Story Bible'));
  children.push(...labelled('World Rules', storyBible.worldRules));
  children.push(...labelled('Magic / Tech System', storyBible.magicOrTechSystem));
  children.push(...labelled('Geography & Locations', storyBible.geographyAndLocations));
  children.push(...labelled('Factions & Culture', storyBible.factionsAndCulture));
  children.push(...labelled('Core Themes', storyBible.coreThemes));
  children.push(...labelled('Style Guidelines', storyBible.styleGuidelines));

  children.push(sectionHeading('Plot Outline'));
  const outline = storyBible.plotOutline;
  children.push(...labelled('Setup', outline.setup));
  children.push(...labelled('Inciting Incident', outline.inciting_incident));
  children.push(...labelled('Rising Action', outline.rising_action));
  children.push(...labelled('Midpoint Twist', outline.midpoint_twist));
  children.push(...labelled('Dark Night of the Soul', outline.dark_night_of_the_soul));
  children.push(...labelled('Climax', outline.climax));
  children.push(...labelled('Resolution', outline.resolution));
  for (const subplot of outline.subplots || []) children.push(...labelled(`Subplot — ${subplot.title}`, subplot.description));
  for (const gun of outline.chekhovs_guns || []) {
    children.push(...labelled(`Chekhov's Gun — ${gun.item}`, `Setup: ${gun.setup} Payoff: ${gun.payoff}`));
  }

  children.push(new Paragraph({ children: [new PageBreak()] }));
  children.push(sectionHeading('Character Dossier'));
  for (const c of characters) {
    children.push(
      new Paragraph({
        spacing: { before: 280, after: 60 },
        children: [
          new TextRun({ text: `${c.name}`, font: 'Georgia', size: 26, bold: true }),
          new TextRun({ text: `  —  ${c.role}${c.isAlive ? '' : ' (deceased)'}`, font: 'Georgia', size: 21, italics: true }),
        ],
      }),
    );
    children.push(...labelled('Personality', c.personality));
    children.push(...labelled('Core Desire', c.coreDesire));
    children.push(...labelled('Fatal Flaw', c.fatalFlaw));
    children.push(...labelled('Secret', c.secret));
    children.push(...labelled('Voice & Speech Pattern', c.voiceAndSpeechPattern));
    children.push(...labelled('Arc — Beginning', c.arcBeginning));
    children.push(...labelled('Arc — Turning Point', c.arcTurningPoint));
    children.push(...labelled('Arc — Climax', c.arcClimax));
    children.push(...labelled('Arc — Resolution', c.arcResolution));
    children.push(...labelled('Current Location', c.currentLocation));
    children.push(...labelled('Physical / Emotional State', `${c.currentPhysicalState || '—'} / ${c.currentEmotionalState || '—'}`));
    children.push(...labelled('Inventory', c.inventory.length ? c.inventory.join('; ') : '—'));
    children.push(...labelled('Knowledge', c.currentKnowledge.length ? c.currentKnowledge.join(' ') : '—'));
    children.push(...labelled('Relationships', c.relationships.length ? c.relationships.map((r) => `${r.name}: ${r.relationship}`).join('; ') : '—'));
  }

  children.push(new Paragraph({ children: [new PageBreak()] }));
  children.push(sectionHeading('Plot Threads'));
  if (!plotThreads.length) children.push(bodyParagraph('No plot threads recorded.'));
  for (const t of plotThreads) {
    children.push(...labelled(`${t.title} — ${t.status}`, `${t.description} Introduced in Chapter ${t.introducedInChapter}; planned resolution Chapter ${t.targetResolutionChapter ?? 'TBD'}; resolved Chapter ${t.resolvedInChapter ?? '—'}.`));
  }

  children.push(sectionHeading('Lore Wiki'));
  if (!loreEntries.length) children.push(bodyParagraph('No lore entries recorded.'));
  for (const l of loreEntries) {
    children.push(...labelled(`${l.title} (${l.category}, Ch. ${l.firstIntroducedChapter ?? '—'})`, l.details));
  }

  children.push(new Paragraph({ children: [new PageBreak()] }));
  children.push(sectionHeading('Chapter Summaries'));
  for (const c of chapters) {
    children.push(...labelled(`Chapter ${c.chapterNumber} — ${c.title} (${c.status})`, c.summary || 'No summary yet.'));
  }

  const doc = new Document({
    creator: 'Storyloom',
    title: `${project.title} — Story Bible & Dossier`,
    sections: [{ properties: { page: { margin: PAGE_MARGIN } }, children }],
  });
  return Packer.toBuffer(doc);
}
