/** New-listener queue fairness (no manual song reordering).
 * Only when >5 songs are ALREADY queued, a first request is inserted ahead of
 * the earliest second request by any other listener. Earlier first requests
 * keep their FIFO order; pending songs still reserve their exact positions.
 * AUTO entries are not counted as user requests.
 */
export function newcomerPosition(rows, userId, reserved=0) {
  if (!Array.isArray(rows) || rows.length <= 5 || reserved > 0) return rows?.length ?? 0;
  if (rows.some(t => !t.auto && t.requestedBy === userId)) return rows.length;
  const seen = new Set();
  for (let i = 0; i < rows.length; i++) {
    const track = rows[i];
    if (track?.auto || !track?.requestedBy) continue;
    if (seen.has(track.requestedBy)) return i;
    seen.add(track.requestedBy);
  }
  return rows.length;
}
