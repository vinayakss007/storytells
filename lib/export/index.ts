import { getDossierData, getNovelExportData, dossierToJson, ExportError, type DossierData, type NovelExportData } from './data';
import { buildMarkdown } from './markdown';
import { buildDocx, buildDossierDocx } from './docx';
import { buildEpub } from './epub';
import { buildNovelPdf, buildDossierPdf } from './pdf';
import { slugify } from '@/lib/utils';

export type NovelExportFormat = 'markdown' | 'docx' | 'epub' | 'pdf';
export type DossierExportFormat = 'bible-json' | 'bible-pdf' | 'bible-docx';
export type ExportFormat = NovelExportFormat | DossierExportFormat;

export const EXPORT_FORMATS: ExportFormat[] = ['markdown', 'docx', 'epub', 'pdf', 'bible-json', 'bible-pdf', 'bible-docx'];

export interface BuiltExport {
  data: Buffer;
  filename: string;
  contentType: string;
}

const NOVEL_TYPES: Record<NovelExportFormat, { ext: string; contentType: string }> = {
  markdown: { ext: 'md', contentType: 'text/markdown; charset=utf-8' },
  docx: { ext: 'docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  epub: { ext: 'epub', contentType: 'application/epub+zip' },
  pdf: { ext: 'pdf', contentType: 'application/pdf' },
};

const DOSSIER_TYPES: Record<DossierExportFormat, { ext: string; contentType: string; label: string }> = {
  'bible-json': { ext: 'json', contentType: 'application/json; charset=utf-8', label: 'story-bible' },
  'bible-pdf': { ext: 'pdf', contentType: 'application/pdf', label: 'story-bible' },
  'bible-docx': { ext: 'docx', contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', label: 'story-bible' },
};

export function isExportFormat(value: string): value is ExportFormat {
  return (EXPORT_FORMATS as string[]).includes(value);
}

export async function buildExport(projectId: string, format: ExportFormat): Promise<BuiltExport> {
  const slug = slugify((await getNovelExportDataSafe(projectId))?.title || 'novel');

  if (format in NOVEL_TYPES) {
    const type = NOVEL_TYPES[format as NovelExportFormat];
    const book = getNovelExportData(projectId);
    const filename = `${slug}-manuscript.${type.ext}`;
    if (format === 'markdown') return { data: Buffer.from(buildMarkdown(book), 'utf8'), filename, contentType: type.contentType };
    if (format === 'docx') return { data: await buildDocx(book), filename, contentType: type.contentType };
    if (format === 'epub') return { data: await buildEpub(book), filename, contentType: type.contentType };
    return { data: await buildNovelPdf(book), filename, contentType: type.contentType };
  }

  const type = DOSSIER_TYPES[format as DossierExportFormat];
  const dossier = getDossierData(projectId);
  const filename = `${slug}-${type.label}.${type.ext}`;
  if (format === 'bible-json') return { data: Buffer.from(dossierToJson(dossier), 'utf8'), filename, contentType: type.contentType };
  if (format === 'bible-docx') return { data: await buildDossierDocx(dossier), filename, contentType: type.contentType };
  return { data: await buildDossierPdf(dossier), filename, contentType: type.contentType };
}

// Small helper so a dossier export works even when no chapter is complete yet.
function getNovelExportDataSafe(projectId: string): { title: string } | null {
  try {
    const data = getNovelExportData(projectId);
    return { title: data.project.title };
  } catch {
    try {
      const dossier = getDossierData(projectId);
      return { title: dossier.project.title };
    } catch {
      return null;
    }
  }
}

export { ExportError };
export type { NovelExportData, DossierData };
