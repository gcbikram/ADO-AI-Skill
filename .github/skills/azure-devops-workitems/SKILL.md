---
name: azure-devops-workitems
description: 'Query Azure DevOps work items and backlog hierarchy from a local Node.js client. Use when: Azure DevOps WIQL query, list bugs, inspect feature hierarchy, inspect story tasks, backlog category lookup, Azure DevOps work item JSON, local ADO CLI workflow.'
argument-hint: 'Ask for a WIQL query, feature ID, story ID, or backlog/team request'
user-invocable: true
disable-model-invocation: false
---

# Azure DevOps Work Items

Use this skill to query Azure DevOps work items from this skill folder's local Node.js client and return structured JSON for bugs, features, stories, and backlog hierarchies.

## When to Use

- The user wants Azure DevOps work item data from this repo.
- The user asks for a WIQL query result such as bugs, active items, assigned items, or backlog slices.
- The user wants a Feature with its Epic, Stories, and Tasks.
- The user wants a Story with its parent Feature, Epic, and Tasks.
- The user needs valid backlog IDs for a team before running a backlog query.

## Inputs Expected

- A WIQL query string.
- Or a work item ID for `feature` or `story`.
- Or a team name and backlog category ID for `backlog`.
- Azure DevOps config from CLI flags, shell environment variables, or `.env`:
   - `--org`, `--project`, `--pat`, `--team`, `--api-version`
  - `AZURE_DEVOPS_ORG`
  - `AZURE_DEVOPS_PROJECT`
  - `AZURE_DEVOPS_PAT`
  - `AZURE_DEVOPS_TEAM` optional

## Procedure

1. Confirm the skill contains the local CLI at `./azure-devops-client.js`.
2. If environment setup is needed, review [setup notes](./references/setup.md).
3. Pick the correct workflow:
   - WIQL query: use [query examples](./references/query-examples.md)
   - Feature hierarchy: run the feature script flow
   - Story hierarchy: run the story script flow
   - Backlog discovery or fetch: use the backlog script flow
4. Run one of these helper scripts:
   - [query-workitems.js](./scripts/query-workitems.js)
   - [get-feature.js](./scripts/get-feature.js)
   - [get-story.js](./scripts/get-story.js)
   - [list-backlogs.js](./scripts/list-backlogs.js)
   - [get-backlog.js](./scripts/get-backlog.js)
5. Return a short summary plus the important JSON fields.
6. If the command fails, check:
   - CLI flags, shell environment variables, or `.env` values
   - whether the query needs `--team`
   - whether the backlog ID is valid for the selected team
   - whether Node 18+ is available

## Output Guidance

- Prefer concise summaries.
- Include IDs, titles, states, and parent-child relationships.
- Mention when results are empty versus when configuration failed.
- For large results, summarize counts and key items instead of dumping all raw JSON unless the user asks for it.

## References

- [Setup](./references/setup.md)
- [Command map](./references/command-map.md)
- [WIQL examples](./references/query-examples.md)
