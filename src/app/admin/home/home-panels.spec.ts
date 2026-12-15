import { panelsForRoles } from './home-panels';

describe('panelsForRoles', () => {
  it('returns no panels for a Staff Account with no Role', () => {
    expect(panelsForRoles([])).toEqual([]);
  });

  it('returns the Admin summary for Admin', () => {
    expect(panelsForRoles(['admin'])).toEqual(['admin']);
  });

  it('returns the Accounting panel for Accounting', () => {
    expect(panelsForRoles(['accounting'])).toEqual(['accounting']);
  });

  it('returns the Content Writer panel for Content Writer', () => {
    expect(panelsForRoles(['content_writer'])).toEqual(['content_writer']);
  });

  it('orders panels Admin, Accounting, Content Writer whatever order the Roles arrive in', () => {
    expect(panelsForRoles(['content_writer', 'accounting', 'admin'])).toEqual([
      'admin',
      'accounting',
      'content_writer',
    ]);
    expect(panelsForRoles(['content_writer', 'accounting'])).toEqual(['accounting', 'content_writer']);
  });

  it('does not duplicate a panel when a Role is listed twice', () => {
    expect(panelsForRoles(['accounting', 'accounting', 'content_writer'])).toEqual([
      'accounting',
      'content_writer',
    ]);
  });
});
