import JSZip from 'jszip';
import { randomUUID } from 'node:crypto';
import type { NovelExportData } from './data';
import { subtitleFor } from './data';
import { escapeXml, splitParagraphs, stripMarkdown } from '@/lib/utils';

function xhtml(title: string, body: string, extraClass = ''): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head>
  <meta charset="utf-8"/>
  <title>${escapeXml(title)}</title>
  <link rel="stylesheet" type="text/css" href="styles.css"/>
</head>
<body${extraClass ? ` class="${extraClass}"` : ''}>
${body}
</body>
</html>
`;
}

function renderParagraphs(content: string): string {
  const paragraphs = splitParagraphs(content);
  if (!paragraphs.length) return '<p>(This chapter is empty.)</p>';
  return paragraphs
    .map((p) => {
      const raw = p.trim();
      if (/^(\*\s*){3,}$|^-{3,}$|^#{1,6}$/.test(raw)) return '<p class="scene-break">* * *</p>';
      const clean = stripMarkdown(raw).replace(/^#{1,6}\s*/, '').trim();
      return `<p>${escapeXml(clean)}</p>`;
    })
    .join('\n');
}

export async function buildEpub(book: NovelExportData): Promise<Buffer> {
  const { project, chapters } = book;
  const zip = new JSZip();
  const bookId = `urn:uuid:${randomUUID()}`;
  const modified = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  // The mimetype entry MUST be first and uncompressed.
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`,
  );

  const styles = `@charset "utf-8";
body { font-family: Georgia, "Times New Roman", serif; line-height: 1.6; margin: 0 5%; color: #1d1d1b; }
h1 { font-size: 1.5em; text-align: center; margin: 2em 0 0.3em; letter-spacing: 0.04em; color: #5b4a2f; }
h2 { font-size: 1.9em; text-align: center; font-weight: normal; margin: 0 0 2em; line-height: 1.2; }
p { margin: 0 0 0.85em; text-align: justify; text-indent: 1.4em; }
p.scene-break { text-align: center; text-indent: 0; margin: 1.4em 0; letter-spacing: 0.4em; }
.titlepage { text-align: center; margin-top: 22%; }
.titlepage h1 { font-size: 2.6em; margin-bottom: 0.6em; color: #1f2a24; }
.titlepage .subtitle { font-size: 1.25em; font-style: italic; margin-bottom: 0.6em; text-indent: 0; text-align: center; }
.titlepage .meta { font-size: 0.9em; color: #6b5b45; text-indent: 0; text-align: center; }
nav ol { list-style: none; padding-left: 0; }
nav li { margin: 0.65em 0; }
nav a { color: #1f2a24; text-decoration: none; }
.toc-title { margin-bottom: 1.5em; }
`;
  zip.file('OEBPS/styles.css', styles);

  // Title page
  const titleBody = `<section class="titlepage" epub:type="titlepage">
  <h1>${escapeXml(project.title)}</h1>
  <p class="subtitle">${escapeXml(subtitleFor(project))}</p>
  ${project.tone ? `<p class="meta">${escapeXml(project.tone)}</p>` : ''}
  <p class="meta">${chapters.length} chapter${chapters.length === 1 ? '' : 's'} · ${book.totalWords.toLocaleString('en-US')} words</p>
</section>`;
  zip.file('OEBPS/titlepage.xhtml', xhtml(project.title, titleBody));

  // Chapter files
  chapters.forEach((chapter) => {
    const file = `chapter-${String(chapter.chapterNumber).padStart(3, '0')}.xhtml`;
    const body = `<section epub:type="chapter">
  <h1>Chapter ${chapter.chapterNumber}</h1>
  <h2>${escapeXml(chapter.title)}</h2>
  ${renderParagraphs(chapter.content)}
</section>`;
    zip.file(`OEBPS/${file}`, xhtml(`Chapter ${chapter.chapterNumber} — ${chapter.title}`, body));
  });

  // Navigation document (EPUB3)
  const navItems = chapters
    .map(
      (c) =>
        `      <li><a href="chapter-${String(c.chapterNumber).padStart(3, '0')}.xhtml">Chapter ${c.chapterNumber} — ${escapeXml(c.title)}</a></li>`,
    )
    .join('\n');
  const navBody = `<nav epub:type="toc" id="toc">
  <h1 class="toc-title">Contents</h1>
  <ol>
${navItems}
  </ol>
</nav>
<nav epub:type="landmarks" hidden="hidden">
  <ol>
    <li><a epub:type="titlepage" href="titlepage.xhtml">Title Page</a></li>
    <li><a epub:type="bodymatter" href="chapter-${String(chapters[0].chapterNumber).padStart(3, '0')}.xhtml">Start of Content</a></li>
  </ol>
</nav>`;
  zip.file('OEBPS/nav.xhtml', xhtml('Contents', navBody));

  // toc.ncx (EPUB2 fallback)
  const navPoints = chapters
    .map(
      (c, index) => `    <navPoint id="navPoint-${index + 1}" playOrder="${index + 1}">
      <navLabel><text>Chapter ${c.chapterNumber} — ${escapeXml(c.title)}</text></navLabel>
      <content src="chapter-${String(c.chapterNumber).padStart(3, '0')}.xhtml"/>
    </navPoint>`,
    )
    .join('\n');
  const ncx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${bookId}"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>${escapeXml(project.title)}</text></docTitle>
  <navMap>
${navPoints}
  </navMap>
</ncx>
`;
  zip.file('OEBPS/toc.ncx', ncx);

  // Package document
  const manifestChapters = chapters
    .map(
      (c) =>
        `    <item id="chapter-${c.chapterNumber}" href="chapter-${String(c.chapterNumber).padStart(3, '0')}.xhtml" media-type="application/xhtml+xml"/>`,
    )
    .join('\n');
  const spineChapters = chapters.map((c) => `    <itemref idref="chapter-${c.chapterNumber}"/>`).join('\n');
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="en">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">${bookId}</dc:identifier>
    <dc:title>${escapeXml(project.title)}</dc:title>
    <dc:language>en</dc:language>
    <dc:description>${escapeXml(`${subtitleFor(project)}. ${project.premise}`)}</dc:description>
    <meta property="dcterms:modified">${modified}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="css" href="styles.css" media-type="text/css"/>
    <item id="titlepage" href="titlepage.xhtml" media-type="application/xhtml+xml"/>
${manifestChapters}
  </manifest>
  <spine toc="ncx">
    <itemref idref="titlepage"/>
    <itemref idref="nav"/>
${spineChapters}
  </spine>
</package>
`;
  zip.file('OEBPS/content.opf', opf);

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    mimeType: 'application/epub+zip',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  return Buffer.from(buffer);
}
