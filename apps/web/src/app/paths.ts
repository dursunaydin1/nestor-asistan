// Route paths are Turkish because they are visible to users in shared links and the address bar
export const paths = {
  today: '/bugun',
  query: '/sorgula',
  portfolio: '/portfoy',
  propertyNew: '/portfoy/yeni',
  customers: '/musteriler',
  personNew: '/musteriler/yeni',
  requestNew: '/talepler/yeni',
  noteNew: '/gorusme/yeni',
  documentNew: '/belgeler/yeni',
  more: '/daha-fazla',
  team: '/daha-fazla/ekip',
  sync: '/daha-fazla/senkron',
  notifications: '/daha-fazla/bildirimler',
  profile: '/daha-fazla/profil',
  support: '/daha-fazla/destek',
  platform: '/daha-fazla/platform',
  invite: '/davet',
  // Public page of a shared property (M10); the code is not the office number
  publicProperty: '/p/:code',
  // Not linked from the UI; used to check device capabilities (M0 step 8, ADR-0002)
  diagnostics: '/tani',
} as const;

export const to = {
  property: (id: string) => `/portfoy/${id}`,
  propertyEdit: (id: string) => `/portfoy/${id}/duzenle`,
  person: (id: string) => `/musteriler/${id}`,
  personEdit: (id: string) => `/musteriler/${id}/duzenle`,
  request: (id: string) => `/talepler/${id}`,
  requestEdit: (id: string) => `/talepler/${id}/duzenle`,
  requestFor: (personId: string) => `/talepler/yeni?kisi=${personId}`,
  noteFor: (personId: string) => `/gorusme/yeni?kisi=${personId}`,
  document: (id: string) => `/belgeler/${id}`,
  documentFor: (personId: string, kind: 'viewing' | 'authorization') =>
    `/belgeler/yeni?kisi=${personId}&tur=${kind}`,
};
