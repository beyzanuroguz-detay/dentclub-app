/**
 * Kliniğin rolleri ve yetkileri.
 * Kaynak: Kapsam dokümanı §3. Nihai matris DENT-2 (klinik onayı) ile kesinleşecek.
 */
export const ROLES = ['YONETICI', 'HEKIM', 'GECE_HEKIMI', 'ASISTAN', 'HASTA'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'randevu:oku',
  'randevu:yaz',
  'hasta:oku',
  'hasta:yaz',
  'anamnez:yaz',
  'plan:oku',
  'plan:yaz',
  'plan:indirim',
  'fiyat:oku',
  'onam:yaz',
  'seans:yaz',
  'seans:onayla',
  'memnuniyet:oku',
  'recete:yaz',
  'lab:yaz',
  'odeme:oku',
  'odeme:yaz',
  'hakedis:oku',
  'kurum:oku',
  'stok:yaz',
  'rapor:oku',
  'rapor:tum-hekimler',
  'ayar:yonet',
  'log:oku',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

// İndirim ve kalem fiyatı (plan:indirim) yalnız yönetici hekimde (klinik kararı, DENT-9)
const HEKIM_YETKILERI: Permission[] = [
  'randevu:oku', 'randevu:yaz', 'hasta:oku', 'hasta:yaz', 'anamnez:yaz',
  'plan:oku', 'plan:yaz', 'fiyat:oku', 'onam:yaz',
  'seans:yaz', 'seans:onayla', 'memnuniyet:oku', 'recete:yaz', 'lab:yaz',
  'odeme:oku', 'hakedis:oku', 'stok:yaz', 'rapor:oku',
];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  YONETICI: PERMISSIONS,
  // 14.3: hekimler diğer hekimlerin rakamlarını görebilir
  HEKIM: [...HEKIM_YETKILERI, 'rapor:tum-hekimler'],
  // Gece hekimi yalnız kendi vardiyası ve rakamları
  GECE_HEKIMI: HEKIM_YETKILERI,
  // Asistan: hakediş, memnuniyet notu ve kurum anlaşmaları hariç
  ASISTAN: [
    'randevu:oku', 'randevu:yaz', 'hasta:oku', 'hasta:yaz', 'anamnez:yaz',
    'plan:oku', 'fiyat:oku', 'onam:yaz', 'seans:yaz', 'lab:yaz',
    'odeme:oku', 'odeme:yaz', 'stok:yaz',
  ],
  // Hasta yalnız kendi kaydına, kendi uygulamasından erişir; fiyat görmez
  HASTA: ['randevu:oku', 'plan:oku'],
};

/** Ayarlar > Yetki matrisi için okunur adlar. */
export const PERMISSION_LABELS: Record<Permission, string> = {
  'randevu:oku': 'Randevuları görme', 'randevu:yaz': 'Randevu verme / değiştirme', 'hasta:oku': 'Hasta kartını görme', 'hasta:yaz': 'Hasta kaydı / düzenleme',
  'anamnez:yaz': 'Anamnez doldurma', 'plan:oku': 'Tedavi planını görme', 'plan:yaz': 'Tedavi planı hazırlama', 'plan:indirim': 'İndirim ve kalem fiyatı',
  'fiyat:oku': 'Fiyat listesini görme', 'onam:yaz': 'Onam imzalatma', 'seans:yaz': 'Seans girme', 'seans:onayla': 'Seans onaylama',
  'memnuniyet:oku': 'Memnuniyet notu', 'recete:yaz': 'Reçete', 'lab:yaz': 'Laboratuvar işleri', 'odeme:oku': 'Ödemeleri görme', 'odeme:yaz': 'Tahsilat girme',
  'hakedis:oku': 'Hakediş', 'kurum:oku': 'Kurum anlaşmaları', 'stok:yaz': 'Stok', 'rapor:oku': 'Raporlar', 'rapor:tum-hekimler': 'Tüm hekimlerin rakamları',
  'ayar:yonet': 'Ayarlar ve kullanıcılar', 'log:oku': 'Erişim logu (KVKK)',
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}
