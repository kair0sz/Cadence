import { inspectPdfMetadata, pdfParser } from './pdfParser';
import { textParser } from './textParser';
import type { DocumentParser, ParsedDocument, PdfParseOptions } from './types';

const registeredParsers: DocumentParser<any>[] = [textParser, pdfParser];

function getFileExtension(filename: string): string {
  const lastDot = filename.lastIndexOf('.');
  if (lastDot < 0) {
    return '';
  }
  return filename.slice(lastDot).toLowerCase();
}

export function isPdfFile(file: File): boolean {
  return getFileExtension(file.name) === '.pdf' || file.type === 'application/pdf';
}

export function getSupportedExtensions(): string[] {
  return registeredParsers.flatMap((parser) => parser.extensions);
}

export function getAcceptAttribute(): string {
  return getSupportedExtensions().join(',');
}

export async function parseUploadedFile(
  file: File,
  options?: PdfParseOptions
): Promise<ParsedDocument> {
  const extension = getFileExtension(file.name);
  const parser = registeredParsers.find((candidate) =>
    candidate.extensions.some((ext) => ext.toLowerCase() === extension)
  );

  if (!parser) {
    const supported = getSupportedExtensions().join(', ');
    const shownExt = extension || 'unknown';
    throw new Error(
      `Unsupported file format (${shownExt}). Please upload a ${supported} file.`
    );
  }

  const parsed = await parser.parse(file, options);
  if (!parsed.content.trim()) {
    throw new Error(
      `"${file.name}" did not contain extractable text. Try adjusting the page crop margins or choosing a text-based document.`
    );
  }

  return parsed;
}

export { inspectPdfMetadata };
export type {
  DocumentParser,
  NormalizedBox,
  ParsedDocument,
  PdfFigureRegion,
  PdfParseOptions,
} from './types';
