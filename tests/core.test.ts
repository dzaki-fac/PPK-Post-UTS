import assert from 'node:assert/strict';
import test from 'node:test';

import {
  expandFullScientificInteger,
  formatRupiah,
  isTruncatedScientificNim,
  normalizeEmailLower,
  normalizeKodeLab,
  normalizeNim,
  sanitizeDocKey,
} from '@/utils/format';
import { evaluateLateness } from '@/utils/lateness';
import { computePagination, getPaginationPageNumbers } from '@/utils/pagination';
import { buildSessionQrPayload, parseSessionQrPayload } from '@/utils/qr-payload';
import { getHomeRouteByRole, normalizeRole, tryNormalizeRole } from '@/utils/role';
import {
  formatWib,
  formatWibWithSeconds,
  getWibPeriodRange,
  parseWibDateTime,
  shiftWibAnchor,
  toWibDateString,
} from '@/utils/wib';

test('evaluateLateness handles boundary, late, and startedAt override', () => {
  const scheduled = parseWibDateTime('2026-12-02', '08:00');
  assert.ok(scheduled);
  const startIso = scheduled.toISOString();

  // Tepat pada akhir masa tenggang (15 menit) masih dianggap tepat waktu ('hadir')
  const atDeadline = new Date(scheduled.getTime() + 15 * 60 * 1000);
  const onDeadline = evaluateLateness({
    startAt: startIso,
    graceMinutes: 15,
    checkedInAt: atDeadline,
  });
  assert.equal(onDeadline.status, 'hadir');
  assert.equal(onDeadline.lateness.isLate, false);

  // 1 ms setelah masa tenggang menjadi 'terlambat'
  const pastDeadline = new Date(scheduled.getTime() + 15 * 60 * 1000 + 1);
  const late = evaluateLateness({
    startAt: startIso,
    graceMinutes: 15,
    checkedInAt: pastDeadline,
  });
  assert.equal(late.status, 'terlambat');
  assert.equal(late.lateness.isLate, true);
  assert.equal(late.lateness.minutesAfterStart, 15);

  // Jika sesi baru dibuka 10 menit setelah jadwal, baseline bergeser ke startedAt
  const startedLateIso = new Date(scheduled.getTime() + 10 * 60 * 1000).toISOString();
  const checkWithinShiftedGrace = new Date(scheduled.getTime() + 20 * 60 * 1000);
  const shifted = evaluateLateness({
    startAt: startIso,
    startedAt: startedLateIso,
    graceMinutes: 15,
    checkedInAt: checkWithinShiftedGrace,
  });
  assert.equal(shifted.status, 'hadir');
});

test('WIB utilities parse Indonesian/ISO dates accurately in UTC+7', () => {
  const dtIso = parseWibDateTime('2026-12-02', '07:30');
  assert.ok(dtIso);
  assert.equal(dtIso.toISOString(), '2026-12-02T00:30:00.000Z');

  const dtIndo = parseWibDateTime('19 Nov 2026', '07.30');
  assert.ok(dtIndo);
  assert.equal(dtIndo.toISOString(), '2026-11-19T00:30:00.000Z');

  assert.equal(toWibDateString('2026-12-01T20:00:00.000Z'), '2026-12-02');
  assert.equal(formatWib('2026-12-02T00:30:00.000Z'), '02 Des 2026, 07:30 WIB');
  assert.equal(
    formatWibWithSeconds('2026-12-02T00:30:45.000Z'),
    '02 Des 2026, 07:30:45 WIB'
  );

  const dayRange = getWibPeriodRange('hari', new Date('2026-12-02T00:30:00.000Z'));
  assert.equal(dayRange.startDateStr, '2026-12-02');
  assert.equal(dayRange.endDateStr, '2026-12-02');

  const nextDay = shiftWibAnchor('hari', new Date('2026-12-02T05:00:00.000Z'), 1);
  assert.equal(toWibDateString(nextDay), '2026-12-03');
});

test('QR payload builder & parser round-trip and reject invalid payloads', () => {
  const payload = buildSessionQrPayload('sesi-ppk-1', '2401');
  assert.equal(payload, 'LABPORTAL_QR:sesi-ppk-1:2401');

  const parsed = parseSessionQrPayload(payload);
  assert.deepEqual(parsed, { sessionId: 'sesi-ppk-1', kodeSesi: '2401' });

  const jsonParsed = parseSessionQrPayload('{"sessionId":"sesi-2","kodeSesi":"9988"}');
  assert.deepEqual(jsonParsed, { sessionId: 'sesi-2', kodeSesi: '9988' });

  assert.equal(parseSessionQrPayload('invalid-qr'), null);
  assert.equal(parseSessionQrPayload('LABPORTAL_QR:sesi-1:123'), null);
});

test('Role normalization and home routing follow SRS4 contract', () => {
  assert.equal(normalizeRole('asisten'), 'asprak');
  assert.equal(normalizeRole('asprak'), 'asprak');
  assert.equal(normalizeRole('aslab'), 'aslab');
  assert.equal(normalizeRole('praktikan'), 'praktikan');
  assert.equal(tryNormalizeRole('unknown'), null);

  assert.equal(getHomeRouteByRole('aslab'), '/aslab/dashboard');
  assert.equal(getHomeRouteByRole('asprak'), '/asisten/jadwal');
  assert.equal(getHomeRouteByRole('asisten'), '/asisten/jadwal');
  assert.equal(getHomeRouteByRole('praktikan'), '/praktikan/jadwal');
});

test('Formatting and key sanitization helpers normalize cleanly', () => {
  assert.equal(formatRupiah(10000), 'Rp 10.000');
  assert.equal(formatRupiah(Number.NaN), 'Rp 0');
  assert.equal(normalizeEmailLower('  User@Students.UNDIP.AC.ID '), 'user@students.undip.ac.id');
  assert.equal(normalizeNim(' 2406 0124 120026 '), '24060124120026');
  assert.equal(normalizeNim(" '24060124120026 "), '24060124120026');
  assert.equal(normalizeNim('2.4060124120026e+13'), '24060124120026');
  assert.equal(normalizeNim('2.40601E+13'), '2.40601E+13');
  assert.equal(expandFullScientificInteger('2.4060124120026E+13'), '24060124120026');
  assert.equal(isTruncatedScientificNim('2.40601E+13'), true);
  assert.equal(isTruncatedScientificNim('24060124120026'), false);
  assert.equal(sanitizeDocKey('user+1@test.com'), 'user_1_test.com');
  assert.equal(normalizeKodeLab(' lab sc '), 'LAB-SC');
});

test('Pagination helpers slice 10 items per page, clamp bounds, and compact page numbers', () => {
  const empty = computePagination(0, 3, 10);
  assert.equal(empty.page, 1);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.startIndex, 0);
  assert.equal(empty.endIndex, 0);

  const page2 = computePagination(31, 2, 10);
  assert.equal(page2.page, 2);
  assert.equal(page2.totalPages, 4);
  assert.equal(page2.startIndex, 11);
  assert.equal(page2.endIndex, 20);
  assert.equal(page2.sliceStart, 10);
  assert.equal(page2.sliceEnd, 20);
  assert.equal(page2.hasPrev, true);
  assert.equal(page2.hasNext, true);

  const clamped = computePagination(15, 99, 10);
  assert.equal(clamped.page, 2);
  assert.equal(clamped.startIndex, 11);
  assert.equal(clamped.endIndex, 15);
  assert.equal(clamped.hasNext, false);

  assert.deepEqual(getPaginationPageNumbers(1, 1), [1]);
  assert.deepEqual(getPaginationPageNumbers(2, 4), [1, 2, 3, 4]);
  assert.deepEqual(getPaginationPageNumbers(1, 10), [1, 2, 'ellipsis', 10]);
  assert.deepEqual(getPaginationPageNumbers(5, 10), [1, 'ellipsis', 4, 5, 6, 'ellipsis', 10]);
});
