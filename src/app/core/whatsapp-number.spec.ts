import { normaliseWhatsappNumber } from './whatsapp-number';

describe('normaliseWhatsappNumber', () => {
  const accepted: [string, string][] = [
    ['082 000 0000', '27820000000'],
    ['+27 82 000 0000', '27820000000'],
    ['0027 82 000 0000', '27820000000'],
    ['27820000000', '27820000000'],
    ['  +27 (82) 000-0000 ', '27820000000'],
    ['+44 20 0000 0000', '442000000000'],
  ];
  for (const [input, expected] of accepted) {
    it(`stores "${input}" as ${expected}, the digits wa.me needs`, () => {
      expect(normaliseWhatsappNumber(input)).toBe(expected);
    });
  }

  const rejected = [
    '',
    '   ',
    'not a number',
    '082 000 000',
    '082 000 00000',
    '+27 82 000 000',
    '+0 82 000 0000',
    '082 000 0000 ext 2',
    '+27 82 000 0000 +1',
    '+1234567',
    '+1234567890123456',
  ];
  for (const input of rejected) {
    it(`rejects "${input}"`, () => {
      expect(normaliseWhatsappNumber(input)).toBeNull();
    });
  }
});
