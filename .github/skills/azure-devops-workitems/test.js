'use strict';

const assert = require('assert');

process.env.AZURE_DEVOPS_ORG = 'testorg';
process.env.AZURE_DEVOPS_PROJECT = 'testproj';
process.env.AZURE_DEVOPS_PAT = 'fake-pat-123';
process.env.AZURE_DEVOPS_TEAM = 'Test Team';

const CHILD = 'System.LinkTypes.Hierarchy-Forward';
const PARENT = 'System.LinkTypes.Hierarchy-Reverse';

function urlFor(id) {
  return `https://dev.azure.com/testorg/testproj/_apis/wit/workItems/${id}`;
}

function rel(relType, id) {
  return { rel: relType, url: urlFor(id), attributes: { name: relType.includes('Forward') ? 'Child' : 'Parent' } };
}

function item(id, type, title, relations) {
  return {
    id,
    rev: 1,
    fields: { 'System.Id': id, 'System.WorkItemType': type, 'System.Title': title, 'System.State': 'Active' },
    relations,
    url: urlFor(id),
  };
}

const DB = {
  1: item(1, 'Epic', 'Epic One', [rel(CHILD, 10)]),
  10: item(10, 'Feature', 'Feature Ten', [rel(PARENT, 1), rel(CHILD, 100), rel(CHILD, 101)]),
  20: item(20, 'Feature', 'Orphan Feature', []),
  100: item(100, 'User Story', 'Story 100', [rel(PARENT, 10), rel(CHILD, 1000), rel(CHILD, 1001)]),
  101: item(101, 'User Story', 'Story 101', [rel(PARENT, 10), rel(CHILD, 1010)]),
  1000: item(1000, 'Task', 'Task 1000', [rel(PARENT, 100)]),
  1001: item(1001, 'Task', 'Task 1001', [rel(PARENT, 100)]),
  1010: item(1010, 'Task', 'Task 1010', [rel(PARENT, 101)]),
};

let batchCallCount = 0;
let flakyCallCount = 0;

function jsonResponse(status, data) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

global.fetch = async (url, options = {}) => {
  const u = new URL(url);
  const method = options.method || 'GET';

  if (u.pathname.endsWith('/_apis/wit/workitems/999') && method === 'GET') {
    flakyCallCount++;
    if (flakyCallCount === 1) return jsonResponse(503, { message: 'temporarily unavailable' });
    return jsonResponse(200, item(999, 'Task', 'Recovered', []));
  }

  if (u.pathname.endsWith('/_apis/wit/workitems/404') && method === 'GET') {
    return jsonResponse(404, { message: 'TF401232: Work item 404 does not exist.' });
  }

  let m = u.pathname.match(/\/_apis\/wit\/workitems\/(\d+)$/);
  if (m && method === 'GET') {
    const id = Number(m[1]);
    return DB[id] ? jsonResponse(200, DB[id]) : jsonResponse(404, { message: `Work item ${id} not found` });
  }

  if (u.pathname.endsWith('/_apis/wit/workitemsbatch') && method === 'POST') {
    batchCallCount++;
    const body = JSON.parse(options.body);
    const value = body.ids.map((id) => DB[id]).filter(Boolean);
    return jsonResponse(200, { count: value.length, value });
  }

  if (u.pathname.endsWith('/_apis/wit/wiql') && method === 'POST') {
    const body = JSON.parse(options.body);
    if (body.query.includes('WorkItemLinks')) {
      return jsonResponse(200, {
        queryType: 'tree',
        asOf: '2026-07-02T00:00:00Z',
        columns: [{ referenceName: 'System.Id', name: 'ID' }],
        workItemRelations: [
          { rel: null, source: null, target: { id: 1 } },
          { rel: CHILD, source: { id: 1 }, target: { id: 10 } },
        ],
      });
    }
    return jsonResponse(200, {
      queryType: 'flat',
      asOf: '2026-07-02T00:00:00Z',
      columns: [{ referenceName: 'System.Id', name: 'ID' }],
      workItems: [{ id: 100, url: urlFor(100) }, { id: 101, url: urlFor(101) }],
    });
  }

  if (/\/_apis\/work\/backlogs$/.test(u.pathname) && method === 'GET') {
    return jsonResponse(200, {
      count: 2,
      value: [
        { id: 'Microsoft.FeatureCategory', name: 'Features', rank: 3 },
        { id: 'Microsoft.RequirementCategory', name: 'Stories', rank: 2 },
      ],
    });
  }

  m = u.pathname.match(/\/_apis\/work\/backlogs\/([^/]+)\/workItems$/);
  if (m && method === 'GET') {
    const backlogId = decodeURIComponent(m[1]);
    if (backlogId === 'Microsoft.FeatureCategory') {
      return jsonResponse(200, {
        workItems: [
          { rel: null, source: null, target: { id: 10 } },
          { rel: null, source: null, target: { id: 20 } },
        ],
      });
    }
    return jsonResponse(200, { workItems: [] });
  }

  throw new Error(`Unhandled mock URL in test suite: ${method} ${url}`);
};

async function main() {
  const client = require('./azure-devops-client.js');
  const t = client.__testables;
  let passCount = 0;
  const pass = (msg) => { passCount++; console.log(`PASS  ${msg}`); };

  const featureResult = await client.feature(10);
  assert.strictEqual(featureResult.feature.id, 10);
  assert.strictEqual(featureResult.epic.id, 1);
  assert.strictEqual(featureResult.userStories.length, 2);
  const story100 = featureResult.userStories.find((s) => s.id === 100);
  assert.ok(story100);
  assert.deepStrictEqual(story100.tasks.map((x) => x.id).sort(), [1000, 1001]);
  pass('feature(10) returns epic + 2 stories, story 100 has 2 tasks');

  const orphan = await client.feature(20);
  assert.strictEqual(orphan.epic, null);
  assert.deepStrictEqual(orphan.userStories, []);
  pass('feature(20) with no epic/stories returns epic:null, userStories:[]');

  const storyResult = await client.story(100);
  assert.strictEqual(storyResult.story.id, 100);
  assert.strictEqual(storyResult.feature.id, 10);
  assert.strictEqual(storyResult.epic.id, 1);
  assert.strictEqual(storyResult.tasks.length, 2);
  pass('story(100) returns parent feature 10, grandparent epic 1, 2 tasks');

  const backlogResult = await client.backlog('Test Team', 'Microsoft.FeatureCategory');
  assert.strictEqual(backlogResult.itemCount, 2);
  const f10 = backlogResult.items.find((i) => i.id === 10);
  assert.strictEqual(f10.parent.id, 1);
  assert.deepStrictEqual(f10.children.map((c) => c.id).sort(), [100, 101]);
  const f20 = backlogResult.items.find((i) => i.id === 20);
  assert.strictEqual(f20.parent, null);
  assert.deepStrictEqual(f20.children, []);
  pass("backlog() resolves each item's parent/children (incl. an orphan)");

  const flatResult = await client.query("SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType] = 'User Story'");
  assert.strictEqual(flatResult.queryType, 'flat');
  assert.strictEqual(flatResult.count, 2);
  assert.deepStrictEqual(flatResult.workItems.map((w) => w.id).sort(), [100, 101]);
  pass('query() flat WIQL hydrates IDs into full work items');

  const treeResult = await client.query("SELECT [System.Id] FROM WorkItemLinks WHERE [System.Links.LinkType] = 'System.LinkTypes.Hierarchy-Forward' MODE (Recursive)");
  assert.strictEqual(treeResult.queryType, 'tree');
  assert.strictEqual(treeResult.count, 2);
  assert.strictEqual(treeResult.relations.length, 2);
  assert.strictEqual(treeResult.relations[1].sourceId, 1);
  assert.strictEqual(treeResult.relations[1].targetId, 10);
  pass('query() tree WIQL hydrates results and preserves relation structure');

  await assert.rejects(() => client.getWorkItem(404), (err) => {
    assert.strictEqual(err.status, 404);
    assert.ok(/404/.test(err.message));
    return true;
  });
  pass('404 responses raise an Error with .status and a useful message');

  for (let i = 5000; i < 5250; i++) DB[i] = item(i, 'Task', `Task ${i}`, []);
  batchCallCount = 0;
  const manyIds = Array.from({ length: 250 }, (_, i) => 5000 + i);
  const many = await client.getWorkItemsBatch(manyIds);
  assert.strictEqual(many.length, 250);
  assert.strictEqual(batchCallCount, 2);
  pass('getWorkItemsBatch() chunks 250 ids into 2 requests (200 max/request)');

  const recovered = await client.getWorkItem(999);
  assert.ok(recovered);
  assert.strictEqual(flakyCallCount, 2);
  pass('azureFetch retries once on a 503 and then succeeds');

  assert.strictEqual(t.idFromWorkItemUrl(urlFor(4521)), 4521);
  assert.strictEqual(t.idFromWorkItemUrl(null), null);
  assert.deepStrictEqual(t.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  const wiUrl = t.workItemUrl(123, 'relations');
  assert.ok(wiUrl.includes('workitems/123'));
  assert.ok(/(\$expand|%24expand)=relations/.test(wiUrl));
  pass('URL-building and relation-parsing helpers behave as expected');

  const withCapturedStdout = async (fn) => {
    let out = '';
    const original = console.log;
    console.log = (msg) => { out += msg; };
    try {
      await fn();
    } finally {
      console.log = original;
    }
    return out;
  };

  const featureCliOut = await withCapturedStdout(() => t.runCli(['feature', '10']));
  const featureCliParsed = JSON.parse(featureCliOut);
  assert.strictEqual(featureCliParsed.feature.id, 10);
  pass('CLI "feature 10" prints valid JSON matching feature(10)');

  const backlogCliOut = await withCapturedStdout(() => t.runCli(['backlog', 'Microsoft.FeatureCategory']));
  const backlogCliParsed = JSON.parse(backlogCliOut);
  assert.strictEqual(backlogCliParsed.team, 'Test Team');
  assert.strictEqual(backlogCliParsed.itemCount, 2);
  pass('CLI "backlog <backlogId>" falls back to AZURE_DEVOPS_TEAM correctly');

  const fs = require('fs');
  const outPath = require('path').join(require('os').tmpdir(), `azdo-test-${Date.now()}.json`);
  await withCapturedStdout(() => t.runCli(['feature', '10', '--out', outPath]));
  const written = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  assert.strictEqual(written.feature.id, 10);
  fs.unlinkSync(outPath);
  pass('CLI --out flag writes valid JSON to disk');

  console.log(`\n${passCount} checks passed.`);
}

main().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exitCode = 1;
});