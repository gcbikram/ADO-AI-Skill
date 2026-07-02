# Azure DevOps Work Item Client

A small, dependency-free Node.js client for the Azure DevOps REST API
(api-version `7.1`). It targets four things and returns each as JSON:

| Command | What it returns |
| :------ | :-------------- |
| `feature` | A Feature + its parent Epic + its User Stories + each story's Tasks |
| `story` | A User Story + its parent Feature + grandparent Epic + its Tasks |
| `backlog` | Every item on a backlog level (e.g. all Features) + each item's parent/children |
| `query` | The results of a raw WIQL query, hydrated into full work item objects |

No npm packages are required — it uses Node's built-in `fetch` (Node 18+).

## Setup

1. Create a Personal Access Token (PAT) in Azure DevOps:
   `https://dev.azure.com/<your-org>/_usersSettings/tokens`
   Minimum scope: **Work Items (Read)**.

1. Configure credentials in whichever way you prefer:

- shell environment variables
- CLI flags on each command
- `.env` file as a local fallback

  Precedence is:

  ```text
  CLI flags > shell environment variables > .env file
  ```

  Example using shell environment variables:

  ```powershell
  $env:AZURE_DEVOPS_ORG = "your-org"
  $env:AZURE_DEVOPS_PROJECT = "your-project"
  $env:AZURE_DEVOPS_PAT = "your-personal-access-token"
  $env:AZURE_DEVOPS_TEAM = "your-team"   # optional
  ```

  Example using a `.env` file:

  ```bash
  cp .env.example .env
  ```

  ```env
  AZURE_DEVOPS_ORG=your-org
  AZURE_DEVOPS_PROJECT=your-project
  AZURE_DEVOPS_PAT=your-personal-access-token
  AZURE_DEVOPS_TEAM=your-team        # optional, used by backlog commands
  ```

  `.env` is loaded automatically — no `dotenv` package needed.

  Example using CLI flags instead of `.env`:

  ```bash
  node .github/skills/azure-devops-workitems/azure-devops-client.js query "SELECT [System.Id] FROM WorkItems" --org your-org --project your-project --pat your-personal-access-token
  ```

1. (Optional) Verify the logic without hitting the real API:

  ```bash
  node .github/skills/azure-devops-workitems/test.js
  ```

   This runs the client against faked responses that mirror Azure DevOps's
   documented response shapes, and checks hierarchy traversal, batching,
   retries, and the CLI end to end.

## CLI usage

```bash
node .github/skills/azure-devops-workitems/azure-devops-client.js feature <id>
node .github/skills/azure-devops-workitems/azure-devops-client.js story <id>
node .github/skills/azure-devops-workitems/azure-devops-client.js backlogs <team>
node .github/skills/azure-devops-workitems/azure-devops-client.js backlog <team> <backlogId> [--no-related]
node .github/skills/azure-devops-workitems/azure-devops-client.js query "<WIQL query>" [--team <team>] [--top <n>]
```

Supported config flags on all commands:

```bash
--org <org> --project <project> --pat <pat> --team <team> --api-version <version>
```

Every command accepts `--out <path>` to write the JSON to a file instead of
stdout.

```bash
# A feature, with its epic, stories, and each story's tasks
node .github/skills/azure-devops-workitems/azure-devops-client.js feature 4521

# A story, with its feature, epic, and tasks
node .github/skills/azure-devops-workitems/azure-devops-client.js story 4530

# Discover valid backlog IDs for a team first...
node .github/skills/azure-devops-workitems/azure-devops-client.js backlogs "My Team"
# -> e.g. Microsoft.EpicCategory, Microsoft.FeatureCategory,
#         Microsoft.RequirementCategory (Stories), Microsoft.TaskCategory

# ...then pull one
node .github/skills/azure-devops-workitems/azure-devops-client.js backlog "My Team" Microsoft.FeatureCategory

# If AZURE_DEVOPS_TEAM is set in .env, you can drop the team argument
node .github/skills/azure-devops-workitems/azure-devops-client.js backlog Microsoft.FeatureCategory

# Any WIQL query — flat or "FROM WorkItemLinks" tree queries both work
node .github/skills/azure-devops-workitems/azure-devops-client.js query "SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType] = 'Bug' AND [System.State] = 'Active'" --out bugs.json

# Only pass --team when the WIQL uses team-scoped macros like @CurrentIteration
node .github/skills/azure-devops-workitems/azure-devops-client.js query "SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType] = 'Bug'" --team "My Team"

# Pass config fully outside .env
node .github/skills/azure-devops-workitems/azure-devops-client.js backlogs "My Team" --org your-org --project your-project --pat your-personal-access-token
```

## Library usage

```js
const { feature, story, backlog, backlogs, query } = require('./.github/skills/azure-devops-workitems/azure-devops-client.js');

const f = await feature(4521);
console.log(f.epic?.fields['System.Title'], f.userStories.length);

const results = await query(
  "SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me AND [System.State] <> 'Closed'"
);
console.log(results.workItems.map(w => w.fields['System.Title']));
```

Lower-level building blocks (`getWorkItem`, `getWorkItemsBatch`, `postWiql`,
`listBacklogs`, `getBacklogWorkItemIds`) are also exported if you want to
compose your own shapes.

## Output shapes

Every work item is returned as Azure DevOps sends it — `{ id, rev, fields,
relations, url }` — with `fields` containing the full field dictionary
(`System.Title`, `System.State`, `System.WorkItemType`, etc.), so nothing is
trimmed. The commands wrap that in a small structure:

```jsonc
// feature(id)
{
  "requestedType": "Feature",
  "feature": { "id": 4521, "fields": { /* ... */ }, "relations": [ /* ... */ ] },
  "epic": { /* ... */ } | null,
  "userStories": [
    { "id": 4530, "fields": { /* ... */ }, "tasks": [ { /* ... */ } ] }
  ]
}

// story(id)
{
  "requestedType": "User Story",
  "story": { /* ... */ },
  "feature": { /* ... */ } | null,
  "epic": { /* ... */ } | null,
  "tasks": [ { /* ... */ } ]
}

// backlog(team, backlogId)
{
  "requestedType": "Backlog",
  "team": "My Team",
  "backlogId": "Microsoft.FeatureCategory",
  "itemCount": 12,
  "items": [
    { "id": 4521, "fields": { /* ... */ }, "parent": { /* ... */ } | null, "children": [ { /* ... */ } ] }
  ]
}

// query(wiql)
{
  "requestedType": "Query",
  "wiql": "...",
  "queryType": "flat" | "tree" | "oneHop",
  "columns": [ /* ... */ ],
  "count": 3,
  "workItems": [ { /* ... */ } ],
  "relations": [ { "rel": "...", "sourceId": 1, "targetId": 10 } ]  // tree/oneHop queries only
}
```

## How the hierarchy traversal works

Azure DevOps encodes parent/child links as `relations` on each work item:
`System.LinkTypes.Hierarchy-Forward` points to children, and
`System.LinkTypes.Hierarchy-Reverse` points to the parent. `feature` and
`story` walk those links (fetching each hop in a single batched request
rather than one-at-a-time) to assemble the tree. Work item types aren't
hard-coded or filtered on — whatever's actually linked above/below the item
is what comes back, labeled with its real `System.WorkItemType`, so this
works whether your process uses "User Story" (Agile) or "Product Backlog
Item" (Scrum).

## Notes

- **Batching**: `getWorkItemsBatch` automatically chunks requests over 200
  IDs (Azure DevOps's per-request limit) and de-duplicates IDs.
- **Retries**: requests that get a `429` or `5xx` are retried up to 3 times
  with backoff (honoring a `Retry-After` header when present).
- **Errors**: non-2xx responses throw an `Error` with `.status` and `.body`
  attached, and the CLI prints that as `{ "error": "...", "status": ... }`.
- **WIQL**: the query API only ever returns IDs (that's an Azure DevOps
  limitation, not this script's) — `query()` runs the WIQL, then batches a
  second call to fetch full field data for every ID returned.
- **team**: only `backlog`/`backlogs` strictly require a team; `feature`,
  `story`, and `query` don't need one (WIQL only needs `--team` if your query
  uses a team-scoped macro like `@CurrentIteration`).
- **configuration**: the client can read config from CLI flags, shell
  environment variables, or `.env`. It resolves them in that order.

## GitHub Copilot skill

This repo now includes a self-contained workspace skill at `.github/skills/azure-devops-workitems/`.

It lets GitHub Copilot discover this repository as a repeatable Azure DevOps work-item workflow with:

- skill instructions in `SKILL.md`
- reference docs in `references/`
- helper Node.js scripts in `scripts/`

### Included skill scripts

- `npm run skill:query -- "SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType]='Bug'"`
- `npm run skill:feature -- 4521`
- `npm run skill:story -- 4530`
- `npm run skill:backlogs -- "My Team"`
- `npm run skill:backlog -- "My Team" Microsoft.FeatureCategory`

### Skill location

```text
.github/skills/azure-devops-workitems/
```

The skill follows the VS Code agent skill structure: `SKILL.md` plus optional `scripts/` and `references/` folders.
