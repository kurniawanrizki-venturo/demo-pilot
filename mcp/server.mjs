#!/usr/bin/env node
// Demo Pilot MCP server (JSON-RPC 2.0 over stdio, zero npm dependencies).
// Manages Demo Pilot JSON profiles under DEMO_PILOT_ROOT/profiles/.
// Protocol output goes strictly to stdout (one JSON message per line); logs go to stderr.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(process.env.DEMO_PILOT_ROOT || path.join(__dirname, '..'));
const PROFILES_DIR = path.join(ROOT, 'profiles');
const INDEX_PATH = path.join(PROFILES_DIR, 'index.json');
const TEMPLATE_PATH = path.join(PROFILES_DIR, '_template', 'profile.json');

const SUPPORTED_PROTOCOL_VERSIONS = ['2024-11-05', '2025-03-26', '2025-06-18'];
const DEFAULT_PROTOCOL_VERSION = '2025-06-18';
const ID_RE = /^[a-z0-9-]+$/;

function readServerVersion() {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    if (manifest && typeof manifest.version === 'string' && manifest.version.trim()) {
      return manifest.version.trim();
    }
  } catch {
    // ignore
  }
  return '2.0.0';
}

const SERVER_VERSION = readServerVersion();

// Derived directly from content.js and background.js
const ACTION_SPECS = {
  click: {
    required: ['t'],
    optional: ['nth', 'row', 'timeout', 'optional'],
    description: 'Move fake cursor to target, show click ripple, and call el.click(). Searches clickable elements when using text=/re=.',
  },
  press: {
    required: ['t'],
    optional: ['nth', 'row', 'timeout', 'optional'],
    description: 'Dispatch mousedown -> mouseup -> click (for custom selects/dropdowns that open on mousedown). Searches clickable elements when using text=/re=.',
  },
  type: {
    required: ['t', 'value'],
    optional: ['nth', 'row', 'timeout', 'optional'],
    description: 'Focus input/textarea and type value gradually, firing input and change events.',
  },
  enter: {
    required: ['t', 'value'],
    optional: ['nth', 'row', 'timeout', 'optional'],
    description: 'Same as type, then dispatch Enter keydown and keyup events (useful for combobox/tag inputs).',
  },
  upload: {
    required: ['t', 'csv'],
    optional: ['name', 'nth', 'row', 'timeout', 'optional'],
    description: 'Attach a synthetic CSV File (default name "data.csv") to an <input type="file"> and dispatch change.',
  },
  hl: {
    required: ['t'],
    optional: ['label', 'nth', 'row', 'timeout', 'optional'],
    description: 'Move fake cursor to target and draw an orange highlight outline with an optional floating label badge.',
  },
  wait: {
    required: ['t'],
    optional: ['nth', 'row', 'timeout', 'optional'],
    description: 'Wait until target is visible and not disabled, then continue without interacting.',
  },
  sleep: {
    required: ['ms'],
    optional: [],
    description: 'Pause execution for ms milliseconds.',
  },
};

const KNOWN_ACTIONS = new Set(Object.keys(ACTION_SPECS));

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`
  );
  const content = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function profilePath(id) {
  return path.join(PROFILES_DIR, id, 'profile.json');
}

function assertValidId(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) {
    throw new Error('Invalid profile id: must match ^[a-z0-9-]+$.');
  }
}

function readIndex() {
  if (!fs.existsSync(INDEX_PATH)) return [];
  const parsed = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8'));
  if (!Array.isArray(parsed)) {
    throw new Error('profiles/index.json must be a JSON array of profile IDs.');
  }
  return parsed;
}

function readProfile(id) {
  assertValidId(id);
  const file = profilePath(id);
  if (!fs.existsSync(file)) {
    throw new Error(`Profile "${id}" not found.`);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function validateAction(action, stepIdx, actIdx, errors) {
  const loc = `steps[${stepIdx}].act[${actIdx}]`;
  if (!isPlainObject(action)) {
    errors.push(`${loc}: must be an object.`);
    return;
  }
  if (typeof action.do !== 'string' || !KNOWN_ACTIONS.has(action.do)) {
    errors.push(`${loc}.do: unknown action "${String(action.do)}". Allowed: ${[...KNOWN_ACTIONS].join(', ')}.`);
    return;
  }

  if (action.do === 'sleep') {
    if (typeof action.ms !== 'number' || !Number.isFinite(action.ms) || action.ms < 0) {
      errors.push(`${loc}.ms: required non-negative number for "sleep".`);
    }
    return;
  }

  // All non-sleep actions require `t`
  if (typeof action.t !== 'string' || !action.t.trim()) {
    errors.push(`${loc}.t: required non-empty target string for "${action.do}".`);
  }

  if (action.do === 'type' || action.do === 'enter') {
    if (typeof action.value !== 'string') {
      errors.push(`${loc}.value: required string for "${action.do}".`);
    }
  } else if (action.do === 'upload') {
    if (typeof action.csv !== 'string') {
      errors.push(`${loc}.csv: required string for "upload".`);
    }
    if (action.name !== undefined && typeof action.name !== 'string') {
      errors.push(`${loc}.name: must be a string when provided.`);
    }
  } else if (action.do === 'hl') {
    if (action.label !== undefined && typeof action.label !== 'string') {
      errors.push(`${loc}.label: must be a string when provided.`);
    }
  }

  if (action.nth !== undefined && (!Number.isInteger(action.nth) || action.nth < 0)) {
    errors.push(`${loc}.nth: must be a non-negative integer.`);
  }
  if (action.row !== undefined && typeof action.row !== 'string') {
    errors.push(`${loc}.row: must be a string.`);
  }
  if (action.timeout !== undefined && (typeof action.timeout !== 'number' || !Number.isFinite(action.timeout) || action.timeout <= 0)) {
    errors.push(`${loc}.timeout: must be a positive number.`);
  }
  if (action.optional !== undefined && typeof action.optional !== 'boolean') {
    errors.push(`${loc}.optional: must be a boolean.`);
  }
}

function validateStep(step, idx, appKeys, errors) {
  const loc = `steps[${idx}]`;
  if (!isPlainObject(step)) {
    errors.push(`${loc}: must be an object.`);
    return;
  }
  if (typeof step.page !== 'string' || !step.page.trim()) {
    errors.push(`${loc}.page: required non-empty string.`);
  }
  if (typeof step.title !== 'string' || !step.title.trim()) {
    errors.push(`${loc}.title: required non-empty string.`);
  }
  if (step.app !== undefined) {
    if (typeof step.app !== 'string' || !appKeys.includes(step.app)) {
      errors.push(`${loc}.app: "${String(step.app)}" is not defined in apps (${appKeys.join(', ') || 'none'}).`);
    }
  }
  if (step.path !== undefined && step.path !== null && typeof step.path !== 'string') {
    errors.push(`${loc}.path: must be a string or null.`);
  }
  if (step.say !== undefined && typeof step.say !== 'string') {
    errors.push(`${loc}.say: must be a string.`);
  }
  if (step.as !== undefined && typeof step.as !== 'string') {
    errors.push(`${loc}.as: must be a string.`);
  }
  if (step.reload !== undefined && typeof step.reload !== 'boolean') {
    errors.push(`${loc}.reload: must be a boolean.`);
  }
  if (!Array.isArray(step.act)) {
    errors.push(`${loc}.act: required array of actions.`);
  } else {
    step.act.forEach((a, j) => validateAction(a, idx, j, errors));
  }
}

function validateProfileData(profile, expectedId) {
  const errors = [];
  const warnings = [];

  if (!isPlainObject(profile)) {
    return { valid: false, errors: ['Profile root must be a JSON object.'], warnings };
  }

  if (typeof profile.id !== 'string' || !ID_RE.test(profile.id)) {
    errors.push('id: required string matching ^[a-z0-9-]+$.');
  } else if (expectedId && profile.id !== expectedId) {
    errors.push(`id: "${profile.id}" does not match folder id "${expectedId}".`);
  }

  if (typeof profile.name !== 'string' || !profile.name.trim()) {
    errors.push('name: required non-empty string.');
  }

  let appKeys = [];
  if (!isPlainObject(profile.apps) || Object.keys(profile.apps).length === 0) {
    errors.push('apps: required non-empty object mapping app keys to { label, url }.');
  } else {
    appKeys = Object.keys(profile.apps);
    for (const [k, cfg] of Object.entries(profile.apps)) {
      if (!isPlainObject(cfg)) {
        errors.push(`apps.${k}: must be an object.`);
        continue;
      }
      if (typeof cfg.label !== 'string' || !cfg.label.trim()) {
        errors.push(`apps.${k}.label: required non-empty string.`);
      }
      if (typeof cfg.url !== 'string') {
        errors.push(`apps.${k}.url: required string.`);
      }
      if (cfg.navSelectors !== undefined && (!Array.isArray(cfg.navSelectors) || !cfg.navSelectors.every(s => typeof s === 'string'))) {
        errors.push(`apps.${k}.navSelectors: must be an array of strings.`);
      }
      if (cfg.navGroupSelectors !== undefined && (!Array.isArray(cfg.navGroupSelectors) || !cfg.navGroupSelectors.every(s => typeof s === 'string'))) {
        errors.push(`apps.${k}.navGroupSelectors: must be an array of strings.`);
      }
    }
  }

  if (profile.selectors !== undefined) {
    if (!isPlainObject(profile.selectors)) {
      errors.push('selectors: must be an object.');
    } else {
      for (const [k, v] of Object.entries(profile.selectors)) {
        if (typeof v !== 'string') {
          errors.push(`selectors.${k}: must be a string.`);
        }
      }
    }
  }

  if (!Array.isArray(profile.steps)) {
    errors.push('steps: required array.');
  } else {
    profile.steps.forEach((step, i) => validateStep(step, i, appKeys, errors));
  }

  if (profile.prep !== undefined) {
    if (!Array.isArray(profile.prep) || !profile.prep.every(s => typeof s === 'string')) {
      errors.push('prep: must be an array of strings.');
    }
  }

  if (profile.guide !== undefined) {
    if (!isPlainObject(profile.guide)) {
      errors.push('guide: must be an object keyed by step page.');
    } else {
      for (const [pg, entry] of Object.entries(profile.guide)) {
        if (!isPlainObject(entry)) {
          errors.push(`guide["${pg}"]: must be an object.`);
          continue;
        }
        if (entry.intro !== undefined && typeof entry.intro !== 'string') {
          errors.push(`guide["${pg}"].intro: must be a string.`);
        }
        if (entry.points !== undefined && (!Array.isArray(entry.points) || !entry.points.every(s => typeof s === 'string'))) {
          errors.push(`guide["${pg}"].points: must be an array of strings.`);
        }
        if (entry.warn !== undefined && (!Array.isArray(entry.warn) || !entry.warn.every(s => typeof s === 'string'))) {
          errors.push(`guide["${pg}"].warn: must be an array of strings.`);
        }
      }
    }
  }

  // Phone server treats missing guide entries as optional (renders empty guide block),
  // so report missing pages as non-blocking warnings to help authors keep guides complete.
  if (Array.isArray(profile.steps)) {
    const guideObj = isPlainObject(profile.guide) ? profile.guide : {};
    const seen = new Set();
    for (const step of profile.steps) {
      if (isPlainObject(step) && typeof step.page === 'string' && step.page.trim() && !seen.has(step.page)) {
        seen.add(step.page);
        if (!Object.prototype.hasOwnProperty.call(guideObj, step.page)) {
          warnings.push(`Page "${step.page}" has no entry in guide (optional for runner, recommended for phone checklist).`);
        }
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

function saveProfileChecked(id, profile) {
  const result = validateProfileData(profile, id);
  if (!result.valid) {
    throw new Error('Validation failed:\n- ' + result.errors.join('\n- '));
  }
  writeJsonAtomic(profilePath(id), profile);
  return result;
}

function defaultAppKey(profile) {
  const keys = Object.keys((profile && profile.apps) || {});
  return keys[0] || '';
}

function assertStepIndex(steps, index, allowEnd = false) {
  const max = allowEnd ? steps.length : steps.length - 1;
  if (!Number.isInteger(index) || index < 0 || index > max) {
    throw new Error(
      `Invalid step index ${String(index)}: expected integer between 0 and ${max}${steps.length === 0 && !allowEnd ? ' (profile has no steps)' : ''}.`
    );
  }
}

// ---- Tool definitions ----
const TOOLS = [
  {
    name: 'list_profiles',
    description: 'List all active Demo Pilot profiles registered in profiles/index.json with their id, name, apps, and step count.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_profile',
    description: 'Read the full JSON definition of a Demo Pilot profile (id, name, apps, selectors, steps, prep, guide).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Profile ID (e.g. "noova").' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_profile',
    description: 'Create a new Demo Pilot profile by copying profiles/_template/profile.json, replacing id, name, and apps, validating it, and appending id to profiles/index.json. Rejects invalid or existing IDs.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', pattern: '^[a-z0-9-]+$', description: 'New profile ID (lowercase letters, digits, hyphens).' },
        name: { type: 'string', description: 'Human-readable display name for the profile.' },
        apps: {
          type: 'object',
          description: 'Non-empty map of app keys to { label, url, navSelectors?, navGroupSelectors? }.',
          additionalProperties: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              url: { type: 'string' },
              navSelectors: { type: 'array', items: { type: 'string' } },
              navGroupSelectors: { type: 'array', items: { type: 'string' } },
            },
            required: ['label', 'url'],
          },
        },
      },
      required: ['id', 'name', 'apps'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_profile_meta',
    description: 'Update top-level metadata (name, apps, and/or selectors) of an existing profile. Validated before saving.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Profile ID.' },
        name: { type: 'string', description: 'New display name.' },
        apps: { type: 'object', description: 'Replacement apps map ({ [appKey]: { label, url, navSelectors?, navGroupSelectors? } }).' },
        selectors: { type: 'object', description: 'Replacement selector overrides ({ clickable?, modal?, modalClose? }).' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_steps',
    description: 'List a compact summary of every step in a profile: index, page, title, app, and actionCount.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Profile ID.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_step',
    description: 'Read a single step object from a profile by its 0-based index.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Profile ID.' },
        index: { type: 'integer', minimum: 0, description: '0-based step index.' },
      },
      required: ['id', 'index'],
      additionalProperties: false,
    },
  },
  {
    name: 'add_step',
    description: 'Insert a new step into a profile (at the end by default, or at 0-based index). Validates the profile before saving.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Profile ID.' },
        step: {
          type: 'object',
          description: 'Step object with required page, title, act, and optional app, path, say, as, reload.',
        },
        index: { type: 'integer', minimum: 0, description: 'Optional 0-based insertion index. Omit to append at the end.' },
      },
      required: ['id', 'step'],
      additionalProperties: false,
    },
  },
  {
    name: 'update_step',
    description: 'Replace the entire step at a 0-based index. Validates the profile before saving.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Profile ID.' },
        index: { type: 'integer', minimum: 0, description: '0-based index of the step to replace.' },
        step: { type: 'object', description: 'Complete replacement step object.' },
      },
      required: ['id', 'index', 'step'],
      additionalProperties: false,
    },
  },
  {
    name: 'remove_step',
    description: 'Remove the step at a 0-based index from a profile. Validates the profile before saving.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Profile ID.' },
        index: { type: 'integer', minimum: 0, description: '0-based index of the step to remove.' },
      },
      required: ['id', 'index'],
      additionalProperties: false,
    },
  },
  {
    name: 'move_step',
    description: 'Move a step from index `from` to index `to` within a profile. Validates the profile before saving.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Profile ID.' },
        from: { type: 'integer', minimum: 0, description: 'Current 0-based index of the step.' },
        to: { type: 'integer', minimum: 0, description: 'Destination 0-based index.' },
      },
      required: ['id', 'from', 'to'],
      additionalProperties: false,
    },
  },
  {
    name: 'set_prep',
    description: 'Replace the pre-demo checklist (`prep`, array of strings) shown on the phone companion page.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Profile ID.' },
        prep: { type: 'array', items: { type: 'string' }, description: 'Ordered list of pre-demo checklist strings.' },
      },
      required: ['id', 'prep'],
      additionalProperties: false,
    },
  },
  {
    name: 'upsert_guide',
    description: 'Create or update a presenter talking-point guide entry for a given step `page` (`guide[page] = { intro, points, warn? }`).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Profile ID.' },
        page: { type: 'string', description: 'Step page name (key in profile.guide).' },
        intro: { type: 'string', description: 'Short intro summary for this page.' },
        points: { type: 'array', items: { type: 'string' }, description: 'Bullet talking points for this page.' },
        warn: { type: 'array', items: { type: 'string' }, description: 'Optional presenter caution notes for this page.' },
      },
      required: ['id', 'page'],
      additionalProperties: false,
    },
  },
  {
    name: 'validate_profile',
    description: 'Validate a profile JSON against Demo Pilot rules (required fields, step.app in apps, valid actions and fields, and missing guide page warnings).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Profile ID.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  {
    name: 'describe_actions',
    description: 'Return the authoritative reference of all Demo Pilot step fields, target selector syntax, and actions implemented in content.js.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
];

// ---- Tool handlers ----
function handleToolCall(name, args) {
  const a = isPlainObject(args) ? args : {};

  switch (name) {
    case 'list_profiles': {
      const ids = readIndex();
      const items = ids.map(id => {
        const file = profilePath(id);
        if (!fs.existsSync(file)) {
          return { id, missing: true };
        }
        const p = JSON.parse(fs.readFileSync(file, 'utf8'));
        return {
          id: p.id,
          name: p.name || p.id,
          apps: Object.keys(p.apps || {}),
          stepCount: Array.isArray(p.steps) ? p.steps.length : 0,
        };
      });
      return { profiles: items };
    }

    case 'get_profile': {
      return readProfile(a.id);
    }

    case 'create_profile': {
      assertValidId(a.id);
      if (typeof a.name !== 'string' || !a.name.trim()) {
        throw new Error('name must be a non-empty string.');
      }
      if (!isPlainObject(a.apps) || Object.keys(a.apps).length === 0) {
        throw new Error('apps must be a non-empty object.');
      }
      const ids = readIndex();
      if (ids.includes(a.id) || fs.existsSync(profilePath(a.id))) {
        throw new Error(`Profile "${a.id}" already exists.`);
      }
      if (!fs.existsSync(TEMPLATE_PATH)) {
        throw new Error('Template profile profiles/_template/profile.json not found.');
      }
      const template = JSON.parse(fs.readFileSync(TEMPLATE_PATH, 'utf8'));
      const newAppKeys = Object.keys(a.apps);
      const remappedSteps = (Array.isArray(template.steps) ? template.steps : []).map((st, idx) => {
        const copy = { ...st };
        if (copy.app !== undefined && !newAppKeys.includes(copy.app)) {
          copy.app = newAppKeys[idx % newAppKeys.length];
        }
        return copy;
      });
      const created = {
        ...template,
        id: a.id,
        name: a.name.trim(),
        apps: a.apps,
        steps: remappedSteps,
      };
      const validation = saveProfileChecked(a.id, created);
      writeJsonAtomic(INDEX_PATH, [...ids, a.id]);
      return {
        created: a.id,
        stepCount: created.steps.length,
        warnings: validation.warnings,
      };
    }

    case 'update_profile_meta': {
      const profile = readProfile(a.id);
      const updated = { ...profile };
      if (a.name !== undefined) updated.name = a.name;
      if (a.apps !== undefined) updated.apps = a.apps;
      if (a.selectors !== undefined) updated.selectors = a.selectors;
      const validation = saveProfileChecked(a.id, updated);
      return {
        updated: a.id,
        name: updated.name,
        apps: Object.keys(updated.apps || {}),
        warnings: validation.warnings,
      };
    }

    case 'list_steps': {
      const profile = readProfile(a.id);
      const defApp = defaultAppKey(profile);
      const steps = (profile.steps || []).map((s, index) => ({
        index,
        page: s.page || '',
        title: s.title || '',
        app: s.app || defApp,
        actionCount: Array.isArray(s.act) ? s.act.length : 0,
      }));
      return { id: profile.id, total: steps.length, steps };
    }

    case 'get_step': {
      const profile = readProfile(a.id);
      assertStepIndex(profile.steps || [], a.index, false);
      return {
        id: profile.id,
        index: a.index,
        step: profile.steps[a.index],
      };
    }

    case 'add_step': {
      const profile = readProfile(a.id);
      const steps = [...(profile.steps || [])];
      const insertAt = a.index === undefined ? steps.length : a.index;
      assertStepIndex(steps, insertAt, true);
      steps.splice(insertAt, 0, a.step);
      const updated = { ...profile, steps };
      const validation = saveProfileChecked(a.id, updated);
      return {
        id: profile.id,
        index: insertAt,
        total: steps.length,
        warnings: validation.warnings,
      };
    }

    case 'update_step': {
      const profile = readProfile(a.id);
      const steps = [...(profile.steps || [])];
      assertStepIndex(steps, a.index, false);
      steps[a.index] = a.step;
      const updated = { ...profile, steps };
      const validation = saveProfileChecked(a.id, updated);
      return {
        id: profile.id,
        index: a.index,
        total: steps.length,
        warnings: validation.warnings,
      };
    }

    case 'remove_step': {
      const profile = readProfile(a.id);
      const steps = [...(profile.steps || [])];
      assertStepIndex(steps, a.index, false);
      const [removed] = steps.splice(a.index, 1);
      const updated = { ...profile, steps };
      const validation = saveProfileChecked(a.id, updated);
      return {
        id: profile.id,
        removedIndex: a.index,
        removedTitle: removed && removed.title ? removed.title : '',
        total: steps.length,
        warnings: validation.warnings,
      };
    }

    case 'move_step': {
      const profile = readProfile(a.id);
      const steps = [...(profile.steps || [])];
      assertStepIndex(steps, a.from, false);
      assertStepIndex(steps, a.to, false);
      const [moved] = steps.splice(a.from, 1);
      steps.splice(a.to, 0, moved);
      const updated = { ...profile, steps };
      const validation = saveProfileChecked(a.id, updated);
      return {
        id: profile.id,
        from: a.from,
        to: a.to,
        title: moved && moved.title ? moved.title : '',
        total: steps.length,
        warnings: validation.warnings,
      };
    }

    case 'set_prep': {
      const profile = readProfile(a.id);
      const updated = { ...profile, prep: a.prep };
      const validation = saveProfileChecked(a.id, updated);
      return {
        id: profile.id,
        prepCount: updated.prep.length,
        warnings: validation.warnings,
      };
    }

    case 'upsert_guide': {
      const profile = readProfile(a.id);
      if (typeof a.page !== 'string' || !a.page.trim()) {
        throw new Error('page must be a non-empty string.');
      }
      const guide = isPlainObject(profile.guide) ? { ...profile.guide } : {};
      const existing = isPlainObject(guide[a.page]) ? guide[a.page] : {};
      const nextEntry = {
        intro: a.intro !== undefined ? a.intro : (existing.intro ?? ''),
        points: a.points !== undefined ? a.points : (existing.points ?? []),
      };
      if (a.warn !== undefined) {
        nextEntry.warn = a.warn;
      } else if (existing.warn !== undefined) {
        nextEntry.warn = existing.warn;
      }
      guide[a.page] = nextEntry;
      const updated = { ...profile, guide };
      const validation = saveProfileChecked(a.id, updated);
      return {
        id: profile.id,
        page: a.page,
        entry: nextEntry,
        warnings: validation.warnings,
      };
    }

    case 'validate_profile': {
      const profile = readProfile(a.id);
      const result = validateProfileData(profile, a.id);
      return {
        id: a.id,
        valid: result.valid,
        errors: result.errors,
        warnings: result.warnings,
        summary: {
          apps: Object.keys(profile.apps || {}),
          stepCount: Array.isArray(profile.steps) ? profile.steps.length : 0,
          prepCount: Array.isArray(profile.prep) ? profile.prep.length : 0,
          guidePages: isPlainObject(profile.guide) ? Object.keys(profile.guide).length : 0,
        },
      };
    }

    case 'describe_actions': {
      return {
        stepFields: {
          page: { required: true, type: 'string', description: 'Logical page/section name used to group steps and look up guide[page].' },
          title: { required: true, type: 'string', description: 'Short step title shown in the floating widget and phone checklist.' },
          act: { required: true, type: 'Action[]', description: 'Ordered array of actions executed on the page (may be empty [] for manual steps).' },
          app: { required: false, type: 'string', description: 'Key from profile.apps. Defaults to the first key in profile.apps.' },
          path: { required: false, type: 'string | null', description: 'Route pathname (e.g. "/dashboard") or null to stay on current page. Navigating pauses before running act.' },
          say: { required: false, type: 'string', description: 'Presenter narration shown in the widget and phone checklist.' },
          as: { required: false, type: 'string', description: 'Optional account email/identifier metadata for external rehearsal scripts on manual login steps.' },
          reload: { required: false, type: 'boolean', description: 'Set true when the final click triggers a full page reload (e.g. logout) so dropped reply counts as success.' },
        },
        targetSyntax: {
          css: 'Standard CSS selector, e.g. "#submit-btn", "[data-testid=save]". Searches top visible modal first, then page.',
          text: '"text=Save changes" — case-insensitive text match (exact first, then substring; deepest element wins; top modal first).',
          regex: '"re=^Assign to \\\\d+ user" — case-insensitive RegExp match on visible innerText.',
          templateVars: '"{stamp}" in t, value, label, row, or csv is replaced with a unique 6-digit run ID generated on Reset.',
        },
        commonActionOptions: {
          nth: '0-based integer index when multiple elements match a CSS selector (default 0).',
          row: 'Restrict target lookup to the closest tr, article, li, or .card containing this text.',
          timeout: 'Max wait time in ms (default 10000, or 3000 when optional is true).',
          optional: 'Boolean; when true, skip action instead of failing the step if target is not found.',
        },
        actions: ACTION_SPECS,
        defaultSelectors: {
          clickable: 'button, a, [role=button], [role=link], label',
          modal: '[role=dialog], dialog[open], .modal.show',
          modalClose: '[aria-label="Close"], .modal .close, button.close',
        },
      };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

// ---- JSON-RPC 2.0 transport over stdio ----
function sendMessage(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function sendResult(id, result) {
  sendMessage({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  sendMessage({ jsonrpc: '2.0', id, error: err });
}

function handleRequest(req) {
  if (!isPlainObject(req) || req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    if (req && req.id !== undefined) {
      sendError(req.id, -32600, 'Invalid Request');
    }
    return;
  }

  const { id, method, params } = req;
  const isNotification = id === undefined;

  if (method === 'notifications/initialized') {
    return;
  }

  if (method === 'initialize') {
    const requested = params && typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
      ? requested
      : DEFAULT_PROTOCOL_VERSION;
    if (!isNotification) {
      sendResult(id, {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: {
          name: 'demo-pilot',
          version: SERVER_VERSION,
        },
      });
    }
    return;
  }

  if (method === 'ping') {
    if (!isNotification) sendResult(id, {});
    return;
  }

  if (method === 'tools/list') {
    if (!isNotification) sendResult(id, { tools: TOOLS });
    return;
  }

  if (method === 'tools/call') {
    if (isNotification) return;
    const toolName = params && typeof params.name === 'string' ? params.name : '';
    const toolArgs = params ? params.arguments : {};
    if (!toolName) {
      sendResult(id, {
        content: [{ type: 'text', text: 'Missing tool name in tools/call params.' }],
        isError: true,
      });
      return;
    }
    try {
      const output = handleToolCall(toolName, toolArgs);
      sendResult(id, {
        content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
      });
    } catch (e) {
      sendResult(id, {
        content: [{ type: 'text', text: String(e && e.message ? e.message : e) }],
        isError: true,
      });
    }
    return;
  }

  if (!isNotification) {
    sendError(id, -32601, `Method not found: ${method}`);
  }
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', line => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (e) {
    sendError(null, -32700, 'Parse error', String(e.message));
    return;
  }
  try {
    handleRequest(parsed);
  } catch (e) {
    process.stderr.write(`[demo-pilot-mcp] unhandled error: ${e && e.stack ? e.stack : e}\n`);
    if (parsed && parsed.id !== undefined) {
      sendError(parsed.id, -32603, 'Internal error');
    }
  }
});

rl.on('error', err => {
  process.stderr.write(`[demo-pilot-mcp] stdin error: ${err.message}\n`);
});
