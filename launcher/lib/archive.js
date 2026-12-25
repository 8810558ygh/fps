'use strict';

const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { ensureDir } = require('./fs-utils');

const MAX_ENTRIES = 20000;
const MAX_SINGLE_FILE = 256 * 1024 * 1024;
const MAX_TOTAL_SIZE = 512 * 1024 * 1024;

function normalizedEntryName(entry) {
  const raw = String(entry.entryName || '').replace(/\\/g, '/');
  if (!raw || raw.includes('\0')) throw new Error('压缩包包含无效路径');
  if (raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) {
    throw new Error(`压缩包包含绝对路径：${raw}`);
  }
  const parts = raw.split('/');
  if (parts.some(part => part === '..')) {
    throw new Error(`压缩包包含越界路径：${raw}`);
  }
  const cleaned = parts.filter(part => part && part !== '.').join('/');
  if (!cleaned) return '';
  return cleaned;
}

function isSymlinkEntry(entry) {
  const attr = Number(entry?.header?.attr || entry?.attr || 0);
  if (!Number.isFinite(attr) || attr <= 0) return false;
  const unixMode = (attr >>> 16) & 0xffff;
  return (unixMode & 0o170000) === 0o120000;
}

function inspectZip(zipPath) {
  const zip = new AdmZip(zipPath);
  const entries = zip.getEntries();
  if (!entries.length) throw new Error('压缩包为空');
  if (entries.length > MAX_ENTRIES) throw new Error('压缩包文件数量超过限制');
  let totalSize = 0;
  const safeEntries = [];
  for (const entry of entries) {
    const name = normalizedEntryName(entry);
    if (!name) continue;
    if (isSymlinkEntry(entry)) throw new Error(`压缩包不允许符号链接：${name}`);
    const size = Math.max(0, Number(entry.header?.size) || 0);
    if (size > MAX_SINGLE_FILE) throw new Error(`压缩包内单文件过大：${name}`);
    totalSize += size;
    if (totalSize > MAX_TOTAL_SIZE) throw new Error('压缩包解压后总大小超过限制');
    safeEntries.push({ entry, name, directory: !!entry.isDirectory });
  }
  return { zip, entries: safeEntries, totalSize };
}

function extractZipSafely(zipPath, destination) {
  const root = path.resolve(destination);
  ensureDir(root);
  const inspected = inspectZip(zipPath);
  let files = 0;
  for (const item of inspected.entries) {
    const outputPath = path.resolve(root, ...item.name.split('/'));
    if (outputPath !== root && !outputPath.startsWith(`${root}${path.sep}`)) {
      throw new Error(`压缩包试图写入目标目录之外：${item.name}`);
    }
    if (item.directory) {
      ensureDir(outputPath);
      continue;
    }
    ensureDir(path.dirname(outputPath));
    const data = item.entry.getData();
    if (data.length > MAX_SINGLE_FILE) {
      throw new Error(`压缩包内文件超过大小限制：${item.name}`);
    }
    fs.writeFileSync(outputPath, data);
    files++;
  }
  if (files === 0) throw new Error('压缩包没有可安装文件');
  return {
    files,
    totalSize: inspected.totalSize,
  };
}

module.exports = {
  extractZipSafely,
  inspectZip,
};
