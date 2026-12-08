import type { DocumentFormat } from '../types/reader';

export interface ParsedDocument {
  title: string;
  content: string;
  format: DocumentFormat;
}

export interface DocumentParser {
  extensions: string[];
  parse(file: File): Promise<ParsedDocument>;
}
