import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { docxToText, documentXmlToText } from '@clariprompt/shared/docx';
import { GUIDE, guideNote } from '@clariprompt/shared/guide';
import { MODES } from '@clariprompt/shared/modes';
import { joinSections, sectionText, splitSections, withSectionText } from '@clariprompt/shared/markdown-sections';

// ---------- .docx ----------

/** A minimal zip archive (stored or deflated entries), enough to stand in for a .docx. */
function zip(files: Record<string, string>, deflate: boolean): Uint8Array {
  const enc = new TextEncoder();
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(enc.encode(name));
    const raw = Buffer.from(enc.encode(text));
    const data = deflate ? deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, end]));
}

const DOC = `<?xml version="1.0"?><w:document><w:body>
<w:p><w:r><w:t>Jane Doe</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">Senior PM </w:t></w:r><w:r><w:t>&amp; team lead</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Acme</w:t></w:r><w:r><w:tab/><w:t>2019&#8211;2025</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
<w:p><w:r><w:t>Line one</w:t><w:br/><w:t>Line two</w:t></w:r></w:p>
</w:body></w:document>`;
const inflate = async (d: Uint8Array) => new Uint8Array((await import('node:zlib')).inflateRawSync(d));

test('docx text keeps paragraphs, table cells, tabs, breaks and entities', () => {
  assert.equal(documentXmlToText(DOC), 'Jane Doe\nSenior PM & team lead\nAcme\t2019–2025\nLine one\nLine two');
});

test('docx is read from deflated and stored archives', async () => {
  for (const deflate of [true, false]) {
    const file = zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': DOC }, deflate);
    assert.match(await docxToText(file, inflate), /^Jane Doe\nSenior PM & team lead/);
  }
});

test('a file that is not a .docx is refused with a clear reason', async () => {
  await assert.rejects(docxToText(new TextEncoder().encode('just text'), inflate), /not a Word document/);
  await assert.rejects(docxToText(zip({ 'other.xml': '<x/>' }, true), inflate), /not a Word document/);
});

// ---------- Knowledge base sections ----------

const KB = 'Intro line\n\n## Role\n- PM at Acme\n\n## Pricing\n- Basic $1,500\n';

test('splitting and joining a knowledge base is lossless', () => {
  for (const md of [KB, '', '## Only\nx', '\n## A\n\n- a\n\n\n## B ##\n- b', 'no headings at all\n']) {
    assert.equal(joinSections(splitSections(md)), md);
  }
  assert.deepEqual(splitSections(KB).map((s) => s.title), [null, 'Role', 'Pricing']);
  assert.equal(sectionText(splitSections(KB)[1]), '- PM at Acme');
});

test('an edited section never runs into the next heading', () => {
  const s = splitSections('## Role\n- PM\n## Pricing\n- $1\n');
  const edited = [withSectionText(s[0], '- PM at Acme', false), s[1]];
  assert.equal(joinSections(edited), '## Role\n- PM at Acme\n\n## Pricing\n- $1\n');
  const last = [s[0], withSectionText(s[1], '- $2', true)];
  assert.equal(joinSections(last), '## Role\n- PM\n## Pricing\n- $2\n');
});

// ---------- Guided setup ----------

test('every call type has guided steps, unique slots, and at most one naming step', () => {
  for (const mode of Object.keys(MODES) as (keyof typeof MODES)[]) {
    const steps = GUIDE[mode];
    assert.ok(steps.length >= 1 && steps.length <= 4, mode);
    assert.equal(new Set(steps.map((s) => s.slot)).size, steps.length, `${mode} slots are unique`);
    assert.ok(steps.filter((s) => s.names).length <= 1, `${mode} names the profile once at most`);
    assert.ok(steps.some((s) => !s.optional), `${mode} asks for something essential`);
  }
});

test('a guided answer becomes a note titled by its label', () => {
  assert.equal(guideNote(' CV ', '  Jane Doe, PM  '), 'CV\n\nJane Doe, PM');
});
