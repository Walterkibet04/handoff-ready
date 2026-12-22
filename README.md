# Handoff Ready

Most rework between design and development starts with a ticket that looked finished but wasn't. There's no Figma link, nobody said what the empty state looks like, and accessibility comes up for the first time in QA.

Handoff Ready scores every Jira story from 0 to 100 on whether developers actually have what they need from design, and helps fill the gaps where the work happens.

## What it does

**Issue panel.** Open any story and the panel shows a readiness score and eight checks:

| Check | Weight | Passes when |
| --- | --- | --- |
| Acceptance criteria | 25 | An "Acceptance criteria" section with real content, or Given / When / Then lines |
| Linked design | 20 | A Figma, Framer, Penpot, Sketch, Zeplin, Miro or similar link in the description or the issue's web links. A screenshot alone only counts half. |
| Empty, loading and error states | 15 | Each state is described (5 points each) |
| Accessibility notes | 15 | Keyboard, focus, screen reader, contrast, WCAG and similar notes |
| Problem and context | 10 | At least 25 words explaining the problem |
| Clear summary | 5 | Between 15 and 120 characters |
| Estimate | 5 | Story points or an original estimate |
| Owner | 5 | Someone is assigned |

80 and above is **Ready for handoff**, 50 to 79 is **Almost there**, and below 50 is **Not ready**.

**Add missing sections.** One click appends headed templates for whatever is missing (criteria, design link, the states that aren't covered yet, accessibility) to the description. Placeholders in `[brackets]` count as partial, so a template alone never gets a story marked ready. The panel re-scores as soon as the issue changes.

**Project page.** The *Handoff Ready* tab in the project scores every open issue, lowest first, with the number ready for handoff, the average score and the most common gap across the backlog. It's useful in refinement and sprint planning.

**Rovo agent.** The *Handoff Ready* agent checks a story with the same scoring, then drafts the missing acceptance criteria, UI states and accessibility notes from the story's own summary and description. It never makes up a design link. After you approve the draft, it adds each point to the description under the matching heading (filling in any empty template sections) and tells you the new score.

## Built with

- Forge (UI Kit), Node.js 22 runtime
- Jira: `jira:issuePanel`, `jira:projectPage`, REST API v3 (issue, remote links, JQL search, fields, comments)
- Rovo: `rovo:agent` with two `action` modules (`get-handoff-readiness` as GET, `add-handoff-notes` as UPDATE)
- One scoring module (`src/readiness.js`) shared by the panel, the project page and the agent, so they always agree

Reads and writes happen as the current user (`asUser`), so the app never shows or changes anything the user couldn't already see or edit. It makes no calls outside Atlassian, and the Forge CLI reports it as eligible for the Runs on Atlassian program.

## Install and try it

1. Open the installation link from the Devpost submission and install it on a Jira Cloud site.
2. Open any story, click the apps button at the top of the issue and choose **Handoff Ready** to add the panel.
3. Click **Add missing sections**, fill in a couple of the `[brackets]` and watch the score go up.
4. Open the **Handoff Ready** tab in the project to see the whole backlog.
5. In Rovo chat, pick the **Handoff Ready** agent and ask "Is SHOP-1 ready for development?", then "Draft the missing acceptance criteria and UI states".

## Develop

```
npm install
forge register        # first time only: gives the app your own app ID
forge deploy
forge install --product jira --site <your-site>.atlassian.net
npm test              # scoring unit tests
```
