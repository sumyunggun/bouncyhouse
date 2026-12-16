import { safeAdminReturnUrl } from './staff-paths';

describe('safeAdminReturnUrl', () => {
  const kept: [string, string][] = [
    ['/admin', '/admin'],
    ['/admin/staff', '/admin/staff'],
    ['/admin/quotes?status=open#top', '/admin/quotes?status=open#top'],
  ];
  for (const [input, expected] of kept) {
    it(`keeps the same-origin admin URL ${input}`, () => {
      expect(safeAdminReturnUrl(input)).toBe(expected);
    });
  }

  const rejected: (string | null | undefined)[] = [
    null,
    undefined,
    '',
    'admin/staff',
    'https://evil.example/admin',
    '//evil.example/admin',
    '/\\evil.example/admin',
    '/\t/evil.example/admin',
    'javascript:alert(1)',
    '/',
    '/products',
    '/administrator',
    '/admin/../products',
    '/admin/sign-in',
    '/admin/sign-in?returnUrl=%2Fadmin',
    '/admin/no-access',
    '/admin/sign-in/',
    '/admin/sign-in;x=1',
    '/admin/no-access/',
  ];
  for (const input of rejected) {
    it(`falls back to the admin Home for ${JSON.stringify(input)}`, () => {
      expect(safeAdminReturnUrl(input)).toBe('/admin');
    });
  }
});
