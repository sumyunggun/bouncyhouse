// bouncyhouse runs in South Africa, which keeps SAST (UTC+2) all year.
const SAST = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Johannesburg',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

// An instant as "YYYY-MM-DD HH:mm:ss SAST", 24-hour, in Africa/Johannesburg.
export function formatSast(instant: string): string {
  const parts = Object.fromEntries(
    SAST.formatToParts(new Date(instant)).map((part) => [part.type, part.value]),
  );
  return `${parts['year']}-${parts['month']}-${parts['day']} ${parts['hour']}:${parts['minute']}:${parts['second']} SAST`;
}

// A primary key object as "column: value", comma-separated for composite keys.
export function formatRowId(rowId: Record<string, unknown>): string {
  return Object.entries(rowId)
    .map(([column, value]) => `${column}: ${formatValue(value)}`)
    .join(', ');
}

// A column value as stored: strings as they are, anything else as JSON.
export function formatValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value) ?? '';
}

export interface ColumnChange {
  column: string;
  old: string;
  new: string;
}

// The columns an event changed. An insert records only the new row, so
// its columns have no old value.
export function columnChanges(action: string, changes: Record<string, unknown>): ColumnChange[] {
  return Object.entries(changes).map(([column, value]) => {
    if (action === 'insert') {
      return { column, old: '', new: formatValue(value) };
    }
    const change = value as { old: unknown; new: unknown };
    return { column, old: formatValue(change.old), new: formatValue(change.new) };
  });
}
