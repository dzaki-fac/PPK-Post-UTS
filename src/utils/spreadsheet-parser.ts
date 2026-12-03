import Papa from 'papaparse';
import * as XLSX from 'xlsx';

export interface ParsedSpreadsheetResult {
  fileName: string;
  headers: string[];
  rows: Record<string, string>[];
}

export function normalizeHeaderKey(rawHeader: string): string {
  return rawHeader
    .replace(/^\uFEFF/, '')
    .replace(/\*/g, '')
    .replace(/\((opsional|wajib|required|optional)\)/gi, '')
    .replace(/[:.]/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

function formatSpreadsheetCellValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    if (Number.isInteger(value)) {
      return value.toFixed(0);
    }
    return String(value);
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    return value.toISOString().slice(0, 10);
  }
  return String(value).trim();
}

function cleanRowObject(raw: Record<string, unknown>): Record<string, string> {
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const normKey = normalizeHeaderKey(k);
    if (!normKey) continue;
    cleaned[normKey] = formatSpreadsheetCellValue(v);
  }
  return cleaned;
}

function isEmptyOrCommentRow(row: Record<string, string>): boolean {
  const values = Object.values(row);
  if (values.every((v) => !v.trim())) return true;
  const firstNonEmpty = values.find((v) => v.trim().length > 0) ?? '';
  return firstNonEmpty.trim().startsWith('#');
}

function prepareCsvInput(csvText: string): { text: string; delimiter?: string } {
  const lines = csvText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  let delimiter: string | undefined;
  let startIndex = 0;

  while (startIndex < lines.length) {
    const trimmed = lines[startIndex].trim();
    if (!trimmed) {
      startIndex += 1;
      continue;
    }
    const sepMatch = /^sep=(.+)$/i.exec(trimmed);
    if (sepMatch) {
      const rawSep = sepMatch[1].trim();
      if (rawSep === '\\t') delimiter = '\t';
      else if (rawSep.length > 0) delimiter = rawSep[0];
      startIndex += 1;
      continue;
    }
    if (trimmed.startsWith('#')) {
      startIndex += 1;
      continue;
    }
    break;
  }

  return {
    text: lines.slice(startIndex).join('\n'),
    delimiter,
  };
}

function runPapaParse(csvBody: string, delimiter?: string) {
  return Papa.parse<Record<string, unknown>>(csvBody, {
    header: true,
    skipEmptyLines: 'greedy',
    ...(delimiter ? { delimiter } : {}),
    transformHeader: (h) => normalizeHeaderKey(h),
  });
}

export function parseCsvText(csvText: string, fileName = 'data.csv'): ParsedSpreadsheetResult {
  const { text: body, delimiter } = prepareCsvInput(csvText);
  if (!body.trim()) {
    return { fileName, headers: [], rows: [] };
  }

  let parsed = runPapaParse(body, delimiter);
  let rawFields = (parsed.meta.fields ?? []).map(normalizeHeaderKey).filter(Boolean);

  if (!delimiter && rawFields.length <= 1) {
    const firstHeaderLine = body.split('\n', 1)[0] ?? '';
    const fallbackDelimiter = firstHeaderLine.includes(';')
      ? ';'
      : firstHeaderLine.includes('\t')
        ? '\t'
        : undefined;
    if (fallbackDelimiter) {
      parsed = runPapaParse(body, fallbackDelimiter);
      rawFields = (parsed.meta.fields ?? []).map(normalizeHeaderKey).filter(Boolean);
    }
  }

  const rows = parsed.data.map(cleanRowObject).filter((row) => !isEmptyOrCommentRow(row));
  return { fileName, headers: rawFields, rows };
}

export function parseWorkbookArrayBuffer(
  buffer: ArrayBuffer,
  fileName = 'data.xlsx'
): ParsedSpreadsheetResult {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { fileName, headers: [], rows: [] };
  }
  const sheet = workbook.Sheets[firstSheetName];
  // Gunakan raw: true agar angka NIM 14 digit tidak diformat Excel/SheetJS menjadi notasi ilmiah (2.40601E+13)
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: true,
  });

  const headerSet = new Set<string>();
  const rows = rawRows
    .map((raw) => {
      const cleaned = cleanRowObject(raw);
      Object.keys(cleaned).forEach((k) => headerSet.add(k));
      return cleaned;
    })
    .filter((row) => !isEmptyOrCommentRow(row));

  return { fileName, headers: Array.from(headerSet), rows };
}
