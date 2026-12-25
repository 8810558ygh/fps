'use strict';

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

function startGameHost(gameRootOption) {
  const gameRoot = path.resolve(String(gameRootOption || ''));
  const runtimeData = process.env.GAME_RUNTIME_DATA_DIR || process.env.GAME_DATA_DIR;
  if (runtimeData) {
    fs.mkdirSync(runtimeData, { recursive: true });
    app.setPath('userData', path.resolve(runtimeData));
  }
  process.env.GAME_ROOT = gameRoot;
  process.env.HEROES_DUEL_GAME_ROOT = gameRoot;
  if (process.env.GAME_ID === 'heroes-duel' && process.env.GAME_DATA_DIR) {
    process.env.HEROES_DUEL_DATA_DIR = process.env.GAME_DATA_DIR;
  }
  process.chdir(gameRoot);

  const packagePath = path.join(gameRoot, 'package.json');
  let packageJson;
  try {
    packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  } catch (error) {
    console.error(`[game-host] 无法读取游戏 package.json: ${error.message}`);
    app.exit(1);
    return;
  }
  const entryPath = path.resolve(gameRoot, String(packageJson.main || 'main.js'));
  if (!entryPath.startsWith(`${gameRoot}${path.sep}`) || !fs.existsSync(entryPath)) {
    console.error(`[game-host] 游戏入口不存在: ${entryPath}`);
    app.exit(1);
    return;
  }
  process.stdout.write(
    `[game-host] launch ${process.env.GAME_ID || 'unknown'} ${process.env.GAME_VERSION || ''} ${entryPath}\n`
  );
  try {
    require(entryPath);
  } catch (error) {
    console.error('[game-host] 启动失败:', error?.stack || error);
    app.exit(1);
  }
}

module.exports = {
  startGameHost,
};
