'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { resolveSigningKey, signJsonTree } = require('./launcher_signature');

const root = path.resolve(__dirname, '..');
const launcherConfig = JSON.parse(fs.readFileSync(
  path.join(root, 'launcher', 'config.json'),
  'utf8'
));
const launcherVersion = String(launcherConfig.launcherVersion || '1.0.0');
const installerName = `ygh启动器-${launcherVersion}-安装版.exe`;
const sourcePath = path.join(root, 'launcher-dist', installerName);
if (!fs.existsSync(sourcePath)) {
  console.error(`未找到启动器安装包：${sourcePath}`);
  process.exit(1);
}

const releaseRoot = path.resolve(
  process.env.GAME_RELEASE_SITE || path.join(root, 'release-site')
);
const outputDirectory = path.join(releaseRoot, 'launcher');
fs.mkdirSync(outputDirectory, { recursive: true });
const archiveName = `ygh-launcher-${launcherVersion}-setup.exe`;
const outputPath = path.join(outputDirectory, archiveName);
fs.copyFileSync(sourcePath, outputPath);
const bytes = fs.readFileSync(outputPath);
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();

const catalogPath = path.join(releaseRoot, 'catalog.json');
let catalog = { schemaVersion: 1, catalogVersion: 0, games: [], runtimes: {} };
if (fs.existsSync(catalogPath)) {
  try { catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')); } catch {}
}
catalog.schemaVersion = 1;
catalog.catalogVersion = Date.now();
catalog.generatedAt = new Date().toISOString();
catalog.games = Array.isArray(catalog.games) ? catalog.games : [];
catalog.runtimes = catalog.runtimes || {};
catalog.launcher = {
  version: launcherVersion,
  releasedAt: new Date().toISOString(),
  package: {
    url: `launcher/${archiveName}`,
    size: bytes.length,
    sha256,
  },
  releaseNotes: [
    '修复全屏时游戏详情卡片未随窗口扩展的问题',
    '改用 Electron 网络栈下载更新，改善代理兼容和连接稳定性',
    '加入分段重试、退避、断点恢复和下载校验保护',
    '保留签名目录、共享 Electron 运行时和游戏本体独立更新',
  ],
};
fs.writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');

const signingKey = resolveSigningKey(root);
if (signingKey) signJsonTree(releaseRoot, signingKey);

console.log(JSON.stringify({
  version: launcherVersion,
  outputPath,
  size: bytes.length,
  sha256,
  signed: !!signingKey,
}, null, 2));
