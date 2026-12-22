import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// src/ is bundled by Forge, so load it here as an ES module copy.
const copy = join(mkdtempSync(join(tmpdir(), 'hr-')), 'readiness.mjs');
writeFileSync(copy, readFileSync(new URL('../src/readiness.js', import.meta.url)));
const { assessIssue, buildMissingSections, appendToDescription, extractAdf, textToAdf } = await import(copy);

const t = (s) => ({ type: 'text', text: s });
const p = (s) => ({ type: 'paragraph', content: [t(s)] });
const h = (s) => ({ type: 'heading', attrs: { level: 3 }, content: [t(s)] });
const ul = (...items) => ({ type: 'bulletList', content: items.map((s) => ({ type: 'listItem', content: [p(s)] })) });
const doc = (...content) => ({ type: 'doc', version: 1, content });
const byKey = (r) => Object.fromEntries(r.checks.map((c) => [c.key, c]));

const thin = {
  summary: 'Fix login',
  description: doc(p('Login is broken on mobile.')),
  assignee: null,
  attachments: [],
  remoteLinks: [],
};

const complete = {
  summary: 'Let shoppers save items to a wishlist from the product page',
  description: doc(
    p(
      'Shoppers often leave the product page to compare prices and lose track of what they liked. We want a quick way to save an item and come back to it later from the account menu.',
    ),
    h('Acceptance criteria'),
    ul(
      'Given I am signed in, when I tap the heart icon, then the item is added to my wishlist',
      'Given the item is already saved, when I tap the heart again, then it is removed',
    ),
    h('Design'),
    {
      type: 'paragraph',
      content: [
        t('Figma: '),
        { type: 'text', text: 'Wishlist frames', marks: [{ type: 'link', attrs: { href: 'https://www.figma.com/design/abc123/Shop?node-id=1-2' } }] },
      ],
    },
    h('UI states'),
    ul(
      'Empty: an illustration and a link back to the catalogue',
      'Loading: skeleton cards while the list loads',
      'Error: a retry button if saving fails',
    ),
    h('Accessibility'),
    ul('The heart button has a screen reader label that changes between Save and Saved', 'Reachable by keyboard'),
  ),
  assignee: 'Amina',
  attachments: [],
  remoteLinks: [],
  storyPoints: 3,
};

test('a thin story scores low and lists the gaps', () => {
  const r = assessIssue(thin);
  assert.ok(r.score < 30, `score ${r.score}`);
  assert.equal(r.verdict.label, 'Not ready');
  const c = byKey(r);
  assert.equal(c.acceptance.status, 'missing');
  assert.equal(c.design.status, 'missing');
  assert.equal(c.states.status, 'missing');
  assert.equal(c.accessibility.status, 'missing');
});

test('a complete story scores 100', () => {
  const r = assessIssue(complete);
  for (const c of r.checks) assert.equal(c.status, 'pass', `${c.key}: ${c.detail}`);
  assert.equal(r.score, 100);
  assert.equal(r.verdict.label, 'Ready for handoff');
  assert.equal(byKey(r).design.url, 'https://www.figma.com/design/abc123/Shop?node-id=1-2');
});

test('a Figma link added as a remote link counts', () => {
  const r = assessIssue({ ...thin, remoteLinks: ['https://figma.com/file/xyz'] });
  assert.equal(byKey(r).design.status, 'pass');
});

test('a screenshot without a design link is only partial', () => {
  const r = assessIssue({ ...thin, attachments: [{ mimeType: 'image/png', filename: 'a.png' }] });
  assert.equal(byKey(r).design.status, 'partial');
});

test('non-design links do not count as a design', () => {
  const r = assessIssue({ ...thin, description: doc(p('See https://example.com/figma.com/fake')) });
  assert.equal(byKey(r).design.status, 'missing');
});

test('given/when/then without a heading counts as criteria', () => {
  const r = assessIssue({ ...thin, description: doc(p('Given a cart, when I check out, then I see a receipt')) });
  assert.equal(byKey(r).acceptance.status, 'pass');
});

test('templates added by the app read as partial, not done', () => {
  const before = assessIssue(thin);
  const { nodes, added } = buildMissingSections(before, thin.description);
  assert.deepEqual(added, ['Acceptance criteria', 'Design', 'UI states', 'Accessibility']);
  const after = assessIssue({ ...thin, description: appendToDescription(thin.description, nodes) });
  const c = byKey(after);
  assert.equal(c.acceptance.status, 'partial');
  assert.equal(c.design.status, 'missing');
  assert.equal(c.states.status, 'partial');
  assert.equal(c.accessibility.status, 'partial');
  assert.ok(after.score > before.score, `${after.score} > ${before.score}`);
  assert.ok(after.score < 80);
});

test('sections are not added twice', () => {
  const before = assessIssue(thin);
  const first = appendToDescription(thin.description, buildMissingSections(before, thin.description).nodes);
  const again = buildMissingSections(assessIssue({ ...thin, description: first }), first);
  assert.deepEqual(again.added, []);
});

test('only missing states get a template line', () => {
  const issue = { ...thin, description: doc(p('Show a spinner while loading.')) };
  const r = assessIssue(issue);
  assert.deepEqual(byKey(r).states.missingStates, ['empty', 'error']);
  assert.equal(byKey(r).states.score, 5);
});

test('null description is handled', () => {
  const r = assessIssue({ summary: 'Something with a decent summary', description: null });
  assert.equal(byKey(r).description.status, 'missing');
  const d = appendToDescription(null, [p('x')]);
  assert.equal(d.type, 'doc');
  assert.equal(d.content.length, 1);
});

test('inline cards and plain-text urls are picked up', () => {
  const { links } = extractAdf(
    doc(
      { type: 'paragraph', content: [{ type: 'inlineCard', attrs: { url: 'https://www.figma.com/proto/1' } }] },
      p('also https://penpot.app/view/2'),
    ),
  );
  assert.deepEqual(links.sort(), ['https://penpot.app/view/2', 'https://www.figma.com/proto/1']);
});

test('agent notes become headings and bullet lists', () => {
  const adf = textToAdf('## Handoff notes\nAcceptance criteria:\n- Given a, when b, then c\n- **Given** d, when e, then f\n\nDone.');
  assert.deepEqual(
    adf.content.map((n) => n.type),
    ['heading', 'paragraph', 'bulletList', 'paragraph'],
  );
  assert.equal(adf.content[2].content.length, 2);
  assert.equal(adf.content[2].content[1].content[0].content[0].text, 'Given d, when e, then f');
});

const { mergeNotesIntoDescription } = await import(copy);

test('agent notes replace empty template sections and lift the score', () => {
  const issue = { ...thin, description: doc(p('Customers keep asking support where their order is, because the order page only says Shipped with no date, carrier or tracking number to check.')) };
  const before = assessIssue(issue);
  const templated = appendToDescription(issue.description, buildMissingSections(before, issue.description).nodes);
  const notes = textToAdf(
    [
      '## Acceptance criteria',
      '- Given my order has shipped, when I open it, then I see the carrier and tracking number',
      '## UI states',
      '- Empty: before shipping, the page says tracking appears once the parcel leaves the warehouse',
      '- Loading: a skeleton timeline while tracking loads',
      '- Error: if tracking fails to load, show the carrier link and a retry button',
      '## Accessibility',
      '- The timeline is a list that screen readers announce in order, with each step labelled',
    ].join('\n'),
  );
  const { doc: merged, replaced } = mergeNotesIntoDescription(templated, notes);
  assert.deepEqual(replaced.sort(), ['Acceptance criteria', 'Accessibility', 'UI states']);
  const headings = extractAdf(merged).blocks.filter((b) => b.type === 'heading').map((b) => b.text);
  assert.deepEqual(headings, ['Acceptance criteria', 'Design', 'UI states', 'Accessibility']);
  const after = assessIssue({ ...issue, description: merged });
  const c = byKey(after);
  assert.equal(c.acceptance.status, 'pass');
  assert.equal(c.states.status, 'pass');
  assert.equal(c.accessibility.status, 'pass');
  assert.equal(c.design.status, 'missing');
  assert.ok(after.score > before.score + 40, `${before.score} -> ${after.score}`);
});

test('new points join an existing section instead of repeating its heading', () => {
  const existing = doc(
    p('Marketing wants promo codes at checkout.'),
    h('UI states'),
    ul('Loading: the Apply button shows a spinner', 'Error: the message sits under the field'),
  );
  const notes = textToAdf('## UI states\n- Empty: the Apply button is disabled until a code is typed\n## Accessibility\n- Screen reader: errors are announced with aria-live');
  const { doc: merged, replaced, merged: extended, added } = mergeNotesIntoDescription(existing, notes);
  assert.deepEqual(replaced, []);
  assert.deepEqual(extended, ['UI states']);
  assert.deepEqual(added, ['Accessibility']);
  const headings = extractAdf(merged).blocks.filter((b) => b.type === 'heading').map((b) => b.text);
  assert.deepEqual(headings, ['UI states', 'Accessibility']);
  const statesList = merged.content[2];
  assert.equal(statesList.type, 'bulletList');
  assert.equal(statesList.content.length, 3);
  const c = byKey(assessIssue({ ...thin, description: merged }));
  assert.equal(c.states.status, 'pass');
  assert.equal(c.accessibility.status, 'pass');
});

test('the original description is not mutated', () => {
  const existing = doc(h('UI states'), ul('Loading: spinner'));
  const before = JSON.stringify(existing);
  mergeNotesIntoDescription(existing, textToAdf('## UI states\n- Empty: nothing yet'));
  assert.equal(JSON.stringify(existing), before);
});

test('notes can be added to an empty description', () => {
  const { doc: merged } = mergeNotesIntoDescription(null, textToAdf('## Accessibility\n- Keyboard: Tab reaches the button'));
  assert.equal(merged.type, 'doc');
  assert.equal(merged.content[0].type, 'heading');
});
