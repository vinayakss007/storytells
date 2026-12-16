import { NextResponse } from 'next/server';
import { ApiError, handleRouteError } from '@/lib/api/helpers';
import { requireProject } from '@/lib/api/guards';
import { buildExport, EXPORT_FORMATS, isExportFormat } from '@/lib/export';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    requireProject(id);
    const url = new URL(request.url);
    const format = url.searchParams.get('format') || '';
    if (!isExportFormat(format)) {
      throw new ApiError(400, `Unknown export format "${format}". Use one of: ${EXPORT_FORMATS.join(', ')}.`);
    }
    const built = await buildExport(id, format);
    return new NextResponse(new Uint8Array(built.data), {
      status: 200,
      headers: {
        'Content-Type': built.contentType,
        'Content-Disposition': `attachment; filename="${built.filename}"`,
        'Content-Length': String(built.data.length),
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
