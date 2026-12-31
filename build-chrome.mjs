import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const read = file => readFileSync(file, 'utf8');
const write = (file, data) => writeFileSync(`chrome/${file}`, data);
const { browser_specific_settings, browser_action, permissions, background, ...manifest } = JSON.parse(read('manifest.json'));
mkdirSync('chrome/profiles', { recursive: true });
write('manifest.json', JSON.stringify({
  ...manifest,
  manifest_version: 3,
  minimum_chrome_version: '99',
  permissions: [...permissions.filter(p => p !== '<all_urls>'), 'scripting'],
  host_permissions: ['<all_urls>'],
  action: browser_action,
  background: { service_worker: 'worker.js' },
}, null, 2));

const compat = 'globalThis.browser ??= chrome;\n';
write('worker.js', compat + `importScripts(${background.scripts.map(s => JSON.stringify(s)).join(', ')});\n`);
for (const file of [...background.scripts, 'options.html', 'profiles/index.json']) write(file, read(file));
for (const file of [...manifest.content_scripts[0].js, 'options.js']) write(file, compat + read(file));
for (const id of JSON.parse(read('profiles/index.json'))) {
  if (!/^[\w-]+$/.test(id)) throw new Error(`Invalid profile ID: ${id}`);
  const file = `profiles/${id}/profile.json`;
  mkdirSync(`chrome/profiles/${id}`, { recursive: true });
  write(file, read(file));
}
