import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import {
  normalizeHeaderKey,
  parseCsvText,
  parseWorkbookArrayBuffer,
  type ParsedSpreadsheetResult,
} from '@/utils/spreadsheet-parser';

export { normalizeHeaderKey, parseCsvText, parseWorkbookArrayBuffer, type ParsedSpreadsheetResult };

/**
 * Membuka pemilih dokumen sistem (.csv / .xlsx / .xls) dan mem-parsing datanya lintas platform.
 */
export async function pickAndParseSpreadsheet(): Promise<ParsedSpreadsheetResult | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: [
      'text/csv',
      'text/comma-separated-values',
      'application/csv',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
    ],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  const fileName = asset.name || 'impor-data';
  const lowerName = fileName.toLowerCase();
  const isExcel =
    lowerName.endsWith('.xlsx') ||
    lowerName.endsWith('.xls') ||
    (asset.mimeType ?? '').includes('spreadsheetml') ||
    (asset.mimeType ?? '').includes('ms-excel');

  if (Platform.OS === 'web') {
    const webFile = (asset as { file?: Blob }).file;
    if (isExcel) {
      const buf = webFile
        ? await webFile.arrayBuffer()
        : await (await fetch(asset.uri)).arrayBuffer();
      return parseWorkbookArrayBuffer(buf, fileName);
    }
    const text = webFile ? await webFile.text() : await (await fetch(asset.uri)).text();
    return parseCsvText(text, fileName);
  }

  const nativeFile = new File(asset.uri);
  if (isExcel) {
    const buffer = await nativeFile.arrayBuffer();
    return parseWorkbookArrayBuffer(buffer, fileName);
  }

  const text = await nativeFile.text();
  return parseCsvText(text, fileName);
}
