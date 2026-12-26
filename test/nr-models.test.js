'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const backend = require('../standalone/core/optiscaler');
const state = require('../standalone/core/file-state');
const nr = require('../standalone/core/nr-settings');
const assets = require('../standalone/core/nr-assets.json');

function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nr-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('NR presets survive profile read, apply and upgrade without changing later passes', t => {
  const dir = sandbox(t);
  const exePath = path.join(dir, 'demo.exe');
  const file = path.join(dir, 'OptiScaler.ini');
  fs.writeFileSync(file, '[DlssNr]\nPreset=auto\nPass2Preset=24\nPasses=2\n');
  assert.equal(nr.read(exePath).preset, '0');
  for (const preset of ['0','1','2','4','21','22','23','24','25','26','27','28']) {
    nr.apply(exePath, { ...nr.read(exePath), preset });
    assert.equal(nr.read(exePath).preset, preset);
    const text = backend.configure(fs.readFileSync(file, 'utf8'), { exePath }, nr.read(exePath));
    assert.match(text, /Pass2Preset=24/);
    assert.match(text, new RegExp('^Preset=' + preset + '$', 'm'));
  }
  assert.throws(() => nr.apply(exePath, { preset: '9' }), /Invalid NR preset/);
});

test('managed 0.8.5 update restores failed copies and uninstalls all bundled models', {
  skip: !process.env.NR_PACKAGE
}, async t => {
  const gameDir = sandbox(t);
  const exePath = path.join(gameDir, 'demo.exe');
  const runtimePath = path.join(gameDir, 'nvngx_dlssnr.dll');
  const packageRoot = path.resolve(process.env.NR_PACKAGE);
  const hook = path.join(gameDir, 'dxgi.dll');
  const config = path.join(gameDir, 'OptiScaler.ini');
  fs.writeFileSync(exePath, '');
  fs.writeFileSync(runtimePath, 'keep');
  const manifest = state.beginManifest(gameDir, exePath, 'dx12');
  manifest.optiscaler = { version: '0.8.5-dlss5mgr30' };
  await state.writeTracked(manifest, gameDir, hook, 'old');
  await state.writeTracked(manifest, gameDir, config, '[DlssNr]\nPasses=2\nStyle=1\n[Other]\nKeep=1\n');
  const options = { gameDir, exePath, packageRoot, runtimePath, settings: nr.read(exePath) };
  await assert.rejects(backend.upgradeManaged(options, ({params}) => {
    if (params.rel?.includes('nvfp4')) throw new Error('simulate interruption');
  }), /simulate interruption/);
  assert.equal(fs.readFileSync(hook, 'utf8'), 'old');
  assert.equal(state.loadManifest(gameDir).optiscaler.version, manifest.optiscaler.version);
  for (const rel of Object.keys(assets)) assert.ok(!fs.existsSync(path.join(gameDir, rel)));
  await backend.upgradeManaged(options);
  for (const [rel, size] of Object.entries(assets)) assert.equal(fs.statSync(path.join(gameDir, rel)).size, size);
  assert.equal(nr.read(exePath).passes, 2);
  assert.equal(nr.read(exePath).pass1Style, '1');
  assert.match(fs.readFileSync(config, 'utf8'), /Keep=1/);
  await state.restore(gameDir);
  assert.equal(fs.readFileSync(runtimePath, 'utf8'), 'keep');
  for (const rel of Object.keys(assets)) assert.ok(!fs.existsSync(path.join(gameDir, rel)));
});
