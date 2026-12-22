import { centsToAmount, formatRand, parseRandAmount, toCents } from './money';

describe('money', () => {
  describe('toCents', () => {
    it('reads numeric(10, 2) values as whole cents, as numbers or strings', () => {
      expect(toCents(1850.5)).toBe(185050);
      expect(toCents('1850.50')).toBe(185050);
      expect(toCents(0.1)).toBe(10);
      expect(toCents(99999999.99)).toBe(9999999999);
    });

    it('adds up without floating-point drift', () => {
      expect(toCents(0.1) + toCents(0.2)).toBe(toCents(0.3));
    });
  });

  describe('centsToAmount', () => {
    it('writes cents as the exact two-decimal text the database stores', () => {
      expect(centsToAmount(185050)).toBe('1850.50');
      expect(centsToAmount(5)).toBe('0.05');
      expect(centsToAmount(9999999999)).toBe('99999999.99');
    });
  });

  describe('formatRand', () => {
    it('shows rand with thousands separators and two decimals', () => {
      expect(formatRand(185050)).toBe('R1,850.50');
      expect(formatRand(0)).toBe('R0.00');
    });
  });

  describe('parseRandAmount', () => {
    it('accepts rand above zero with at most two decimals, as cents', () => {
      expect(parseRandAmount('1850')).toBe(185000);
      expect(parseRandAmount(' 1850.5 ')).toBe(185050);
      expect(parseRandAmount('0.01')).toBe(1);
      expect(parseRandAmount('99999999.99')).toBe(9999999999);
    });

    it('refuses zero, negatives, extra decimals, other text and amounts numeric(10, 2) cannot hold', () => {
      for (const text of ['', '0', '0.00', '-5', '1.005', '1,000', 'R100', '1e3', '100000000']) {
        expect(parseRandAmount(text)).withContext(text).toBeNull();
      }
    });
  });
});
