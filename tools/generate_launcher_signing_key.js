'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const privateDirectory = path.join(root, '.launcher-keys');
const privatePath = path.join(privateDirectory, 'private-key.pem');
const publicPath = path.join(root, 'launcher', 'security', 'public-key.pem');
const force = process.argv.includes('--force');

if (!force && (fs.existsSync(privatePath) || fs.existsSync(publicPath))) {
  console.error('签名密钥已经存在。如需覆盖，请使用 --force。');
  process.exit(1);
}

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
fs.mkdirSync(privateDirectory, { recursive: true });
fs.mkdirSync(path.dirname(publicPath), { recursive: true });
fs.writeFileSync(
  privatePath,
  privateKey.export({ type: 'pkcs8', format: 'pem' }),
  { encoding: 'utf8', mode: 0o600 }
);
fs.writeFileSync(
  publicPath,
  publicKey.export({ type: 'spki', format: 'pem' }),
  'utf8'
);
console.log(`私钥：${privatePath}`);
console.log(`公钥：${publicPath}`);
