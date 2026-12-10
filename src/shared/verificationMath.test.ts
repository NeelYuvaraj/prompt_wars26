import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAnswerDeterministic,
  generateDeterministicQuestionsFromDetails,
} from './verificationMath.ts';

test('deterministic question generator detects keychain, sticker, engraving, and pocket clues without leaking secrets', () => {
  const secretDetails =
    'Cobalt blue enamel compass keychain inside front pocket; red 2026 robotics sticker on laptop sleeve; engraved initials MC on base';
  const questions = generateDeterministicQuestionsFromDetails('Black Backpack', secretDetails);

  assert.equal(questions.length, 3);
  assert.deepEqual(
    questions.map((q) => q.question_order),
    [1, 2, 3]
  );
  for (const q of questions) {
    assert.ok(!q.question_text.toLowerCase().includes('cobalt'));
    assert.ok(!q.question_text.toLowerCase().includes('compass'));
    assert.ok(!q.question_text.toLowerCase().includes('robotics'));
    assert.ok(!q.question_text.toLowerCase().includes('mc'));
    assert.ok(q.expected_answer_summary.length > 0);
  }
});

test('deterministic question generator covers inside/pocket/serial and generic fallback branches', () => {
  const insideOnly = generateDeterministicQuestionsFromDetails(
    'Silver Laptop',
    'Serial ending in X992 inside bottom compartment'
  );
  assert.equal(insideOnly.length, 1);
  assert.ok(insideOnly[0].question_text.includes('personal item, serial detail, or marking'));

  const generic = generateDeterministicQuestionsFromDetails(
    'Umbrella',
    'Wooden duck handle carved in Paris'
  );
  assert.equal(generic.length, 1);
  assert.equal(generic[0].expected_answer_summary, 'Wooden duck handle carved in Paris');
});

test('deterministic answer evaluation handles exact matches, partials, blanks, and mismatches', () => {
  const expected = 'Cobalt blue enamel compass keychain';

  const blank = evaluateAnswerDeterministic(expected, '   ');
  assert.equal(blank.is_match, false);
  assert.equal(blank.confidence, 0.05);

  const partial = evaluateAnswerDeterministic(expected, 'There is a keychain clipped on');
  assert.equal(partial.is_match, false);
  assert.ok(partial.confidence < 0.55);

  const compound = evaluateAnswerDeterministic(
    'enamel compass keychain',
    'A bright enamel keychain Shaped like compasses'
  );
  assert.equal(compound.is_match, true);
  assert.ok(compound.confidence >= 0.7);

  const bad = evaluateAnswerDeterministic(expected, 'Maybe a silver USB drive or yellow pencil.');
  assert.equal(bad.is_match, false);
  assert.ok(bad.confidence < 0.28);

  const stopWordsOnly = evaluateAnswerDeterministic('in on at', 'some answer text');
  assert.equal(stopWordsOnly.is_match, false);
  assert.equal(stopWordsOnly.confidence, 0.4);
});
