import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPin, signStaffToken, verifyPin, verifyStaffToken } from './pinAuth';

test('hashPin and verifyPin validate correct 4-digit PINs and reject wrong PINs', () => {
  const stored = hashPin('1111');
  assert.equal(verifyPin('1111', stored), true);
  assert.equal(verifyPin('2222', stored), false);
  assert.equal(verifyPin('1111', 'malformed'), false);
});

test('signStaffToken and verifyStaffToken sign and verify shift tokens safely', () => {
  const token = signStaffToken({
    code: 'dr_rajanikant',
    name: 'Dr. Rajanikant Arvind Chaudhari',
    role: 'doctor',
    department: 'skin',
  });
  const payload = verifyStaffToken(token);
  assert.ok(payload);
  assert.equal(payload.code, 'dr_rajanikant');
  assert.equal(payload.role, 'doctor');
  assert.equal(payload.department, 'skin');

  const tampered = `${token}tamper`;
  assert.equal(verifyStaffToken(tampered), null);
});
