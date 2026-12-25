'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const WebSocket = require('ws');

const root = path.resolve(__dirname, '..');
const port = 19570 + Math.floor(Math.random() * 1000);
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'heroes-duel-landing-surfaces-'));
const electron = spawn(require('electron'), [
  root,
  `--user-data-dir=${path.join(tempRoot, 'user')}`,
  `--remote-debugging-port=${port}`,
], {
  cwd: root,
  env: {
    ...process.env,
    PORTABLE_EXECUTABLE_DIR: path.join(tempRoot, 'portable'),
    HEROES_DUEL_DATA_DIR: path.join(tempRoot, 'portable', 'data'),
    HEROES_DUEL_E2E: '1',
  },
  stdio: 'ignore',
  windowsHide: true,
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor(check, timeoutMs, label) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await check();
      if (value) return value;
    } catch {}
    await sleep(100);
  }
  throw new Error(`${label} timed out`);
}

class Cdp {
  constructor(url) {
    this.id = 1;
    this.pending = new Map();
    this.ws = new WebSocket(url);
  }

  async open() {
    await new Promise((resolve, reject) => {
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
    });
    this.ws.on('message', raw => {
      const message = JSON.parse(raw.toString());
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    });
  }

  call(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const result = await this.call('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description
        || result.exceptionDetails.text);
    }
    return result.result.value;
  }
}

async function main() {
  const target = await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await response.json();
    return targets.find(item => item.type === 'page');
  }, 30000, 'Electron page');
  const cdp = new Cdp(target.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.call('Runtime.enable');
  await waitFor(async () => cdp.evaluate(
    'Boolean(typeof loadMap === "function" && Array.isArray(colliders))'
  ), 30000, 'map scripts');
  const maps = [
    'battlefield',
    'desert',
    'indoor_complex',
    'medieval_manor',
    'abandoned_factory',
  ];
  const data = await cdp.evaluate(`(() => {
    const maps = ${JSON.stringify(maps)};
    const result = {};
    for (const mapId of maps) {
      loadMap(mapId);
      const blockers = [];
      const surfaces = [];
      for (let index = 0; index < colliders.length; index++) {
        const collider = colliders[index];
        if (!collider) continue;
        const x0 = Number(collider.x0);
        const x1 = Number(collider.x1);
        const z0 = Number(collider.z0);
        const z1 = Number(collider.z1);
        const top = Number(collider.top);
        const bottom = Number(collider.bottom) || 0;
        if (![x0, x1, z0, z1, top].every(Number.isFinite)) continue;
        if (!(x1 - x0 > 0.05) || !(z1 - z0 > 0.05) || top <= bottom) continue;
        const entry = {
          x0: Number(x0.toFixed(3)),
          x1: Number(x1.toFixed(3)),
          z0: Number(z0.toFixed(3)),
          z1: Number(z1.toFixed(3)),
          bottom: Number(bottom.toFixed(3)),
          top: Number(top.toFixed(3)),
          floor: Number.isFinite(collider.minimapFloor)
            ? Number(collider.minimapFloor)
            : null,
        };
        blockers.push(entry);
        if (x1 - x0 >= 0.45 && z1 - z0 >= 0.45 && top > 0.2 && top <= 22) {
          surfaces.push({
            id: mapId + ':' + index,
            ...entry,
          });
        }
      }
      result[mapId] = { blockers, surfaces };
    }
    return result;
  })()`);
  const output = {
    schemaVersion: 1,
    generatedFrom: 'client map colliders',
    maps: data,
  };
  const targetPath = path.join(root, 'js', 'world', 'map_landing_surfaces.js');
  const contents = [
    "'use strict';",
    '',
    '(function (root, data) {',
    "  if (typeof module !== 'undefined' && module.exports) module.exports = data;",
    '  if (root) root.MUTATION_LANDING_SURFACES = data;',
    "})(typeof globalThis !== 'undefined' ? globalThis : this, "
      + JSON.stringify(output, null, 2) + ');',
    '',
  ].join('\n');
  fs.writeFileSync(targetPath, contents, 'utf8');
  console.log(JSON.stringify({
    ok: true,
    output: path.relative(root, targetPath),
    maps: Object.fromEntries(Object.entries(data).map(([mapId, value]) => [
      mapId,
      { blockers: value.blockers.length, surfaces: value.surfaces.length },
    ])),
  }, null, 2));
}

main().catch(error => {
  console.error(error.stack || error);
  process.exitCode = 1;
}).finally(() => {
  try { electron.kill(); } catch {}
});
