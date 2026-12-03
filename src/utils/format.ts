/**
 * Helper pemformatan & normalisasi nilai domain LabPortal.
 */

const RUPIAH_FORMATTER = new Intl.NumberFormat('id-ID');

/**
 * Memformat angka ke format Rupiah Indonesia, misal 10000 -> "Rp 10.000".
 */
export function formatRupiah(amount: number): string {
  if (!Number.isFinite(amount)) {
    return 'Rp 0';
  }
  const rounded = Math.round(amount);
  const absFormatted = RUPIAH_FORMATTER.format(Math.abs(rounded));
  return rounded < 0 ? `-Rp ${absFormatted}` : `Rp ${absFormatted}`;
}

export function normalizeEmailLower(email: string): string {
  return email.trim().toLowerCase();
}

const SCIENTIFIC_NOTATION_REGEX = /^([+-]?\d+)(?:[.,](\d+))?[eE]\+?(\d+)$/;

/**
 * Mengubah representasi numerik sel spreadsheet atau notasi ilmiah berpresisi penuh menjadi string integer tanpa kehilangan digit.
 */
export function expandFullScientificInteger(raw: string): string | null {
  const match = SCIENTIFIC_NOTATION_REGEX.exec(raw.trim());
  if (!match) return null;

  const intPart = match[1].replace(/^\+/, '');
  if (intPart.startsWith('-')) return null;
  const fracPart = match[2] ?? '';
  const exponent = Number(match[3]);
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 30) {
    return null;
  }

  const significantDigits = `${intPart}${fracPart}`;
  // Jika eksponen melebihi digit pecahan, digit ekor sudah hilang saat diekspor ke notasi ilmiah singkat (mis. 2.40601E+13)
  if (fracPart.length < exponent) {
    return null;
  }

  const integerDigits = significantDigits.slice(0, intPart.length + exponent);
  const trailingFrac = significantDigits.slice(intPart.length + exponent);
  if (trailingFrac && !/^0+$/.test(trailingFrac)) {
    return null;
  }
  return integerDigits;
}

/**
 * Mendeteksi nilai NIM yang terpotong menjadi notasi ilmiah singkat oleh Excel/CSV (mis. "2.40601E+13").
 */
export function isTruncatedScientificNim(raw: string): boolean {
  const trimmed = raw.trim().replace(/^'+/, '');
  return SCIENTIFIC_NOTATION_REGEX.test(trimmed) && expandFullScientificInteger(trimmed) === null;
}

export function normalizeNim(nim: string): string {
  const cleaned = nim.trim().replace(/^'+/, '').replace(/\s+/g, '');
  if (!cleaned) return '';

  const expanded = expandFullScientificInteger(cleaned);
  if (expanded) {
    return expanded;
  }

  // Biarkan bentuk notasi ilmiah singkat tetap utuh agar validasi dapat memberi pesan error yang akurat
  if (SCIENTIFIC_NOTATION_REGEX.test(cleaned)) {
    return cleaned.toUpperCase();
  }

  return cleaned.replace(/-/g, '');
}

export function sanitizeDocKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function normalizeKodeLab(kode: string): string {
  return kode.trim().toUpperCase().replace(/\s+/g, '-');
}
