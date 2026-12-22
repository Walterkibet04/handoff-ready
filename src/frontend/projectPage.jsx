import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Stack,
  Inline,
  Heading,
  Text,
  Strong,
  Lozenge,
  DynamicTable,
  SectionMessage,
  Spinner,
  Button,
  Link,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const statBox = xcss({
  padding: 'space.200',
  borderRadius: 'border.radius.200',
  backgroundColor: 'color.background.neutral.subtle',
  minWidth: '160px',
});

function Stat({ label, value, hint, compact }) {
  return (
    <Box xcss={statBox}>
      <Stack space="space.050">
        <Text size="small" color="color.text.subtle">
          {label}
        </Text>
        <Heading size={compact ? 'small' : 'large'}>{value}</Heading>
        {hint ? (
          <Text size="small" color="color.text.subtlest">
            {hint}
          </Text>
        ) : null}
      </Stack>
    </Box>
  );
}

const head = {
  cells: [
    { key: 'key', content: 'Issue', isSortable: true },
    { key: 'summary', content: 'Summary', isSortable: true },
    { key: 'score', content: 'Score', isSortable: true },
    { key: 'verdict', content: 'Readiness' },
    { key: 'gaps', content: 'What is missing' },
  ],
};

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = async () => {
    setError(null);
    setData(null);
    try {
      setData(await invoke('getProjectReadiness'));
    } catch (e) {
      setError(e.message || String(e));
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (error) {
    return (
      <SectionMessage appearance="error" title="Couldn't load this project">
        <Text>{error}</Text>
        <Button onClick={load}>Try again</Button>
      </SectionMessage>
    );
  }

  if (!data) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="medium" label="Loading" />
        <Text>Scoring open issues…</Text>
      </Inline>
    );
  }

  const { issues, projectKey } = data;
  const ready = issues.filter((i) => i.score >= 80).length;
  const avg = issues.length ? Math.round(issues.reduce((s, i) => s + i.score, 0) / issues.length) : 0;
  const gapCounts = {};
  issues.forEach((i) => i.gaps.forEach((g) => (gapCounts[g] = (gapCounts[g] || 0) + 1)));
  const topGap = Object.entries(gapCounts).sort((a, b) => b[1] - a[1])[0];

  const rows = issues.map((i) => ({
    key: i.key,
    cells: [
      {
        key: i.key,
        content: (
          <Link href={`/browse/${i.key}`}>
            {i.key}
          </Link>
        ),
      },
      { key: i.summary, content: <Text>{i.summary}</Text> },
      {
        key: i.score,
        content: (
          <Text>
            <Strong>{i.score}</Strong>
          </Text>
        ),
      },
      {
        key: i.verdict.label,
        content: <Lozenge appearance={i.verdict.appearance}>{i.verdict.label}</Lozenge>,
      },
      {
        key: i.gaps.join(','),
        content: (
          <Text size="small" color="color.text.subtle">
            {i.gaps.length ? i.gaps.join(' · ') : 'Nothing'}
          </Text>
        ),
      },
    ],
  }));

  return (
    <Stack space="space.300">
      <Text color="color.text.subtle">
        Every open issue in {projectKey} scored on what developers need from design: criteria, a linked
        design, UI states, accessibility, an estimate and an owner.
      </Text>

      <Inline space="space.200" shouldWrap>
        <Stat label="Open issues" value={issues.length} />
        <Stat label="Ready for handoff" value={`${ready} / ${issues.length}`} hint="Score of 80 or more" />
        <Stat label="Average score" value={avg} />
        <Stat
          label="Most common gap"
          compact
          value={topGap ? topGap[0] : 'None'}
          hint={topGap ? `Missing on ${topGap[1]} of ${issues.length} issues` : 'Every issue is ready'}
        />
      </Inline>

      <DynamicTable
        caption="Open issues, lowest scores first"
        head={head}
        rows={rows}
        rowsPerPage={15}
        defaultSortKey="score"
        defaultSortOrder="ASC"
        emptyView={<Text>No open issues in this project.</Text>}
      />

      <Inline>
        <Button onClick={load}>Refresh</Button>
      </Inline>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
