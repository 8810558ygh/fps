'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function signBuffer(buffer, privateKeyPem) {
  return crypto.sign(null, buffer, privateKeyPem).toString('base64');
}

function verifyBuffer(buffer, signatureBase64, publicKeyPem) {
  return crypto.verify(
    null,
    buffer,
    publicKeyPem,
    Buffer.from(String(signatureBase64 || '').trim(), 'base64')
  );
}

function signJsonFile(filePath, privateKeyPem) {
  const contents = fs.readFileSync(filePath);
  const signature = signBuffer(contents, privateKeyPem);
  fs.writeFileSync(`${filePath}.sig`, signature, 'utf8');
  return signature;
}

function signJsonTree(rootDirectory, privateKeyPem) {
  const signed = [];
  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(entryPath);
      } else if (entry.isFile() && entry.name.endsWith('.json')
          && (entry.name === 'catalog.json' || entry.name === 'releases.json')) {
        signJsonFile(entryPath, privateKeyPem);
        signed.push(path.relative(rootDirectory, entryPath));
      }
    }
  }
  walk(rootDirectory);
  return signed;
}

function resolveSigningKey(rootDirectory) {
  const keyPath = process.env.GAME_LAUNCHER_SIGNING_KEY
    || path.join(rootDirectory, '.launcher-keys', 'private-key.pem');
  if (!fs.existsSync(keyPath)) return null;
  return fs.readFileSync(keyPath, 'utf8');
}

module.exports = {
  resolveSigningKey,
  signBuffer,
  signJsonFile,
  signJsonTree,
  verifyBuffer,
};
