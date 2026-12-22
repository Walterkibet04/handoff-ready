import Resolver from '@forge/resolver';
import { assessIssueByKey, assessProject, updateDescription } from './jira';
import {
  buildMissingSections,
  appendToDescription,
  mergeNotesIntoDescription,
  textToAdf,
} from './readiness';

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

function issueKeyFrom(context) {
  return context?.extension?.issue?.key;
}

// ---------- UI resolvers ----------

const resolver = new Resolver();

resolver.define('getIssueReadiness', async ({ context }) => {
  const key = issueKeyFrom(context);
  if (!key) throw new Error('No issue in context.');
  const { description, ...result } = await assessIssueByKey(key);
  const { added } = buildMissingSections(result, description);
  return { ...result, canAddSections: added.length > 0 };
});

resolver.define('addMissingSections', async ({ context }) => {
  const key = issueKeyFrom(context);
  if (!key) throw new Error('No issue in context.');
  const before = await assessIssueByKey(key);
  const { nodes, added } = buildMissingSections(before, before.description);
  if (nodes.length === 0) return { added: [] };
  await updateDescription(key, appendToDescription(before.description, nodes));
  return { added };
});

resolver.define('getProjectReadiness', async ({ context }) => {
  const projectKey = context?.extension?.project?.key;
  if (!projectKey) throw new Error('No project in context.');
  const issues = await assessProject(projectKey);
  return { projectKey, issues };
});

export const handler = resolver.getDefinitions();

// ---------- Rovo agent actions ----------

function resolveKey(payload) {
  const raw = (payload?.issueKey || payload?.context?.jira?.issueKey || '').trim().toUpperCase();
  return ISSUE_KEY_RE.test(raw) ? raw : null;
}

export async function getReadinessAction(payload) {
  const key = resolveKey(payload);
  if (!key) {
    return 'I need a Jira issue key (for example SHOP-12). Ask the user which story to check.';
  }
  try {
    const { description, ...result } = await assessIssueByKey(key);
    return {
      issueKey: result.key,
      summary: result.summary,
      score: result.score,
      verdict: result.verdict.label,
      checks: result.checks.map((c) => ({
        check: c.label,
        status: c.status,
        detail: c.detail,
      })),
    };
  } catch (err) {
    return `Could not read ${key}: ${err.message}`;
  }
}

export async function addHandoffNotesAction(payload) {
  const key = resolveKey(payload);
  const notes = (payload?.notes || '').trim();
  if (!key) return 'I need the Jira issue key to add the notes to.';
  if (!notes) return 'There were no notes to add.';
  try {
    const before = await assessIssueByKey(key);
    const { doc, replaced, merged, added } = mergeNotesIntoDescription(before.description, textToAdf(notes));
    await updateDescription(key, doc);
    const after = await assessIssueByKey(key);
    return {
      issueKey: key,
      result: `Added the notes to the description of ${key}.`,
      filledTemplateSections: replaced,
      extendedSections: merged,
      newSections: added,
      scoreBefore: before.score,
      scoreAfter: after.score,
      verdict: after.verdict.label,
      stillMissing: after.checks.filter((c) => c.status !== 'pass').map((c) => `${c.label}: ${c.detail}`),
    };
  } catch (err) {
    return `Could not update ${key}: ${err.message}`;
  }
}
