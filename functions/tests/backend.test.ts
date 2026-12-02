import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';

import { buildDeterministicInvoiceNumber } from '../src/lateness.js';
import { mapMidtransStatus, verifyMidtransSignature } from '../src/midtrans.js';

test('verifyMidtransSignature accepts valid SHA-512 signature and rejects tampering', () => {
  const prevKey = process.env.MIDTRANS_SERVER_KEY;
  process.env.MIDTRANS_SERVER_KEY = 'SB-Mid-server-unit-test-secret';

  try {
    const orderId = 'INV-20261202-ABCD1234-1';
    const statusCode = '200';
    const grossAmount = '10000.00';
    const validSig = crypto
      .createHash('sha512')
      .update(`${orderId}${statusCode}${grossAmount}${process.env.MIDTRANS_SERVER_KEY}`)
      .digest('hex');

    assert.equal(
      verifyMidtransSignature({
        orderId,
        statusCode,
        grossAmount,
        signatureKey: validSig,
      }),
      true
    );

    assert.equal(
      verifyMidtransSignature({
        orderId,
        statusCode,
        grossAmount: '5000.00',
        signatureKey: validSig,
      }),
      false
    );

    assert.equal(
      verifyMidtransSignature({
        orderId,
        statusCode,
        grossAmount,
        signatureKey: 'invalid-signature',
      }),
      false
    );
  } finally {
    if (prevKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = prevKey;
  }
});

test('mapMidtransStatus maps Midtrans statuses according to SRS4', () => {
  assert.equal(mapMidtransStatus('settlement'), 'success');
  assert.equal(mapMidtransStatus('pending'), 'pending');
  assert.equal(mapMidtransStatus('capture', 'accept'), 'success');
  assert.equal(mapMidtransStatus('capture', 'challenge'), 'pending');
  assert.equal(mapMidtransStatus('capture', 'deny'), 'failed');
  assert.equal(mapMidtransStatus('deny'), 'failed');
  assert.equal(mapMidtransStatus('expire'), 'failed');
  assert.equal(mapMidtransStatus('cancel'), 'failed');
  assert.equal(mapMidtransStatus('refund'), null);
});

test('buildDeterministicInvoiceNumber is stable and formats WIB date', () => {
  const refMs = Date.UTC(2026, 11, 1, 20, 0, 0); // 2026-12-02 03:00 WIB
  const inv1 = buildDeterministicInvoiceNumber('sesi-1_uid-1', refMs);
  const inv2 = buildDeterministicInvoiceNumber('sesi-1_uid-1', refMs);
  assert.equal(inv1, inv2);
  assert.match(inv1, /^INV-20261202-[A-F0-9]{8}$/);
});
