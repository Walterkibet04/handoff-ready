import api, { route } from '@forge/api';
import { assessIssue } from './readiness';

const BASE_FIELDS = [
  'summary',
  'description',
  'assignee',
  'attachment',
  'timetracking',
  'issuetype',
  'status',
];

const STORY_POINT_NAMES = ['story point estimate', 'story points', 'story point'];
let storyPointFieldsCache = null;

function client(asUser) {
  return asUser ? api.asUser() : api.asApp();
}

async function json(res, what) {
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Jira returned ${res.status} while ${what}. ${body.slice(0, 200)}`);
  }
  return res.status === 204 ? null : res.json();
}

async function storyPointFields(asUser) {
  if (storyPointFieldsCache) return storyPointFieldsCache;
  try {
    const res = await client(asUser).requestJira(route`/rest/api/3/field`);
    const fields = await json(res, 'listing fields');
    storyPointFieldsCache = fields
      .filter(
        (f) =>
          STORY_POINT_NAMES.includes((f.name || '').toLowerCase()) ||
          f.schema?.custom === 'com.pyxis.greenhopper.jira:jsw-story-points',
      )
      .map((f) => f.id);
  } catch {
    storyPointFieldsCache = [];
  }
  return storyPointFieldsCache;
}

async function remoteLinks(key, asUser) {
  try {
    const res = await client(asUser).requestJira(route`/rest/api/3/issue/${key}/remotelink`);
    const links = await json(res, 'reading remote links');
    return (links || []).map((l) => l.object?.url).filter(Boolean);
  } catch {
    return [];
  }
}

function toInput(issue, spFields, links) {
  const f = issue.fields || {};
  const storyPoints = spFields.map((id) => f[id]).find((v) => typeof v === 'number' && v > 0) || null;
  return {
    key: issue.key,
    summary: f.summary,
    description: f.description,
    assignee: f.assignee?.displayName || null,
    attachments: (f.attachment || []).map((a) => ({ mimeType: a.mimeType, filename: a.filename })),
    remoteLinks: links,
    storyPoints,
    originalEstimateSeconds: f.timetracking?.originalEstimateSeconds || 0,
    issueType: f.issuetype?.name || '',
    status: f.status?.name || '',
    statusCategory: f.status?.statusCategory?.key || '',
  };
}

export async function getIssue(key, { asUser = true } = {}) {
  const spFields = await storyPointFields(asUser);
  const fields = [...BASE_FIELDS, ...spFields].join(',');
  const res = await client(asUser).requestJira(route`/rest/api/3/issue/${key}?fields=${fields}`);
  const issue = await json(res, `reading ${key}`);
  const links = await remoteLinks(key, asUser);
  return toInput(issue, spFields, links);
}

export async function assessIssueByKey(key, opts) {
  const input = await getIssue(key, opts);
  return {
    key: input.key,
    summary: input.summary,
    issueType: input.issueType,
    status: input.status,
    description: input.description,
    ...assessIssue(input),
  };
}

export async function assessProject(projectKey, { asUser = true, max = 30 } = {}) {
  const spFields = await storyPointFields(asUser);
  const jql = `project = "${projectKey}" AND statusCategory != Done AND issuetype not in subTaskIssueTypes() ORDER BY created DESC`;
  const fields = [...BASE_FIELDS, ...spFields].join(',');
  const res = await client(asUser).requestJira(
    route`/rest/api/3/search/jql?jql=${jql}&fields=${fields}&maxResults=${String(max)}`,
  );
  const data = await json(res, `searching ${projectKey}`);
  const issues = data.issues || [];
  const linksPerIssue = await Promise.all(issues.map((i) => remoteLinks(i.key, asUser)));
  return issues.map((issue, idx) => {
    const input = toInput(issue, spFields, linksPerIssue[idx]);
    const result = assessIssue(input);
    return {
      key: input.key,
      summary: input.summary,
      issueType: input.issueType,
      status: input.status,
      assignee: input.assignee,
      score: result.score,
      verdict: result.verdict,
      gaps: result.gaps,
    };
  });
}

export async function updateDescription(key, description) {
  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { description } }),
  });
  await json(res, `updating ${key}`);
}
