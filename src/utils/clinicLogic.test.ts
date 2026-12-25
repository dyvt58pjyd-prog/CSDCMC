import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRxBundle,
  calculateInvoiceTotals,
  canStaffManageVisit,
  computeFollowUpDate,
  evaluateFollowUpEligibility,
  filterPatientsForDepartment,
  filterRecordsByDepartment,
  findDuplicatePatientMatches,
  formatInr,
  formatTitleCaseName,
  formatToken,
  normalizePhoneDigits,
  toggleStringItem,
} from './clinicLogic';

test('formatToken formats Skin and Dental tokens with zero-padded numbers', () => {
  assert.equal(formatToken('skin', 1), 'S-01');
  assert.equal(formatToken('skin', 12), 'S-12');
  assert.equal(formatToken('dental', 3), 'D-03');
});

test('formatInr formats Indian Rupee values cleanly', () => {
  assert.equal(formatInr(350), '₹350');
  assert.equal(formatInr(1500), '₹1,500');
  assert.equal(formatInr(0), '₹0');
});

test('computeFollowUpDate calculates target YYYY-MM-DD accurately across month boundaries', () => {
  assert.equal(computeFollowUpDate('2026-12-28', 7), '2027-01-04');
  assert.equal(computeFollowUpDate('2026-12-17', 5), '2026-12-22');
  assert.equal(computeFollowUpDate('2026-12-17', 0), '');
});

test('toggleStringItem adds and removes items cleanly', () => {
  const step1 = toggleStringItem(['Acne'], 'Melasma');
  assert.deepEqual(step1, ['Acne', 'Melasma']);
  const step2 = toggleStringItem(step1, 'Acne');
  assert.deepEqual(step2, ['Melasma']);
});

test('applyRxBundle merges medicines idempotently without duplicating existing items', () => {
  const existing = [
    {
      medicine: 'Adapalene + Clindamycin Gel',
      dosage: 'Thin layer',
      frequency: 'HS (Night)',
      duration: '30 days',
      instructions: 'Apply on clean dry face',
    },
  ];
  const bundle = [
    {
      medicine: 'adapalene + clindamycin gel',
      dosage: 'Thin layer',
      frequency: 'HS',
      duration: '30 days',
      instructions: 'Night',
    },
    {
      medicine: 'Benzoyl Peroxide 2.5% Facewash',
      dosage: 'Wash',
      frequency: 'BD',
      duration: '30 days',
      instructions: 'Morning & evening',
    },
  ];
  const result = applyRxBundle(existing, bundle);
  assert.equal(result.length, 2);
  assert.equal(result[1].medicine, 'Benzoyl Peroxide 2.5% Facewash');
});

test('calculateInvoiceTotals computes consultation + procedures with clamped discount', () => {
  const result = calculateInvoiceTotals(
    400,
    [
      { name: 'Root Canal Treatment (RCT)', fee: 3500, tooth: '36' },
      { name: 'Digital RVG X-Ray', fee: 300, tooth: '36' },
    ],
    200,
  );
  assert.equal(result.items.length, 3);
  assert.equal(result.items[1].label, 'Root Canal Treatment (RCT) (Tooth #36)');
  assert.equal(result.subtotal, 4200);
  assert.equal(result.discount, 200);
  assert.equal(result.total, 4000);

  const overDiscount = calculateInvoiceTotals(300, [], 999);
  assert.equal(overDiscount.total, 0);
  assert.equal(overDiscount.discount, 300);
});

test('canStaffManageVisit enforces department RBAC', () => {
  assert.equal(canStaffManageVisit('doctor', 'skin', 'dr_rajanikant', 'skin', 'dr_rajanikant'), true);
  assert.equal(canStaffManageVisit('doctor', 'skin', 'dr_rajanikant', 'dental', 'dr_shrutika'), false);
  assert.equal(canStaffManageVisit('doctor', 'dental', 'dr_shrutika', 'dental', 'dr_priyanka'), true);
  assert.equal(canStaffManageVisit('doctor', 'dental', 'dr_shrutika', 'skin', 'dr_rajanikant'), false);
  assert.equal(canStaffManageVisit('receptionist', 'reception', 'reception', 'skin', 'dr_rajanikant'), true);
  assert.equal(canStaffManageVisit('super_admin', 'admin', 'super_admin', 'dental', 'dr_priyanka'), true);
});

test('filterPatientsForDepartment & filterRecordsByDepartment keep Skin and Dental records strictly separated', () => {
  const patients = [{ id: 1 }, { id: 2 }, { id: 3 }];
  const visits = [
    { id: 10, patientId: 1, department: 'skin' },
    { id: 11, patientId: 2, department: 'dental' },
    { id: 12, patientId: 2, department: 'skin' },
  ];
  const appts = [{ id: 20, patientId: 3, department: 'dental' }];
  const invoices = [
    { id: 30, department: 'skin' },
    { id: 31, department: 'dental' },
  ];

  assert.deepEqual(
    filterPatientsForDepartment(patients, visits, appts, 'skin').map((p) => p.id),
    [1, 2],
  );
  assert.deepEqual(
    filterPatientsForDepartment(patients, visits, appts, 'dental').map((p) => p.id),
    [2, 3],
  );

  const skinRec = filterRecordsByDepartment(visits, invoices, 'skin');
  assert.deepEqual(skinRec.visits.map((v) => v.id), [10, 12]);
  assert.deepEqual(skinRec.invoices.map((i) => i.id), [30]);

  const dentalRec = filterRecordsByDepartment(visits, invoices, 'dental');
  assert.deepEqual(dentalRec.visits.map((v) => v.id), [11]);
  assert.deepEqual(dentalRec.invoices.map((i) => i.id), [31]);
});

test('findDuplicatePatientMatches detects same patient returning across +91/spacing while allowing family members', () => {
  assert.equal(normalizePhoneDigits('+91 97654-32109'), '9765432109');
  const existing = [
    { id: 3, fullName: 'Rajeshwari Patil', phone: '9765432109' },
  ];

  const returningMatch = findDuplicatePatientMatches(existing, '+91 97654 32109', '  rajeshwari   patil ');
  assert.equal(returningMatch.exactMatch?.id, 3);
  assert.equal(returningMatch.phoneMatches.length, 1);

  const familyMember = findDuplicatePatientMatches(existing, '9765432109', 'Suresh Patil');
  assert.equal(familyMember.exactMatch, null);
  assert.equal(familyMember.phoneMatches.length, 1);
});

test('evaluateFollowUpEligibility distinguishes on-time vs late follow-up visits', () => {
  const history = [
    { id: 1, visitDate: '2026-11-01', followUpDays: 30, followUpDate: '2026-12-01' },
  ];

  // Arrived on time (before or on due date)
  const onTime = evaluateFollowUpEligibility(2, '2026-11-28', history);
  assert.equal(onTime.status, 'on_time');
  assert.equal(onTime.dueDate, '2026-12-01');
  assert.equal(onTime.daysLate, 0);

  const onDueDate = evaluateFollowUpEligibility(3, '2026-12-01', history);
  assert.equal(onDueDate.status, 'on_time');

  // Missed follow-up (came late) -> normal registration fee
  const late = evaluateFollowUpEligibility(4, '2026-12-10', history);
  assert.equal(late.status, 'late');
  assert.equal(late.daysLate, 9);

  // No previous scheduled follow-up
  const none = evaluateFollowUpEligibility(5, '2026-12-10', []);
  assert.equal(none.status, 'none');
});

test('formatTitleCaseName capitalizes the first letter and every word after spaces', () => {
  assert.equal(formatTitleCaseName('rahul sharma'), 'Rahul Sharma');
  assert.equal(formatTitleCaseName('anita  deshmukh '), 'Anita  Deshmukh ');
  assert.equal(formatTitleCaseName('dr. rajanikant chaudhari'), 'Dr. Rajanikant Chaudhari');
});


