# Handoff Ready privacy policy

Last updated: 22 December 2026

Handoff Ready is a Forge app for Jira Cloud. It runs entirely on Atlassian's Forge platform. This page explains what it reads, what it changes, and what it keeps.

## What it reads

To work out a readiness score, the app reads these fields from Jira issues you open or that appear on the project page:

- summary and description
- assignee display name
- attachment file types (to tell whether a screenshot is attached)
- web links added to the issue
- story points or original time estimate
- issue type and status

Every request is made as the signed-in user, so the app only sees what that person can already see in Jira.

## What it changes

The app changes an issue's description in two cases only, and only when a user asks it to:

- when someone clicks "Add missing sections" in the issue panel
- when someone confirms the Handoff Ready agent's suggested notes in Rovo

Both changes are made as that user and show up in the issue's history like any other edit.

## What it stores

Nothing. The app has no database and keeps no copy of your Jira data. Scores are calculated each time they're shown.

## Where your data goes

Nowhere outside Atlassian. The app makes no calls to external services and uses no analytics, tracking or cookies.

## Contact

Questions or problems: open an issue on the project's GitHub page.
