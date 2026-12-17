import test from 'node:test';
import assert from 'node:assert/strict';
import { getDefaultPathForRole, resolveClinicRoute } from './clinicRoutes.ts';

test('unauthenticated requests always resolve to /login', () => {
  assert.equal(resolveClinicRoute('/', null).path, '/login');
  assert.equal(resolveClinicRoute('/doctor/consult', null).path, '/login');
  assert.equal(resolveClinicRoute('/login', null).section, 'login');
});

test('role default paths map cleanly per staff role', () => {
  assert.equal(getDefaultPathForRole('doctor'), '/doctor/queue');
  assert.equal(getDefaultPathForRole('receptionist'), '/reception/desk');
  assert.equal(getDefaultPathForRole('super_admin'), '/admin/overview');
});

test('role-protected sub-pages enforce RBAC and resolve cleanly', () => {
  const docConsult = resolveClinicRoute('/doctor/consult', 'doctor');
  assert.equal(docConsult.path, '/doctor/consult');
  assert.equal(docConsult.doctorPage, 'consult');

  // Receptionist visiting a doctor URL falls back cleanly to reception desk
  const recGuarded = resolveClinicRoute('/doctor/consult', 'receptionist');
  assert.equal(recGuarded.path, '/reception/desk');
  assert.equal(recGuarded.receptionPage, 'desk');

  const recBilling = resolveClinicRoute('/reception/billing', 'receptionist');
  assert.equal(recBilling.path, '/reception/billing');
  assert.equal(recBilling.receptionPage, 'billing');

  const adminStaff = resolveClinicRoute('/admin/staff', 'super_admin');
  assert.equal(adminStaff.path, '/admin/staff');
  assert.equal(adminStaff.adminPage, 'staff');
});
