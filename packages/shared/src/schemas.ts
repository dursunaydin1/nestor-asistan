// Write schemas for the synced tables (M1 step 11). They mirror the database constraints so a bad
// record is caught in the form, offline, instead of being rejected later by the server and parked
// in the outbox. The database stays the authority; schema-parity.test.ts keeps the two in step.
// Field names are column names: a parsed object is the row the client sends.
// Messages are tr.json keys under "validation" (ValidationKey); the web app translates them.
import { z } from 'zod';
import {
  clientStatuses,
  contactChannels,
  interestSources,
  paymentMethods,
  personRoles,
  propertyKinds,
  propertyStatuses,
  reminderKinds,
  requestStatuses,
  transactions,
  urgencies,
  type PropertyKind,
} from './enums.ts';
import { toE164 } from './phone.ts';

export const validationKeys = [
  'required',
  'tooLong',
  'invalid',
  'phone',
  'email',
  'positive',
  'range',
  'price',
  'priceRequired',
  'minAboveMax',
  'netAboveGross',
  'coordinates',
  'rooms',
  'duplicate',
] as const;
export type ValidationKey = (typeof validationKeys)[number];

const msg = (key: ValidationKey) => ({ error: key });

const isValidationKey = (value: string): value is ValidationKey =>
  (validationKeys as readonly string[]).includes(value);

// Every issue as a tr.json key: ours carry one; zod's own (wrong type, unknown option, unknown
// field) are mapped by code so no English message ever reaches the screen
export function issueKey(issue: z.core.$ZodIssue): ValidationKey {
  if (isValidationKey(issue.message)) return issue.message;
  if (issue.code === 'invalid_type' && issue.input === undefined) return 'required';
  if (issue.code === 'too_big' || issue.code === 'too_small') return 'range';
  return 'invalid';
}

// ---------------------------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------------------------

const id = z.uuid(msg('invalid'));

// Required text: trimmed, then 1..max characters (char_length(btrim(x)) between 1 and max)
const requiredText = (max: number) =>
  z.string(msg('required')).trim().min(1, msg('required')).max(max, msg('tooLong'));

// Optional text: blank becomes null so the column is cleared rather than holding ''
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, msg('tooLong'))
    .nullish()
    .transform((value) => (value ? value : null));

// numeric(14, 2): positive, at most two decimals, below 10^12
const money = z
  .number(msg('price'))
  .positive(msg('positive'))
  .max(999_999_999_999.99, msg('range'))
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, msg('price'));
const optionalMoney = money.nullish().transform((value) => value ?? null);
const optionalAmount = z
  .number(msg('price'))
  .min(0, msg('range'))
  .max(999_999_999_999.99, msg('range'))
  .nullish()
  .transform((value) => value ?? null);

// numeric(10, 2) areas in m²
const optionalArea = z
  .number(msg('invalid'))
  .positive(msg('positive'))
  .max(99_999_999.99, msg('range'))
  .nullish()
  .transform((value) => value ?? null);

const rate = z
  .number(msg('invalid'))
  .min(0, msg('range'))
  .max(100, msg('range'))
  .nullish()
  .transform((value) => value ?? null);

// Accepts what the agent typed and stores E.164; an empty field clears the column
const phone = z
  .string()
  .nullish()
  .transform((value, ctx) => {
    if (!value || value.trim() === '') return null;
    const e164 = toE164(value);
    if (!e164) {
      ctx.addIssue({ code: 'custom', message: 'phone' });
      return z.NEVER;
    }
    return e164;
  });

const email = z
  .string()
  .trim()
  .toLowerCase()
  .nullish()
  .transform((value) => (value ? value : null))
  .pipe(z.email(msg('email')).max(320, msg('tooLong')).nullable());

// "3+1", "1+0" (studio), "10+2"
export const roomsPattern = /^[0-9]{1,2}\+[0-9]{1,2}$/;
const rooms = z.string().trim().regex(roomsPattern, msg('rooms'));

// Region codes from the provinces / districts / neighborhoods tables
const regionId = z
  .number()
  .int()
  .positive()
  .nullish()
  .transform((value) => value ?? null);

// A set stored as text[]: no repeats, within the database's cardinality limits
const uniqueList = <T extends z.ZodType<string>>(item: T, min: number, max: number) =>
  z
    .array(item)
    .min(min, msg('required'))
    .max(max, msg('range'))
    .refine((values) => new Set(values).size === values.length, msg('duplicate'));

const isoDate = z.iso.date(msg('invalid'));
const isoDateTime = z.iso.datetime({ offset: true, ...msg('invalid') });

// ---------------------------------------------------------------------------------------------
// Persons and their records (FR-PER-01..04)
// ---------------------------------------------------------------------------------------------

export const personSchema = z.object({
  name: requiredText(200),
  phone1_e164: phone,
  phone2_e164: phone,
  email,
  source: optionalText(100),
  notes: optionalText(10_000),
  roles: uniqueList(z.enum(personRoles), 1, 2).default(['client']),
  client_status: z.enum(clientStatuses).default('new'),
});
export type PersonInput = z.input<typeof personSchema>;
export type PersonValues = z.output<typeof personSchema>;

export const contactLogSchema = z.object({
  person_id: id,
  contacted_at: isoDateTime.optional(),
  channel: z.enum(contactChannels),
  note: optionalText(10_000),
});
export type ContactLogValues = z.output<typeof contactLogSchema>;

// Targets are optional; the database checks the assignee may see the person (rule 3)
export const reminderSchema = z.object({
  user_id: id.optional(),
  person_id: id.nullish(),
  property_id: id.nullish(),
  due_date: isoDate,
  kind: z.enum(reminderKinds).default('follow_up'),
  note: optionalText(2_000),
  done_at: isoDateTime.nullish(),
});
export type ReminderValues = z.output<typeof reminderSchema>;

// ---------------------------------------------------------------------------------------------
// Property details by kind (FR-PROP-05..07), stored in properties.details (jsonb)
// Every field is optional: an agent records what they know and the completeness score rewards
// the rest. Objects are strict so a misspelt key is an error, not silently lost data.
// ---------------------------------------------------------------------------------------------

export const heatingTypes = [
  'none',
  'stove',
  'natural_gas_stove',
  'combi',
  'central',
  'central_metered',
  'floor',
  'air_conditioning',
  'heat_pump',
  'other',
] as const;
export const deedTypes = [
  'condominium', // kat mülkiyeti
  'construction_servitude', // kat irtifakı
  'shared', // hisseli tapu
  'detached', // müstakil tapu
  'cooperative',
  'other',
] as const;
export const occupancies = ['vacant', 'owner', 'tenant'] as const;
export const parkingTypes = ['none', 'open', 'closed', 'both'] as const;
export const facades = ['north', 'south', 'east', 'west'] as const;
export const zoningTypes = [
  'residential',
  'commercial',
  'mixed',
  'industrial',
  'tourism',
  'agricultural',
  'unzoned',
  'other',
] as const;

const count = (max: number) => z.number().int().min(0).max(max, msg('range')).optional();
const flag = z.boolean().optional();

// Shared by built property kinds
const buildingFields = {
  building_age: count(300),
  floors_total: z.number().int().min(1).max(200, msg('range')).optional(),
  heating: z.enum(heatingTypes).optional(),
  parking: z.enum(parkingTypes).optional(),
  elevator: flag,
  dues_monthly: z.number().min(0).max(9_999_999, msg('range')).optional(),
  deed: z.enum(deedTypes).optional(),
  occupancy: z.enum(occupancies).optional(),
  credit_eligible: flag,
};

// Shared by land kinds: ada / parsel, title deed and utilities
const plotFields = {
  block_no: z.string().trim().max(20, msg('tooLong')).optional(),
  parcel_no: z.string().trim().max(20, msg('tooLong')).optional(),
  shared_deed: flag,
  road_access: flag,
  water: flag,
  electricity: flag,
  credit_eligible: flag,
};

export const residentialDetailsSchema = z.strictObject({
  subtype: z
    .enum(['apartment', 'residence', 'detached', 'villa', 'duplex', 'farm_house', 'summer_house'])
    .optional(),
  bathrooms: count(20),
  balcony: flag,
  furnished: flag,
  in_complex: flag,
  facade: uniqueList(z.enum(facades), 1, 4).optional(),
  ...buildingFields,
});

export const commercialDetailsSchema = z.strictObject({
  subtype: z
    .enum(['shop', 'office', 'warehouse', 'workshop', 'factory', 'hotel', 'building', 'other'])
    .optional(),
  ceiling_height_m: z.number().positive().max(100, msg('range')).optional(),
  frontage_m: z.number().positive().max(1000, msg('range')).optional(),
  ...buildingFields,
});

export const landDetailsSchema = z.strictObject({
  zoning: z.enum(zoningTypes).optional(),
  // KAKS / emsal
  floor_area_ratio: z.number().min(0).max(20, msg('range')).optional(),
  // gabari in metres
  height_limit_m: z.number().positive().max(500, msg('range')).optional(),
  ...plotFields,
});

export const agriculturalDetailsSchema = z.strictObject({
  subtype: z
    .enum(['field', 'orchard', 'vineyard', 'olive_grove', 'pasture', 'greenhouse', 'other'])
    .optional(),
  irrigated: flag,
  well: flag,
  tree_count: count(1_000_000),
  ...plotFields,
});

export const propertyDetailsSchemas = {
  residential: residentialDetailsSchema,
  commercial: commercialDetailsSchema,
  land: landDetailsSchema,
  agricultural: agriculturalDetailsSchema,
} as const satisfies Record<PropertyKind, z.ZodType>;

export type PropertyDetails = {
  [K in PropertyKind]: z.output<(typeof propertyDetailsSchemas)[K]>;
};

// ---------------------------------------------------------------------------------------------
// Properties (FR-PROP-01..12)
// ---------------------------------------------------------------------------------------------

// Which price column each transaction needs (swap needs none), as in the database CHECKs
export const priceColumnFor = {
  sale: 'price_sale',
  rent: 'price_rent',
  transfer_sale: 'price_transfer',
  transfer_rent: 'price_transfer',
  swap: null,
} as const;

export const propertySchema = z
  .object({
    kind: z.enum(propertyKinds),
    transactions: uniqueList(z.enum(transactions), 1, 5),
    price_sale: optionalMoney,
    price_rent: optionalMoney,
    price_transfer: optionalMoney,
    status: z.enum(propertyStatuses).default('active'),
    title: optionalText(200),
    description: optionalText(10_000),
    address: optionalText(500),
    lat: z
      .number()
      .min(-90)
      .max(90)
      .nullish()
      .transform((value) => value ?? null),
    lng: z
      .number()
      .min(-180)
      .max(180)
      .nullish()
      .transform((value) => value ?? null),
    rooms: rooms.nullish().transform((value) => value ?? null),
    area_gross: optionalArea,
    area_net: optionalArea,
    floor: z
      .number()
      .int()
      .min(-10, msg('range'))
      .max(200, msg('range'))
      .nullish()
      .transform((value) => value ?? null),
    details: z.record(z.string(), z.unknown()).default({}),
    province_id: regionId,
    district_id: regionId,
    neighborhood_id: regionId,
  })
  .superRefine((property, ctx) => {
    for (const transaction of property.transactions) {
      const column = priceColumnFor[transaction];
      if (column && property[column] === null) {
        ctx.addIssue({ code: 'custom', path: [column], message: 'priceRequired' });
      }
    }
    if ((property.lat === null) !== (property.lng === null)) {
      ctx.addIssue({ code: 'custom', path: ['lat'], message: 'coordinates' });
    }
    if (
      property.area_gross !== null &&
      property.area_net !== null &&
      property.area_net > property.area_gross
    ) {
      ctx.addIssue({ code: 'custom', path: ['area_net'], message: 'netAboveGross' });
    }
    const details = propertyDetailsSchemas[property.kind].safeParse(property.details);
    if (!details.success) {
      for (const issue of details.error.issues) {
        // An unknown field is reported on its own path, like any other field
        const paths =
          issue.code === 'unrecognized_keys' ? issue.keys.map((key) => [key]) : [issue.path];
        for (const path of paths) {
          ctx.addIssue({ code: 'custom', path: ['details', ...path], message: issueKey(issue) });
        }
      }
    }
  });
export type PropertyInput = z.input<typeof propertySchema>;
export type PropertyValues = z.output<typeof propertySchema>;

// Agent + admin only (PRD §6, rule 2)
export const propertyPrivateSchema = z.object({
  min_price_sale: optionalMoney,
  min_price_rent: optionalMoney,
  negotiation_note: optionalText(4_000),
  commission_buyer_rate: rate,
  commission_buyer_amount: optionalAmount,
  commission_seller_rate: rate,
  commission_seller_amount: optionalAmount,
});
export type PropertyPrivateValues = z.output<typeof propertyPrivateSchema>;

// FR-PROP-08
export const propertyOwnerSchema = z.object({
  property_id: id,
  person_id: id,
  share_ratio: z
    .number()
    .positive(msg('positive'))
    .max(100, msg('range'))
    .nullish()
    .transform((value) => value ?? null),
  is_contact: z.boolean().default(false),
});
export type PropertyOwnerValues = z.output<typeof propertyOwnerSchema>;

// FR-PROP-13
export const propertyChangeRequestSchema = z.object({
  property_id: id,
  note: requiredText(2_000),
});

// ---------------------------------------------------------------------------------------------
// Requests (FR-REQ-01..03)
// ---------------------------------------------------------------------------------------------

export const requestFeatures = [
  'elevator',
  'parking',
  'balcony',
  'furnished',
  'in_complex',
  'credit_eligible',
  'road_access',
  'water',
  'electricity',
] as const;

// Extras and land preferences (requests.preferences); matching reads them in M5
export const requestPreferencesSchema = z.strictObject({
  required_features: uniqueList(z.enum(requestFeatures), 0, requestFeatures.length).optional(),
  zoning: uniqueList(z.enum(zoningTypes), 1, zoningTypes.length).optional(),
  shared_deed_ok: flag,
  max_building_age: count(300),
  floor_min: z.number().int().min(-10).max(200).optional(),
  floor_max: z.number().int().min(-10).max(200).optional(),
});

const minMax = (min: number | null, max: number | null) =>
  min === null || max === null || min <= max;

export const requestSchema = z
  .object({
    person_id: id,
    kind: z.enum(propertyKinds),
    transactions: uniqueList(z.enum(transactions), 1, 5),
    budget_min: optionalAmount,
    budget_max: optionalMoney,
    area_min: optionalArea,
    area_max: optionalArea,
    rooms: uniqueList(rooms, 1, 20)
      .nullish()
      .transform((value) => value ?? null),
    urgency: z.enum(urgencies).default('normal'),
    payment: uniqueList(z.enum(paymentMethods), 1, 3)
      .nullish()
      .transform((value) => value ?? null),
    preferences: requestPreferencesSchema.default({}),
    notes: optionalText(4_000),
    status: z.enum(requestStatuses).default('active'),
  })
  .superRefine((request, ctx) => {
    if (!minMax(request.budget_min, request.budget_max)) {
      ctx.addIssue({ code: 'custom', path: ['budget_min'], message: 'minAboveMax' });
    }
    if (!minMax(request.area_min, request.area_max)) {
      ctx.addIssue({ code: 'custom', path: ['area_min'], message: 'minAboveMax' });
    }
    const { floor_min = null, floor_max = null } = request.preferences;
    if (!minMax(floor_min, floor_max)) {
      ctx.addIssue({
        code: 'custom',
        path: ['preferences', 'floor_min'],
        message: 'minAboveMax',
      });
    }
  });
export type RequestInput = z.input<typeof requestSchema>;
export type RequestValues = z.output<typeof requestSchema>;

// One region per row, at the lowest level known; the server fills in the parents
export const requestRegionSchema = z
  .object({
    request_id: id,
    province_id: regionId,
    district_id: regionId,
    neighborhood_id: regionId,
  })
  .refine(
    (region) =>
      region.province_id !== null || region.district_id !== null || region.neighborhood_id !== null,
    { message: 'required', path: ['province_id'] },
  );

// FR-REQ-03
export const requestInterestSchema = z.object({
  person_id: id,
  request_id: id.nullish(),
  property_id: id,
  source: z.enum(interestSources).default('other'),
});
