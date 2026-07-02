# Setup

This skill relies on the local CLI in `../azure-devops-client.js`.

## Prerequisites

- Node.js 18 or later
- Azure DevOps Personal Access Token with **Work Items (Read)**

## Environment

The client accepts configuration from any of these sources:

1. CLI flags
2. Shell environment variables
3. `.env` file

Precedence is:

```text
CLI flags > shell environment variables > .env file
```

### Option 1: shell environment variables

```powershell
$env:AZURE_DEVOPS_ORG = "your-org"
$env:AZURE_DEVOPS_PROJECT = "your-project"
$env:AZURE_DEVOPS_PAT = "your-pat"
$env:AZURE_DEVOPS_TEAM = "your-team"
```

### Option 2: `.env` file

Create `.env` in the repo root from `.env.example` and set:

```env
AZURE_DEVOPS_ORG=your-org
AZURE_DEVOPS_PROJECT=your-project
AZURE_DEVOPS_PAT=your-pat
AZURE_DEVOPS_TEAM=your-team
```

`AZURE_DEVOPS_TEAM` is optional unless using backlog operations or WIQL macros like `@CurrentIteration`.

### Option 3: CLI flags

```text
--org <org> --project <project> --pat <pat> --team <team> --api-version <version>
```

Example:

```text
node .github/skills/azure-devops-workitems/azure-devops-client.js query "SELECT [System.Id] FROM WorkItems" --org your-org --project your-project --pat your-pat
```

## Validation

Use one of these commands to confirm the setup works:

- `node .github/skills/azure-devops-workitems/azure-devops-client.js backlogs "My Team"`
- `node .github/skills/azure-devops-workitems/azure-devops-client.js query "SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType]='Bug'"`

If failures occur, check PAT scope, organization/project names, whether the team name is required, and whether CLI flags or shell variables are overriding `.env`.
