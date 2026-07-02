# Command Map

## Feature hierarchy

Returns a Feature, its parent Epic, child Stories, and each Story's Tasks.

Global config flags supported on all commands: `--org`, `--project`, `--pat`, `--team`, `--api-version`

```text
node .github/skills/azure-devops-workitems/azure-devops-client.js feature <id>
```

## Story hierarchy

Returns a Story, its parent Feature, grandparent Epic, and child Tasks.

```text
node .github/skills/azure-devops-workitems/azure-devops-client.js story <id>
```

## Backlog categories

Lists valid backlog IDs for a team.

```text
node .github/skills/azure-devops-workitems/azure-devops-client.js backlogs <team>
node .github/skills/azure-devops-workitems/azure-devops-client.js backlogs <team> --org <org> --project <project> --pat <pat>
```

## Backlog items

Fetches items from a backlog level and optionally their parent and children.

```text
node .github/skills/azure-devops-workitems/azure-devops-client.js backlog <team> <backlogId>
node .github/skills/azure-devops-workitems/azure-devops-client.js backlog <backlogId>
node .github/skills/azure-devops-workitems/azure-devops-client.js backlog <team> <backlogId> --org <org> --project <project> --pat <pat>
```

## WIQL query

Runs WIQL and hydrates returned IDs into work item objects.

```text
node .github/skills/azure-devops-workitems/azure-devops-client.js query "<WIQL>" [--team <team>] [--top <n>]
node .github/skills/azure-devops-workitems/azure-devops-client.js query "<WIQL>" [--org <org>] [--project <project>] [--pat <pat>] [--team <team>] [--api-version <version>] [--top <n>]
```
