export const catalogSpecialtySuggestions = Object.freeze(
  [
    ['GENERAL_PRACTICE', 'General Practice', 'Pangkalahatang Medisina'],
    ['FAMILY_MEDICINE', 'Family Medicine', 'Medisinang Pampamilya'],
    ['INTERNAL_MEDICINE', 'Internal Medicine', 'Medisinang Panloob'],
    ['PEDIATRICS', 'Pediatrics', 'Pedyatriya'],
    [
      'OBSTETRICS_GYNECOLOGY',
      'Obstetrics and Gynecology',
      'Obstetriya at Ginekolohiya',
    ],
    ['COMMUNITY_MEDICINE', 'Community Medicine', 'Medisinang Pangkomunidad'],
    ['PREVENTIVE_MEDICINE', 'Preventive Medicine', 'Preventibong Medisina'],
  ].map(([code, en, fil]) => Object.freeze({ code, en, fil })),
);

export const catalogServiceCategorySuggestions = Object.freeze(
  [
    [
      'GENERAL_CONSULTATION',
      'General Consultation',
      'Pangkalahatang Konsultasyon',
    ],
    ['MATERNAL_HEALTH', 'Maternal Health', 'Kalusugan ng Ina'],
    ['CHILD_HEALTH', 'Child Health', 'Kalusugan ng Bata'],
    [
      'PREVENTIVE_HEALTHCARE',
      'Preventive Healthcare',
      'Pangangalagang Pangkalusugan na Pang-iwas',
    ],
    [
      'CHRONIC_DISEASE_MANAGEMENT',
      'Chronic Disease Management',
      'Pangangalaga sa mga Pangmatagalang Sakit',
    ],
    ['IMMUNIZATION', 'Immunization', 'Pagbabakuna'],
    ['FAMILY_PLANNING', 'Family Planning', 'Pagpaplano ng Pamilya'],
  ].map(([code, en, fil]) => Object.freeze({ code, en, fil })),
);
