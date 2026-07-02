# WIQL Examples

## All bugs

```text
SELECT [System.Id]
FROM WorkItems
WHERE [System.WorkItemType] = 'Bug'
```

## Active bugs

```text
SELECT [System.Id]
FROM WorkItems
WHERE [System.WorkItemType] = 'Bug'
  AND [System.State] = 'Active'
```

## Assigned to me

```text
SELECT [System.Id]
FROM WorkItems
WHERE [System.AssignedTo] = @Me
  AND [System.State] <> 'Closed'
```

## Tree query

```text
SELECT [System.Id]
FROM WorkItemLinks
WHERE [System.Links.LinkType] = 'System.LinkTypes.Hierarchy-Forward'
MODE (Recursive)
```

Use `--team` only when the query uses team-scoped macros such as `@CurrentIteration`.

You can also pass connection settings directly on the command line instead of relying on `.env`, for example:

```text
node .github/skills/azure-devops-workitems/azure-devops-client.js query "SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType] = 'Bug'" --org your-org --project your-project --pat your-pat
```
