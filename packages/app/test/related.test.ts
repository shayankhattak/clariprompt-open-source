import assert from 'node:assert/strict';
import { test } from 'node:test';
import { profilePassages, relatedIndex } from '../src/ui/related';

test('related passages prefer the strongest text match without inventing a source', () => {
  assert.equal(relatedIndex('We will complete the checkout migration Friday.', ['Customer interviews begin Monday.', 'Complete checkout migration Friday after testing.']), 1);
  assert.equal(relatedIndex('An unrelated answer about hiring.', ['Complete checkout migration Friday after testing.']), -1);
  assert.equal(relatedIndex('Checkout', ['Checkout migration Friday.']), -1);
  assert.equal(relatedIndex('', ['Checkout migration Friday.']), -1);
  assert.equal(relatedIndex('Checkout migration', []), -1);
});

test('matching supports Unicode and profile passages stay verbatim apart from Markdown prefixes', () => {
  assert.equal(relatedIndex('Confirmer le calendrier vendredi', ['Le calendrier sera confirmé vendredi.']), 0);
  assert.equal(relatedIndex('مراجعة تفاصيل المشروع', ['مراجعة تفاصيل المشروع يوم الخميس']), 0);
  assert.deepEqual(profilePassages('# CV\n\n- Led checkout migration for the payments team.\n> Available for customer calls every Friday.'), ['Led checkout migration for the payments team.', 'Available for customer calls every Friday.']);
});
