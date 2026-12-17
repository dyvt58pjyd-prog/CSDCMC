import { count } from 'drizzle-orm';
import { db } from './index.ts';
import {
  clinicalTemplates,
  invoices,
  patients,
  staffProfiles,
  visits,
} from './schema.ts';
import { hashPin } from '../services/pinAuth.ts';
import { calculateInvoiceTotals, getTodayYmd } from '../utils/clinicLogic.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureClinicSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeedOnce().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

async function runSeedOnce(): Promise<void> {
  const existingStaff = await db.select({ value: count() }).from(staffProfiles);
  if ((existingStaff[0]?.value ?? 0) === 0) {
    await db
      .insert(staffProfiles)
      .values([
        {
          code: 'dr_rajanikant',
          name: 'Dr. Rajanikant Arvind Chaudhari',
          credentials: 'MBBS, DDV (Mumbai)',
          department: 'skin',
          role: 'doctor',
          pinHash: hashPin('1111'),
          defaultFee: 400,
          isActive: true,
        },
        {
          code: 'dr_shrutika',
          name: 'Dr. Shrutika Tulaskar (Chaudhari)',
          credentials: 'MDS',
          department: 'dental',
          role: 'doctor',
          pinHash: hashPin('2222'),
          defaultFee: 350,
          isActive: true,
        },
        {
          code: 'dr_priyanka',
          name: 'Dr. Priyanka Chaudhari (Anokar)',
          credentials: 'BDS',
          department: 'dental',
          role: 'doctor',
          pinHash: hashPin('3333'),
          defaultFee: 250,
          isActive: true,
        },
        {
          code: 'reception',
          name: 'Clinic Reception Desk',
          credentials: 'Front Office & Billing',
          department: 'reception',
          role: 'receptionist',
          pinHash: hashPin('4444'),
          defaultFee: 0,
          isActive: true,
        },
        {
          code: 'super_admin',
          name: 'Super Admin',
          credentials: 'Clinic Director · Khamgaon',
          department: 'admin',
          role: 'super_admin',
          pinHash: hashPin('0000'),
          defaultFee: 0,
          isActive: true,
        },
      ])
      .onConflictDoNothing();
  }

  const existingTemplates = await db.select({ value: count() }).from(clinicalTemplates);
  if ((existingTemplates[0]?.value ?? 0) === 0) {
    await db.insert(clinicalTemplates).values([
      // SKIN COMPLAINTS
      { department: 'skin', category: 'complaint', title: 'Acne & Pimples', payload: {}, defaultFee: 0, sortOrder: 1 },
      { department: 'skin', category: 'complaint', title: 'Itching & Fungal Rash', payload: {}, defaultFee: 0, sortOrder: 2 },
      { department: 'skin', category: 'complaint', title: 'Hair Fall / Thinning', payload: {}, defaultFee: 0, sortOrder: 3 },
      { department: 'skin', category: 'complaint', title: 'Facial Pigmentation / Melasma', payload: {}, defaultFee: 0, sortOrder: 4 },
      { department: 'skin', category: 'complaint', title: 'Dry Scaly Patches / Eczema', payload: {}, defaultFee: 0, sortOrder: 5 },
      { department: 'skin', category: 'complaint', title: 'Hives / Allergic Wheals', payload: {}, defaultFee: 0, sortOrder: 6 },
      { department: 'skin', category: 'complaint', title: 'Dandruff / Seborrheic Scalp', payload: {}, defaultFee: 0, sortOrder: 7 },
      { department: 'skin', category: 'complaint', title: 'Wart / Skin Tag Removal', payload: {}, defaultFee: 0, sortOrder: 8 },
      { department: 'skin', category: 'complaint', title: 'White Patches (Vitiligo)', payload: {}, defaultFee: 0, sortOrder: 9 },

      // SKIN DIAGNOSES
      { department: 'skin', category: 'diagnosis', title: 'Acne Vulgaris (Grade II)', payload: {}, defaultFee: 0, sortOrder: 1 },
      { department: 'skin', category: 'diagnosis', title: 'Tinea Corporis / Cruris', payload: {}, defaultFee: 0, sortOrder: 2 },
      { department: 'skin', category: 'diagnosis', title: 'Androgenetic Alopecia', payload: {}, defaultFee: 0, sortOrder: 3 },
      { department: 'skin', category: 'diagnosis', title: 'Melasma', payload: {}, defaultFee: 0, sortOrder: 4 },
      { department: 'skin', category: 'diagnosis', title: 'Atopic / Contact Dermatitis', payload: {}, defaultFee: 0, sortOrder: 5 },
      { department: 'skin', category: 'diagnosis', title: 'Chronic Spontaneous Urticaria', payload: {}, defaultFee: 0, sortOrder: 6 },
      { department: 'skin', category: 'diagnosis', title: 'Plaque Psoriasis', payload: {}, defaultFee: 0, sortOrder: 7 },
      { department: 'skin', category: 'diagnosis', title: 'Acrochordon / Viral Wart', payload: {}, defaultFee: 0, sortOrder: 8 },

      // SKIN PROCEDURES
      { department: 'skin', category: 'procedure', title: 'Chemical Peel (Salicylic / Glycolic)', payload: {}, defaultFee: 1500, sortOrder: 1 },
      { department: 'skin', category: 'procedure', title: 'Electrocautery / RF Tag Removal', payload: {}, defaultFee: 1000, sortOrder: 2 },
      { department: 'skin', category: 'procedure', title: 'Cryotherapy Session', payload: {}, defaultFee: 800, sortOrder: 3 },
      { department: 'skin', category: 'procedure', title: 'Intralesional Triamcinolone', payload: {}, defaultFee: 600, sortOrder: 4 },
      { department: 'skin', category: 'procedure', title: 'PRP Hair Therapy', payload: {}, defaultFee: 3500, sortOrder: 5 },
      { department: 'skin', category: 'procedure', title: 'Dermatoscopy Evaluation', payload: {}, defaultFee: 500, sortOrder: 6 },

      // SKIN RX BUNDLES
      {
        department: 'skin',
        category: 'rx_bundle',
        title: 'Acne Care Protocol',
        payload: {
          items: [
            { medicine: 'Adapalene 0.1% + Clindamycin 1% Gel', dosage: 'Thin layer', frequency: 'HS (Night)', duration: '30 days', instructions: 'Apply on clean dry face at bedtime' },
            { medicine: 'Benzoyl Peroxide 2.5% Face Wash', dosage: 'Wash', frequency: 'BD (Morn/Night)', duration: '30 days', instructions: 'Gentle lather for 30 seconds' },
            { medicine: 'Cap. Doxycycline 100mg', dosage: '1 Cap', frequency: 'OD (After Lunch)', duration: '14 days', instructions: 'Take with plenty of water; avoid lying down 30 min' },
          ],
        },
        defaultFee: 0,
        sortOrder: 1,
      },
      {
        department: 'skin',
        category: 'rx_bundle',
        title: 'Fungal / Tinea Protocol',
        payload: {
          items: [
            { medicine: 'Cap. Itraconazole 200mg', dosage: '1 Cap', frequency: 'OD (After Dinner)', duration: '15 days', instructions: 'Take immediately after full meal' },
            { medicine: 'Luliconazole 1% Cream', dosage: 'Local apply', frequency: 'OD (Night)', duration: '21 days', instructions: 'Apply 2 cm beyond rash margin' },
            { medicine: 'Ketoconazole 2% Medicated Soap', dosage: 'Bath', frequency: 'OD (Morning)', duration: '21 days', instructions: 'Keep lather for 3 min before rinsing' },
          ],
        },
        defaultFee: 0,
        sortOrder: 2,
      },
      {
        department: 'skin',
        category: 'rx_bundle',
        title: 'Eczema & Itch Relief',
        payload: {
          items: [
            { medicine: 'Mometasone Furoate 0.1% Cream', dosage: 'Thin layer', frequency: 'OD (Night)', duration: '10 days', instructions: 'Apply only on active red patches' },
            { medicine: 'Tab. Levocetirizine 5mg', dosage: '1 Tab', frequency: 'HS (Night)', duration: '10 days', instructions: 'For itching relief' },
            { medicine: 'Ceramide + Oat Barrier Moisturizer', dosage: 'Liberal apply', frequency: 'BD (After Bath)', duration: '30 days', instructions: 'Apply within 3 min of toweling' },
          ],
        },
        defaultFee: 0,
        sortOrder: 3,
      },
      {
        department: 'skin',
        category: 'rx_bundle',
        title: 'Hair Fall & Scalp Regimen',
        payload: {
          items: [
            { medicine: 'Minoxidil 5% Topical Solution', dosage: '1 ml', frequency: 'BD (Morn/Night)', duration: '60 days', instructions: 'Apply directly on dry scalp' },
            { medicine: 'Tab. Biotin + Zinc + Amino Acids', dosage: '1 Tab', frequency: 'OD (After Breakfast)', duration: '30 days', instructions: 'Nutritional hair support' },
            { medicine: 'Ketoconazole 2% + ZPTO Shampoo', dosage: '5 ml', frequency: '3x Weekly', duration: '30 days', instructions: 'Leave on scalp 5 min before wash' },
          ],
        },
        defaultFee: 0,
        sortOrder: 4,
      },
      {
        department: 'skin',
        category: 'rx_bundle',
        title: 'Melasma & Sun Protection',
        payload: {
          items: [
            { medicine: 'Kojic Acid + Alpha Arbutin Cream', dosage: 'Thin layer', frequency: 'HS (Night)', duration: '30 days', instructions: 'Apply only on pigmented areas' },
            { medicine: 'Broad Spectrum Sunscreen SPF 50+ PA++++', dosage: '2 Finger Rule', frequency: 'BD (9 AM & 1 PM)', duration: '30 days', instructions: 'Apply 20 min before sun exposure' },
          ],
        },
        defaultFee: 0,
        sortOrder: 5,
      },

      // DENTAL COMPLAINTS
      { department: 'dental', category: 'complaint', title: 'Severe Toothache', payload: {}, defaultFee: 0, sortOrder: 1 },
      { department: 'dental', category: 'complaint', title: 'Hot / Cold Sensitivity', payload: {}, defaultFee: 0, sortOrder: 2 },
      { department: 'dental', category: 'complaint', title: 'Bleeding / Swollen Gums', payload: {}, defaultFee: 0, sortOrder: 3 },
      { department: 'dental', category: 'complaint', title: 'Wisdom Tooth Pain', payload: {}, defaultFee: 0, sortOrder: 4 },
      { department: 'dental', category: 'complaint', title: 'Broken / Dislodged Filling', payload: {}, defaultFee: 0, sortOrder: 5 },
      { department: 'dental', category: 'complaint', title: 'Dental Tartar / Cleaning', payload: {}, defaultFee: 0, sortOrder: 6 },
      { department: 'dental', category: 'complaint', title: 'Facial / Gum Swelling', payload: {}, defaultFee: 0, sortOrder: 7 },
      { department: 'dental', category: 'complaint', title: 'Loose Tooth / Mobility', payload: {}, defaultFee: 0, sortOrder: 8 },
      { department: 'dental', category: 'complaint', title: 'Crown / Bridge Replacement', payload: {}, defaultFee: 0, sortOrder: 9 },

      // DENTAL DIAGNOSES
      { department: 'dental', category: 'diagnosis', title: 'Deep Dental Caries / Pulpitis', payload: {}, defaultFee: 0, sortOrder: 1 },
      { department: 'dental', category: 'diagnosis', title: 'Chronic Generalized Gingivitis', payload: {}, defaultFee: 0, sortOrder: 2 },
      { department: 'dental', category: 'diagnosis', title: 'Periapical Abscess', payload: {}, defaultFee: 0, sortOrder: 3 },
      { department: 'dental', category: 'diagnosis', title: 'Impacted Third Molar', payload: {}, defaultFee: 0, sortOrder: 4 },
      { department: 'dental', category: 'diagnosis', title: 'Dental Calculus & Stains', payload: {}, defaultFee: 0, sortOrder: 5 },
      { department: 'dental', category: 'diagnosis', title: 'Periodontitis Grade II', payload: {}, defaultFee: 0, sortOrder: 6 },
      { department: 'dental', category: 'diagnosis', title: 'Fractured Crown / Restoration', payload: {}, defaultFee: 0, sortOrder: 7 },

      // DENTAL PROCEDURES
      { department: 'dental', category: 'procedure', title: 'Digital RVG X-Ray', payload: {}, defaultFee: 300, sortOrder: 1 },
      { department: 'dental', category: 'procedure', title: 'Ultrasonic Scaling & Polishing', payload: {}, defaultFee: 1000, sortOrder: 2 },
      { department: 'dental', category: 'procedure', title: 'Composite Tooth Restoration', payload: {}, defaultFee: 1200, sortOrder: 3 },
      { department: 'dental', category: 'procedure', title: 'Root Canal Treatment (RCT)', payload: {}, defaultFee: 3500, sortOrder: 4 },
      { department: 'dental', category: 'procedure', title: 'Zirconia / Ceramic Crown', payload: {}, defaultFee: 5000, sortOrder: 5 },
      { department: 'dental', category: 'procedure', title: 'Simple Tooth Extraction', payload: {}, defaultFee: 800, sortOrder: 6 },
      { department: 'dental', category: 'procedure', title: 'Surgical Impaction Extraction', payload: {}, defaultFee: 3000, sortOrder: 7 },
      { department: 'dental', category: 'procedure', title: 'Pulpotomy / Pediatric Filling', payload: {}, defaultFee: 900, sortOrder: 8 },

      // DENTAL RX BUNDLES
      {
        department: 'dental',
        category: 'rx_bundle',
        title: 'Acute Toothache & Infection',
        payload: {
          items: [
            { medicine: 'Tab. Amoxicillin 500mg + Clavulanate 125mg', dosage: '1 Tab', frequency: 'BD (After Meal)', duration: '5 days', instructions: 'Complete full antibiotic course' },
            { medicine: 'Tab. Aceclofenac 100mg + Paracetamol 325mg', dosage: '1 Tab', frequency: 'BD (After Meal)', duration: '3 days', instructions: 'For pain and inflammation' },
            { medicine: 'Cap. Pantoprazole 40mg', dosage: '1 Cap', frequency: 'OD (Before Breakfast)', duration: '5 days', instructions: 'Empty stomach morning' },
          ],
        },
        defaultFee: 0,
        sortOrder: 1,
      },
      {
        department: 'dental',
        category: 'rx_bundle',
        title: 'Post-Extraction Care',
        payload: {
          items: [
            { medicine: 'Tab. Cefixime 200mg', dosage: '1 Tab', frequency: 'BD (After Meal)', duration: '5 days', instructions: 'Antibiotic prophylaxis' },
            { medicine: 'Tab. Ketorolac Tromethamine 10mg DT', dosage: '1 Tab', frequency: 'SOS / BD (After Meal)', duration: '3 days', instructions: 'Dissolve in water if pain persists' },
            { medicine: 'Chlorhexidine Gluconate 0.2% Mouthwash', dosage: '10 ml', frequency: 'BD (After 24 hrs)', duration: '7 days', instructions: 'Gentle rinse, do not spit forcefully on Day 1' },
          ],
        },
        defaultFee: 0,
        sortOrder: 2,
      },
      {
        department: 'dental',
        category: 'rx_bundle',
        title: 'Gum Care & Sensitivity',
        payload: {
          items: [
            { medicine: 'Potassium Nitrate Desensitizing Toothpaste', dosage: 'Pea size', frequency: 'BD (Brushing)', duration: '30 days', instructions: 'Leave paste 2 min before rinsing' },
            { medicine: 'Chlorhexidine 0.2% Antiseptic Mouthwash', dosage: '10 ml', frequency: 'BD (After Meals)', duration: '10 days', instructions: 'Swish 30 sec and spit' },
            { medicine: 'Tab. Vitamin C 500mg + Zinc', dosage: '1 Tab', frequency: 'OD (After Lunch)', duration: '15 days', instructions: 'Gum healing support' },
          ],
        },
        defaultFee: 0,
        sortOrder: 3,
      },
    ]);
  }

  const existingPatients = await db.select({ value: count() }).from(patients);
  if ((existingPatients[0]?.value ?? 0) === 0) {
    const today = getTodayYmd();
    const insertedPatients = await db
      .insert(patients)
      .values([
        {
          uhid: 'CSD-2026-0101',
          fullName: 'Aarav Deshmukh',
          age: 24,
          gender: 'Male',
          phone: '9823011223',
          address: 'Sutala Budruk',
          city: 'Khamgaon',
          allergies: 'None known',
          bloodGroup: 'B+',
          medicalHistory: 'No systemic illness',
        },
        {
          uhid: 'CSD-2026-0102',
          fullName: 'Sneha Kulkarni',
          age: 32,
          gender: 'Female',
          phone: '9422188990',
          address: 'Janata Nagar',
          city: 'Khamgaon',
          allergies: 'Sulfa drugs',
          bloodGroup: 'O+',
          medicalHistory: 'Hypothyroid on Thyroxine 50mcg',
        },
        {
          uhid: 'CSD-2026-0103',
          fullName: 'Rajeshwari Patil',
          age: 45,
          gender: 'Female',
          phone: '9765432109',
          address: 'Main Road',
          city: 'Khamgaon',
          allergies: 'None known',
          bloodGroup: 'A+',
          medicalHistory: 'Type 2 Diabetes (controlled)',
        },
        {
          uhid: 'CSD-2026-0104',
          fullName: 'Omkar Ingole',
          age: 19,
          gender: 'Male',
          phone: '9890123456',
          address: 'Nandura Road',
          city: 'Khamgaon',
          allergies: 'Penicillin',
          bloodGroup: 'AB+',
          medicalHistory: 'None',
        },
      ])
      .returning();

    const [p1, p2, p3, p4] = insertedPatients;
    if (p1 && p2 && p3 && p4) {
      const insertedVisits = await db
        .insert(visits)
        .values([
          {
            tokenNumber: 1,
            visitDate: today,
            patientId: p1.id,
            department: 'skin',
            doctorCode: 'dr_rajanikant',
            visitType: 'New',
            status: 'waiting',
            chiefComplaints: ['Acne & Pimples'],
            clinicalFindings: { bodyRegions: ['Face & Cheeks'], morphologies: ['Comedones & Papules'] },
            diagnosis: [],
            procedures: [],
            prescriptions: [],
            consultationFee: 400,
          },
          {
            tokenNumber: 2,
            visitDate: today,
            patientId: p2.id,
            department: 'skin',
            doctorCode: 'dr_rajanikant',
            visitType: 'Follow-up',
            status: 'completed',
            chiefComplaints: ['Facial Pigmentation / Melasma'],
            clinicalFindings: { bodyRegions: ['Face & Cheeks'], morphologies: ['Hyperpigmented Macules'] },
            diagnosis: ['Melasma'],
            procedures: [{ name: 'Chemical Peel (Salicylic / Glycolic)', fee: 1500 }],
            prescriptions: [
              {
                medicine: 'Kojic Acid + Alpha Arbutin Cream',
                dosage: 'Thin layer',
                frequency: 'HS (Night)',
                duration: '30 days',
                instructions: 'Apply only on pigmented areas',
              },
              {
                medicine: 'Broad Spectrum Sunscreen SPF 50+ PA++++',
                dosage: '2 Finger Rule',
                frequency: 'BD (9 AM & 1 PM)',
                duration: '30 days',
                instructions: 'Apply 20 min before sun exposure',
              },
            ],
            advice: 'Strict sun protection; avoid harsh scrubs.',
            followUpDays: 15,
            consultationFee: 400,
            completedAt: new Date(),
          },
          {
            tokenNumber: 1,
            visitDate: today,
            patientId: p3.id,
            department: 'dental',
            doctorCode: 'dr_shrutika',
            visitType: 'New',
            status: 'waiting',
            chiefComplaints: ['Severe Toothache', 'Hot / Cold Sensitivity'],
            clinicalFindings: { toothChart: { '36': 'Pulpitis / Pain', '46': 'Caries' }, oralHygiene: 'Fair' },
            diagnosis: [],
            procedures: [],
            prescriptions: [],
            consultationFee: 350,
          },
          {
            tokenNumber: 2,
            visitDate: today,
            patientId: p4.id,
            department: 'dental',
            doctorCode: 'dr_priyanka',
            visitType: 'New',
            status: 'waiting',
            chiefComplaints: ['Dental Tartar / Cleaning', 'Bleeding / Swollen Gums'],
            clinicalFindings: { toothChart: { '31': 'Calculus', '41': 'Calculus' }, oralHygiene: 'Calculus Present' },
            diagnosis: [],
            procedures: [],
            prescriptions: [],
            consultationFee: 250,
          },
        ])
        .returning();

      const completedSkinVisit = insertedVisits[1];
      if (completedSkinVisit) {
        const totals = calculateInvoiceTotals(
          completedSkinVisit.consultationFee,
          completedSkinVisit.procedures,
          0,
        );
        await db.insert(invoices).values({
          invoiceNumber: `INV-${today.replace(/-/g, '')}-001`,
          visitId: completedSkinVisit.id,
          patientId: p2.id,
          department: 'skin',
          doctorCode: 'dr_rajanikant',
          items: totals.items,
          subtotal: totals.subtotal,
          discount: 0,
          total: totals.total,
          paidAmount: totals.total,
          paymentMode: 'UPI',
          status: 'paid',
          paidAt: new Date(),
        });
      }
    }
  }
}
