// Whether an Authorization header carries exactly "Bearer <expected>".
// Compares every character whatever the input, so the time taken does not
// reveal how much of the token matched. An empty expected token matches
// nothing, so an unset secret locks the sender rather than opening it.
export function bearerTokenMatches(header: string | null, expected: string): boolean {
  if (!expected || !header?.startsWith('Bearer ')) return false;
  const given = header.slice('Bearer '.length);
  let difference = given.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) {
    difference |= (given.charCodeAt(i) || 0) ^ expected.charCodeAt(i);
  }
  return difference === 0;
}
