import type { StaffProfile } from '../types/clinic.ts';

export interface DoctorDisplayInfo {
  name: string;
  credentials: string;
  specialty: string;
  departmentLabel: string;
}

const KNOWN_DOCTORS: Record<string, DoctorDisplayInfo> = {
  dr_rajanikant: {
    name: 'Dr. Rajanikant Arvind Chaudhari',
    credentials: 'M.B.B.S., D.D.V. (Mumbai)',
    specialty: 'Dermatologist, Trichologist, Cosmetologist, Leprosy & Venereology Specialist',
    departmentLabel: 'Dermatology & Cosmetology Department',
  },
  dr_shrutika: {
    name: 'Dr. Shrutika Tulaskar (Chaudhari)',
    credentials: 'B.D.S., M.D.S. (Nashik)',
    specialty: 'Pediatric Dentist & Oral Disease Specialist',
    departmentLabel: 'Dental Care Department',
  },
  dr_priyanka: {
    name: 'Dr. Priyanka Chaudhari (Anokar)',
    credentials: 'B.D.S. (Nashik)',
    specialty: 'Dental Surgeon & Oral Disease Specialist',
    departmentLabel: 'Dental Care Department',
  },
};

export function getDoctorDisplayInfo(
  doctorCode: string,
  staff?: StaffProfile | null,
): DoctorDisplayInfo {
  const known = KNOWN_DOCTORS[doctorCode];
  if (known) {
    return {
      ...known,
      name: staff?.name || known.name,
      credentials: known.credentials || staff?.credentials || '',
    };
  }
  const isDental = staff?.department === 'dental';
  return {
    name: staff?.name || doctorCode,
    credentials: staff?.credentials || '',
    specialty: isDental ? 'Dental Specialist' : 'Skin & Cosmetology Specialist',
    departmentLabel: isDental ? 'Dental Care Department' : 'Dermatology & Cosmetology Department',
  };
}
