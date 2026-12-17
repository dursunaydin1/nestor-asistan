// Value lists that mirror the database CHECK constraints (M1 step 11). schema-parity.test.ts reads
// the migrations and fails when a list here and the database drift apart. Display labels live in
// apps/web/src/i18n/tr.json; these are storage values only.

// persons
export const personRoles = ['owner', 'client'] as const;
export const clientStatuses = [
  'new',
  'searching',
  'viewed',
  'offer',
  'closed',
  'gave_up',
  'inactive',
] as const;
export const contactChannels = ['phone', 'whatsapp', 'in_person', 'other'] as const;
export const reminderKinds = ['call', 'follow_up', 'recontact', 'notify', 'other'] as const;

// properties and requests share kinds and transactions
export const propertyKinds = ['residential', 'commercial', 'land', 'agricultural'] as const;
export const transactions = ['sale', 'rent', 'transfer_sale', 'transfer_rent', 'swap'] as const;
export const propertyStatuses = [
  'active',
  'optioned',
  'sold',
  'rented',
  'archived',
  'inactive',
] as const;
export const mediaKinds = ['photo', 'video', 'doc'] as const;
export const changeRequestStatuses = ['open', 'done', 'dismissed'] as const;

export const requestStatuses = ['active', 'paused', 'closed'] as const;
export const urgencies = ['low', 'normal', 'high'] as const;
export const paymentMethods = ['cash', 'loan', 'swap'] as const;
export const interestSources = ['call', 'walk_in', 'listing', 'public_form', 'other'] as const;
export const matchStatuses = [
  'suggested',
  'called',
  'shown',
  'not_interested',
  'offered',
  'closed',
] as const;

export const userRoles = ['admin', 'staff'] as const;

export type PersonRole = (typeof personRoles)[number];
export type ClientStatus = (typeof clientStatuses)[number];
export type ContactChannel = (typeof contactChannels)[number];
export type ReminderKind = (typeof reminderKinds)[number];
export type PropertyKind = (typeof propertyKinds)[number];
export type Transaction = (typeof transactions)[number];
export type PropertyStatus = (typeof propertyStatuses)[number];
export type MediaKind = (typeof mediaKinds)[number];
export type RequestStatus = (typeof requestStatuses)[number];
export type Urgency = (typeof urgencies)[number];
export type PaymentMethod = (typeof paymentMethods)[number];
export type InterestSource = (typeof interestSources)[number];
export type MatchStatus = (typeof matchStatuses)[number];
export type UserRole = (typeof userRoles)[number];
