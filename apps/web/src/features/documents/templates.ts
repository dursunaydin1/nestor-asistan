// Document texts. The app fills them from its records and stores the result as the document's
// content, so what was signed is what is printed later. The clauses are a starting point the
// office should have checked by its lawyer (README "Belgeler").
import type { DocumentKind } from '../../data/db.ts';
import type { Office } from '../../data/sync.ts';
import { formatDate, formatMoney, label } from '../../i18n/index.ts';

export type DocumentProperty = {
  id: string;
  // "#12 · Konut · 3+1 · 120 m²"
  summary: string;
  region: string;
  address: string | null;
  // Ada / parsel, for an authorisation
  registry: string | null;
  price: string | null;
};

export type Party = { name: string; phone: string | null; idNo: string };

export type ViewingTerms = { fee: string; validityMonths: number };
export type AuthorizationTerms = {
  transaction: 'sale' | 'rent';
  price: number | null;
  fee: string;
  validUntil: string;
  exclusive: boolean;
};

export type DocumentContent = {
  title: string;
  date: string;
  office: {
    name: string;
    legalName: string | null;
    licenseNo: string | null;
    phone: string | null;
    address: string | null;
  };
  agent: string;
  partyRole: string;
  party: Party;
  properties: DocumentProperty[];
  clauses: string[];
};

export const titles: Record<DocumentKind, string> = {
  viewing: 'Yer Gösterme Belgesi',
  authorization: 'Taşınmaz Pazarlama Yetki Sözleşmesi',
};

export function officeOf(office: Office | null): DocumentContent['office'] {
  return {
    name: office?.name ?? '',
    legalName: office?.legal_name || null,
    licenseNo: office?.license_no || null,
    phone: office?.contact?.phone || null,
    address: office?.contact?.address || null,
  };
}

function officeName(office: DocumentContent['office']): string {
  return office.legalName || office.name;
}

export function viewingClauses(
  office: DocumentContent['office'],
  date: string,
  terms: ViewingTerms,
): string[] {
  const name = officeName(office);
  return [
    `Yukarıda bilgileri yazılı taşınmaz(lar) ${formatDate(date)} tarihinde ${name} tarafından tarafıma gösterilmiştir.`,
    `Bu taşınmaz(lar)ı gösterim tarihinden başlayarak ${terms.validityMonths} ay içinde, ${name} dışında doğrudan malikinden ya da başka bir aracı yoluyla satın almam veya kiralamam hâlinde işlemin ${name} aracılığıyla yapılmış sayılacağını kabul ederim.`,
    `Bu durumda ödenecek hizmet bedeli: ${terms.fee}.`,
    'Taşınmaz Ticareti Hakkında Yönetmelik hükümleri saklıdır.',
    'Bu belge elektronik ortamda düzenlenip imzalanmıştır; bir örneği tarafıma verilmiştir.',
  ];
}

export function authorizationClauses(
  office: DocumentContent['office'],
  terms: AuthorizationTerms,
): string[] {
  const name = officeName(office);
  const deal = label('transactions', terms.transaction).toLocaleLowerCase('tr');
  return [
    `Malik, aşağıda bilgileri yazılı taşınmazın ${deal} işlemi için pazarlanması ve alıcı ya da kiracı bulunması amacıyla ${name}’i ${formatDate(terms.validUntil)} tarihine kadar yetkilendirmiştir.`,
    terms.price
      ? `Malikin istediği bedel: ${formatMoney(terms.price)}${terms.transaction === 'rent' ? ' (aylık)' : ''}.`
      : 'Bedel taraflarca ayrıca belirlenecektir.',
    terms.exclusive
      ? 'Yetki münhasırdır: bu süre içinde taşınmaz için başka bir emlak işletmesi yetkilendirilmez.'
      : 'Yetki münhasır değildir.',
    `İşlemin ${name} aracılığıyla gerçekleşmesi hâlinde malik tarafından ödenecek hizmet bedeli: ${terms.fee}.`,
    'Malik, taşınmaz hakkında verdiği bilgilerin doğru olduğunu ve taşınmaz üzerinde tasarruf yetkisi bulunduğunu beyan eder.',
    'Taşınmaz Ticareti Hakkında Yönetmelik hükümleri saklıdır.',
    'Bu sözleşme elektronik ortamda düzenlenip imzalanmıştır; bir örneği malike verilmiştir.',
  ];
}

export function buildDocument(input: {
  kind: DocumentKind;
  date: string;
  office: Office | null;
  agent: string;
  party: Party;
  properties: DocumentProperty[];
  viewing?: ViewingTerms;
  authorization?: AuthorizationTerms;
}): DocumentContent {
  const office = officeOf(input.office);
  const clauses =
    input.kind === 'viewing'
      ? viewingClauses(office, input.date, input.viewing ?? { fee: '', validityMonths: 12 })
      : authorizationClauses(
          office,
          input.authorization ?? {
            transaction: 'sale',
            price: null,
            fee: '',
            validUntil: input.date,
            exclusive: false,
          },
        );
  return {
    title: titles[input.kind],
    date: input.date,
    office,
    agent: input.agent,
    partyRole: input.kind === 'viewing' ? 'Müşteri' : 'Malik',
    party: { ...input.party, name: input.party.name.trim(), idNo: input.party.idNo.trim() },
    properties: input.properties,
    clauses,
  };
}

// T.C. kimlik no: 11 digits, the checksum rules of the population register
export function validIdNo(value: string): boolean {
  if (!/^[1-9][0-9]{10}$/.test(value)) return false;
  const d = [...value].map(Number);
  const at = (i: number) => d[i] ?? 0;
  const odd = at(0) + at(2) + at(4) + at(6) + at(8);
  const even = at(1) + at(3) + at(5) + at(7);
  if ((((odd * 7 - even) % 10) + 10) % 10 !== at(9)) return false;
  return d.slice(0, 10).reduce((sum, n) => sum + n, 0) % 10 === at(10);
}

export function defaultFee(transaction: 'sale' | 'rent'): string {
  return transaction === 'rent' ? 'bir aylık kira bedeli + KDV' : 'satış bedelinin %2’si + KDV';
}
