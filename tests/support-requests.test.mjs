import test from 'node:test';
import assert from 'node:assert/strict';
import { supportRequestCreateSchema, supportRequestUpdateSchema, ticketRatingSchema } from '../lib/validation.js';

test('a support request needs a known type and a real message', () => {
  assert.deepEqual(
    supportRequestCreateSchema.parse({ type: 'COMPLAINT', message: '  Заявку не решают неделю  ' }),
    { type: 'COMPLAINT', message: 'Заявку не решают неделю' },
  );
  assert.equal(supportRequestCreateSchema.safeParse({ type: 'SPAM', message: 'Заявку не решают неделю' }).success, false);
  assert.equal(supportRequestCreateSchema.safeParse({ type: 'QUESTION', message: 'коротко' }).success, false);
  assert.equal(supportRequestCreateSchema.safeParse({ type: 'QUESTION', message: 'x'.repeat(2001) }).success, false);
  // Unknown fields such as a forged author are rejected, not ignored.
  assert.equal(supportRequestCreateSchema.safeParse({ type: 'QUESTION', message: 'Нужно разъяснение', authorId: 'x' }).success, false);
});

test('closing a support request requires an answer to the user', () => {
  assert.equal(supportRequestUpdateSchema.safeParse({ status: 'IN_REVIEW' }).success, true);
  assert.equal(supportRequestUpdateSchema.safeParse({ status: 'RESOLVED' }).success, false);
  assert.equal(supportRequestUpdateSchema.safeParse({ status: 'RESOLVED', response: '  ' }).success, false);
  assert.deepEqual(
    supportRequestUpdateSchema.parse({ status: 'RESOLVED', response: ' Разобрались, исполнитель заменён. ' }),
    { status: 'RESOLVED', response: 'Разобрались, исполнитель заменён.' },
  );
  assert.equal(supportRequestUpdateSchema.safeParse({ status: 'DONE' }).success, false);
});

test('a rating is a whole number of stars from 1 to 5 with an optional short comment', () => {
  assert.deepEqual(ticketRatingSchema.parse({ score: 5 }), { score: 5, comment: '' });
  assert.deepEqual(ticketRatingSchema.parse({ score: 1, comment: '  Не помогло  ' }), { score: 1, comment: 'Не помогло' });
  for (const score of [0, 6, 2.5, '4', null]) assert.equal(ticketRatingSchema.safeParse({ score }).success, false, String(score));
  assert.equal(ticketRatingSchema.safeParse({ score: 3, comment: 'x'.repeat(501) }).success, false);
  // The ticket and the author come from the URL and the session, never from the body.
  assert.equal(ticketRatingSchema.safeParse({ score: 3, ticketId: 1 }).success, false);
});
