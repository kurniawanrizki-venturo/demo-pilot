#!/usr/bin/env node
// Self-check for Demo Pilot MCP server (zero dependencies).
// Copies profiles/ and manifest.json to an isolated temp directory and tests mcp/server.mjs via stdio.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(__dirname, 'server.mjs');

const EXPECTED_TOOLS = [
  'list_profiles',
  'get_profile',
  'create_profile',
  'update_profile_meta',
  'list_steps',
  'get_step',
  'add_step',
  'update_step',
  'remove_step',
  'move_step',
  'set_prep',
  'upsert_guide',
  'validate_profile',
  'describe_actions',
];

function createTempRoot() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-pilot-mcp-test-'));
  fs.cpSync(path.join(PROJECT_ROOT, 'profiles'), path.join(tmp, 'profiles'), { recursive: true });
  fs.copyFileSync(path.join(PROJECT_ROOT, 'manifest.json'), path.join(tmp, 'manifest.json'));
  return tmp;
}

class McpClient {
  constructor(tempRoot) {
    this.nextId = 1;
    this.pending = new Map();
    this.stderr = '';
    this.proc = spawn(process.execPath, [SERVER_PATH], {
      env: { ...process.env, DEMO_PILOT_ROOT: tempRoot },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.proc.stderr.on('data', chunk => {
      this.stderr += chunk.toString('utf8');
    });
    this.rl = readline.createInterface({ input: this.proc.stdout, crlfDelay: Infinity });
    this.rl.on('line', line => {
      const msg = JSON.parse(line);
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { resolve } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        resolve(msg);
      }
    });
  }

  request(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout waiting for response to ${method} (id=${id})`));
      }, 5000);
      this.pending.set(id, {
        resolve: msg => {
          clearTimeout(timer);
          resolve(msg);
        },
      });
      const payload = { jsonrpc: '2.0', id, method };
      if (params !== undefined) payload.params = params;
      this.proc.stdin.write(JSON.stringify(payload) + '\n');
    });
  }

  notify(method, params) {
    const payload = { jsonrpc: '2.0', method };
    if (params !== undefined) payload.params = params;
    this.proc.stdin.write(JSON.stringify(payload) + '\n');
  }

  async callTool(name, args = {}) {
    const res = await this.request('tools/call', { name, arguments: args });
    assert.equal(res.error, undefined, `Unexpected JSON-RPC error for ${name}: ${JSON.stringify(res.error)}`);
    assert.ok(res.result && Array.isArray(res.result.content) && res.result.content.length > 0, `Empty content for ${name}`);
    const text = res.result.content[0].text;
    return {
      isError: !!res.result.isError,
      text,
      data: res.result.isError ? null : JSON.parse(text),
    };
  }

  async close() {
    this.proc.stdin.end();
    await new Promise(resolve => this.proc.once('exit', resolve));
  }
}

const tempRoot = createTempRoot();
const client = new McpClient(tempRoot);
const passed = [];

function pass(name) {
  passed.push(name);
  console.log(`PASS: ${name}`);
}

try {
  // 1. initialize returns protocolVersion
  const initRes = await client.request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'demo-pilot-test', version: '1.0.0' },
  });
  assert.equal(initRes.result.protocolVersion, '2025-06-18');
  assert.equal(initRes.result.serverInfo.name, 'demo-pilot');
  assert.ok(initRes.result.capabilities && initRes.result.capabilities.tools);
  client.notify('notifications/initialized');
  const pingRes = await client.request('ping');
  assert.deepEqual(pingRes.result, {});
  pass('1. initialize & ping');

  // 2. tools/list contains all expected tools
  const listRes = await client.request('tools/list');
  const toolNames = listRes.result.tools.map(t => t.name);
  for (const expected of EXPECTED_TOOLS) {
    assert.ok(toolNames.includes(expected), `Missing tool: ${expected}`);
  }
  assert.equal(toolNames.length, EXPECTED_TOOLS.length);
  pass(`2. tools/list (${toolNames.length} tools)`);

  // 3. create_profile "demo-test"
  const created = await client.callTool('create_profile', {
    id: 'demo-test',
    name: 'Demo Test App',
    apps: {
      app: { label: 'Main App', url: 'http://localhost:3000' },
      admin: { label: 'Admin', url: 'http://localhost:3001' },
    },
  });
  assert.equal(created.isError, false, created.text);
  assert.equal(created.data.created, 'demo-test');

  const profiles = await client.callTool('list_profiles');
  assert.ok(profiles.data.profiles.some(p => p.id === 'demo-test'));

  const dup = await client.callTool('create_profile', {
    id: 'demo-test',
    name: 'Duplicate',
    apps: { app: { label: 'Main', url: 'http://localhost:3000' } },
  });
  assert.equal(dup.isError, true);
  pass('3. create_profile "demo-test" (+ duplicate rejection)');

  // 4. add_step valid -> list_steps count increases
  const beforeSteps = await client.callTool('list_steps', { id: 'demo-test' });
  const added = await client.callTool('add_step', {
    id: 'demo-test',
    step: {
      app: 'app',
      page: 'Login',
      title: 'Sign in user',
      path: '/login',
      say: 'Enter credentials and sign in.',
      act: [
        { do: 'type', t: '#email', value: 'user@example.com' },
        { do: 'click', t: 'text=Sign in' },
      ],
    },
  });
  assert.equal(added.isError, false, added.text);
  const afterSteps = await client.callTool('list_steps', { id: 'demo-test' });
  assert.equal(afterSteps.data.total, beforeSteps.data.total + 1);
  assert.equal(afterSteps.data.steps[afterSteps.data.total - 1].title, 'Sign in user');
  pass('4. add_step valid -> list_steps count increased');

  // 5. add_step with unknown action -> isError and file unchanged
  const demoTestPath = path.join(tempRoot, 'profiles', 'demo-test', 'profile.json');
  const rawBefore = fs.readFileSync(demoTestPath, 'utf8');
  const bad = await client.callTool('add_step', {
    id: 'demo-test',
    step: {
      app: 'app',
      page: 'Broken',
      title: 'Bad action',
      path: '/broken',
      act: [{ do: 'explode', t: '#btn' }],
    },
  });
  assert.equal(bad.isError, true);
  const rawAfter = fs.readFileSync(demoTestPath, 'utf8');
  assert.equal(rawAfter, rawBefore, 'File must not change on invalid add_step');
  pass('5. add_step invalid action -> isError & file unchanged');

  // 6. move_step, update_step, remove_step
  const moveRes = await client.callTool('move_step', { id: 'demo-test', from: 2, to: 0 });
  assert.equal(moveRes.isError, false, moveRes.text);
  const step0 = await client.callTool('get_step', { id: 'demo-test', index: 0 });
  assert.equal(step0.data.step.title, 'Sign in user');

  const updRes = await client.callTool('update_step', {
    id: 'demo-test',
    index: 0,
    step: {
      app: 'app',
      page: 'Login',
      title: 'Sign in updated',
      path: '/login',
      say: 'Updated narration.',
      act: [{ do: 'wait', t: '#email' }],
    },
  });
  assert.equal(updRes.isError, false, updRes.text);
  const step0Upd = await client.callTool('get_step', { id: 'demo-test', index: 0 });
  assert.equal(step0Upd.data.step.title, 'Sign in updated');

  const rmRes = await client.callTool('remove_step', { id: 'demo-test', index: 0 });
  assert.equal(rmRes.isError, false, rmRes.text);
  const afterRm = await client.callTool('list_steps', { id: 'demo-test' });
  assert.equal(afterRm.data.total, beforeSteps.data.total);
  pass('6. move_step, update_step, remove_step');

  // Extra coverage: update_profile_meta, set_prep, upsert_guide, describe_actions
  const metaRes = await client.callTool('update_profile_meta', { id: 'demo-test', name: 'Demo Test Renamed' });
  assert.equal(metaRes.isError, false, metaRes.text);
  const prepRes = await client.callTool('set_prep', { id: 'demo-test', prep: ['Step A', 'Step B'] });
  assert.equal(prepRes.isError, false, prepRes.text);
  const guideRes = await client.callTool('upsert_guide', {
    id: 'demo-test',
    page: 'Admin Settings',
    intro: 'Admin settings overview.',
    points: ['Point 1'],
  });
  assert.equal(guideRes.isError, false, guideRes.text);
  const descRes = await client.callTool('describe_actions');
  assert.equal(descRes.isError, false, descRes.text);
  assert.ok(descRes.data.actions.click && descRes.data.actions.upload && descRes.data.actions.press);

  // 7. validate_profile noova ok
  const noovaVal = await client.callTool('validate_profile', { id: 'noova' });
  assert.equal(noovaVal.isError, false, noovaVal.text);
  assert.equal(noovaVal.data.valid, true, JSON.stringify(noovaVal.data));
  assert.deepEqual(noovaVal.data.errors, []);
  assert.deepEqual(noovaVal.data.warnings, []);
  assert.equal(noovaVal.data.summary.stepCount, 93);
  pass('7. validate_profile noova ok (93 steps, 0 errors, 0 warnings)');

  // 8. unknown method -> -32601
  const unkRes = await client.request('foo/bar');
  assert.ok(unkRes.error);
  assert.equal(unkRes.error.code, -32601);
  pass('8. unknown method -> JSON-RPC -32601');

  assert.equal(client.stderr, '', `Unexpected stderr output: ${client.stderr}`);
  console.log(`\nALL ${passed.length} SCENARIOS PASSED.`);
} finally {
  await client.close();
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
