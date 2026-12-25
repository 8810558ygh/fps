'use strict';

const crypto = require('crypto');
const fs = require('fs');
const { compareVersions, isVersionAtLeast, parseVersion } = require('./version');

const SAFE_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const SHA256 = /^[A-Fa-f0-9]{64}$/;

function assertSafeId(value, label) {
  const normalized = String(value || '');
  if (!SAFE_ID.test(normalized)) {
    throw new Error(`${label} 无效`);
  }
  return normalized;
}

function normalizeSha256(value, label = 'SHA-256') {
  const normalized = String(value || '').trim().toUpperCase();
  if (!SHA256.test(normalized)) throw new Error(`${label} 格式无效`);
  return normalized;
}

function normalizeUrl(value, baseUrl, label) {
  let url;
  try {
    url = new URL(String(value || ''), baseUrl || undefined);
  } catch {
    throw new Error(`${label} 地址无效`);
  }
  if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  if (url.protocol === 'file:' && process.env.GAME_LAUNCHER_ALLOW_FILE_URL === '1') {
    return url.href;
  }
  throw new Error(`${label} 必须使用 HTTPS`);
}

function normalizeByteCount(value, maximum, label) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0 || number > maximum) {
    throw new Error(`${label} 大小无效`);
  }
  return number;
}

async function fetchLimitedBuffer(url, maxBytes, fetchImpl = global.fetch) {
  if (url.startsWith('file:')) {
    if (process.env.GAME_LAUNCHER_ALLOW_FILE_URL !== '1') {
      throw new Error('正式模式不允许读取本地清单');
    }
    const filePath = new URL(url);
    const stat = fs.statSync(filePath);
    if (stat.size > maxBytes) throw new Error('本地清单超过大小限制');
    return fs.readFileSync(filePath);
  }
  const response = await fetchImpl(url, {
    redirect: 'follow',
    headers: { 'cache-control': 'no-cache' },
  });
  if (!response.ok) throw new Error(`请求失败：HTTP ${response.status}`);
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > maxBytes) throw new Error('远程清单超过大小限制');
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) throw new Error('远程清单超过大小限制');
  return buffer;
}

function verifySignature(buffer, signatureBase64, publicKeyPem) {
  let signature;
  try {
    signature = Buffer.from(String(signatureBase64 || '').trim(), 'base64');
  } catch {
    return false;
  }
  if (!signature.length) return false;
  try {
    return crypto.verify(null, buffer, publicKeyPem, signature);
  } catch {
    return false;
  }
}

async function fetchSignedJson(url, config, options = {}) {
  const fetchImpl = options.fetchImpl || global.fetch;
  const maximum = options.maxBytes || config.maxCatalogBytes || 2 * 1024 * 1024;
  const body = await fetchLimitedBuffer(url, maximum, fetchImpl);
  let signatureText = '';
  if (config.publicKeyPem) {
    try {
      signatureText = (await fetchLimitedBuffer(
        `${url}.sig`,
        16 * 1024,
        fetchImpl
      )).toString('utf8');
    } catch {}
    if (!verifySignature(body, signatureText, config.publicKeyPem)) {
      throw new Error('清单签名验证失败');
    }
  } else if (!config.allowUnsigned) {
    throw new Error('启动器缺少签名公钥，拒绝加载远程清单');
  }
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new Error('清单不是有效的 JSON');
  }
}

function normalizeCatalog(raw, catalogUrl) {
  if (!raw || raw.schemaVersion !== 1 || !Array.isArray(raw.games)) {
    throw new Error('游戏总目录格式无效');
  }
  if (raw.games.length > 100) throw new Error('游戏总目录数量超过限制');
  const games = raw.games.map(game => {
    const id = assertSafeId(game?.id, '游戏 ID');
    const name = String(game?.name || id).trim().slice(0, 80);
    if (!name) throw new Error('游戏名称不能为空');
    return {
      id,
      name,
      description: String(game?.description || '').trim().slice(0, 600),
      iconUrl: game?.icon ? normalizeUrl(game.icon, catalogUrl, '游戏图标') : null,
      releasesUrl: normalizeUrl(game?.releases, catalogUrl, '版本清单'),
      dataDirectory: game?.dataDirectory
        ? String(game.dataDirectory).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 80)
        : null,
      dataLocation: game?.dataLocation === 'appData' ? 'appData' : 'documents',
    };
  });
  const uniqueIds = new Set();
  for (const game of games) {
    if (uniqueIds.has(game.id)) throw new Error(`游戏 ID 重复：${game.id}`);
    uniqueIds.add(game.id);
  }
  const runtimes = {};
  for (const [runtimeId, value] of Object.entries(raw.runtimes || {})) {
    const id = assertSafeId(runtimeId, '运行时 ID');
    if (!value || typeof value !== 'object') continue;
    runtimes[id] = {
      id,
      bundled: !!value.bundled,
      electronVersion: String(value.electronVersion || '').slice(0, 32),
      arch: value.arch === 'x64' ? 'x64' : 'x64',
      url: value.url ? normalizeUrl(value.url, catalogUrl, '运行时地址') : null,
      size: value.size ? Number(value.size) : 0,
      sha256: value.sha256 ? normalizeSha256(value.sha256, '运行时 SHA-256') : null,
    };
  }
  let launcher = null;
  if (raw.launcher && typeof raw.launcher === 'object') {
    const version = String(raw.launcher.version || '').trim();
    if (!parseVersion(version)) throw new Error('启动器版本号无效');
    const packageValue = raw.launcher.package;
    if (!packageValue || typeof packageValue !== 'object') {
      throw new Error('启动器更新信息缺少安装包');
    }
    launcher = {
      version,
      releasedAt: raw.launcher.releasedAt || null,
      package: {
        url: normalizeUrl(packageValue.url, catalogUrl, '启动器安装包地址'),
        size: normalizeByteCount(packageValue.size, 512 * 1024 * 1024, '启动器安装包'),
        sha256: normalizeSha256(packageValue.sha256, '启动器安装包 SHA-256'),
      },
      releaseNotes: Array.isArray(raw.launcher.releaseNotes)
        ? raw.launcher.releaseNotes.map(note => String(note).slice(0, 300)).slice(0, 30)
        : [],
    };
  }
  return {
    schemaVersion: 1,
    catalogVersion: Number(raw.catalogVersion) || 0,
    generatedAt: raw.generatedAt || null,
    sourceUrl: catalogUrl,
    games,
    runtimes,
    launcher,
  };
}

function normalizeRuntime(value, runtimeMap) {
  if (typeof value === 'string' && value) {
    if (value === 'bundled') return 'bundled';
    if (runtimeMap?.[value]) return value;
    throw new Error(`未定义的游戏运行时：${value}`);
  }
  if (value && typeof value === 'object') {
    const id = assertSafeId(value.id, '运行时 ID');
    runtimeMap[id] = {
      id,
      bundled: !!value.bundled,
      electronVersion: String(value.electronVersion || '').slice(0, 32),
      arch: 'x64',
      url: value.url ? normalizeUrl(value.url) : null,
      size: Number(value.size) || 0,
      sha256: value.sha256 ? normalizeSha256(value.sha256, '运行时 SHA-256') : null,
    };
    return id;
  }
  return 'bundled';
}

function normalizeRelease(raw, releasesUrl, gameId, runtimeMap) {
  const version = String(raw?.version || '').trim();
  if (!parseVersion(version)) throw new Error(`游戏版本号无效：${version}`);
  const packageValue = raw?.package;
  if (!packageValue || typeof packageValue !== 'object') {
    throw new Error(`游戏 ${version} 缺少 package`);
  }
  const size = normalizeByteCount(packageValue.size, 512 * 1024 * 1024, '游戏包');
  const sha256 = normalizeSha256(packageValue.sha256, '游戏包 SHA-256');
  return {
    version,
    releasedAt: raw.releasedAt || null,
    runtime: normalizeRuntime(raw.runtime || 'bundled', runtimeMap),
    package: {
      url: normalizeUrl(packageValue.url, releasesUrl, '游戏包地址'),
      size,
      sha256,
      format: 'zip',
      entry: String(packageValue.entry || '.').replace(/^\.\/+/, '') || '.',
    },
    minLauncherVersion: String(raw.minLauncherVersion || '0.0.0'),
    saveSchema: Math.max(0, Math.floor(Number(raw.saveSchema) || 0)),
    releaseNotes: Array.isArray(raw.releaseNotes)
      ? raw.releaseNotes.map(note => String(note).slice(0, 300)).slice(0, 30)
      : [],
    gameId,
  };
}

function normalizeReleases(raw, releasesUrl, gameId, runtimeMap = {}) {
  if (!raw || raw.schemaVersion !== 1 || raw.gameId !== gameId) {
    throw new Error('游戏版本清单格式无效');
  }
  const channels = {};
  for (const [channel, releases] of Object.entries(raw.channels || {})) {
    if (!SAFE_ID.test(channel) || !Array.isArray(releases)) continue;
    channels[channel] = releases
      .slice(0, 100)
      .map(release => normalizeRelease(release, releasesUrl, gameId, runtimeMap));
  }
  if (!channels.stable?.length) throw new Error('游戏缺少稳定版');
  return {
    schemaVersion: 1,
    gameId,
    defaultChannel: channels[raw.defaultChannel] ? raw.defaultChannel : 'stable',
    channels,
  };
}

function selectLatestRelease(releases, channel = 'stable') {
  const list = releases?.channels?.[channel] || releases?.channels?.stable || [];
  return list.slice().sort((a, b) => -compareVersions(a.version, b.version))[0] || null;
}

function assertLauncherCompatibility(release, launcherVersion) {
  if (!isVersionAtLeast(launcherVersion, release.minLauncherVersion)) {
    throw new Error(`该游戏版本需要启动器 ${release.minLauncherVersion} 或更高版本`);
  }
}

module.exports = {
  assertLauncherCompatibility,
  assertSafeId,
  fetchSignedJson,
  normalizeCatalog,
  normalizeReleases,
  normalizeSha256,
  normalizeUrl,
  selectLatestRelease,
  verifySignature,
};
