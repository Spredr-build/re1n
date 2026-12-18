import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evidenceIn } from './evidence.mjs';
import { previousRows, SESSION_FORMAT } from './sessions.mjs';
import { ARMS, buildContext, docsOf } from './v2.mjs';

const date = '2026/02/01 (Sun) 10:00';
const fixture = {
  question: 'What is the map color?',
  question_date: '2026/02/02 (Mon) 10:00',
  haystack_dates: [date, date],
  haystack_session_ids: ['answer_private', 'archive_private'],
  answer_session_ids: ['answer_private'],
  haystack_sessions: [
    [{ role: 'user', content: 'The map is blue.', has_answer: true }],
    [{ role: 'user', content: 'The ticket is green.', has_answer: false }],
  ],
};

test('changing annotations cannot change reader inputs, tool results or paths', () => {
  const other = {
    ...fixture,
    haystack_session_ids: ['archive_private', 'answer_private'],
    haystack_sessions: fixture.haystack_sessions.map(([turn]) => [{ ...turn, has_answer: !turn.has_answer }]),
  };
  const docs = docsOf(fixture);
  assert.deepEqual(docs, docsOf(other));
  assert.notEqual(docs[0].path, docs[1].path);
  for (const arm of Object.keys(ARMS)) {
    function read(item) {
      const { system, first, tools, run } = buildContext(arm, item);
      return { system, first, tools, search: run('knowledge', { query: 'ticket' }), read: run('knowledge', { path: docs[1].path }) };
    }
    const visible = read(fixture);
    assert.deepEqual(visible, read(other), arm);
    assert.doesNotMatch(JSON.stringify(visible), /answer_private|archive_private|has_answer/);
    if (arm === 'budget') assert.match(visible.read, /ticket is green/);
  }
});

test('the evaluator maps neutral paths back to sources even with identical dates', () => {
  const [first, second] = docsOf(fixture);
  assert.equal(evidenceIn(fixture, `[${first.path}]`).sessions, true);
  assert.equal(evidenceIn(fixture, `[${second.path}]`).sessions, false);
  assert.equal(evidenceIn(fixture, '[sessions/date · answer_private]').sessions, false);
  assert.equal(evidenceIn(fixture, buildContext('budget', fixture).first).whole, true);
});

test('a run cannot silently inherit historical or mixed verdicts', () => {
  const row = { sessionFormat: SESSION_FORMAT, qid: 'a' };
  const json = JSON.stringify(row);
  assert.deepEqual(previousRows(''), []);
  assert.deepEqual(previousRows(json + '\n' + JSON.stringify({ ...row, error: 'retry' })), [row]);
  assert.throws(() => previousRows(json + '\n{"qid":"old"}'), /Incompatible/);
});
