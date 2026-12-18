// LongMemEval session IDs can identify reference sessions. Build reader paths
// from the local position and date only, including every path returned by tools.
export const sessionLabel = (index) => `session-${String(index + 1).padStart(4, '0')}`;
const sessionText = (session) => session.map((turn) => `${turn.role}: ${turn.content}`).join('\n');

export function docsOf(item) {
  return item.haystack_sessions.map((session, index) => ({
    path: `sessions/${item.haystack_dates[index]} · ${sessionLabel(index)}`,
    text: `# Session of ${item.haystack_dates[index]}\n\n${sessionText(session)}`,
  }));
}

// A historical run must never be resumed as a measurement with neutral IDs.
export const SESSION_FORMAT = 'ordinal-v1';
export function previousRows(text) {
  const rows = text.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
  if (rows.some((row) => row.sessionFormat !== SESSION_FORMAT)) {
    throw new Error('Incompatible session identifiers in runs.jsonl. Choose a new output folder.');
  }
  return rows.filter((row) => !row.error);
}
