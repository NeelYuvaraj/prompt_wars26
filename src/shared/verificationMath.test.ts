import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateAnswerDeterministic,
  generateDeterministicQuestionsFromDetails,
} from './verificationMath.ts';

test('deterministic question generator does not leak confidential answer words in prompt', () => {
  const secretDetails = 'Cobalt blue enamel compass keychain inside front pocket and red 2026 sticker';
  const questions = generateDeterministicQuestionsFromDetails('Black Backpack', secretDetails);

  assert.ok(questions.length >= 2);
  for (const q of questions) {
    assert.ok(!q.question_text.toLowerCase().includes('cobalt'));
    assert.ok(!q.question_text.toLowerCase().includes('compass'));
    assert.ok(q.expected_answer_summary.length > 0);
  }
});

test('deterministic answer evaluation scores matching vs mismatched answers accurately', () => {
  const expected = 'Cobalt blue enamel compass keychain';
  const good = evaluateAnswerDeterministic(expected, 'There is a cobalt blue enamel compass keychain clipped inside.');
  const bad = evaluateAnswerDeterministic(expected, 'Maybe a silver USB drive or yellow pencil.');

  assert.equal(good.is_match, true);
  assert.ok(good.confidence >= 0.7);
  assert.equal(bad.is_match, false);
  assert.ok(bad.confidence < 0.3);
});
