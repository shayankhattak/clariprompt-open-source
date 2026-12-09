import assert from 'node:assert/strict';
import { test } from 'node:test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { trustedDocumentUrl } from '../src/main/document-policy';

test('only the packaged document is trusted, including overlay query variants', () => {
  const file = path.resolve('app/renderer/index.html');
  assert.equal(trustedDocumentUrl(pathToFileURL(file).href, file), true);
  assert.equal(trustedDocumentUrl(`${pathToFileURL(file).href}?view=camera`, file), true);
  for (const candidate of ['https://example.com/index.html', 'data:text/html,hello', 'about:blank', pathToFileURL(path.resolve('untrusted/index.html')).href, 'malformed']) {
    assert.equal(trustedDocumentUrl(candidate, file), false, candidate);
  }
});
