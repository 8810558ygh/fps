'use strict';

const path = require('path');
const { resolveSigningKey, signJsonTree } = require('./launcher_signature');

const root = path.resolve(__dirname, '..');
const releaseRoot = path.resolve(process.env.GAME_RELEASE_SITE || path.join(root, 'release-site'));
const privateKeyPem = resolveSigningKey(root);
if (!privateKeyPem) {
  console.error('未找到签名私钥：.launcher-keys/private-key.pem');
  process.exit(1);
}
const signed = signJsonTree(releaseRoot, privateKeyPem);
console.log(`已签名 ${signed.length} 个清单文件。`);
