'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function ensureDir(directory) {
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}

function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, value) {
  ensureDir(path.dirname(filePath));
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(temporaryPath, filePath);
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex').toUpperCase()));
  });
}

function safeFileStem(value, fallback = 'item') {
  const normalized = String(value || '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return normalized || fallback;
}

function directoriesOverlap(first, second) {
  const a = path.resolve(first);
  const b = path.resolve(second);
  return a === b
    || a.startsWith(`${b}${path.sep}`)
    || b.startsWith(`${a}${path.sep}`);
}

module.exports = {
  directoriesOverlap,
  ensureDir,
  readJson,
  safeFileStem,
  sha256File,
  writeJsonAtomic,
};
