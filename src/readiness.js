// Scores how ready a Jira story is for design-to-development handoff.
// Pure functions only, so the same logic runs in the issue panel, the
// project page and the Rovo agent action, and can be tested locally.

const PLACEHOLDER_RE = /\[[^\]\n]{2,80}\]/;
const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;

const DESIGN_HOSTS = [
  'figma.com',
  'framer.com',
  'sketch.com',
  'zeplin.io',
  'invisionapp.com',
  'penpot.app',
  'miro.com',
  'whimsical.com',
  'xd.adobe.com',
];

const AC_HEADING_RE = /acceptance criteria|definition of done|^ac\b/i;
const GWT_RE = /\bgiven\b[\s\S]*\bwhen\b[\s\S]*\bthen\b/i;
const A11Y_RE =
  /accessib|\ba11y\b|wcag|screen ?reader|keyboard|focus (order|state|ring)|contrast|aria[- ]|alt text|voiceover|talkback/i;
const A11Y_HEADING_RE = /accessib|\ba11y\b/i;

const STATES = [
  { key: 'empty', label: 'Empty', re: /\bempty\b|no results|zero state|nothing to show|no data/i },
  { key: 'loading', label: 'Loading', re: /\bloading\b|skeleton|spinner|in progress state/i },
  { key: 'error', label: 'Error', re: /\berror\b|\bfail(ed|ure|s)?\b|something went wrong|offline/i },
];

const BLOCK_TYPES = new Set(['paragraph', 'heading', 'codeBlock', 'taskItem', 'decisionItem']);

// Flattens an Atlassian Document Format tree into text blocks plus links.
export function extractAdf(doc) {
  const blocks = [];
  const links = [];

  const inlineText = (node) => {
    if (!node) return '';
    if (node.type === 'text') {
      for (const mark of node.marks || []) {
        if (mark.type === 'link' && mark.attrs?.href) links.push(mark.attrs.href);
      }
      return node.text || '';
    }
    if (['inlineCard', 'blockCard', 'embedCard'].includes(node.type) && node.attrs?.url) {
      links.push(node.attrs.url);
      return ` ${node.attrs.url} `;
    }
    if (node.type === 'hardBreak') return '\n';
    if (node.type === 'mention') return node.attrs?.text || '';
    if (node.type === 'emoji') return node.attrs?.text || '';
    return (node.content || []).map(inlineText).join('');
  };

  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (BLOCK_TYPES.has(node.type)) {
      const text = inlineText(node).trim();
      if (text) {
        blocks.push({
          type: node.type,
          level: node.type === 'heading' ? node.attrs?.level || 1 : null,
          text,
        });
      }
      return;
    }
    if (['inlineCard', 'blockCard', 'embedCard'].includes(node.type) && node.attrs?.url) {
      links.push(node.attrs.url);
    }
    (node.content || []).forEach(walk);
  };

  walk(doc);

  for (const block of blocks) {
    for (const url of block.text.match(URL_RE) || []) links.push(url);
  }

  return { blocks: assignSections(blocks), links: [...new Set(links)] };
}

function assignSections(blocks) {
  let section = null;
  return blocks.map((block) => {
    if (block.type === 'heading') {
      section = block.text;
      return { ...block, section: null, placeholder: false };
    }
    return { ...block, section, placeholder: PLACEHOLDER_RE.test(block.text) };
  });
}

export function isDesignUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return DESIGN_HOSTS.some((d) => host === d || host.endsWith(`.${d}`));
  } catch {
    return false;
  }
}

const STATUS_FACTOR = { pass: 1, partial: 0.5, missing: 0 };

function check(key, label, weight, status, detail, extra = {}) {
  return { key, label, weight, status, detail, ...extra };
}

// issue: { summary, description (ADF), assignee, attachments: [{mimeType, filename}],
//          remoteLinks: [url], storyPoints, originalEstimateSeconds }
export function assessIssue(issue) {
  const { blocks, links } = extractAdf(issue.description);
  const body = blocks.filter((b) => b.type !== 'heading');
  const real = body.filter((b) => !b.placeholder);
  const placeholders = body.filter((b) => b.placeholder);
  const headings = blocks.filter((b) => b.type === 'heading');
  const checks = [];

  // 1. Summary
  const summary = (issue.summary || '').trim();
  if (summary.length >= 15 && summary.length <= 120) {
    checks.push(check('summary', 'Clear summary', 5, 'pass', 'Summary is specific and a sensible length.'));
  } else if (summary.length > 0) {
    checks.push(
      check(
        'summary',
        'Clear summary',
        5,
        'partial',
        summary.length < 15
          ? 'Summary is very short. Say who it is for and what changes.'
          : 'Summary is long. Move detail into the description.',
      ),
    );
  } else {
    checks.push(check('summary', 'Clear summary', 5, 'missing', 'Add a summary.'));
  }

  // 2. Description
  const words = real.map((b) => b.text).join(' ').split(/\s+/).filter(Boolean).length;
  if (words >= 25) {
    checks.push(check('description', 'Problem and context', 10, 'pass', `${words} words of context.`));
  } else if (words >= 8) {
    checks.push(
      check('description', 'Problem and context', 10, 'partial', `Only ${words} words. Explain the user problem and why it matters.`),
    );
  } else {
    checks.push(
      check('description', 'Problem and context', 10, 'missing', 'Describe the user problem, who has it and why it matters.'),
    );
  }

  // 3. Acceptance criteria
  const acHeading = headings.find((h) => AC_HEADING_RE.test(h.text));
  const acBlocks = acHeading ? body.filter((b) => b.section === acHeading.text) : [];
  const acReal = acBlocks.filter((b) => !b.placeholder);
  const gwt = real.some((b) => GWT_RE.test(b.text));
  if (acReal.length > 0 || gwt) {
    const count = acReal.length || real.filter((b) => GWT_RE.test(b.text)).length;
    checks.push(
      check('acceptance', 'Acceptance criteria', 25, 'pass', `${count} testable ${count === 1 ? 'criterion' : 'criteria'} written.`),
    );
  } else if (acHeading) {
    checks.push(
      check('acceptance', 'Acceptance criteria', 25, 'partial', 'The section is there but still has placeholders. Fill in each Given / When / Then.'),
    );
  } else {
    checks.push(
      check('acceptance', 'Acceptance criteria', 25, 'missing', 'Add criteria a tester can check, ideally as Given / When / Then.', {
        fixable: true,
      }),
    );
  }

  // 4. Design reference
  const designLinks = [...links, ...(issue.remoteLinks || [])].filter(isDesignUrl);
  const images = (issue.attachments || []).filter((a) => (a.mimeType || '').startsWith('image/'));
  if (designLinks.length > 0) {
    const host = new URL(designLinks[0]).hostname.replace(/^www\./, '');
    checks.push(
      check('design', 'Linked design', 20, 'pass', `Design linked (${host}).`, { url: designLinks[0] }),
    );
  } else if (images.length > 0) {
    checks.push(
      check('design', 'Linked design', 20, 'partial', `${images.length} screenshot${images.length > 1 ? 's' : ''} attached, but no live design link. Screenshots go stale.`, { fixable: true }),
    );
  } else {
    checks.push(
      check('design', 'Linked design', 20, 'missing', 'Link the Figma frame (or other design file) developers should build from.', { fixable: true }),
    );
  }

  // 5. UI states
  const covered = STATES.filter((s) => real.some((b) => s.re.test(b.text)));
  const missingStates = STATES.filter((s) => !covered.includes(s));
  const statesPlaceholder = missingStates.some((s) => placeholders.some((b) => s.re.test(b.text)));
  const statesWeight = 15;
  const statesStatus = covered.length === 3 ? 'pass' : covered.length > 0 || statesPlaceholder ? 'partial' : 'missing';
  checks.push(
    check(
      'states',
      'Empty, loading and error states',
      statesWeight,
      statesStatus,
      covered.length === 3
        ? 'All three states are described.'
        : `Missing: ${missingStates.map((s) => s.label.toLowerCase()).join(', ')}.${statesPlaceholder ? ' Template added, fill it in.' : ''}`,
      {
        fixable: covered.length < 3,
        missingStates: missingStates.map((s) => s.key),
        score: Math.round((statesWeight * covered.length) / 3),
      },
    ),
  );

  // 6. Accessibility
  const a11yReal = real.some((b) => A11Y_RE.test(b.text));
  const a11yStarted = headings.some((h) => A11Y_HEADING_RE.test(h.text)) || placeholders.some((b) => A11Y_RE.test(b.text));
  if (a11yReal) {
    checks.push(check('accessibility', 'Accessibility notes', 15, 'pass', 'Accessibility is covered.'));
  } else if (a11yStarted) {
    checks.push(
      check('accessibility', 'Accessibility notes', 15, 'partial', 'The section is there but still has placeholders.'),
    );
  } else {
    checks.push(
      check('accessibility', 'Accessibility notes', 15, 'missing', 'Note keyboard behaviour, focus order, screen reader labels and contrast.', {
        fixable: true,
      }),
    );
  }

  // 7. Estimate
  const estimated = Number(issue.storyPoints) > 0 || Number(issue.originalEstimateSeconds) > 0;
  checks.push(
    check(
      'estimate',
      'Estimate',
      5,
      estimated ? 'pass' : 'missing',
      estimated
        ? issue.storyPoints
          ? `${issue.storyPoints} story points.`
          : 'Time estimate set.'
        : 'Add story points or a time estimate.',
    ),
  );

  // 8. Owner
  checks.push(
    check(
      'assignee',
      'Owner',
      5,
      issue.assignee ? 'pass' : 'missing',
      issue.assignee ? `Assigned to ${issue.assignee}.` : 'Assign someone to pick it up.',
    ),
  );

  const score = Math.round(
    checks.reduce((sum, c) => sum + (c.score ?? c.weight * STATUS_FACTOR[c.status]), 0),
  );

  return {
    score,
    verdict: verdictFor(score),
    checks,
    gaps: checks.filter((c) => c.status !== 'pass').map((c) => c.label),
  };
}

export function verdictFor(score) {
  if (score >= 80) return { label: 'Ready for handoff', appearance: 'success' };
  if (score >= 50) return { label: 'Almost there', appearance: 'moved' };
  return { label: 'Not ready', appearance: 'removed' };
}

// ---------- Templates appended by "Add missing sections" ----------

const text = (t) => ({ type: 'text', text: t });
const para = (t) => ({ type: 'paragraph', content: [text(t)] });
const heading = (t) => ({ type: 'heading', attrs: { level: 3 }, content: [text(t)] });
const bullets = (items) => ({
  type: 'bulletList',
  content: items.map((t) => ({ type: 'listItem', content: [para(t)] })),
});

const STATE_TEMPLATES = {
  empty: 'Empty: [what the user sees when there is no data yet]',
  loading: 'Loading: [skeleton, spinner or placeholder while data loads]',
  error: 'Error: [message and recovery action when something fails]',
};

// Returns the ADF nodes to append for every fixable gap that has no section yet.
export function buildMissingSections(assessment, existingDescription) {
  const { blocks } = extractAdf(existingDescription);
  const headingTexts = blocks.filter((b) => b.type === 'heading').map((b) => b.text);
  const has = (re) => headingTexts.some((t) => re.test(t));
  const byKey = Object.fromEntries(assessment.checks.map((c) => [c.key, c]));
  const nodes = [];
  const added = [];

  if (byKey.acceptance?.status === 'missing' && !has(AC_HEADING_RE)) {
    nodes.push(
      heading('Acceptance criteria'),
      bullets([
        'Given [context], when [the user does something], then [what should happen]',
        'Given [context], when [the user does something], then [what should happen]',
      ]),
    );
    added.push('Acceptance criteria');
  }

  if (byKey.design && byKey.design.status !== 'pass' && !has(/^design\b/i)) {
    nodes.push(heading('Design'), para('Figma: [paste the link to the frame to build from]'));
    added.push('Design');
  }

  const missingStates = byKey.states?.missingStates || [];
  if (missingStates.length > 0 && !has(/ui states|states/i)) {
    nodes.push(heading('UI states'), bullets(missingStates.map((k) => STATE_TEMPLATES[k])));
    added.push('UI states');
  }

  if (byKey.accessibility?.status === 'missing' && !has(A11Y_HEADING_RE)) {
    nodes.push(
      heading('Accessibility'),
      bullets([
        'Keyboard: [tab order and what Enter / Escape do]',
        'Screen reader: [labels for icons, buttons and status changes]',
        'Contrast: [text and controls meet WCAG AA]',
      ]),
    );
    added.push('Accessibility');
  }

  return { nodes, added };
}

export function appendToDescription(description, nodes) {
  const doc =
    description && description.type === 'doc'
      ? { ...description, content: [...(description.content || [])] }
      : { type: 'doc', version: 1, content: [] };
  doc.content.push(...nodes);
  return doc;
}

// Merges the agent's notes into a description, section by section:
// - a section with the same heading that only holds template placeholders is
//   filled in where it stands,
// - a section with the same heading and real content gets the new points added
//   to it (bullet lists are joined),
// - anything else is appended at the end.
export function mergeNotesIntoDescription(description, notesDoc) {
  const norm = (str) => str.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  const nodeText = (node) => extractAdf({ type: 'doc', content: [node] }).blocks.map((b) => b.text).join(' ');
  const toSections = (nodes) => {
    const sections = [{ heading: null, nodes: [] }];
    for (const node of nodes) {
      if (node.type === 'heading') sections.push({ heading: node, nodes: [] });
      else sections[sections.length - 1].nodes.push(node);
    }
    return sections;
  };

  const existingNodes = description && description.type === 'doc' ? description.content || [] : [];
  const existing = toSections(existingNodes.map((n) => JSON.parse(JSON.stringify(n))));
  const incoming = toSections(notesDoc.content || []);
  const replaced = [];
  const merged = [];
  const added = [];
  const tail = [...incoming[0].nodes];

  for (const section of incoming.slice(1)) {
    const title = nodeText(section.heading);
    const target = existing.find((e) => e.heading && norm(nodeText(e.heading)) === norm(title));
    if (!target) {
      existing.push(section);
      added.push(title);
      continue;
    }
    const { blocks } = extractAdf({ type: 'doc', content: target.nodes });
    if (blocks.every((b) => b.placeholder)) {
      target.nodes = section.nodes;
      replaced.push(title);
      continue;
    }
    const last = target.nodes[target.nodes.length - 1];
    const [first, ...rest] = section.nodes;
    if (last && first && last.type === 'bulletList' && first.type === 'bulletList') {
      last.content = [...(last.content || []), ...(first.content || [])];
      target.nodes.push(...rest);
    } else {
      target.nodes.push(...section.nodes);
    }
    merged.push(title);
  }

  const content = [];
  for (const section of existing) {
    if (section.heading) content.push(section.heading);
    content.push(...section.nodes);
  }
  content.push(...tail);
  return { doc: { type: 'doc', version: 1, content }, replaced, merged, added };
}

// Turns plain text (as written by the Rovo agent) into simple ADF.
export function textToAdf(input) {
  const lines = String(input || '').replace(/\r/g, '').split('\n');
  const content = [];
  let list = null;
  for (const raw of lines) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    const head = line.match(/^#{1,6}\s+(.*)$/);
    if (bullet) {
      if (!list) {
        list = { type: 'bulletList', content: [] };
        content.push(list);
      }
      list.content.push({ type: 'listItem', content: [para(stripMd(bullet[1]))] });
      continue;
    }
    list = null;
    if (!line.trim()) continue;
    if (head) content.push(heading(stripMd(head[1])));
    else content.push(para(stripMd(line)));
  }
  if (content.length === 0) content.push(para(' '));
  return { type: 'doc', version: 1, content };
}

function stripMd(s) {
  return s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`(.+?)`/g, '$1');
}
