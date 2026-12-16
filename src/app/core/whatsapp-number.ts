// The WhatsApp number Setting (key whatsapp_number in db/schema/settings.ts)
// is stored the way https://wa.me/<number> needs it: country code and
// number as digits only, with no '+', spaces or leading zeros.
export const WHATSAPP_NUMBER_KEY = 'whatsapp_number';

const SOUTH_AFRICA_CODE = '27';
const SOUTH_AFRICAN_DIGITS = 11;
// E.164 allows at most 15 digits; 8 is the shortest real international number.
const MIN_DIGITS = 8;
const MAX_DIGITS = 15;

// Accepts what an Admin is likely to type: a South African number in
// national form (082 000 0000), or any number in international form
// (+27 82 000 0000, 0027 82 000 0000, 27820000000), with spaces, hyphens,
// dots or brackets between the digits. Returns null for anything else.
export function normaliseWhatsappNumber(input: string): string | null {
  const compact = input.trim().replace(/[\s\-.()]/g, '');
  const match = /^(\+|00)?(\d+)$/.exec(compact);
  if (!match) {
    return null;
  }
  const [, internationalPrefix, digits] = match;
  const number =
    !internationalPrefix && digits.startsWith('0') && digits.length === SOUTH_AFRICAN_DIGITS - 1
      ? SOUTH_AFRICA_CODE + digits.slice(1)
      : digits;

  if (number.startsWith('0') || number.length < MIN_DIGITS || number.length > MAX_DIGITS) {
    return null;
  }
  if (number.startsWith(SOUTH_AFRICA_CODE) && number.length !== SOUTH_AFRICAN_DIGITS) {
    return null;
  }
  return number;
}
