import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Stack,
  Inline,
  Heading,
  Text,
  Strong,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  LoadingButton,
  Button,
  Link,
  xcss,
} from '@forge/react';
import { invoke, events, view } from '@forge/bridge';

const STATUS = {
  pass: { text: 'Done', appearance: 'success' },
  partial: { text: 'Partly', appearance: 'moved' },
  missing: { text: 'Missing', appearance: 'removed' },
};

const scoreBox = xcss({
  padding: 'space.150',
  borderRadius: 'border.radius.200',
  backgroundColor: 'color.background.neutral.subtle',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
});

const rowBox = xcss({
  paddingBlock: 'space.075',
});

const statusCol = xcss({
  minWidth: '64px',
});

function CheckRow({ check }) {
  const s = STATUS[check.status];
  return (
    <Box xcss={rowBox}>
      <Inline space="space.150" alignBlock="start">
        <Box xcss={statusCol}>
          <Lozenge appearance={s.appearance}>{s.text}</Lozenge>
        </Box>
        <Stack space="space.025">
          <Text>
            <Strong>{check.label}</Strong>
          </Text>
          <Text size="small" color="color.text.subtle">
            {check.detail}
          </Text>
          {check.url ? (
            <Text size="small">
              <Link href={check.url} openNewTab>
                Open design
              </Link>
            </Text>
          ) : null}
        </Stack>
      </Inline>
    </Box>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [fixing, setFixing] = useState(false);
  const [notice, setNotice] = useState(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await invoke('getIssueReadiness'));
    } catch (e) {
      setError(e.message || String(e));
    }
  }, []);

  useEffect(() => {
    load();
    // Re-score whenever the issue is edited in the issue view.
    let sub;
    try {
      sub = events.on('JIRA_ISSUE_CHANGED', () => load());
    } catch {
      sub = null;
    }
    return () => {
      if (sub && typeof sub.then === 'function') sub.then((s) => s.unsubscribe()).catch(() => {});
    };
  }, [load]);

  const addSections = async () => {
    setFixing(true);
    setNotice(null);
    try {
      const { added } = await invoke('addMissingSections');
      setNotice(
        added.length
          ? `Added ${added.join(', ')} to the description. Fill in the [brackets] and the score updates.`
          : 'Nothing to add: the sections already exist.',
      );
      try {
        await view.refresh();
      } catch {
        // Older hosts can't refresh the issue view; the panel still reloads.
      }
      await load();
    } catch (e) {
      setNotice(`Couldn't update the description: ${e.message || e}`);
    } finally {
      setFixing(false);
    }
  };

  if (error) {
    return (
      <SectionMessage appearance="error" title="Couldn't check this issue">
        <Text>{error}</Text>
        <Button onClick={load}>Try again</Button>
      </SectionMessage>
    );
  }

  if (!data) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" label="Checking" />
        <Text>Checking handoff readiness…</Text>
      </Inline>
    );
  }

  const fixable = Boolean(data.canAddSections);
  const gaps = data.checks.filter((c) => c.status !== 'pass').length;

  return (
    <Stack space="space.200">
      <Box xcss={scoreBox}>
        <Stack space="space.100">
          <Inline spread="space-between" alignBlock="center">
            <Inline space="space.100" alignBlock="baseline">
              <Heading size="large">{data.score}</Heading>
              <Text color="color.text.subtle">/ 100</Text>
            </Inline>
            <Lozenge appearance={data.verdict.appearance} isBold>
              {data.verdict.label}
            </Lozenge>
          </Inline>
          <ProgressBar
            value={data.score / 100}
            appearance={data.score >= 80 ? 'success' : 'default'}
            ariaLabel={`Handoff readiness ${data.score} out of 100`}
          />
          <Text size="small" color="color.text.subtle">
            {gaps === 0
              ? 'Designers and developers have what they need.'
              : `${gaps} thing${gaps > 1 ? 's' : ''} to sort out before this goes to development.`}
          </Text>
        </Stack>
      </Box>

      <Stack space="space.0">
        {data.checks.map((c) => (
          <CheckRow key={c.key} check={c} />
        ))}
      </Stack>

      {notice ? (
        <SectionMessage appearance={notice.startsWith("Couldn't") ? 'error' : 'success'}>
          <Text>{notice}</Text>
        </SectionMessage>
      ) : null}

      {fixable ? (
        <Inline space="space.100" alignBlock="center">
          <LoadingButton appearance="primary" isLoading={fixing} onClick={addSections}>
            Add missing sections
          </LoadingButton>
          <Text size="small" color="color.text.subtle">
            Adds a template to the description.
          </Text>
        </Inline>
      ) : null}

      <Inline spread="space-between" alignBlock="center">
        <Text size="small" color="color.text.subtlest">
          Tip: ask the Handoff Ready agent in Rovo to draft the missing parts for you.
        </Text>
        <Button appearance="subtle" spacing="compact" onClick={load}>
          Re-check
        </Button>
      </Inline>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
