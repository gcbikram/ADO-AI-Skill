#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

function firstDefined(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function resolveEnvCandidates() {
  return [
    path.join(process.cwd(), '.env'),
    path.resolve(__dirname, '../../../.env'),
  ];
}

function loadDotEnvIfPresent() {
  for (const envPath of resolveEnvCandidates()) {
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, 'utf8').split('\n');
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = value;
    }
    break;
  }
}
loadDotEnvIfPresent();

function buildConfig(overrides = {}) {
  return {
    org: firstDefined(overrides.org, process.env.AZURE_DEVOPS_ORG),
    project: firstDefined(overrides.project, process.env.AZURE_DEVOPS_PROJECT),
    pat: firstDefined(overrides.pat, process.env.AZURE_DEVOPS_PAT),
    team: firstDefined(overrides.team, process.env.AZURE_DEVOPS_TEAM, ''),
    apiVersion: firstDefined(overrides.apiVersion, process.env.AZURE_DEVOPS_API_VERSION, '7.1'),
  };
}

let CONFIG = buildConfig();

function setConfig(overrides = {}) {
  CONFIG = buildConfig(overrides);
  return CONFIG;
}

function assertConfig() {
  const missing = [];
  if (!CONFIG.org) missing.push('AZURE_DEVOPS_ORG');
  if (!CONFIG.project) missing.push('AZURE_DEVOPS_PROJECT');
  if (!CONFIG.pat) missing.push('AZURE_DEVOPS_PAT');
  if (missing.length) {
    throw new Error(`Missing required environment variable(s): ${missing.join(', ')}. Set them in your shell, pass them as CLI flags, or put them in a .env file.`);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function authHeader() {
  const token = Buffer.from(`:${CONFIG.pat}`).toString('base64');
  return `Basic ${token}`;
}

async function azureFetch(method, url, body) {
  assertConfig();
  const maxRetries = 3;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: authHeader(),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
      const retryAfterHeader = Number(res.headers.get('retry-after'));
      const waitSeconds = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0 ? retryAfterHeader : 2 ** attempt;
      await sleep(waitSeconds * 1000);
      continue;
    }

    const text = await res.text();
    let json;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text };
    }

    if (!res.ok) {
      const message = (json && json.message) || res.statusText || 'Unknown error';
      const err = new Error(`Azure DevOps API error ${res.status} on ${method} ${url}: ${message}`);
      err.status = res.status;
      err.body = json;
      err.url = url;
      throw err;
    }

    return json;
  }
}

function withQuery(url, params = {}) {
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) usp.set(key, String(value));
  }
  usp.set('api-version', CONFIG.apiVersion);
  return `${url}?${usp.toString()}`;
}

function projectBaseUrl() {
  return `https://dev.azure.com/${encodeURIComponent(CONFIG.org)}/${encodeURIComponent(CONFIG.project)}`;
}

function workItemUrl(id, expand) {
  return withQuery(`${projectBaseUrl()}/_apis/wit/workitems/${id}`, expand ? { $expand: expand } : {});
}

function workItemsBatchUrl() {
  return withQuery(`${projectBaseUrl()}/_apis/wit/workitemsbatch`);
}

function wiqlUrl(team, top) {
  const teamSegment = team ? `/${encodeURIComponent(team)}` : '';
  return withQuery(`${projectBaseUrl()}${teamSegment}/_apis/wit/wiql`, top ? { $top: top } : {});
}

function backlogsUrl(team) {
  return withQuery(`${projectBaseUrl()}/${encodeURIComponent(team)}/_apis/work/backlogs`);
}

function backlogWorkItemsUrl(team, backlogId) {
  return withQuery(`${projectBaseUrl()}/${encodeURIComponent(team)}/_apis/work/backlogs/${encodeURIComponent(backlogId)}/workItems`);
}

const REL_CHILD = 'System.LinkTypes.Hierarchy-Forward';
const REL_PARENT = 'System.LinkTypes.Hierarchy-Reverse';

function idFromWorkItemUrl(url) {
  if (!url) return null;
  const match = String(url).match(/\/(\d+)$/);
  return match ? Number(match[1]) : null;
}

function relatedIds(workItem, relType) {
  if (!workItem || !Array.isArray(workItem.relations)) return [];
  return workItem.relations.filter((r) => r.rel === relType).map((r) => idFromWorkItemUrl(r.url)).filter((id) => id !== null);
}

function parentId(workItem) {
  const ids = relatedIds(workItem, REL_PARENT);
  return ids.length ? ids[0] : null;
}

function childIds(workItem) {
  return relatedIds(workItem, REL_CHILD);
}

function chunk(array, size) {
  const chunks = [];
  for (let i = 0; i < array.length; i += size) chunks.push(array.slice(i, i + size));
  return chunks;
}

function stripHtml(html) {
  if (typeof html !== 'string') return html ?? null;
  return html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/div>\s*<div>/gi, '\n').replace(/<\/p>\s*<p>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/\s+\n/g, '\n').replace(/\n\s+/g, '\n').replace(/[ \t]{2,}/g, ' ').trim();
}

function pickRelevantFields(workItem) {
  if (!workItem) return null;
  const fields = workItem.fields || {};
  return {
    id: workItem.id,
    type: fields['System.WorkItemType'] || null,
    title: fields['System.Title'] || null,
    state: fields['System.State'] || null,
    reason: fields['System.Reason'] || null,
    priority: fields['Microsoft.VSTS.Common.Priority'] ?? null,
    areaPath: fields['System.AreaPath'] || null,
    iterationPath: fields['System.IterationPath'] || null,
    assignedTo: fields['System.AssignedTo']?.displayName || fields['System.AssignedTo'] || null,
    createdBy: fields['System.CreatedBy']?.displayName || fields['System.CreatedBy'] || null,
    createdDate: fields['System.CreatedDate'] || null,
    changedBy: fields['System.ChangedBy']?.displayName || fields['System.ChangedBy'] || null,
    changedDate: fields['System.ChangedDate'] || null,
    description: stripHtml(fields['System.Description']),
    acceptanceCriteria: stripHtml(fields['Microsoft.VSTS.Common.AcceptanceCriteria']),
    url: workItem._links?.html?.href || workItem.url || null,
  };
}

function formatFeatureResult(result) {
  return {
    requestedType: result.requestedType,
    feature: pickRelevantFields(result.feature),
    epic: pickRelevantFields(result.epic),
    userStories: (result.userStories || []).map((storyItem) => ({
      ...pickRelevantFields(storyItem),
      tasks: (storyItem.tasks || []).map(pickRelevantFields),
    })),
  };
}

function formatStoryResult(result) {
  return {
    requestedType: result.requestedType,
    story: pickRelevantFields(result.story),
    feature: pickRelevantFields(result.feature),
    epic: pickRelevantFields(result.epic),
    tasks: (result.tasks || []).map(pickRelevantFields),
  };
}

function formatBacklogResult(result) {
  return {
    requestedType: result.requestedType,
    team: result.team,
    backlogId: result.backlogId,
    itemCount: result.itemCount,
    items: (result.items || []).map((item) => ({
      ...pickRelevantFields(item),
      parent: pickRelevantFields(item.parent),
      children: (item.children || []).map(pickRelevantFields),
    })),
  };
}

function formatQueryResult(result) {
  return {
    requestedType: result.requestedType,
    queryType: result.queryType,
    asOf: result.asOf,
    count: result.count,
    workItems: (result.workItems || []).map(pickRelevantFields),
    relations: result.relations || undefined,
  };
}

function formatCliResult(command, result) {
  switch (command) {
    case 'feature':
      return formatFeatureResult(result);
    case 'story':
      return formatStoryResult(result);
    case 'backlog':
      return formatBacklogResult(result);
    case 'query':
      return formatQueryResult(result);
    default:
      return result;
  }
}

async function getWorkItem(id, { expand = 'relations' } = {}) {
  return azureFetch('GET', workItemUrl(id, expand));
}

async function getWorkItemsBatch(ids, { expand = 'relations' } = {}) {
  const uniqueIds = [...new Set((ids || []).filter((id) => Number.isFinite(id)))];
  if (uniqueIds.length === 0) return [];
  const results = [];
  for (const idsChunk of chunk(uniqueIds, 200)) {
    const body = { ids: idsChunk, errorPolicy: 'omit' };
    if (expand) body.$expand = expand;
    const data = await azureFetch('POST', workItemsBatchUrl(), body);
    results.push(...(data.value || []));
  }
  return results;
}

async function postWiql(wiqlQuery, { team, top } = {}) {
  return azureFetch('POST', wiqlUrl(team, top), { query: wiqlQuery });
}

async function listBacklogs(team) {
  if (!team) throw new Error('listBacklogs(team) requires a team name.');
  const data = await azureFetch('GET', backlogsUrl(team));
  return data.value || [];
}

async function getBacklogWorkItemIds(team, backlogId) {
  const data = await azureFetch('GET', backlogWorkItemsUrl(team, backlogId));
  return (data.workItems || []).map((entry) => (entry.target ? entry.target.id : entry.id)).filter((id) => Number.isFinite(id));
}

async function feature(featureId) {
  const id = Number(featureId);
  if (!Number.isFinite(id)) throw new Error(`feature(id): "${featureId}" is not a valid work item ID.`);
  const featureItem = await getWorkItem(id, { expand: 'relations' });
  const epicId = parentId(featureItem);
  const storyIds = childIds(featureItem);
  const [epic, stories] = await Promise.all([
    epicId ? getWorkItem(epicId, { expand: 'relations' }) : Promise.resolve(null),
    getWorkItemsBatch(storyIds, { expand: 'relations' }),
  ]);
  const taskIdsByStory = new Map(stories.map((s) => [s.id, childIds(s)]));
  const allTaskIds = [...taskIdsByStory.values()].flat();
  const tasks = await getWorkItemsBatch(allTaskIds, { expand: 'relations' });
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const userStories = stories.map((storyItem) => ({
    ...storyItem,
    tasks: (taskIdsByStory.get(storyItem.id) || []).map((tid) => taskById.get(tid)).filter(Boolean),
  }));
  return { requestedType: 'Feature', feature: featureItem, epic: epic || null, userStories };
}

async function story(storyId) {
  const id = Number(storyId);
  if (!Number.isFinite(id)) throw new Error(`story(id): "${storyId}" is not a valid work item ID.`);
  const storyItem = await getWorkItem(id, { expand: 'relations' });
  const featureId = parentId(storyItem);
  const taskIds = childIds(storyItem);
  const [featureItem, tasks] = await Promise.all([
    featureId ? getWorkItem(featureId, { expand: 'relations' }) : Promise.resolve(null),
    getWorkItemsBatch(taskIds, { expand: 'relations' }),
  ]);
  const epicId = featureItem ? parentId(featureItem) : null;
  const epic = epicId ? await getWorkItem(epicId, { expand: 'relations' }) : null;
  return { requestedType: 'User Story', story: storyItem, feature: featureItem || null, epic: epic || null, tasks };
}

async function backlog(team, backlogId, { includeRelated = true } = {}) {
  const teamName = team || CONFIG.team;
  if (!teamName) throw new Error('backlog(team, backlogId): a team name is required.');
  if (!backlogId) throw new Error('backlog(team, backlogId): a backlogId is required (see backlogs(team)).');
  const ids = await getBacklogWorkItemIds(teamName, backlogId);
  if (ids.length === 0) {
    return { requestedType: 'Backlog', team: teamName, backlogId, itemCount: 0, items: [] };
  }
  const items = await getWorkItemsBatch(ids, { expand: 'relations' });
  const itemById = new Map(items.map((i) => [i.id, i]));
  if (!includeRelated) {
    return { requestedType: 'Backlog', team: teamName, backlogId, itemCount: items.length, items };
  }
  const extraIds = new Set();
  for (const item of items) {
    const p = parentId(item);
    if (p && !itemById.has(p)) extraIds.add(p);
    for (const c of childIds(item)) {
      if (!itemById.has(c)) extraIds.add(c);
    }
  }
  const extraItems = await getWorkItemsBatch([...extraIds], { expand: 'relations' });
  const extraById = new Map(extraItems.map((i) => [i.id, i]));
  const resolve = (wid) => itemById.get(wid) || extraById.get(wid) || null;
  const enrichedItems = items.map((item) => ({
    ...item,
    parent: (() => {
      const p = parentId(item);
      return p ? resolve(p) : null;
    })(),
    children: childIds(item).map(resolve).filter(Boolean),
  }));
  return { requestedType: 'Backlog', team: teamName, backlogId, itemCount: enrichedItems.length, items: enrichedItems };
}

async function query(wiql, { team, top } = {}) {
  if (!wiql || typeof wiql !== 'string') throw new Error('query(wiql): a WIQL query string is required.');
  const result = await postWiql(wiql, { team, top });
  let ids = [];
  if (Array.isArray(result.workItems)) {
    ids = result.workItems.map((w) => w.id);
  } else if (Array.isArray(result.workItemRelations)) {
    const idSet = new Set();
    for (const rel of result.workItemRelations) {
      if (rel.source && Number.isFinite(rel.source.id)) idSet.add(rel.source.id);
      if (rel.target && Number.isFinite(rel.target.id)) idSet.add(rel.target.id);
    }
    ids = [...idSet];
  }
  const workItems = await getWorkItemsBatch(ids, { expand: 'relations' });
  const output = {
    requestedType: 'Query',
    wiql,
    queryType: result.queryType,
    asOf: result.asOf,
    columns: result.columns || [],
    sortColumns: result.sortColumns || [],
    count: workItems.length,
    workItems,
  };
  if (Array.isArray(result.workItemRelations)) {
    output.relations = result.workItemRelations.map((r) => ({
      rel: r.rel,
      sourceId: r.source ? r.source.id : null,
      targetId: r.target ? r.target.id : null,
    }));
  }
  return output;
}

function parseArgs(argv) {
  const parsed = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        parsed.flags[key] = next;
        i++;
      } else {
        parsed.flags[key] = true;
      }
    } else {
      parsed._.push(arg);
    }
  }
  return parsed;
}

function printUsage() {
  console.error(`Azure DevOps work item client

Usage:
  node .github/skills/azure-devops-workitems/azure-devops-client.js feature <id> [--org <org>] [--project <project>] [--pat <pat>] [--team <team>] [--api-version <version>] [--raw] [--out file.json]
  node .github/skills/azure-devops-workitems/azure-devops-client.js story <id> [--org <org>] [--project <project>] [--pat <pat>] [--team <team>] [--api-version <version>] [--raw] [--out file.json]
  node .github/skills/azure-devops-workitems/azure-devops-client.js backlogs <team> [--org <org>] [--project <project>] [--pat <pat>] [--api-version <version>]
  node .github/skills/azure-devops-workitems/azure-devops-client.js backlog <team> <backlogId> [--org <org>] [--project <project>] [--pat <pat>] [--api-version <version>] [--no-related] [--raw] [--out file.json]
  node .github/skills/azure-devops-workitems/azure-devops-client.js query "<WIQL query>" [--org <org>] [--project <project>] [--pat <pat>] [--team <team>] [--api-version <version>] [--top <n>] [--raw] [--out file.json]

Config precedence: CLI flags > shell environment variables > .env file.
`);
}

async function runCli(argv) {
  const [command, ...rest] = argv;
  const args = parseArgs(rest);
  setConfig({
    org: args.flags.org,
    project: args.flags.project,
    pat: args.flags.pat,
    team: args.flags.team,
    apiVersion: args.flags['api-version'],
  });
  if (!command || args.flags.help || args.flags.h) {
    printUsage();
    return null;
  }
  let result;
  switch (command) {
    case 'feature':
      if (!args._[0]) throw new Error('Usage: feature <id>');
      result = await feature(args._[0]);
      break;
    case 'story':
      if (!args._[0]) throw new Error('Usage: story <id>');
      result = await story(args._[0]);
      break;
    case 'backlogs': {
      const team = args._[0] || CONFIG.team;
      if (!team) throw new Error('Usage: backlogs <team>');
      result = await listBacklogs(team);
      break;
    }
    case 'backlog': {
      let team;
      let backlogId;
      if (args._.length >= 2) {
        [team, backlogId] = args._;
      } else {
        team = CONFIG.team;
        [backlogId] = args._;
      }
      if (!team || !backlogId) {
        throw new Error('Usage: backlog <team> <backlogId> [--no-related]  (or: backlog <backlogId> if AZURE_DEVOPS_TEAM is set)');
      }
      result = await backlog(team, backlogId, { includeRelated: !args.flags['no-related'] });
      break;
    }
    case 'query':
      if (!args._[0]) throw new Error('Usage: query "<WIQL query>" [--team <team>] [--top <n>]');
      result = await query(args._[0], {
        team: args.flags.team || undefined,
        top: args.flags.top ? Number(args.flags.top) : undefined,
      });
      break;
    default:
      printUsage();
      throw new Error(`Unknown command: "${command}"`);
  }
  const output = args.flags.raw ? result : formatCliResult(command, result);
  const json = JSON.stringify(output, null, 2);
  if (args.flags.out) {
    fs.writeFileSync(args.flags.out, json, 'utf8');
    console.error(`Wrote ${args.flags.out}`);
  } else {
    console.log(json);
  }
  return result;
}

if (require.main === module) {
  runCli(process.argv.slice(2)).catch((err) => {
    const payload = { error: err.message };
    if (err.status) payload.status = err.status;
    if (err.body) payload.details = err.body;
    console.error(JSON.stringify(payload, null, 2));
    process.exitCode = 1;
  });
}

module.exports = {
  feature,
  story,
  backlog,
  query,
  backlogs: listBacklogs,
  getWorkItem,
  getWorkItemsBatch,
  postWiql,
  listBacklogs,
  getBacklogWorkItemIds,
  __testables: {
    loadDotEnvIfPresent,
    buildConfig,
    setConfig,
    CONFIG,
    assertConfig,
    authHeader,
    withQuery,
    projectBaseUrl,
    workItemUrl,
    workItemsBatchUrl,
    wiqlUrl,
    backlogsUrl,
    backlogWorkItemsUrl,
    idFromWorkItemUrl,
    relatedIds,
    parentId,
    childIds,
    chunk,
    azureFetch,
    runCli,
    parseArgs,
  },
};