import { textParser } from './textParser';
import type { DocumentParser, ParsedDocument } from './types';

const registeredParsers: DocumentParser[] = [textParser];

function getFileExtension(filename: string): string {
  const lastDot = filename.lastIndexOf('.');
  if (lastDot < 0) {
    return '';
  }
  return filename.slice(lastDot).toLowerCase();
}

export function getSupportedExtensions(): string[] {
  return registeredParsers.flatMap((parser) => parser.extensions);
}

export function getAcceptAttribute(): string {
  return getSupportedExtensions().join(',');
}

export async function parseUploadedFile(file: File): Promise<ParsedDocument> {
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

  const parsed = await parser.parse(file);
  if (!parsed.content.trim()) {
    throw new Error(`"${file.name}" appears to be empty. Please choose a file with readable text.`);
  }

  return parsed;
}

export type { DocumentParser, ParsedDocument } from './types';
