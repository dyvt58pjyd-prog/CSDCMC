import type { StaffProfile } from '../types/clinic.ts';

export interface DoctorDisplayInfo {
  name: string;
  marathiName?: string;
  credentials: string;
  specialty: string;
  marathiSpecialty?: string;
  departmentLabel: string;
}

const KNOWN_DOCTORS: Record<string, DoctorDisplayInfo> = {
  dr_rajanikant: {
    name: 'Dr. Rajanikant Arvind Chaudhari',
    marathiName: 'डॉ. रजनीकांत अरविंद चौधरी',
    credentials: 'M.B.B.S., D.D.V. (Mumbai)',
    specialty: 'Skin, Hair, Cosmetology, Leprosy & STD Specialist',
    marathiSpecialty: 'त्वचारोग तज्ञ, केस विकार तज्ञ, सौंदर्य विषयक तज्ञ, कुष्ठरोग तज्ञ व गुप्तरोग तज्ञ',
    departmentLabel: 'Dermatology & Cosmetology Department',
  },
  dr_shrutika: {
    name: 'Dr. Shrutika Tulaskar (Chaudhari)',
    marathiName: 'डॉ. श्रुतिका तुळसकर (चौधरी)',
    credentials: 'B.D.S., M.D.S. (Nashik)',
    specialty: 'Pediatric Dentist & Oral Specialist',
    marathiSpecialty: 'बालदंत रोग व मुखरोग तज्ञ',
    departmentLabel: 'Dental Care Department',
  },
  dr_priyanka: {
    name: 'Dr. Priyanka Chaudhari (Anokar)',
    marathiName: 'डॉ. प्रियंका चौधरी (अनोकार)',
    credentials: 'B.D.S. (Nashik)',
    specialty: 'Dental Surgeon & Oral Specialist',
    marathiSpecialty: 'दंतशल्य चिकित्सक व मुखरोग तज्ञ',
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
