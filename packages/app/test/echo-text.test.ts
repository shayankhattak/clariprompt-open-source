import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropLeadingWords, wordsOf } from '@clariprompt/shared/text';
import { echoPrefix, isEcho, isEchoedOpening, sameWord } from '../src/engine/echo-text';

// Pairs from a real call on speakers: what the other side said, and the user's mic line right after it.
const strip = (me: string, ...them: string[]) => dropLeadingWords(me, echoPrefix(wordsOf(me), them.flatMap(wordsOf)));

test('a mic line that starts with their question keeps only the reply', () => {
  assert.equal(
    strip('Okay. And do you have any customers currently in the market or no? Right now, it\'s... I launched it few days ago, and we have only one customer.', 'Okay. And do you have any customers currently in the market? Or no?'),
    'Right now, it\'s... I launched it few days ago, and we have only one customer.',
  );
  const credits = strip(
    'And how do I use it? How do credits get deducted credits or minutes, mainly? Or... No. They are not minutes. It gives just estimate that it works for two and half hours.',
    '$2.15 an hour. And how do... How are you such How do credits get deducted? Credits are minutes maybe or what?',
  );
  assert.match(credits, /^(Mainly\? )?(Or\.\.\. )?No\. They are not minutes/, credits);
  assert.match(
    strip('What do mean by from features? For features, suppose you want to have a call and if you share it in call.', 'What do you mean by full features?'),
    /^(For features, s|S)uppose you want to have a call/,
  );
});

test('an echo running across two of their lines is all echo', () => {
  const me = wordsOf('Okay. Sounds good. Looks so... I\'m not sure what is it that you\'re offering in terms of the');
  const them = [...wordsOf('Okay. Understood. Okay. Sounds good. Looks so... I\'m not sure'), ...wordsOf('what is it that you\'re offering in terms of the cofounder role as a')];
  assert.equal(echoPrefix(me, them), me.length);
});

test("the user's own answer is left alone, even when it reuses their words", () => {
  const q = 'What is your plan for the first quarter?';
  assert.equal(strip('My plan is to get the first hundred customers.', q), 'My plan is to get the first hundred customers.');
  assert.equal(strip('Yes I can do that next week.', 'Can you do that next week?'), 'Yes I can do that next week.');
  assert.equal(strip('Currently it is open for the worldwide market.', 'Are you looking to expand only in the Middle East?'), 'Currently it is open for the worldwide market.');
});

test('short echoes: near-identical words, and their opening words heard at the same moment', () => {
  assert(sameWord('understood', 'understand'));
  assert(!sameWord('cost', 'costs'), 'short words must match exactly');
  assert(!sameWord('customer', 'cucumber'));
  assert(isEcho(wordsOf('Okay. Understood.'), wordsOf('Okay. Understand.')));
  assert(!isEcho(wordsOf('Okay. Sure.'), wordsOf('Okay. Understand.')));
  assert(isEchoedOpening(wordsOf('Oh, okay.'), wordsOf('Oh, okay. And you\'re... Are you looking to expand this only in the'), 800));
  assert(!isEchoedOpening(wordsOf('Oh, okay.'), wordsOf('Oh, okay. And you\'re...'), 6_000), 'too far apart: the user said it');
  assert(!isEchoedOpening(wordsOf('Okay.'), wordsOf('Sounds good.'), 0));
});

test('dropLeadingWords', () => {
  assert.equal(dropLeadingWords('Is this, yes. It is mine.', 3), 'It is mine.');
  assert.equal(dropLeadingWords('one two', 2), '');
  assert.equal(dropLeadingWords('one two', 0), 'one two');
});
