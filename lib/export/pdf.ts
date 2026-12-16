import PDFDocument from 'pdfkit';
import type { DossierData, NovelExportData } from './data';
import { subtitleFor } from './data';
import { splitParagraphs, stripMarkdown } from '@/lib/utils';

const INK = '#1d1d1b';
const DEEP = '#1f2a24';
const BRASS = '#7a5b2f';
const MUTED = '#6b5b45';

function renderPdf(build: (doc: PDFKit.PDFDocument) => void, info: { title: string; subject: string }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      margins: { top: 72, bottom: 72, left: 78, right: 78 },
      autoFirstPage: true,
      bufferPages: false,
      info: {
        Title: info.title,
        Subject: info.subject,
        Creator: 'Storyloom',
        CreationDate: new Date(),
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (error) => reject(error));
    try {
      build(doc);
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

function drawRule(doc: PDFKit.PDFDocument): void {
  const y = doc.y;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  doc.save().strokeColor(BRASS).lineWidth(0.8).moveTo(doc.page.margins.left + width * 0.32, y).lineTo(doc.page.margins.left + width * 0.68, y).stroke().restore();
}

function renderBodyParagraphs(doc: PDFKit.PDFDocument, content: string): void {
  const paragraphs = splitParagraphs(content);
  if (!paragraphs.length) {
    doc.font('Times-Italic').fontSize(11.5).fillColor(MUTED).text('(This chapter is empty.)', { align: 'center' });
    return;
  }
  paragraphs.forEach((paragraph) => {
    const raw = paragraph.trim();
    if (/^(\*\s*){3,}$|^-{3,}$|^#{1,6}$/.test(raw)) {
      doc.moveDown(0.45);
      doc.font('Times-Italic').fontSize(11).fillColor(MUTED).text('* * *', { align: 'center' });
      doc.moveDown(0.6);
      return;
    }
    const clean = stripMarkdown(raw).replace(/^#{1,6}\s*/, '').trim();
    if (!clean) return;
    doc
      .font('Times-Roman')
      .fontSize(11.5)
      .fillColor(INK)
      .text(clean, { align: 'justify', indent: 18, lineGap: 3.4, paragraphGap: 7 });
  });
}

export async function buildNovelPdf(book: NovelExportData): Promise<Buffer> {
  const { project, chapters } = book;
  return renderPdf(
    (doc) => {
      // ---- Title page ----
      doc.moveDown(6.5);
      doc.font('Times-Bold').fontSize(34).fillColor(DEEP).text(project.title, { align: 'center', lineGap: 4 });
      doc.moveDown(0.6);
      drawRule(doc);
      doc.moveDown(0.7);
      doc.font('Times-Italic').fontSize(15).fillColor(MUTED).text(subtitleFor(project), { align: 'center' });
      if (project.tone) {
        doc.moveDown(0.4);
        doc.font('Times-Italic').fontSize(12).fillColor(MUTED).text(project.tone, { align: 'center' });
      }
      doc.moveDown(2.5);
      doc
        .font('Times-Roman')
        .fontSize(10.5)
        .fillColor(MUTED)
        .text(`${chapters.length} chapter${chapters.length === 1 ? '' : 's'} · ${book.totalWords.toLocaleString('en-US')} words`, {
          align: 'center',
        });

      // ---- Table of contents ----
      doc.addPage();
      doc.font('Times-Bold').fontSize(24).fillColor(DEEP).text('Contents', { align: 'center' });
      doc.moveDown(0.5);
      drawRule(doc);
      doc.moveDown(1.3);
      chapters.forEach((chapter) => {
        doc
          .font('Times-Bold')
          .fontSize(11.5)
          .fillColor(DEEP)
          .text(`Chapter ${chapter.chapterNumber}`, { continued: true, lineGap: 2 });
        doc.font('Times-Roman').fontSize(11.5).fillColor(INK).text(`    ${chapter.title}`, { lineGap: 2 });
        doc.moveDown(0.45);
      });

      // ---- Chapters ----
      chapters.forEach((chapter) => {
        doc.addPage();
        doc.font('Times-Bold').fontSize(9.5).fillColor(BRASS).text(`CHAPTER ${chapter.chapterNumber}`, { align: 'center', characterSpacing: 1.6 });
        doc.moveDown(0.35);
        doc.font('Times-Bold').fontSize(22).fillColor(DEEP).text(chapter.title, { align: 'center', lineGap: 3 });
        doc.moveDown(0.5);
        drawRule(doc);
        doc.moveDown(1.1);
        renderBodyParagraphs(doc, chapter.content);
      });
    },
    { title: project.title, subject: subtitleFor(project) },
  );
}

// ---------------------------------------------------------------------------
// Dossier PDF
// ---------------------------------------------------------------------------

function sectionTitle(doc: PDFKit.PDFDocument, title: string, newPage = true): void {
  if (newPage) doc.addPage();
  doc.font('Times-Bold').fontSize(21).fillColor(DEEP).text(title);
  doc.moveDown(0.3);
  drawRule(doc);
  doc.moveDown(0.8);
}

function labelBlock(doc: PDFKit.PDFDocument, label: string, value: string): void {
  doc.font('Helvetica-Bold').fontSize(8.6).fillColor(BRASS).text(label.toUpperCase(), { characterSpacing: 0.6 });
  doc.moveDown(0.15);
  doc.font('Times-Roman').fontSize(11.3).fillColor(INK).text(value || '—', { align: 'left', lineGap: 2.8 });
  doc.moveDown(0.75);
}

export async function buildDossierPdf(data: DossierData): Promise<Buffer> {
  const { project, storyBible, characters, plotThreads, loreEntries, chapters } = data;
  return renderPdf(
    (doc) => {
      // ---- Title page ----
      doc.moveDown(6);
      doc.font('Times-Bold').fontSize(32).fillColor(DEEP).text(project.title, { align: 'center', lineGap: 4 });
      doc.moveDown(0.6);
      drawRule(doc);
      doc.moveDown(0.7);
      doc.font('Times-Italic').fontSize(16).fillColor(MUTED).text('Story Bible & Character Dossier', { align: 'center' });
      doc.moveDown(0.45);
      doc.font('Times-Roman').fontSize(10.5).fillColor(MUTED).text(`${subtitleFor(project)} · ${project.pov} · ${project.tense} tense`, { align: 'center' });
      doc.moveDown(2.2);
      doc.font('Times-Italic').fontSize(10).fillColor(MUTED).text(`Exported ${new Date(data.generatedAt).toLocaleString('en-US')}`, { align: 'center' });

      // ---- Premise & Story Bible ----
      sectionTitle(doc, 'Story Bible');
      labelBlock(doc, 'Premise', project.premise);
      labelBlock(doc, 'World Rules', storyBible.worldRules);
      labelBlock(doc, 'Magic / Tech System', storyBible.magicOrTechSystem);
      labelBlock(doc, 'Geography & Locations', storyBible.geographyAndLocations);
      labelBlock(doc, 'Factions & Culture', storyBible.factionsAndCulture);
      labelBlock(doc, 'Core Themes', storyBible.coreThemes);
      labelBlock(doc, 'Style Guidelines', storyBible.styleGuidelines);

      // ---- Plot outline ----
      doc.addPage();
      doc.font('Times-Bold').fontSize(21).fillColor(DEEP).text('Plot Outline');
      doc.moveDown(0.3);
      drawRule(doc);
      doc.moveDown(0.8);
      const outline = storyBible.plotOutline;
      labelBlock(doc, 'Setup', outline.setup);
      labelBlock(doc, 'Inciting Incident', outline.inciting_incident);
      labelBlock(doc, 'Rising Action', outline.rising_action);
      labelBlock(doc, 'Midpoint Twist', outline.midpoint_twist);
      labelBlock(doc, 'Dark Night of the Soul', outline.dark_night_of_the_soul);
      labelBlock(doc, 'Climax', outline.climax);
      labelBlock(doc, 'Resolution', outline.resolution);
      (outline.subplots || []).forEach((subplot) => labelBlock(doc, `Subplot — ${subplot.title}`, subplot.description));
      (outline.chekhovs_guns || []).forEach((gun) =>
        labelBlock(doc, `Chekhov's Gun — ${gun.item}`, `Setup: ${gun.setup}\nPayoff: ${gun.payoff}`),
      );

      // ---- Characters ----
      doc.addPage();
      doc.font('Times-Bold').fontSize(21).fillColor(DEEP).text('Character Dossier');
      doc.moveDown(0.3);
      drawRule(doc);
      doc.moveDown(0.8);
      characters.forEach((c, index) => {
        if (index > 0) {
          doc.moveDown(0.4);
          doc.save().strokeColor('#d8cdb8').lineWidth(0.6).moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke().restore();
          doc.moveDown(0.8);
        }
        doc
          .font('Times-Bold')
          .fontSize(16)
          .fillColor(DEEP)
          .text(c.name, { continued: true })
          .font('Times-Italic')
          .fontSize(11)
          .fillColor(MUTED)
          .text(`   ${c.role}${c.isAlive ? '' : ' · deceased'}`);
        doc.moveDown(0.45);
        labelBlock(doc, 'Personality', c.personality);
        labelBlock(doc, 'Core Desire', c.coreDesire);
        labelBlock(doc, 'Fatal Flaw', c.fatalFlaw);
        labelBlock(doc, 'Secret', c.secret);
        labelBlock(doc, 'Voice & Speech Pattern', c.voiceAndSpeechPattern);
        labelBlock(doc, 'Arc — Beginning', c.arcBeginning);
        labelBlock(doc, 'Arc — Turning Point', c.arcTurningPoint);
        labelBlock(doc, 'Arc — Climax', c.arcClimax);
        labelBlock(doc, 'Arc — Resolution', c.arcResolution);
        labelBlock(doc, 'Live State', `Location: ${c.currentLocation || '—'}\nPhysical: ${c.currentPhysicalState || '—'}\nEmotional: ${c.currentEmotionalState || '—'}\nInventory: ${c.inventory.length ? c.inventory.join(', ') : '—'}\nKnowledge: ${c.currentKnowledge.length ? c.currentKnowledge.join(' ') : '—'}\nRelationships: ${c.relationships.length ? c.relationships.map((r) => `${r.name}: ${r.relationship}`).join('; ') : '—'}`);
      });

      // ---- Threads & Lore ----
      doc.addPage();
      doc.font('Times-Bold').fontSize(21).fillColor(DEEP).text('Plot Threads');
      doc.moveDown(0.3);
      drawRule(doc);
      doc.moveDown(0.8);
      if (!plotThreads.length) doc.font('Times-Italic').fontSize(11).fillColor(MUTED).text('No plot threads recorded.');
      plotThreads.forEach((t) => {
        doc
          .font('Times-Bold')
          .fontSize(12.5)
          .fillColor(DEEP)
          .text(`${t.title} `, { continued: true })
          .font('Times-Italic')
          .fontSize(10.5)
          .fillColor(MUTED)
          .text(`(${t.status})`);
        doc.font('Times-Roman').fontSize(11).fillColor(INK).text(t.description, { lineGap: 2.5 });
        doc
          .font('Helvetica')
          .fontSize(8.8)
          .fillColor(BRASS)
          .text(`Introduced Ch. ${t.introducedInChapter}  ·  Target Ch. ${t.targetResolutionChapter ?? 'TBD'}  ·  Resolved Ch. ${t.resolvedInChapter ?? '—'}`);
        doc.moveDown(0.7);
      });

      doc.moveDown(0.6);
      doc.font('Times-Bold').fontSize(18).fillColor(DEEP).text('Lore Wiki');
      doc.moveDown(0.3);
      drawRule(doc);
      doc.moveDown(0.8);
      if (!loreEntries.length) doc.font('Times-Italic').fontSize(11).fillColor(MUTED).text('No lore entries recorded.');
      loreEntries.forEach((l) => {
        doc
          .font('Times-Bold')
          .fontSize(12)
          .fillColor(DEEP)
          .text(`${l.title} `, { continued: true })
          .font('Times-Italic')
          .fontSize(10)
          .fillColor(MUTED)
          .text(`(${l.category}, Ch. ${l.firstIntroducedChapter ?? '—'})`);
        doc.font('Times-Roman').fontSize(11).fillColor(INK).text(l.details, { lineGap: 2.5 });
        doc.moveDown(0.6);
      });

      // ---- Chapter summaries ----
      doc.addPage();
      doc.font('Times-Bold').fontSize(21).fillColor(DEEP).text('Chapter Summaries');
      doc.moveDown(0.3);
      drawRule(doc);
      doc.moveDown(0.8);
      chapters.forEach((chapter) => {
        doc
          .font('Times-Bold')
          .fontSize(12)
          .fillColor(DEEP)
          .text(`Chapter ${chapter.chapterNumber} — ${chapter.title} `, { continued: true })
          .font('Times-Italic')
          .fontSize(9.5)
          .fillColor(MUTED)
          .text(`(${chapter.status}${chapter.wordCount ? `, ${chapter.wordCount.toLocaleString('en-US')} words` : ''})`);
        doc
          .font('Times-Roman')
          .fontSize(11)
          .fillColor(INK)
          .text(chapter.summary || 'No summary extracted yet.', { lineGap: 2.5 });
        doc.moveDown(0.65);
      });
    },
    { title: `${project.title} — Story Bible & Dossier`, subject: 'Novel blueprint and character dossier' },
  );
}
