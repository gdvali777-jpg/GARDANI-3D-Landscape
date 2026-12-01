// Gardani by Biograpi Living. Hisni numbers do not live in the rest of the app.
// Heights and counts are from the info card, the SA sheet and the sales brochure.
// Office and commercial space are labels only: there is no unit inventory for them.

export const PROJECT = {
  id: 'gardani',
  commitMeta: 'gardani-commit',
  storage: {
    lang: 'gardani-lang',
    overview: 'gardani-overview',
    chunk: 'gardani-chunk-reload',
  },
  siteUrl: 'https://gdvali777-jpg.github.io/GARDANI-3D-Landscape/',
  name: { ka: 'გარდანი', en: 'Gardani', ru: 'Гардани' },
  brandLine: { ka: 'ბიოგრაფი ლივინგ', en: 'Biograpi Living', ru: 'Биографи Ливинг' },
  // One residential building. The id is the site block code.
  block: { id: 'GD' },
  geometry: {
    aboveGround: 37,
    belowGround: 2,
    structuralHeightM: 135,
    residentialFrom: 5,
    residentialTo: 37,
    apartmentsPerFloor: 15,
    floorToFloorM: 3.3,
    floor5ElevationM: 12.55,
    floor4ElevationM: 9.25,
    ceilingM: 2.95,
    // Podium top is the floor-5 slab. Below it: parking, semi-ground commercial, office.
    podiumTopM: 12.55,
  },
  podium: {
    parkingFloors: [-2, 1, 2, 3],
    parkingSpaces: 245,
    commercialM2: 2758,
    commercial: 'semi-ground',
    officeFloor: 4,
    officeM2: 1115,
  },
  // Layout plate L13. Every other residential floor uses plate L5.
  l13Floors: [13, 14, 25, 26, 36, 37],
  map: {
    lat: 41.7864064,
    lng: 44.8206962,
    google: 'https://maps.app.goo.gl/netTFqi4DqqbpUyJA',
  },
  address: {
    ka: 'ალექსი გობრონიძის ქ. N6, გლდანი, თბილისი',
    en: 'Aleksi Gobronidze Str. N6, Gldani, Tbilisi',
    ru: 'ул. Алекси Гобронидзе N6, Глдани, Тбилиси',
  },
  contact: {
    phone: '0322 500 505',
    tel: 'tel:+995322500505',
    whatsappPhone: '577 35 35 81',
    whatsapp: 'https://api.whatsapp.com/send?phone=995577353581',
  },
  // The lead form stays the existing stub. Nothing is posted until a URL is set on purpose.
  lead: { url: '' },
};

export function floorElevation(floor) {
  const g = PROJECT.geometry;
  if (floor >= g.residentialFrom && floor <= g.residentialTo) {
    return Math.round((g.floor5ElevationM + (floor - g.residentialFrom) * g.floorToFloorM) * 100) / 100;
  }
  if (floor === 4) return g.floor4ElevationM;
  return null;
}

export function floorTop(floor) {
  const g = PROJECT.geometry;
  const base = floorElevation(floor);
  if (base == null) return null;
  if (floor < g.residentialTo) return floorElevation(floor + 1);
  return Math.round((base + g.ceilingM) * 100) / 100;
}

export function isL13(floor) {
  return PROJECT.l13Floors.includes(Number(floor));
}
