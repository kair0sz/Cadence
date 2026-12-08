import type { DocumentFormat } from '../types/reader';
import type { DocumentParser, ParsedDocument } from './types';

function stripExtension(filename: string): string {
  const lastDot = filename.lastIndexOf('.');
  if (lastDot <= 0) {
    return filename.trim() || 'Untitled Document';
  }
  return filename.slice(0, lastDot).trim() || 'Untitled Document';
}

function getFormatFromFilename(filename: string): DocumentFormat {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) {
    return 'markdown';
  }
  return 'plain';
}

export const textParser: DocumentParser = {
  extensions: ['.txt', '.md'],

  async parse(file: File): Promise<ParsedDocument> {
    const content = await file.text();
    return {
      title: stripExtension(file.name),
      content,
      format: getFormatFromFilename(file.name),
    };
  },
};
