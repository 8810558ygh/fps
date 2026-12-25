'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const MUTATION_LANDING_SURFACES = require('../js/world/map_landing_surfaces.js');
const { WebSocketServer } = require('ws');

const ROOT = path.resolve(process.env.HEROES_DUEL_ROOT || path.resolve(__dirname, '..'));
const PORT = Number(process.env.PORT || 8090);
const TICK_MS = 33;
const PREP_MS = 5000;
const ROUND_END_MS = 2500;
const ROUND_LIMIT_MS = 180000;
const MATCH_POINT = 10;
const MAX_TEAM = 5;
const MAX_SURVIVAL_PLAYERS = 10;
const MAX_FFA_PLAYERS = 10;
const FFA_DURATION_MS = 10 * 60 * 1000;
const FFA_KILL_TARGET = 30;
const FFA_RESPAWN_MS = 3000;
const FFA_INVULN_MS = 1000;
const MUTATION_MAPS = Object.freeze([
  'battlefield',
  'desert',
  'indoor_complex',
  'medieval_manor',
  'abandoned_factory',
]);
const MUTATION_ENERGY_START = 50;
const MUTATION_ENERGY_LOSS = 10;
// 这些环境变量只供针对异变轮战的端到端测试缩短等待时间；正常启动时保持正式时长。
const MUTATION_HUB_MS = Math.max(50, Number(process.env.MUTATION_HUB_MS) || 8000);
const MUTATION_RESULT_MS = Math.max(50, Number(process.env.MUTATION_RESULT_MS) || 4000);
const MUTATION_DUEL_MS = Math.max(300, Number(process.env.MUTATION_DUEL_MS) || 3 * 60 * 1000);
const MUTATION_PREP_MS = Math.max(50, Number(process.env.MUTATION_PREP_MS) || PREP_MS);
const MUTATION_SKILL_IDS = Object.freeze([
  'phoenix', 'iso', 'clove', 'brimstone', 'omen',
]);
const MUTATION_SKILL_NAMES = Object.freeze({
  phoenix: '再火一回',
  iso: '决斗通牒',
  clove: '化蝶',
  brimstone: '天基光束',
  omen: '离魂',
});
const MUTATION_SKILL_PHOENIX_MS = Math.max(
  100,
  Number(process.env.MUTATION_SKILL_PHOENIX_MS) || 8 * 1000
);
const MUTATION_SKILL_PHOENIX_RETURN_LOCK_MS = Math.max(
  0,
  Number(process.env.MUTATION_SKILL_PHOENIX_RETURN_LOCK_MS) || 500
);
const MUTATION_SKILL_CLOVE_WAIT_MS = Math.max(
  100,
  Number(process.env.MUTATION_SKILL_CLOVE_WAIT_MS) || 3 * 1000
);
const MUTATION_SKILL_CLOVE_REVIVE_MS = Math.max(
  100,
  Number(process.env.MUTATION_SKILL_CLOVE_REVIVE_MS) || 2 * 1000
);
const MUTATION_SKILL_CLOVE_WINDOW_MS = Math.max(
  200,
  Number(process.env.MUTATION_SKILL_CLOVE_WINDOW_MS) || 8 * 1000
);
const MUTATION_SKILL_ISO_RANGE = 30;
const MUTATION_SKILL_ISO_WIDTH = 10;
const MUTATION_SKILL_ISO_SPEED = 15;
const MUTATION_SKILL_ISO_TRANSITION_MS = Math.max(
  50,
  Number(process.env.MUTATION_SKILL_ISO_TRANSITION_MS) || 600
);
const MUTATION_SKILL_ISO_WALL_MS = Math.max(
  100,
  Number(process.env.MUTATION_SKILL_ISO_WALL_MS) || 3000
);
const MUTATION_SKILL_ISO_ARENA_MS = Math.max(
  300,
  Number(process.env.MUTATION_SKILL_ISO_ARENA_MS) || 13000
);
const MUTATION_SKILL_AIM_MS = Math.max(
  1000,
  Number(process.env.MUTATION_SKILL_AIM_MS) || 10000
);
const MUTATION_SKILL_BRIMSTONE_ALERT_MS = Math.max(
  100,
  Number(process.env.MUTATION_SKILL_BRIMSTONE_ALERT_MS) || 2000
);
const MUTATION_SKILL_BRIMSTONE_DURATION_MS = Math.max(
  200,
  Number(process.env.MUTATION_SKILL_BRIMSTONE_DURATION_MS) || 4000
);
const MUTATION_SKILL_BRIMSTONE_RADIUS = 6;
const MUTATION_SKILL_BRIMSTONE_INTERVAL_MS = 250;
const MUTATION_SKILL_BRIMSTONE_DAMAGE = 30;
const MUTATION_SKILL_OMEN_SHIFT_MS = Math.max(
  200,
  Number(process.env.MUTATION_SKILL_OMEN_SHIFT_MS) || 4000
);
const MUTATION_SKILL_OMEN_SHADOW_HP = Math.max(
  1,
  Number(process.env.MUTATION_SKILL_OMEN_SHADOW_HP) || 120
);
const MUTATION_SKILL_ARENA_MAP = 'mutation_skill_arena';
const MUTATION_AI_RESULT_MIN_MS = Math.max(
  0,
  Number(process.env.MUTATION_AI_RESULT_MIN_MS) || 10000
);
const MUTATION_AI_RESULT_MAX_MS = Math.max(
  MUTATION_AI_RESULT_MIN_MS,
  Number(process.env.MUTATION_AI_RESULT_MAX_MS) || 15000
);
const FFA_WEAPON_FULL_AMMO = Object.freeze({
  rifle: { ammo: 25, reserve: 75 },
  revolver: { ammo: 6, reserve: 24 },
  sniper: { ammo: 5, reserve: 10 },
  shotgun: { ammo: 5, reserve: 15 },
  odin: { ammo: 100, reserve: 200 },
});
const MULTIPLAYER_PLAYER_COLORS = Object.freeze([
  0x4fc3f7, 0xffb74d, 0x81c784, 0xba68c8, 0xffd54f,
  0xf06292, 0xe0e0e0, 0x4db6ac, 0xe57373, 0xa1887f,
]);
const TEAM_COLORS = Object.freeze({
  blue: 0x3a7bd5,
  red: 0xd54a3a,
});
const MELEE_SERVER_RANGE = 2.6;
const SURVIVAL_PREP_MS = 15000;
const SURVIVAL_MAPS = ['battlefield', 'desert', 'indoor_complex'];
const SURVIVAL_PORTAL_RADIUS = 4.0;
const SURVIVAL_REVIVE_HP = 30;

const TEAM_MAP_SPAWNS = Object.freeze({
  battlefield: {
    blue: { x: -21, z: -21, yaw: -3 * Math.PI / 4 },
    red: { x: 21, z: 21, yaw: Math.PI / 4 },
  },
  desert: {
    blue: { x: -21, z: -21, yaw: -3 * Math.PI / 4 },
    red: { x: 21, z: 21, yaw: Math.PI / 4 },
  },
  indoor_complex: {
    blue: { x: -34, z: -25, yaw: -Math.PI / 2 },
    red: { x: 34, z: 25, yaw: Math.PI / 2 },
  },
  medieval_manor: {
    blue: { x: 0, z: 33, yaw: 0 },
    red: { x: 0, z: -26, yaw: Math.PI },
  },
  abandoned_factory: {
    blue: { x: -27, z: 0, yaw: -Math.PI / 2 },
    red: { x: 27, z: 0, yaw: Math.PI / 2 },
  },
});

const TEAM_SPAWN_OFFSETS = Object.freeze([
  [0, 0],
  [-2.0, 1.7],
  [2.0, 1.7],
  [-2.2, -1.7],
  [2.2, -1.7],
  [-4.0, 0],
  [4.0, 0],
  [-1.6, 3.4],
  [1.6, 3.4],
  [0, -3.6],
]);

const FFA_SPAWNS = Object.freeze({
  battlefield: [
    [-18, 0, -18], [0, 0, -18], [18, 0, -18],
    [-18, 0, 0], [0, 0, 0], [18, 0, 0],
    [-18, 0, 18], [0, 0, 18], [18, 0, 18],
    [-10, 0, -10], [10, 0, -10], [-10, 0, 10], [10, 0, 10],
  ],
  desert: [
    [-55, 0, -55], [0, 0, -55], [55, 0, -55],
    [-55, 0, 0], [0, 0, 0], [55, 0, 0],
    [-55, 0, 55], [0, 0, 55], [55, 0, 55],
    [-30, 0, -20], [30, 0, -20], [-30, 0, 20], [30, 0, 20],
  ],
  indoor_complex: [
    [-35, 0, 22], [35, 0, 22], [-35, 0, -22], [35, 0, -22],
    [-5, 0, 24], [5, 0, -24], [-34, 0, 0], [34, 0, 0],
    [0, 0, -9.5], [-20, 0, 9.5], [20, 0, -9.5], [0, 0, 14],
  ],
  medieval_manor: [
    [0, 0, 33], [0, 0, -26], [20.5, 0, -6], [-18, 0, 0],
    [6, 0, 18], [0, 0, -14.5], [28, 0, 10], [-30, 0, 18],
    [17, 4.3, 1], [21, 4.3, 8], [-21, 4.3, 1], [-14, 4.3, 1],
    [0, 4.3, 12], [0, 4.3, -7],
    [15.5, 8.6, 1], [22, 8.6, 1], [18, 8.6, -3],
    [18, 8.6, 6],
  ],
  abandoned_factory: [
    [-27, 0, 0], [27, 0, 0], [0, 0, -29], [0, 0, 29],
    [-35, 0, -7], [35, 0, 7], [-16, 0, 3], [16, 0, -3],
    [-5, 0, 15], [5, 0, -15], [-32, 0, 24], [32, 0, -24],
    [-28, 0, -10], [28, 0, 10], [-15, 0, -26], [15, 0, 26],
  ],
});

function teamSpawn(room, team, slot) {
  const map = TEAM_MAP_SPAWNS[room.mapId] || TEAM_MAP_SPAWNS.battlefield;
  const base = map[team === 'red' ? 'red' : 'blue'];
  const offset = TEAM_SPAWN_OFFSETS[Math.max(0, Number(slot) || 0) % TEAM_SPAWN_OFFSETS.length];
  return {
    x: base.x + offset[0],
    z: base.z + offset[1],
    yaw: base.yaw,
  };
}

function ffaSpawnPoints(room) {
  return FFA_SPAWNS[room.mapId] || FFA_SPAWNS.battlefield;
}

function pickFfaSpawn(room, ignoreId = null, minDistance = 4) {
  const points = ffaSpawnPoints(room);
  const occupied = [];
  for (const id of room.memberIds) {
    if (id === ignoreId) continue;
    const state = room.states.get(id);
    if (!state?.alive) continue;
    occupied.push(state);
  }
  const viable = points.filter(([x, y, z]) => occupied.every(other => (
    Math.abs((Number(other.y) || 0) - y) > 2
    || Math.hypot((Number(other.x) || 0) - x, (Number(other.z) || 0) - z) >= minDistance
  )));
  const pool = viable.length ? viable : points;
  const picked = pool[Math.floor(Math.random() * pool.length)] || [0, 0, 0];
  return {
    x: picked[0],
    y: picked[1],
    z: picked[2],
    yaw: Math.random() * Math.PI * 2,
  };
}

function createFfaPlayerState(room, client, slot, now) {
  const spawn = pickFfaSpawn(room, client.id, slot === 0 ? 0 : 5);
  client.roundStats = createRoundStats();
  return {
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    yaw: spawn.yaw,
    pitch: 0,
    height: 1.84,
    weapon: 'rifle',
    ammo: FFA_WEAPON_FULL_AMMO.rifle.ammo,
    reserve: FFA_WEAPON_FULL_AMMO.rifle.reserve,
    crouching: false,
    alive: true,
    downed: false,
    hp: 100,
    maxHp: 100,
    armor: 50,
    spawnSlot: slot,
    spawnX: spawn.x,
    spawnY: spawn.y,
    spawnZ: spawn.z,
    spawnYaw: spawn.yaw,
    positionReady: true,
    respawnAt: 0,
    invulnUntil: now + 1000,
  };
}

function ffaRanking(room) {
  const rows = Array.from(room.memberIds)
    .map(id => clients.get(id))
    .filter(Boolean)
    .map(client => ({
      id: client.id,
      name: client.name,
      team: client.team,
      kills: client.matchKills || 0,
      deaths: client.matchDeaths || 0,
      assists: 0,
      damage: client.matchDamage || 0,
    }))
    .sort((a, b) => (b.kills - a.kills) || (a.deaths - b.deaths));
  let rank = 0;
  let previous = null;
  rows.forEach((row, index) => {
    if (!previous || row.kills !== previous.kills || row.deaths !== previous.deaths) {
      rank = index + 1;
    }
    row.rank = rank;
    previous = row;
  });
  return rows;
}

function endFfaMatch(room, winnerId, reason) {
  if (room.mode !== 'ffa' || !room.ffa || room.ffa.ended) return;
  const now = Date.now();
  room.ffa.ended = true;
  room.ffa.finishReason = reason;
  room.ffa.winnerId = winnerId || null;
  room.phase = 'matchEnd';
  room.phaseEnd = now;
  room.returnedIds.clear();
  const ranking = ffaRanking(room);
  broadcastRoom(room, {
    type: 'matchEnd',
    mode: 'ffa',
    matchId: room.matchId,
    mapId: room.mapId,
    playedAt: new Date(room.matchStartedAt || now).toISOString(),
    durationMs: Math.max(
      0,
      now - (room.ffa.startedAt || room.matchStartedAt || now)
    ),
    winnerId: winnerId || null,
    winners: winnerId ? [winnerId] : [],
    finishReason: reason,
    killTarget: FFA_KILL_TARGET,
    ranking,
    players: ranking.slice(),
  });
}

function respawnFfaPlayer(room, client, now) {
  const state = room.states.get(client.id);
  if (!state || state.alive || room.phase !== 'ffa' || room.ffa?.ended) return;
  const spawn = pickFfaSpawn(room, client.id, 7);
  const fullAmmo = FFA_WEAPON_FULL_AMMO[state.weapon];
  Object.assign(state, {
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    yaw: spawn.yaw,
    pitch: 0,
    height: 1.84,
    crouching: false,
    alive: true,
    hp: 100,
    maxHp: 100,
    armor: 50,
    ammo: fullAmmo?.ammo ?? state.ammo ?? 0,
    reserve: fullAmmo?.reserve ?? state.reserve ?? 0,
    respawnAt: 0,
    invulnUntil: now + FFA_INVULN_MS,
    spawnX: spawn.x,
    spawnY: spawn.y,
    spawnZ: spawn.z,
    spawnYaw: spawn.yaw,
    positionReady: true,
    aiming: false,
    aimStage: 0,
    reloadRemain: 0,
    boltRemain: 0,
    meleeRemain: 0,
    stunUntil: 0,
    vulnerableUntil: 0,
  });
  client.roundStats = createRoundStats();
  broadcastRoom(room, {
    type: 'ffaRespawn',
    playerId: client.id,
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    yaw: spawn.yaw,
    weapon: state.weapon,
    hp: 100,
    armor: 50,
    ammo: fullAmmo?.ammo ?? state.ammo ?? 0,
    reserve: fullAmmo?.reserve ?? state.reserve ?? 0,
    invulnMs: FFA_INVULN_MS,
  });
}

function updateFfaRespawns(room, now) {
  if (room.mode !== 'ffa' || room.phase !== 'ffa' || room.ffa?.ended) return;
  for (const id of room.memberIds) {
    const client = clients.get(id);
    const state = room.states.get(id);
    if (!client || !state || state.alive || client.connected === false) continue;
    if (state.respawnAt && now >= state.respawnAt) {
      respawnFfaPlayer(room, client, now);
    }
  }
}
const SURVIVAL_REVIVE_RANGE = 2.5;
const SURVIVAL_HEAL_MS = 1500;
const SURVIVAL_HEAL_RANGE = 3.2;
const SURVIVAL_HEAL_AMOUNT = 50;
const SURVIVAL_MEDKIT_MAX = 1;
const SURVIVAL_MEDKIT_PRICE = 30;
const SURVIVAL_STAT_MAX_LEVEL = 5;
const SURVIVAL_STAT_COSTS = [10, 30, 50, 100];
const SURVIVAL_HP_BONUS = [0, 20, 50, 90, 150];
const SURVIVAL_DAMAGE_MUL = [1, 1.25, 1.5, 1.75, 2];
const SURVIVAL_CRIT_RATE = [0, 0.2, 0.4, 0.6, 0.8];
const SURVIVAL_WEAPONS = Object.freeze({
  revolver: {
    mag: 6, reserveMax: 24, startReserve: 24,
    reloadMs: 2250, price: 0, pellets: 1, pierce: 0,
    fireMs: 250, packAmount: 6, packCost: 0, infiniteReserve: true,
  },
  rifle: {
    mag: 40, reserveMax: 150, startReserve: 100,
    reloadMs: 2500, price: 50, pellets: 1, pierce: 0,
    fireMs: 103, packAmount: 40, packCost: 40,
  },
  sniper: {
    mag: 15, reserveMax: 30, startReserve: 30,
    reloadMs: 3700, price: 50, pellets: 1, pierce: 4,
    fireMs: 850, packAmount: 15, packCost: 30,
  },
  shotgun: {
    mag: 10, reserveMax: 50, startReserve: 50,
    reloadMs: 2400, price: 40, pellets: 12, pierce: 0,
    fireMs: 350, packAmount: 15, packCost: 30,
  },
  odin: {
    mag: 150, reserveMax: 300, startReserve: 200,
    reloadMs: 5000, price: 60, pellets: 1, pierce: 0,
    fireMs: 65, packAmount: 50, packCost: 50,
  },
});
const SURVIVAL_AI_WEAPON_KEYS = Object.freeze(['rifle', 'sniper', 'shotgun', 'odin']);
const SURVIVAL_MELEE = Object.freeze({
  fireMs: 400, lightFireMs: 400, heavyFireMs: 900, maxHits: 8,
});
const SECURITY_TERMINAL = { x: -35, z: 26, radius: 2.7 };
const SECURITY_POWER_PANEL = { x: 35, z: -26, radius: 2.7 };
const SECURITY_CAMERA_YAWS = [
  0,
  Math.PI,
  Math.PI / 4,
  -Math.PI * 3 / 4,
  0,
  Math.PI,
  Math.PI / 2,
  -Math.PI / 2,
  -0.68,
];
const SECURITY_CAMERA_COUNT = SECURITY_CAMERA_YAWS.length;
const SECURITY_YAW_LIMIT = 1.18;
const SECURITY_BASE_PITCH = -0.17;
const SECURITY_PITCH_MIN = -1.0;
const SECURITY_PITCH_MAX = 0.55;
const SECURITY_POWER_COOLDOWN_MS = 900;

function createSurvivalProfile(isAI = false) {
  const weapons = {};
  for (const [key, def] of Object.entries(SURVIVAL_WEAPONS)) {
    weapons[key] = {
      ammo: def.mag,
      reserve: isAI ? def.reserveMax : def.startReserve,
    };
  }
  return {
    coins: 0,
    stats: { hp: 1, damage: 1, crit: 1 },
    unlockedWeapons: isAI ? SURVIVAL_AI_WEAPON_KEYS.slice() : ['rifle', 'revolver'],
    weapons,
    medkits: 0,
    smokeCharges: 0,
    flashCharges: 0,
    selectedWeapon: 'rifle',
    reloadEnd: 0,
    lastShot: null,
    infiniteAmmo: !!isAI,
  };
}

function ensureSurvivalProfile(client) {
  if (!client.survivalProfile) {
    client.survivalProfile = createSurvivalProfile(!!client.isAI);
  }
  return client.survivalProfile;
}

function survivalMaxHp(profile) {
  const level = Math.max(1, Math.min(SURVIVAL_STAT_MAX_LEVEL, profile.stats.hp || 1));
  return 100 + (SURVIVAL_HP_BONUS[level - 1] || 0);
}

function settleSurvivalReload(client, now = Date.now()) {
  const profile = ensureSurvivalProfile(client);
  if (!profile.reloadEnd || now < profile.reloadEnd) return false;
  const key = profile.selectedWeapon;
  const def = SURVIVAL_WEAPONS[key];
  const slot = profile.weapons[key];
  if (def && slot) {
    const infiniteReserve = profile.infiniteAmmo || def.infiniteReserve;
    const take = Math.min(def.mag - slot.ammo, infiniteReserve ? def.mag : slot.reserve);
    slot.ammo += Math.max(0, take);
    slot.reserve = infiniteReserve
      ? def.reserveMax
      : Math.max(0, slot.reserve - Math.max(0, take));
  }
  profile.reloadEnd = 0;
  return true;
}

function survivalProfilePayload(client) {
  const profile = ensureSurvivalProfile(client);
  const room = client.roomId ? rooms.get(client.roomId) : null;
  const state = room?.states?.get(client.id);
  const weapons = {};
  for (const [key, slot] of Object.entries(profile.weapons)) {
    weapons[key] = { ammo: slot.ammo, reserve: slot.reserve };
  }
  return {
    type: 'survivalProfile',
    coins: profile.coins,
    stats: { ...profile.stats },
    unlockedWeapons: profile.unlockedWeapons.slice(),
    weapons,
    medkits: profile.medkits,
    smokeCharges: profile.smokeCharges,
    flashCharges: profile.flashCharges,
    selectedWeapon: profile.selectedWeapon,
    maxHp: survivalMaxHp(profile),
    hp: state?.hp,
    reloadRemain: Math.max(0, profile.reloadEnd - Date.now()),
  };
}

function sendSurvivalProfile(client) {
  if (!client?.ws) return;
  send(client.ws, survivalProfilePayload(client));
}

function survivalZombieDamage(client, weaponKey, part, distance, damageKind) {
  const profile = ensureSurvivalProfile(client);
  const normalizedPart = ['head', 'leg', 'body'].includes(part) ? part : 'body';
  let base = 1;
  if (weaponKey === 'knife') {
    base = damageKind === 'heavy' ? 75 : 50;
  } else {
    const weapon = WEAPON_DAMAGE[weaponKey];
    if (!weapon) return null;
    base = weapon[normalizedPart] || weapon.body;
    if (weaponKey === 'odin' && Number(distance) > 30) {
      base = Math.max(1, base * 0.82);
    }
  }
  const damageLevel = Math.max(1, Math.min(
    SURVIVAL_STAT_MAX_LEVEL,
    profile.stats.damage || 1
  ));
  const critLevel = Math.max(1, Math.min(
    SURVIVAL_STAT_MAX_LEVEL,
    profile.stats.crit || 1
  ));
  let damage = base * (SURVIVAL_DAMAGE_MUL[damageLevel - 1] || 1);
  const isCrit = Math.random() < (SURVIVAL_CRIT_RATE[critLevel - 1] || 0);
  if (isCrit) damage *= 2;
  return {
    damage: Math.max(1, Math.min(500, Math.round(damage))),
    isCrit,
    part: normalizedPart,
  };
}

function survivalZombieCoinReward(type) {
  if (type === 'armored' || type === 'summoner') return 3;
  if (['big', 'musician', 'leaper', 'splitter'].includes(type)) return 2;
  return 1;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function sendFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  let pathname = '/';
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }

  if (pathname === '/api/health') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ ok: true, service: 'heroes-duel-lan' }));
    return;
  }

  if (pathname === '/api/rooms') {
    const requestHost = String(req.headers.host || '')
      .replace(/^\[|\]$/g, '')
      .split(':')[0]
      .toLowerCase();
    if (!['127.0.0.1', 'localhost', '::1'].includes(requestHost)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const publicRooms = [];
    for (const room of rooms.values()) {
      if (room.phase !== 'lobby') continue;
      publicRooms.push({
        code: room.code,
        players: room.memberIds.size,
        mapId: room.mapId,
      });
    }
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ rooms: publicRooms }));
    return;
  }

  if (pathname === '/') pathname = '/index.html';
  const rel = pathname.replace(/^\/+/, '');
  if (rel.startsWith('server/') || rel.startsWith('node_modules/') || rel === 'package.json') {
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  const filePath = path.resolve(ROOT, rel);
  if (!filePath.startsWith(ROOT + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  sendFile(res, filePath);
});

const wss = new WebSocketServer({
  server,
  path: '/lan',
  perMessageDeflate: false,
});

const rooms = new Map();
let nextClientId = 1;
const clients = new Map();

function safeText(value, max = 20) {
  return String(value || '')
    .replace(/[<>&"']/g, '')
    .trim()
    .slice(0, max);
}

function sanitizeImpact(value) {
  if (!value || typeof value !== 'object') return null;
  const x = Number(value.x);
  const y = Number(value.y);
  const z = Number(value.z);
  const nx = Number(value.nx);
  const ny = Number(value.ny);
  const nz = Number(value.nz);
  if (![x, y, z, nx, ny, nz].every(Number.isFinite)) return null;
  if (Math.abs(x) > 180 || Math.abs(y) > 80 || Math.abs(z) > 180) return null;
  const normalLength = Math.hypot(nx, ny, nz);
  if (normalLength < 0.001) return null;
  return {
    x: Number(x.toFixed(3)),
    y: Number(y.toFixed(3)),
    z: Number(z.toFixed(3)),
    nx: Number((nx / normalLength).toFixed(4)),
    ny: Number((ny / normalLength).toFixed(4)),
    nz: Number((nz / normalLength).toFixed(4)),
  };
}

function sanitizeShotImpacts(values) {
  if (!Array.isArray(values)) return [];
  const result = [];
  for (const value of values.slice(0, 24)) {
    const impact = sanitizeImpact(value);
    if (impact) result.push(impact);
  }
  return result;
}

function sanitizeSkins(value) {
  const result = {};
  if (!value || typeof value !== 'object') return result;
  for (const type of ['rifle', 'revolver', 'sniper', 'shotgun', 'odin', 'knife', 'smoke', 'flash', 'medkit']) {
    const id = String(value[type] || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    if (id) result[type] = id;
  }
  return result;
}

function normalizedIp(ws) {
  let ip = String(ws?._socket?.remoteAddress || '');
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  if (ip === '::1') ip = '127.0.0.1';
  return ip;
}

function emptyDamageStats() {
  return { head: 0, body: 0, leg: 0, barrel: 0, total: 0 };
}

function createRoundStats() {
  return {
    outgoing: new Map(),
    incoming: new Map(),
    kills: [],
    deaths: [],
    assists: [],
    selfBarrelDamage: 0,
  };
}

function ensureRoundStats(client) {
  if (!client.roundStats) client.roundStats = createRoundStats();
  return client.roundStats;
}

function addDamageToInteraction(map, playerId, damageType, amount) {
  let stats = map.get(playerId);
  if (!stats) {
    stats = emptyDamageStats();
    map.set(playerId, stats);
  }
  const type = ['head', 'body', 'leg', 'barrel'].includes(damageType)
    ? damageType
    : 'body';
  const value = Math.max(0, Math.round(amount));
  stats[type] += value;
  stats.total += value;
}

function recordDamageInteraction(attacker, target, part, amount, weaponKey) {
  if (!attacker || !target) return;
  if (attacker.connected === false || target.connected === false) return;
  const damageType = weaponKey === 'barrel'
    ? 'barrel'
    : (['head', 'body', 'leg'].includes(part) ? part : 'body');
  if (attacker.id === target.id) {
    if (damageType === 'barrel') {
      ensureRoundStats(attacker).selfBarrelDamage += Math.max(0, Math.round(amount));
    }
    return;
  }
  addDamageToInteraction(ensureRoundStats(attacker).outgoing, target.id, damageType, amount);
  addDamageToInteraction(ensureRoundStats(target).incoming, attacker.id, damageType, amount);
}

function recordKillInteraction(room, attacker, target) {
  if (!room || !attacker || !target) return [];
  const attackerStats = ensureRoundStats(attacker);
  const targetStats = ensureRoundStats(target);
  attackerStats.kills.push(target.id);
  targetStats.deaths.push(attacker.id);
  const assistIds = [];
  if (attacker.team === target.team) return assistIds;

  for (const teammate of teamPlayers(room, attacker.team)) {
    if (!teammate || teammate.id === attacker.id) continue;
    const outgoing = ensureRoundStats(teammate).outgoing.get(target.id);
    if (!outgoing) continue;
    const damage = (outgoing.head || 0)
      + (outgoing.body || 0)
      + (outgoing.leg || 0)
      + (outgoing.barrel || 0);
    if (damage <= 0) continue;
    const stats = ensureRoundStats(teammate);
    if (!stats.assists.includes(target.id)) stats.assists.push(target.id);
    teammate.matchAssists = (teammate.matchAssists || 0) + 1;
    assistIds.push(teammate.id);
  }
  return assistIds;
}

function buildRoundReport(room, client) {
  const stats = ensureRoundStats(client);
  const interactionIds = new Set([
    ...stats.outgoing.keys(),
    ...stats.incoming.keys(),
    ...stats.kills,
    ...stats.deaths,
    ...stats.assists,
  ]);
  const interactions = [];

  for (const otherId of interactionIds) {
    if (otherId === client.id) continue;
    const other = clients.get(otherId);
    if (!other) continue;
    const outgoing = stats.outgoing.get(otherId) || emptyDamageStats();
    const incoming = stats.incoming.get(otherId) || emptyDamageStats();
    interactions.push({
      playerId: otherId,
      name: other.name,
      team: other.team,
      outgoing,
      incoming,
      killed: stats.kills.includes(otherId),
      killedBy: stats.deaths.includes(otherId),
      assisted: stats.assists.includes(otherId),
    });
  }

  interactions.sort((a, b) => (
    (b.outgoing.total + b.incoming.total) - (a.outgoing.total + a.incoming.total)
  ));
  return {
    round: room.round,
    playerId: client.id,
    playerName: client.name,
    team: client.team,
    selfBarrelDamage: stats.selfBarrelDamage || 0,
    interactions,
  };
}

function sendFfaDeathReport(room, victim, killer, mode = 'ffa') {
  if (!room || !victim || !killer || !victim.ws || victim.id === killer.id) return null;
  const stats = ensureRoundStats(victim);
  const report = {
    mode,
    playerId: victim.id,
    playerName: victim.name,
    team: mode,
    killerId: killer.id,
    killerName: killer.name,
    selfBarrelDamage: 0,
    interactions: [{
      playerId: killer.id,
      name: killer.name,
      team: mode,
      outgoing: stats.outgoing.get(killer.id) || emptyDamageStats(),
      incoming: stats.incoming.get(killer.id) || emptyDamageStats(),
      killed: stats.kills.includes(killer.id),
      killedBy: true,
      assisted: false,
    }],
  };
  send(victim.ws, { type: 'roundReport', trigger: 'death', report });
  return report;
}

function sendRoundReport(room, client, trigger) {
  if (!client || !client.ws) return null;
  const report = buildRoundReport(room, client);
  send(client.ws, { type: 'roundReport', trigger, report });
  return report;
}

function send(ws, message) {
  if (!ws || ws.readyState !== ws.OPEN) return;
  try {
    ws.send(JSON.stringify(message));
  } catch {}
}

function broadcastRoom(room, message, except = null) {
  let serialized = null;
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client || client === except || !client.ws || client.ws.readyState !== client.ws.OPEN) continue;
    if (serialized === null) serialized = JSON.stringify(message);
    try {
      client.ws.send(serialized);
    } catch {}
  }
}

function broadcastTeam(room, team, message, except = null) {
  let serialized = null;
  for (const client of teamPlayers(room, team)) {
    if (!client || client === except || !client.ws || client.ws.readyState !== client.ws.OPEN) continue;
    if (serialized === null) serialized = JSON.stringify(message);
    try {
      client.ws.send(serialized);
    } catch {}
  }
}

function broadcastMutationPairing(room, pairingId, message, except = null) {
  if (!room || !pairingId) return;
  let serialized = null;
  const outbound = message.pairingId === pairingId
    ? message
    : { ...message, pairingId };
  for (const id of room.memberIds) {
    const client = clients.get(id);
    const state = room.states.get(id);
    const eliminatedSpectator = !!room.mutation?.eliminated?.has(id);
    if (!client
        || client === except
        || !client.ws
        || client.ws.readyState !== client.ws.OPEN
        || (state?.pairingId !== pairingId && !eliminatedSpectator)) {
      continue;
    }
    if (serialized === null) serialized = JSON.stringify(outbound);
    try {
      client.ws.send(serialized);
    } catch {}
  }
}

function broadcastMutationHub(room, message, except = null) {
  if (!room || room.mode !== 'mutation') return;
  let serialized = null;
  for (const id of room.memberIds) {
    const client = clients.get(id);
    const state = room.states.get(id);
    if (!client
        || client === except
        || !client.ws
        || client.ws.readyState !== client.ws.OPEN
        || state?.mapId !== 'mutation_hub') {
      continue;
    }
    if (serialized === null) serialized = JSON.stringify(message);
    try {
      client.ws.send(serialized);
    } catch {}
  }
}

function voiceScopeFor(room) {
  if (room.phase === 'lobby' || room.phase === 'loading' || room.mode === 'survival') {
    return 'room';
  }
  if (room.mode === 'ffa' || room.mode === 'mutation') return 'room';
  return 'team';
}

function canHearVoice(room, first, second, scope = voiceScopeFor(room)) {
  if (!first || !second || first === second || first.isAI || second.isAI) return false;
  if (first.connected === false || second.connected === false) return false;
  return scope === 'room' || first.team === second.team;
}

function voiceParticipant(client) {
  return {
    id: client.id,
    name: client.name || '玩家',
    team: client.team,
    micEnabled: !!client.voiceMicEnabled,
    speaking: !!client.voiceMicEnabled && !!client.voiceSpeaking,
  };
}

function broadcastVoicePresence(room) {
  if (!room) return;
  const scope = voiceScopeFor(room);
  const speakers = connectedHumanPlayers(room).filter(client => client.voiceJoined);
  for (const recipient of connectedHumanPlayers(room)) {
    const participants = speakers
      .filter(client => canHearVoice(room, recipient, client, scope))
      .map(voiceParticipant);
    send(recipient.ws, {
      type: 'voicePresence',
      scope,
      participants,
    });
  }
}

function resetClientVoice(client) {
  if (!client) return;
  client.voiceJoined = false;
  client.voiceMicEnabled = false;
  client.voiceSpeaking = false;
  client.lastVoiceStateAt = 0;
}

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-5);
}

function publicPlayer(client) {
  return {
    id: client.id,
    name: client.name,
    team: client.team,
    ready: !!client.ready,
    isAI: !!client.isAI,
    connected: client.connected !== false,
    owner: client.roomId && rooms.get(client.roomId)?.ownerId === client.id,
    skins: client.skins || {},
  };
}

function roomLobby(room) {
  return {
    code: room.code,
    ownerId: room.ownerId,
    mapId: room.mapId,
    mode: room.mode || 'team',
    survival: room.survival ? {
      phase: room.survival.phase,
      wave: room.survival.wave,
      mapIndex: room.survival.mapIndex,
      mapId: room.survival.mapId,
    } : null,
    security: securityPublicState(room),
    phase: room.phase,
    players: Array.from(room.memberIds)
      .map(id => clients.get(id))
      .filter(Boolean)
      .map(publicPlayer),
  };
}

function defaultSecurityState() {
  return {
    powered: true,
    controllerId: null,
    cameraIndex: 0,
    yaw: SECURITY_CAMERA_YAWS[0],
    pitch: SECURITY_BASE_PITCH,
    lastPowerAt: 0,
  };
}

function ensureSecurityState(room) {
  if (!room.security) room.security = defaultSecurityState();
  return room.security;
}

function securityModeSupported(room) {
  return room && ['team', 'ffa', 'survival', 'mutation'].includes(room.mode || 'team');
}

function securityActiveMapId(room, clientId = null) {
  if (!room) return null;
  if (room.mode === 'survival') return room.survival?.mapId || null;
  if (room.mode === 'mutation') {
    return clientId ? room.states.get(clientId)?.mapId || null : null;
  }
  return room.mapId || null;
}

function securityPublicState(room, clientId = null) {
  if (!securityModeSupported(room)
      || securityActiveMapId(room, clientId) !== 'indoor_complex') {
    return null;
  }
  const security = ensureSecurityState(room);
  return {
    powered: security.powered,
    controllerId: security.controllerId,
    cameraIndex: security.cameraIndex,
    yaw: security.yaw,
    pitch: security.pitch,
  };
}

function broadcastSecurityState(room, except = null) {
  if (!securityModeSupported(room)) return;
  let serialized = null;
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client || client === except || !client.ws || client.ws.readyState !== client.ws.OPEN) {
      continue;
    }
    const security = securityPublicState(room, id);
    if (!security) continue;
    if (serialized === null) {
      serialized = JSON.stringify({ type: 'securityState', security });
    }
    try {
      client.ws.send(serialized);
    } catch {}
  }
}

function resetSecurityState(room, broadcast = true) {
  if (!securityModeSupported(room)) {
    room.security = null;
    return;
  }
  room.security = defaultSecurityState();
  if (broadcast) broadcastSecurityState(room);
}

function isSecurityAvailable(room, clientId = null) {
  if (!securityModeSupported(room)
      || securityActiveMapId(room, clientId) !== 'indoor_complex') {
    return false;
  }
  if (room.mode === 'team') return room.phase === 'prep' || room.phase === 'round';
  if (room.mode === 'ffa') return room.phase === 'prep' || room.phase === 'ffa';
  if (room.mode === 'survival') {
    return !!room.survival
      && ['prep', 'wave', 'portal'].includes(room.survival.phase);
  }
  if (room.mode === 'mutation') {
    return !!clientId
      && (room.phase === 'mutation_prep' || room.phase === 'mutation_duel')
      && !!mutationPairingForPlayer(room, clientId);
  }
  return false;
}

function releaseSecurityController(room, clientId, broadcast = true) {
  if (!room?.security || room.security.controllerId !== clientId) return false;
  room.security.controllerId = null;
  if (broadcast) broadcastSecurityState(room);
  return true;
}

function securityNear(state, point, radius) {
  if (!state || !Number.isFinite(state.x) || !Number.isFinite(state.z)) return false;
  return Math.hypot(state.x - point.x, state.z - point.z) <= radius;
}

function clearTeamVision(room) {
  if (room?.visionReports) room.visionReports.clear();
}

function aggregateTeamVision(room, now) {
  const result = { blue: [], red: [] };
  if (!room?.visionReports) return result;
  for (const [observerId, report] of Array.from(room.visionReports.entries())) {
    if (report.expiresAt <= now) {
      room.visionReports.delete(observerId);
      continue;
    }
    const observer = clients.get(observerId);
    if (!observer || observer.connected === false || observer.roomId !== room.code) continue;
    const observerState = room.states.get(observerId);
    if (!observerState?.alive) continue;
    const team = observer.team === 'red' ? 'red' : 'blue';
    const bucket = new Set(result[team]);
    for (const targetId of report.targets) {
      const target = clients.get(targetId);
      const targetState = room.states.get(targetId);
      if (!target || target.roomId !== room.code) continue;
      if (target.team === observer.team) continue;
      if (!targetState?.alive || targetState.downed) continue;
      bucket.add(targetId);
    }
    result[team] = Array.from(bucket);
  }
  return result;
}

function remapRoundInteractionId(room, oldId, newId) {
  const renameMapKey = map => {
    if (!map.has(oldId)) return;
    const previous = map.get(oldId);
    map.delete(oldId);
    const existing = map.get(newId);
    if (!existing) {
      map.set(newId, previous);
      return;
    }
    for (const key of ['head', 'body', 'leg', 'barrel', 'total']) {
      existing[key] += previous[key] || 0;
    }
  };

  for (const id of room.memberIds) {
    const member = clients.get(id);
    if (!member?.roundStats) continue;
    renameMapKey(member.roundStats.outgoing);
    renameMapKey(member.roundStats.incoming);
    member.roundStats.kills = member.roundStats.kills.map(id => id === oldId ? newId : id);
    member.roundStats.deaths = member.roundStats.deaths.map(id => id === oldId ? newId : id);
    member.roundStats.assists = (member.roundStats.assists || [])
      .map(id => id === oldId ? newId : id);
  }
}

function tryMatchReconnect(room, newClient) {
  if (!room.matchAllowedIps?.has(newClient.ip)) {
    return { ok: false, message: '比赛已经开始，只有本局玩家可以重连' };
  }

  const candidates = Array.from(room.memberIds)
    .map(id => clients.get(id))
    .filter(client => client && client.connected === false && client.ip === newClient.ip);
  if (candidates.length === 0) {
    return { ok: false, message: '该 IP 的本局座位当前已在线，不能重复加入' };
  }

  const oldClient = candidates.find(client => client.name === newClient.name)
    || candidates[0];
  const oldId = oldClient.id;
  const newId = newClient.id;
  const orderedIds = Array.from(room.memberIds).map(id => id === oldId ? newId : id);
  room.memberIds.clear();
  for (const id of orderedIds) room.memberIds.add(id);

  const state = room.states.get(oldId);
  if (state) {
    room.states.delete(oldId);
    room.states.set(newId, state);
  }
  clients.delete(oldId);
  clients.set(newId, newClient);

  newClient.roomId = room.code;
  newClient.team = oldClient.team;
  newClient.ready = false;
  newClient.matchKills = oldClient.matchKills || 0;
  newClient.matchDeaths = oldClient.matchDeaths || 0;
  newClient.matchAssists = oldClient.matchAssists || 0;
  newClient.matchDamage = oldClient.matchDamage || 0;
  newClient.ffaColor = oldClient.ffaColor || null;
  newClient.personalColor = oldClient.personalColor || null;
  newClient.teamNumber = oldClient.teamNumber ?? null;
  newClient.freeObserver = oldClient.freeObserver || null;
  newClient.survivalKills = oldClient.survivalKills || 0;
  newClient.survivalWaveKills = oldClient.survivalWaveKills || 0;
  newClient.survivalCoins = oldClient.survivalCoins || 0;
  newClient.survivalProfile = oldClient.survivalProfile || createSurvivalProfile(!!newClient.isAI);
  newClient.roundStats = oldClient.roundStats || createRoundStats();
  newClient.lastShotAt = oldClient.lastShotAt || 0;
  newClient.lastStateAt = oldClient.lastStateAt || 0;
  newClient.lastBarrelAt = oldClient.lastBarrelAt || 0;
  newClient._prevStateServerAt = oldClient._prevStateServerAt || 0;
  if (room.security?.controllerId === oldId) {
    room.security.controllerId = newId;
  }
  if (room.mutation) {
    const runtime = room.mutation.skills?.get(oldId);
    if (runtime) {
      room.mutation.skills.delete(oldId);
      room.mutation.skills.set(newId, runtime);
    }
    for (const pairing of room.mutation.pairings || []) {
      pairing.playerIds = pairing.playerIds.map(id => id === oldId ? newId : id);
      if (pairing.winnerId === oldId) pairing.winnerId = newId;
    }
    for (const map of [
      room.mutation.energy,
      room.mutation.byeCounts,
      room.mutation.lastOpponents,
      room.mutation.lastMaps,
    ]) {
      if (!map?.has(oldId)) continue;
      const value = map.get(oldId);
      map.delete(oldId);
      map.set(newId, value);
    }
    if (room.mutation.eliminated?.has(oldId)) {
      room.mutation.eliminated.delete(oldId);
      room.mutation.eliminated.add(newId);
    }
    if (room.mutation.byeId === oldId) room.mutation.byeId = newId;
  }
  remapRoundInteractionId(room, oldId, newId);

  send(newClient.ws, {
    type: 'reconnected',
    id: newId,
    room: roomLobby(room),
  });
  broadcastVoicePresence(room);
  if (room.survival) {
    sendSurvivalProfile(newClient);
    broadcastSurvivalState(room);
  }
  if (room.security) broadcastSecurityState(room);
  if (room.mode === 'mutation') sendMutationSkillState(room, newId);
  return { ok: true, oldId, newId };
}

function broadcastLobby(room) {
  broadcastRoom(room, { type: 'lobby', room: roomLobby(room) });
  broadcastVoicePresence(room);
}

function survivalPortalCenter(mapId) {
  return {
    x: 0,
    z: mapId === 'indoor_complex' ? -9.5 : 0,
  };
}

function isSurvivalAmmoDropWave(room, wave) {
  const survival = room.survival;
  if (!survival) return false;
  const mapsPerLoop = SURVIVAL_MAPS.length;
  const mapWaves = 5;
  const globalWave = Math.max(0, survival.endlessLoop || 0) * mapsPerLoop * mapWaves
    + Math.max(0, survival.mapIndex || 0) * mapWaves
    + Math.max(0, Number(wave) || 0);
  return globalWave % 10 === 3 || globalWave % 10 === 8;
}

function connectedHumanPlayers(room) {
  return Array.from(room.memberIds)
    .map(id => clients.get(id))
    .filter(client => client && !client.isAI && client.connected !== false);
}

function connectedSurvivalPlayers(room) {
  return Array.from(room.memberIds)
    .map(id => clients.get(id))
    .filter(client => client
      && client.connected !== false);
}

function activeSurvivalCombatPlayers(room) {
  return connectedSurvivalPlayers(room)
    .filter(client => !client.freeObserver?.enabled);
}

function removeAllAI(room) {
  for (const id of Array.from(room.memberIds)) {
    const member = clients.get(id);
    if (!member?.isAI) continue;
    room.memberIds.delete(id);
    room.states?.delete(id);
    clients.delete(id);
  }
}

function addAIClient(room, team) {
  const survival = room.mode === 'survival';
  const ffa = room.mode === 'ffa';
  const mutation = room.mode === 'mutation';
  const normalizedTeam = mutation
    ? 'mutation'
    : (ffa ? 'ffa' : (survival ? 'blue' : (team === 'red' ? 'red' : 'blue')));
  const count = (survival || ffa || mutation)
    ? room.memberIds.size
    : teamPlayers(room, normalizedTeam).length;
  const limit = (survival || ffa || mutation) ? MAX_FFA_PLAYERS : MAX_TEAM;
  if (count >= limit) return null;
  if (!room.nextAiNumber) {
    room.nextAiNumber = 1;
  }
  let number = room.nextAiNumber++;
  let id = `ai:${room.code}:${number}`;
  while (clients.has(id)) {
    number = room.nextAiNumber++;
    id = `ai:${room.code}:${number}`;
  }
  const aiClient = {
    id,
    ws: null,
    ip: null,
    isAI: true,
    connected: true,
    name: `电脑${number}`,
    roomId: room.code,
    team: normalizedTeam,
    ready: true,
    lastShotAt: 0,
    lastStateAt: 0,
    lastVisionAt: 0,
    lastBarrelAt: 0,
    matchKills: 0,
    matchDeaths: 0,
    matchAssists: 0,
    matchDamage: 0,
    survivalProfile: null,
    roundStats: createRoundStats(),
  };
  clients.set(id, aiClient);
  room.memberIds.add(id);
  return aiClient;
}

function buildSurvivalSummary(room) {
  const players = connectedSurvivalPlayers(room).map(client => ({
    id: client.id,
    name: client.name,
    kills: client.survivalWaveKills || 0,
    downed: !!room.states.get(client.id)?.downed,
  }));
  const totalKills = players.reduce((sum, player) => sum + player.kills, 0);
  const bestKills = players.length ? Math.max(...players.map(player => player.kills)) : 0;
  const worstKills = players.length ? Math.min(...players.map(player => player.kills)) : 0;
  const uniqueBest = players.filter(player => player.kills === bestKills).length === 1;
  const uniqueWorst = players.filter(player => player.kills === worstKills).length === 1;
  for (const player of players) {
    player.best = player.kills === bestKills;
    player.worst = player.kills === worstKills;
    player.bestLabel = player.best ? (uniqueBest ? '最佳玩家' : '并列最佳') : '';
    player.worstLabel = player.worst
      ? (uniqueWorst ? '最菜玩家' : '并列最菜')
      : '';
  }
  return {
    wave: room.survival?.wave || 0,
    totalKills,
    players,
  };
}

function resetSurvivalRoundState(room) {
  room.finalProjectileFx?.clear();
  let slot = 0;
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client) continue;
    const profile = ensureSurvivalProfile(client);
    const maxHp = survivalMaxHp(profile);
    client.survivalWaveKills = 0;
    client.survivalKills = client.survivalKills || 0;
    room.states.set(id, {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      height: 1.84,
      weapon: 'rifle',
      crouching: false,
      alive: true,
      downed: false,
      hp: maxHp,
      maxHp,
      armor: 50,
      spawnSlot: slot++,
      aimStage: 0,
      rescuingTargetId: null,
    });
    client.ready = !!client.isAI;
  }
}

function prepareSurvivalMapState(room) {
  let slot = 0;
  for (const id of room.memberIds) {
    const client = clients.get(id);
    const previous = room.states.get(id);
    if (!client) continue;
    room.states.set(id, {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      height: 1.84,
      weapon: previous?.weapon || 'rifle',
      crouching: false,
      alive: true,
      downed: false,
      hp: Math.max(1, Math.min(300, Number(previous?.hp) || 100)),
      maxHp: Math.max(100, Math.min(300, Number(previous?.maxHp) || 100)),
      armor: 50,
      spawnSlot: slot++,
      aimStage: 0,
      rescuingTargetId: null,
    });
  }
}

function broadcastSurvivalState(room) {
  const survival = room.survival;
  if (!survival) return;
  broadcastRoom(room, {
    type: 'survivalState',
    phase: survival.phase,
    wave: survival.wave,
    mapIndex: survival.mapIndex,
    mapId: survival.mapId,
    phaseRemain: Math.max(0, survival.phaseEnd - Date.now()),
    endlessMode: !!survival.endlessMode,
    endlessLoop: survival.endlessLoop || 0,
    portalReady: Array.from(survival.portalReady || []),
    portalRequired: connectedHumanPlayers(room).map(client => client.id),
  });
}

function reviveAllDowned(room, hp = SURVIVAL_REVIVE_HP) {
  for (const rescuerId of Array.from(room.survival?.activeRescues?.keys?.() || [])) {
    cancelSurvivalRescue(room, rescuerId, 'auto-revive');
  }
  for (const id of room.memberIds) {
    const client = clients.get(id);
    const state = room.states.get(id);
    if (!client || !state || !state.downed) continue;
    state.downed = false;
    state.alive = true;
    state.hp = hp;
    state.armor = Math.max(state.armor || 0, 0);
    broadcastRoom(room, {
      type: 'survivalPlayerRevived',
      playerId: id,
      hp,
      auto: true,
    });
  }
}

function checkSurvivalWipe(room) {
  if (room.mode !== 'survival' || room.phase !== 'survival') return false;
  if (room.survival?.phase === 'defeat' || room.survival?.phase === 'victory') return false;
  const connected = activeSurvivalCombatPlayers(room);
  if (connected.length === 0) return false;
  const allDown = connected.every(client => !!room.states.get(client.id)?.downed);
  if (!allDown) return false;

  room.survival.phase = 'defeat';
  room.survival.phaseEnd = Date.now();
  room.phase = 'matchEnd';
  broadcastRoom(room, { type: 'survivalEnd', victory: false });
  return true;
}

function finishSurvivalMapLoad(room, now) {
  const survival = room.survival;
  if (!survival || survival.phase !== 'mapLoading') return;
  const required = connectedHumanPlayers(room).map(client => client.id);
  if (required.length > 0 && !required.every(id => survival.mapReady.has(id))) return;

  survival.phase = 'prep';
  survival.wave = 0;
  survival.phaseEnd = now + SURVIVAL_PREP_MS;
  survival.portalReady.clear();
  survival.mapReady.clear();
  survival.zombies.clear();
  survival.deadZombies.clear();
  survival.activeHeals.clear();
  survival.activeRescues.clear();
  survival.activeAmmoDrop = null;
  prepareSurvivalMapState(room);
  resetSecurityState(room, false);
  broadcastRoom(room, {
    type: 'survivalMapLoaded',
    mapId: survival.mapId,
    mapIndex: survival.mapIndex,
  });
  broadcastSurvivalState(room);
}

function cancelSurvivalHeal(room, healerId, reason = 'cancelled') {
  const heal = room.survival?.activeHeals?.get(healerId);
  if (!heal) return;
  room.survival.activeHeals.delete(healerId);
  broadcastRoom(room, {
    type: heal.self ? 'survivalSelfHealCancel' : 'survivalHealCancel',
    healerId,
    targetId: heal.targetId,
    playerId: heal.self ? heal.targetId : undefined,
    reason,
  });
}

function processSurvivalHeals(room, now) {
  const survival = room.survival;
  if (!survival || !['prep', 'wave', 'portal'].includes(survival.phase)) return;
  for (const [healerId, heal] of Array.from(survival.activeHeals.entries())) {
    const healer = clients.get(healerId);
    const target = clients.get(heal.targetId);
    const healerState = room.states.get(healerId);
    const targetState = room.states.get(heal.targetId);
    if (!healer || !target || !healerState || !targetState
        || !healerState.alive || healerState.downed
        || !targetState.alive || targetState.downed) {
      cancelSurvivalHeal(room, healerId, 'invalid-target');
      continue;
    }
    const distance = heal.self ? 0 : Math.hypot(
      healerState.x - targetState.x,
      healerState.z - targetState.z
    );
    if (!heal.self && distance > SURVIVAL_HEAL_RANGE) {
      cancelSurvivalHeal(room, healerId, 'out-of-range');
      continue;
    }
    if (now < heal.endAt) continue;
    const healerProfile = ensureSurvivalProfile(healer);
    if (healerProfile.medkits <= 0) {
      cancelSurvivalHeal(room, healerId, 'no-medkit');
      continue;
    }
    const maxHp = Math.max(100, Number(targetState.maxHp) || 100);
    const before = targetState.hp;
    targetState.hp = Math.min(maxHp, targetState.hp + SURVIVAL_HEAL_AMOUNT);
    const healed = Math.max(0, Math.round(targetState.hp - before));
    healerProfile.medkits = Math.max(0, healerProfile.medkits - 1);
    survival.activeHeals.delete(healerId);
    sendSurvivalProfile(healer);
    broadcastRoom(room, {
      type: heal.self ? 'survivalSelfHealComplete' : 'survivalHealComplete',
      healerId,
      targetId: target.id,
      playerId: heal.self ? target.id : undefined,
      hp: targetState.hp,
      amount: healed,
    });
  }
}

function cancelSurvivalRescue(room, rescuerId, reason = 'cancelled') {
  const rescues = room.survival?.activeRescues;
  const rescue = rescues?.get(rescuerId);
  if (!rescue) return;
  rescues.delete(rescuerId);
  broadcastRoom(room, {
    type: 'survivalRescueCancel',
    rescuerId,
    targetId: rescue.targetId,
    reason,
  });
}

function processSurvivalRescue(room, now) {
  const survival = room.survival;
  const rescues = survival?.activeRescues;
  if (!survival || !rescues?.size) return;
  if (!['prep', 'wave', 'portal'].includes(survival.phase)) {
    for (const rescuerId of Array.from(rescues.keys())) {
      cancelSurvivalRescue(room, rescuerId, 'phase-ended');
    }
    return;
  }
  for (const [rescuerId, rescue] of Array.from(rescues.entries())) {
    const rescuerState = room.states.get(rescuerId);
    const targetState = room.states.get(rescue.targetId);
    if (!rescuerState?.alive || rescuerState.downed
        || !targetState?.downed) {
      cancelSurvivalRescue(room, rescuerId, 'invalid-target');
      continue;
    }
    const distance = Math.hypot(
      rescuerState.x - targetState.x,
      rescuerState.z - targetState.z
    );
    if (distance > SURVIVAL_REVIVE_RANGE + 0.35
        || Math.abs(rescuerState.y - targetState.y) > 1.4) {
      cancelSurvivalRescue(room, rescuerId, 'out-of-range');
      continue;
    }
    if (now < rescue.endAt) continue;
    targetState.downed = false;
    targetState.alive = true;
    targetState.hp = SURVIVAL_REVIVE_HP;
    rescues.delete(rescuerId);
    broadcastRoom(room, {
      type: 'survivalPlayerRevived',
      playerId: rescue.targetId,
      rescuerId,
      hp: SURVIVAL_REVIVE_HP,
    });
  }
}

function leaveRoom(client, notify = true) {
  const room = client.roomId ? rooms.get(client.roomId) : null;
  if (!room) return;
  const previousTeam = client.team;
  resetClientVoice(client);
  if (room.hubActivity) {
    let releasedBall = false;
    for (const ball of room.hubActivity.balls) {
      if (ball.ownerId === client.id) {
        resetMutationHubBall(ball, Date.now());
        releasedBall = true;
      }
    }
    room.hubActivity.stats.delete(client.id);
    if (releasedBall) {
      broadcastMutationHub(room, {
        type: 'mutationHubBallState',
        mapId: 'mutation_hub',
        balls: room.hubActivity.balls.map(mutationHubBallState),
      }, client);
    }
  }

  if (room.security?.controllerId === client.id) {
    room.security.controllerId = null;
    if (notify) broadcastSecurityState(room);
  }
  room.visionReports?.delete(client.id);
  const removedPingIds = Array.isArray(room.mapPings)
    ? room.mapPings.filter(ping => ping.ownerId === client.id).map(ping => ping.id)
    : [];
  if (Array.isArray(room.mapPings)) {
    room.mapPings = room.mapPings.filter(ping => ping.ownerId !== client.id);
  }
  room.memberIds.delete(client.id);
  room.states.delete(client.id);
  client.roomId = null;
  client.team = null;
  client.ready = false;
  if (room.hubActivity) broadcastMutationHubActivityState(room);

  const hasHumanMember = Array.from(room.memberIds)
    .some(id => !clients.get(id)?.isAI);
  if (!hasHumanMember) {
    removeAllAI(room);
    rooms.delete(room.code);
    return;
  }

  if (room.ownerId === client.id) {
    room.ownerId = room.memberIds.values().next().value;
  }

  if (notify) {
    if (previousTeam) {
      broadcastTeam(room, previousTeam, {
        type: 'mapPing',
        removedIds: removedPingIds,
      });
    }
    broadcastLobby(room);
    broadcastRoom(room, { type: 'roster', phase: room.phase, players: room.memberIds.size });
    checkElimination(room);
  }
}

function teamPlayers(room, team) {
  return Array.from(room.memberIds)
    .map(id => clients.get(id))
    .filter(client => client && client.team === team);
}

function mapPingBounds(mapId) {
  if (mapId === 'indoor_complex') return { halfX: 44, halfZ: 36 };
  if (mapId === 'medieval_manor') return { halfX: 48, halfZ: 38 };
  if (mapId === 'abandoned_factory') return { halfX: 37.6, halfZ: 33.6 };
  if (mapId === 'mutation_hub') return { halfX: 13, halfZ: 13 };
  if (mapId === 'desert') return { halfX: 80, halfZ: 80 };
  return { halfX: 26, halfZ: 26 };
}

function observerBounds(room, mapIdOverride = null) {
  const mapId = mapIdOverride || (room.mode === 'survival'
    ? room.survival?.mapId
    : room.mapId);
  const bounds = mapPingBounds(mapId);
  const maxY = mapId === 'desert' ? 20
    : mapId === 'indoor_complex' ? 12
      : mapId === 'medieval_manor' ? 18
        : mapId === 'abandoned_factory' ? 13.8
          : mapId === 'mutation_hub' ? 8 : 18;
  return { ...bounds, maxY };
}

function freeObserverPayload(state, enabled) {
  return {
    type: 'freeObserverState',
    enabled: !!enabled,
    x: Number(state?.x) || 0,
    y: Number(state?.y) || 0,
    z: Number(state?.z) || 0,
    yaw: Number(state?.yaw) || 0,
    pitch: Number(state?.pitch) || 0,
    hp: Number(state?.hp) || 0,
    armor: Number(state?.armor) || 0,
    alive: state?.alive !== false,
  };
}

function setFreeObserver(room, client, enabled) {
  const state = room.states.get(client.id);
  if (!state || room.phase === 'lobby' || room.phase === 'loading'
      || room.phase === 'matchEnd') {
    return false;
  }
  if (enabled) {
    if (client.freeObserver?.enabled && state.observer) return true;
    if (!state.alive || state.downed) return false;
    client.freeObserver = {
      enabled: true,
      gameplayState: {
        hp: state.hp, armor: state.armor,
        weapon: state.weapon, height: state.height,
        alive: state.alive,
      },
    };
    state.observer = true;
    state.aiming = false;
    state.aimStage = 0;
    state.reloadRemain = 0;
    state.boltRemain = 0;
    state.meleeRemain = 0;
    state.rescuingTargetId = null;
    cancelSurvivalHeal(room, client.id, 'free-observer');
    cancelSurvivalRescue(room, client.id, 'free-observer');
    for (const [rescuerId, rescue] of room.survival?.activeRescues || []) {
      if (rescue.targetId === client.id) {
        cancelSurvivalRescue(room, rescuerId, 'target-free-observer');
      }
    }
    if (room.security?.controllerId === client.id) {
      room.security.controllerId = null;
      broadcastSecurityState(room);
    }
    return true;
  }

  if (!client.freeObserver?.enabled) {
    state.observer = false;
    return true;
  }
  const saved = client.freeObserver.gameplayState;
  if (saved) Object.assign(state, saved);
  state.observer = false;
  state.aiming = false;
  state.aimStage = 0;
  state.positionReady = true;
  client.freeObserver = null;
  return true;
}

function aliveCount(room, team) {
  let alive = 0;
  for (const client of teamPlayers(room, team)) {
    if (client.connected === false) continue;
    const state = room.states.get(client.id);
    if (state && state.alive) alive++;
  }
  return alive;
}

function resetRound(room) {
  room.finalProjectileFx?.clear();
  if (Array.isArray(room.mapPings)) room.mapPings.length = 0;
  let blueSlot = 0;
  let redSlot = 0;
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client) continue;
    client.freeObserver = null;
    client.roundStats = createRoundStats();
    const slot = client.team === 'blue' ? blueSlot++ : redSlot++;
    const spawn = teamSpawn(room, client.team, slot);
    room.states.set(id, {
      x: spawn.x,
      y: 0,
      z: spawn.z,
      yaw: spawn.yaw,
      pitch: 0,
      height: 1.84,
      weapon: 'rifle',
      crouching: false,
      alive: true,
      hp: 100,
      armor: 50,
      spawnSlot: slot,
      spawnX: spawn.x,
      spawnZ: spawn.z,
      spawnYaw: spawn.yaw,
      positionReady: false,
    });
    client.ready = !!client.isAI;
  }
}

function beginPrep(room) {
  room.phase = 'prep';
  room.phaseEnd = Date.now() + PREP_MS;
  clearTeamVision(room);
  resetRound(room);
  resetSecurityState(room, true);
  broadcastRoom(room, {
    type: 'round',
    phase: 'prep',
    round: room.round,
    blueScore: room.blueScore,
    redScore: room.redScore,
    phaseMs: PREP_MS,
  });
}

function startSurvivalMatch(room) {
  if (!room.memberIds.size) return;
  const mapId = 'battlefield';
  const mapIndex = 0;
  let colorSlot = 0;
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client) continue;
    client.team = 'blue';
    client.survivalKills = 0;
    client.survivalWaveKills = 0;
    client.survivalCoins = 0;
    client.matchAssists = 0;
    client.personalColor = MULTIPLAYER_PLAYER_COLORS[
      colorSlot++ % MULTIPLAYER_PLAYER_COLORS.length
    ];
    client.teamNumber = null;
    client.freeObserver = null;
    client.survivalProfile = createSurvivalProfile(!!client.isAI);
  }
  room.phase = 'survival';
  room.security = null;
  room.matchId = crypto.randomUUID();
  room.matchStartedAt = Date.now();
  room.matchAllowedIps = new Set(
    Array.from(room.memberIds)
      .map(id => clients.get(id)?.ip)
      .filter(Boolean)
  );
  room.survival = {
    phase: 'prep',
    wave: 0,
    mapIndex,
    mapId,
    mapsCleared: 0,
    endlessMode: false,
    endlessLoop: 0,
    phaseEnd: Date.now() + SURVIVAL_PREP_MS,
    portalReady: new Set(),
    mapReady: new Set(),
    zombies: new Map(),
    deadZombies: new Set(),
    queueRemaining: 0,
    activeHeals: new Map(),
    activeRescues: new Map(),
    lastZombieDeath: null,
    lastAmmoDropKey: '',
    activeAmmoDrop: null,
  };
  resetSurvivalRoundState(room);
  broadcastRoom(room, {
    type: 'matchStart',
    mode: 'survival',
    mapId,
  });
  broadcastVoicePresence(room);
  for (const id of room.memberIds) {
    const member = clients.get(id);
    if (member) sendSurvivalProfile(member);
  }
  broadcastSurvivalState(room);
}

function beginLanLoading(room) {
  const players = connectedHumanPlayers(room);
  const progress = {};
  for (const player of players) progress[player.id] = 0;
  room.phase = 'loading';
  room.loading = {
    mapId: room.mode === 'survival'
      ? 'battlefield'
      : (room.mode === 'mutation' ? 'mutation_hub' : room.mapId),
    mode: room.mode || 'team',
    progress,
    startedAt: Date.now(),
    allDone: false,
    startAt: 0,
  };
  broadcastRoom(room, {
    type: 'lanLoadingStart',
    mapId: room.loading.mapId,
    mode: room.loading.mode,
    players: players.map(player => ({
      id: player.id,
      name: player.name,
      isSelf: false,
    })),
  });
}

function broadcastLanLoadingStatus(room) {
  if (!room.loading) return;
  broadcastRoom(room, {
    type: 'lanLoadingStatus',
    progress: { ...room.loading.progress },
  });
}

function tickLanLoading(room, now) {
  if (room.phase !== 'loading' || !room.loading) return false;
  const required = connectedHumanPlayers(room).map(client => client.id);
  for (const id of required) {
    if (room.loading.progress[id] === undefined) room.loading.progress[id] = 0;
  }
  const allLoaded = required.length > 0
    && required.every(id => room.loading.progress[id] >= 1);
  if (allLoaded && !room.loading.allDone) {
    room.loading.allDone = true;
    room.loading.startAt = now + 350;
    broadcastRoom(room, { type: 'lanLoadingAllComplete' });
  }
  if (room.loading.allDone && now >= room.loading.startAt) {
    room.loading = null;
    startMatch(room);
  }
  return true;
}

function startFfaMatch(room) {
  if (!room.memberIds.size) return;
  const now = Date.now();
  room.phase = 'prep';
  room.phaseEnd = now + PREP_MS;
  room.round = 1;
  room.blueScore = 0;
  room.redScore = 0;
  room.roundWinner = null;
  room.roundEndsAt = 0;
  room.security = null;
  room.survival = null;
  room.finalProjectileFx?.clear();
  if (Array.isArray(room.mapPings)) room.mapPings.length = 0;
  room.returnedIds.clear();
  room.matchId = crypto.randomUUID();
  room.matchStartedAt = now;
  room.matchAllowedIps = new Set(
    Array.from(room.memberIds)
      .map(id => clients.get(id)?.ip)
      .filter(Boolean)
  );
  room.ffa = {
    startedAt: 0,
    endsAt: 0,
    winnerId: null,
    finishReason: null,
    ended: false,
  };
  clearTeamVision(room);
  let slot = 0;
  let numberSlot = 0;
  const totalPlayers = room.memberIds.size;
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client) continue;
    client.matchKills = 0;
    client.matchDeaths = 0;
    client.matchAssists = 0;
    client.matchDamage = 0;
    client.team = 'ffa';
    client.ffaColor = 0xd54a3a;
    client.personalColor = 0xd54a3a;
    client.teamNumber = totalPlayers > 1 ? numberSlot++ : null;
    client.freeObserver = null;
    room.states.set(id, createFfaPlayerState(room, client, slot++, now));
  }
  broadcastRoom(room, {
    type: 'matchStart',
    mode: 'ffa',
    mapId: room.mapId,
  });
  broadcastVoicePresence(room);
  broadcastRoom(room, {
    type: 'ffaState',
    phase: 'prep',
    phaseRemain: PREP_MS,
    killTarget: FFA_KILL_TARGET,
  });
}

function mutationShuffle(values) {
  const list = values.slice();
  for (let i = list.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function mutationHubSpawn(slot) {
  const points = [
    [0, -4], [-3, -2.7], [3, -2.7], [-4.2, 0.4],
    [4.2, 0.4], [-3, 3], [3, 3], [0, 4.2],
    [-1.6, -1.2], [1.6, 1.3], [-1.6, 2.3], [1.6, -2.3],
  ];
  const point = points[Math.abs(Number(slot) || 0) % points.length];
  return { x: point[0], z: point[1], yaw: Math.atan2(-point[0], -point[1]) };
}

const MUTATION_HUB_BALL_RACKS = [
  { id: 'ball-a', x: 7.35, y: 0.28, z: -3 },
  { id: 'ball-b', x: 7.35, y: 0.28, z: 3 },
];
const MUTATION_HUB_HOOPS = [
  { x: 10.7, y: 3.05, z: -3 },
  { x: 10.7, y: 3.05, z: 3 },
];

function createMutationHubActivity() {
  return {
    stats: new Map(),
    balls: MUTATION_HUB_BALL_RACKS.map(rack => ({
      id: rack.id,
      x: rack.x,
      y: rack.y,
      z: rack.z,
      vx: 0,
      vy: 0,
      vz: 0,
      ownerId: null,
      throwerId: null,
      heldAt: 0,
      thrownAt: 0,
      resetAt: 0,
      scored: false,
      resetX: rack.x,
      resetY: rack.y,
      resetZ: rack.z,
    })),
    lastBallBroadcastAt: 0,
    lastBallTickAt: 0,
  };
}

function mutationHubStat(room, id) {
  const hub = room?.hubActivity;
  if (!hub || !id) return null;
  let stat = hub.stats.get(id);
  if (!stat) {
    stat = {
      targetBest: 0,
      targetHits: 0,
      targetBestCombo: 0,
      basketballScore: 0,
      basketballShots: 0,
      parkourBestMs: 0,
    };
    hub.stats.set(id, stat);
  }
  return stat;
}

function mutationHubLeaderboard(room, key, valueKey, reverse = true) {
  if (!room?.hubActivity) return [];
  const rows = [];
  for (const [id, stat] of room.hubActivity.stats) {
    const value = Number(stat?.[valueKey]) || 0;
    if (value <= 0) continue;
    const client = clients.get(id);
    if (!client || !room.memberIds.has(id)) continue;
    rows.push({ id, name: client.name || '玩家', value });
  }
  rows.sort((a, b) => reverse
    ? b.value - a.value
    : a.value - b.value);
  return rows.slice(0, 5);
}

function mutationHubPublicState(room, client) {
  const hub = room?.hubActivity;
  const mutation = room?.mutation;
  if (!hub || !mutation) return null;
  const selfStat = client ? mutationHubStat(room, client.id) : null;
  const pairings = mutation.pairings.map(pairing => ({
      pairingId: pairing.id,
      mapId: pairing.mapId,
      players: pairing.playerIds.map(id => {
        const member = clients.get(id);
        return {
          id,
          name: member?.name || '玩家',
          isAI: !!member?.isAI,
        };
      }),
      resolved: !!pairing.resolved,
      winnerId: pairing.resolved ? (pairing.winnerId || null) : null,
    }));
  return {
    type: 'mutationHubActivityState',
    mapId: 'mutation_hub',
    updatedAt: Date.now(),
    round: mutation.round,
    phase: mutation.phase,
    players: Array.from(room.memberIds)
      .map(id => {
        const member = clients.get(id);
        if (!member) return null;
        return {
          id,
          name: member.name || '玩家',
          isAI: !!member.isAI,
          energy: mutation.energy.get(id) ?? 0,
          wins: member.mutationWins || 0,
          eliminated: mutation.eliminated.has(id),
        };
      })
      .filter(Boolean),
    leaderboards: {
      target: mutationHubLeaderboard(room, 'targetBest', 'targetBest'),
      basketball: mutationHubLeaderboard(room, 'basketballScore', 'basketballScore'),
      parkour: mutationHubLeaderboard(room, 'parkourBestMs', 'parkourBestMs', false),
    },
    selfStat: selfStat ? { ...selfStat } : {
      targetBest: 0,
      targetHits: 0,
      targetBestCombo: 0,
      basketballScore: 0,
      basketballShots: 0,
      parkourBestMs: 0,
    },
    balls: hub.balls.map(ball => ({
      id: ball.id,
      x: Number(ball.x.toFixed(3)),
      y: Number(ball.y.toFixed(3)),
      z: Number(ball.z.toFixed(3)),
      ownerId: ball.ownerId || null,
    })),
    pairings,
  };
}

function broadcastMutationHubActivityState(room) {
  if (!room?.hubActivity || room.mode !== 'mutation') return;
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client?.ws) continue;
    const activity = mutationHubPublicState(room, client);
    if (activity) send(client.ws, activity);
  }
}

function resetMutationHubBall(ball, now) {
  ball.x = ball.resetX;
  ball.y = ball.resetY;
  ball.z = ball.resetZ;
  ball.vx = 0;
  ball.vy = 0;
  ball.vz = 0;
  ball.ownerId = null;
  ball.throwerId = null;
  ball.heldAt = 0;
  ball.thrownAt = 0;
  ball.resetAt = 0;
  ball.scored = false;
  ball.lastResetAt = now;
}

function mutationHubBallState(ball) {
  return {
    id: ball.id,
    x: Number(ball.x.toFixed(3)),
    y: Number(ball.y.toFixed(3)),
    z: Number(ball.z.toFixed(3)),
    vx: Number(ball.vx.toFixed(3)),
    vy: Number(ball.vy.toFixed(3)),
    vz: Number(ball.vz.toFixed(3)),
    ownerId: ball.ownerId || null,
  };
}

function updateMutationHubActivities(room, now) {
  const hub = room?.hubActivity;
  if (!hub || room.mode !== 'mutation' || !room.mutation || room.mutation.ended) return;
  const lastTick = hub.lastBallTickAt || now;
  const dt = Math.min(0.05, Math.max(0, (now - lastTick) / 1000));
  hub.lastBallTickAt = now;
  let changed = false;

  for (const ball of hub.balls) {
    if (ball.ownerId) continue;
    if (ball.resetAt && now >= ball.resetAt) {
      resetMutationHubBall(ball, now);
      changed = true;
      continue;
    }
    if (dt <= 0) continue;
    const prevY = ball.y;
    if (ball.vx || ball.vy || ball.vz || ball.y > 0.281) {
      changed = true;
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      ball.z += ball.vz * dt;
      ball.vy -= 11.5 * dt;

      if (ball.y <= 0.14) {
        ball.y = 0.14;
        if (ball.vy < -1.15) {
          ball.vy = Math.abs(ball.vy) * 0.34;
          ball.vx *= 0.78;
          ball.vz *= 0.78;
        } else {
          ball.vy = 0;
          ball.vx *= Math.exp(-5 * dt);
          ball.vz *= Math.exp(-5 * dt);
          if (Math.hypot(ball.vx, ball.vz) < 0.22) {
            ball.vx = 0;
            ball.vz = 0;
            if (!ball.scored && !ball.resetAt) ball.resetAt = now + 2200;
          }
        }
      }
      if (ball.x > 12.02 && ball.vx > 0) {
        ball.x = 12.02;
        ball.vx = -Math.abs(ball.vx) * 0.52;
      }
      if (Math.abs(ball.x) > 12.5) {
        ball.x = Math.sign(ball.x) * 12.5;
        ball.vx *= -0.45;
      }
      if (Math.abs(ball.z) > 12.5) {
        ball.z = Math.sign(ball.z) * 12.5;
        ball.vz *= -0.45;
      }

      if (!ball.scored && ball.vy < 0 && prevY > 3.05 && ball.y <= 3.05) {
        const hoop = MUTATION_HUB_HOOPS.find(item => (
          Math.hypot(ball.x - item.x, ball.z - item.z) <= 0.42
        ));
        if (hoop) {
          ball.scored = true;
          ball.resetAt = now + 1350;
          const thrower = clients.get(ball.throwerId);
          if (thrower && room.memberIds.has(thrower.id)) {
            const stat = mutationHubStat(room, thrower.id);
            stat.basketballScore += 2;
            stat.basketballShots += 1;
            broadcastMutationHub(room, {
              type: 'mutationHubBasketScore',
              playerId: thrower.id,
              name: thrower.name || '玩家',
              points: 2,
              score: stat.basketballScore,
            });
            broadcastMutationHubActivityState(room);
          }
        }
      }
      if (ball.thrownAt && now - ball.thrownAt > 10000 && !ball.resetAt) {
        ball.resetAt = now;
      }
    }
  }

  if (changed && now - (hub.lastBallBroadcastAt || 0) >= 50) {
    hub.lastBallBroadcastAt = now;
    broadcastMutationHub(room, {
      type: 'mutationHubBallState',
      mapId: 'mutation_hub',
      balls: hub.balls.map(mutationHubBallState),
    });
  }
}

function mutationDuelSpawn(mapId, side) {
  const spawns = TEAM_MAP_SPAWNS[mapId] || TEAM_MAP_SPAWNS.battlefield;
  const spawn = side === 'red' ? spawns.red : spawns.blue;
  return { x: spawn.x, z: spawn.z, yaw: spawn.yaw };
}

function createMutationPlayerState(mapId, spawn) {
  return {
    x: spawn.x,
    y: 0,
    z: spawn.z,
    yaw: spawn.yaw,
    pitch: 0,
    height: 1.84,
    weapon: 'rifle',
    crouching: false,
    alive: true,
    downed: false,
    hp: 100,
    maxHp: 100,
    armor: 50,
    respawnAt: 0,
    invulnUntil: 0,
    spawnX: spawn.x,
    spawnY: 0,
    spawnZ: spawn.z,
    spawnYaw: spawn.yaw,
    positionReady: true,
    mapId,
    pairingId: null,
  };
}

function createMutationSkillRuntime(options = {}) {
  const offeredSkillIds = Array.isArray(options.offeredSkillIds)
    ? options.offeredSkillIds.filter(id => MUTATION_SKILL_IDS.includes(id)).slice(0, 3)
    : [];
  const skillId = offeredSkillIds.includes(options.skillId)
    ? options.skillId
    : null;
  return {
    offeredSkillIds,
    skillId,
    selectionOpen: options.selectionOpen !== false,
    used: false,
    state: 'idle',
    stateEndsAt: 0,
    arenaLocked: false,
    mark: null,
    waitEndsAt: 0,
    reviveEndsAt: 0,
    windowEndsAt: 0,
    autoActivateAt: 0,
    attackerId: null,
    weapon: 'rifle',
    part: 'body',
    aimEndsAt: 0,
    target: null,
    strikeStartsAt: 0,
    strikeEndsAt: 0,
    nextStrikeAt: 0,
    strikeId: null,
    omenEndsAt: 0,
    omenOrigin: null,
    omenTarget: null,
    shadowHp: 0,
    shadowMaxHp: 0,
  };
}

function mutationAssignedOffers(index) {
  const forcedOffers = String(process.env.MUTATION_SKILL_OFFER_ORDER || '')
    .split(',')
    .map(value => value.trim())
    .filter(value => MUTATION_SKILL_IDS.includes(value));
  if (forcedOffers.length >= 3) {
    const offset = (index * 3) % forcedOffers.length;
    return Array.from({ length: 3 }, (_, i) => forcedOffers[(offset + i) % forcedOffers.length]);
  }
  const forcedSkill = String(process.env.MUTATION_SKILL_ORDER || '')
    .split(',')
    .map(value => value.trim())
    .filter(value => MUTATION_SKILL_IDS.includes(value));
  if (forcedSkill.length > 0) {
    const desired = forcedSkill[index % forcedSkill.length];
    const extras = MUTATION_SKILL_IDS.filter(id => id !== desired);
    const start = index % extras.length;
    return [
      desired,
      extras[start],
      extras[(start + 1) % extras.length],
    ];
  }
  return mutationShuffle(MUTATION_SKILL_IDS).slice(0, 3);
}

function mutationRandomChoice(values) {
  if (!Array.isArray(values) || values.length === 0) return null;
  return values[crypto.randomInt(0, values.length)] || null;
}

function mutationSkillRuntime(room, id) {
  return room?.mutation?.skills?.get(id) || null;
}

function mutationSkillPairingFor(room, id) {
  return room?.mutation?.pairings?.find(pairing => (
    !pairing.resolved && pairing.playerIds.includes(id)
  )) || null;
}

function mutationSkillPairingActive(pairing) {
  return !!pairing?.skillDuel || (Array.isArray(pairing?.skillCarpets)
    && pairing.skillCarpets.length > 0);
}

function mutationSkillArenaSpawn(side) {
  return side === 'target'
    ? { x: 0, y: 0, z: -18, yaw: Math.PI }
    : { x: 0, y: 0, z: 18, yaw: 0 };
}

function mutationSkillRemain(room, id, now = Date.now()) {
  const runtime = mutationSkillRuntime(room, id);
  if (!runtime) return 0;
  if (runtime.state === 'phoenixMark') return Math.max(0, runtime.stateEndsAt - now);
  if (runtime.state === 'phoenixReturnLock') return Math.max(0, runtime.stateEndsAt - now);
  if (runtime.state === 'cloveWait') return Math.max(0, runtime.waitEndsAt - now);
  if (runtime.state === 'cloveRevive') return Math.max(0, runtime.reviveEndsAt - now);
  if (runtime.state === 'cloveAlive') return Math.max(0, runtime.windowEndsAt - now);
  if (runtime.state === 'brimstoneAim' || runtime.state === 'omenAim') {
    return Math.max(0, runtime.aimEndsAt - now);
  }
  if (runtime.state === 'brimstoneStrike') return Math.max(0, runtime.strikeEndsAt - now);
  if (runtime.state === 'omenShift') return Math.max(0, runtime.omenEndsAt - now);
  return 0;
}

function mutationSkillStatePayload(room, id, now = Date.now()) {
  const runtime = mutationSkillRuntime(room, id);
  if (!runtime) return null;
  const pairing = mutationSkillPairingFor(room, id);
  const duel = pairing?.skillDuel || null;
  return {
    type: 'mutationSkillState',
    round: room.mutation?.round || 0,
    offeredSkillIds: Array.isArray(runtime.offeredSkillIds)
      ? runtime.offeredSkillIds.slice()
      : [],
    selectionOpen: !!room.mutation?.selectionOpen && !!runtime.selectionOpen,
    skillId: runtime.skillId,
    name: MUTATION_SKILL_NAMES[runtime.skillId] || runtime.skillId,
    used: !!runtime.used,
    state: runtime.state || 'idle',
    actionPolicy: mutationSkillActionPolicy(room, id),
    remainMs: mutationSkillRemain(room, id, now),
    blockedByArena: !!duel,
    arenaLocked: !!runtime.arenaLocked,
    arenaWallsRemain: duel?.phase === 'fight'
      ? Math.max(0, (duel.wallsUntil || 0) - now)
      : 0,
    arenaRemain: duel?.phase === 'fight'
      ? Math.max(0, (duel.endsAt || 0) - now)
      : 0,
    target: runtime.target ? { ...runtime.target } : null,
    shadowHp: Math.max(0, Number(runtime.shadowHp) || 0),
    shadowMaxHp: Math.max(0, Number(runtime.shadowMaxHp) || 0),
  };
}

function sendMutationSkillState(room, id) {
  const client = clients.get(id);
  if (!client?.ws || client.isAI) return;
  const payload = mutationSkillStatePayload(room, id);
  if (payload) send(client.ws, payload);
}

function sendMutationArenaMessage(room, pairing, type, extra = {}) {
  const duel = pairing?.skillDuel;
  if (!duel) return;
  const now = Date.now();
  for (const id of pairing.playerIds) {
    const client = clients.get(id);
    if (!client?.ws || client.isAI) continue;
    const isActor = id === duel.actorId;
    const spawn = mutationSkillArenaSpawn(isActor ? 'actor' : 'target');
    const opponentId = pairing.playerIds.find(playerId => playerId !== id) || null;
    send(client.ws, {
      type,
      pairingId: pairing.id,
      mapId: extra.mapId || MUTATION_SKILL_ARENA_MAP,
      originalMapId: pairing.mapId,
      spawn: extra.spawn || spawn,
      opponentId,
      opponentName: clients.get(opponentId)?.name || '玩家',
      isActor,
      serverTime: now,
      wallsRemain: duel.wallsUntil ? Math.max(0, duel.wallsUntil - now) : 0,
      duelRemain: duel.endsAt ? Math.max(0, duel.endsAt - now) : 0,
      ...extra,
    });
  }
}

function broadcastMutationSkillStates(room) {
  if (!room?.mutation) return;
  for (const id of room.memberIds) sendMutationSkillState(room, id);
}

function resetMutationSkillsForRound(room) {
  const mutation = room.mutation;
  if (!mutation) return;
  const memberIds = Array.from(room.memberIds);
  for (const id of room.memberIds) {
    const previous = mutation.skills?.get(id);
    const offeredSkillIds = Array.isArray(previous?.offeredSkillIds)
      && previous.offeredSkillIds.length === 3
      ? previous.offeredSkillIds.slice()
      : mutationAssignedOffers(memberIds.indexOf(id));
    if (!mutation.skills) mutation.skills = new Map();
    mutation.skills.set(id, createMutationSkillRuntime({
      offeredSkillIds,
      skillId: previous?.skillId || null,
      selectionOpen: mutation.selectionOpen !== false,
    }));
  }
  for (const pairing of mutation.pairings || []) {
    pairing.skillDuel = null;
    pairing.skillCarpets = [];
  }
}

function finalizeMutationSkillSelections(room) {
  const mutation = room?.mutation;
  if (!mutation || mutation.selectionFinalized) return;
  mutation.selectionOpen = false;
  mutation.selectionFinalized = true;
  for (const id of room.memberIds) {
    const runtime = mutationSkillRuntime(room, id);
    if (!runtime) continue;
    runtime.selectionOpen = false;
    if (!runtime.skillId) {
      const forcedTestSkill = String(process.env.MUTATION_SKILL_ORDER || '').trim()
        ? runtime.offeredSkillIds[0]
        : null;
      runtime.skillId = forcedTestSkill || mutationRandomChoice(runtime.offeredSkillIds);
      runtime.autoSelected = true;
    }
    sendMutationSkillState(room, id);
  }
}

function mutationSelectSkill(room, id, skillId) {
  const mutation = room?.mutation;
  if (!mutation || mutation.ended || room.mode !== 'mutation'
      || room.phase !== 'mutation_hub'
      || !mutation.selectionOpen || mutation.selectionFinalized) return false;
  const runtime = mutationSkillRuntime(room, id);
  if (!runtime || !runtime.selectionOpen
      || !runtime.offeredSkillIds.includes(skillId)) return false;
  runtime.skillId = skillId;
  runtime.autoSelected = false;
  sendMutationSkillState(room, id);
  return true;
}

function clearMutationSkillForPairing(room, pairing) {
  if (!pairing) return;
  pairing.skillDuel = null;
  pairing.skillCarpets = [];
  for (const id of pairing.playerIds || []) {
    const runtime = mutationSkillRuntime(room, id);
    if (!runtime) continue;
    runtime.state = 'idle';
    runtime.stateEndsAt = 0;
    runtime.arenaLocked = false;
    runtime.mark = null;
    runtime.waitEndsAt = 0;
    runtime.reviveEndsAt = 0;
    runtime.windowEndsAt = 0;
    runtime.autoActivateAt = 0;
    runtime.attackerId = null;
    runtime.aimEndsAt = 0;
    runtime.target = null;
    runtime.strikeStartsAt = 0;
    runtime.strikeEndsAt = 0;
    runtime.nextStrikeAt = 0;
    runtime.strikeId = null;
    runtime.omenEndsAt = 0;
    runtime.omenOrigin = null;
    runtime.omenTarget = null;
    runtime.shadowHp = 0;
    runtime.shadowMaxHp = 0;
  }
}

function mutationSkillBlocksMovement(room, id) {
  return !mutationSkillActionPolicy(room, id).canMove;
}

function mutationSkillBlocksCombat(room, id) {
  return !mutationSkillActionPolicy(room, id).canUseWeapons;
}

function mutationSkillBlocksThrowables(room, id) {
  return !mutationSkillActionPolicy(room, id).canUseThrowables;
}

function mutationSkillTargetable(room, id) {
  return mutationSkillActionPolicy(room, id).targetable;
}

function mutationSkillActionPolicy(room, id) {
  const policy = {
    canMove: true,
    canUseWeapons: true,
    canUseThrowables: true,
    targetable: true,
  };
  if (room?.mode !== 'mutation' || !room.mutation) return policy;
  const runtime = mutationSkillRuntime(room, id);
  if (!runtime) return { ...policy, targetable: false };
  const pairing = mutationSkillPairingFor(room, id);
  if (pairing?.skillDuel) {
    policy.canUseThrowables = false;
    if (pairing.skillDuel.phase === 'transition') {
      policy.canMove = false;
      policy.canUseWeapons = false;
      policy.targetable = false;
    }
  }
  if (runtime.state === 'cloveWait') {
    policy.canMove = false;
    policy.canUseWeapons = false;
    policy.canUseThrowables = false;
    policy.targetable = false;
  } else if (runtime.state === 'cloveRevive') {
    policy.canUseWeapons = false;
    policy.canUseThrowables = false;
    policy.targetable = false;
  } else if (runtime.state === 'phoenixReturnLock') {
    policy.canMove = false;
    policy.canUseWeapons = false;
    policy.canUseThrowables = false;
  } else if (runtime.state === 'brimstoneAim' || runtime.state === 'omenAim') {
    policy.canMove = false;
    policy.canUseWeapons = false;
    policy.canUseThrowables = false;
  } else if (runtime.state === 'omenShift') {
    policy.canMove = false;
    policy.canUseWeapons = false;
    policy.canUseThrowables = false;
    policy.targetable = false;
  }
  return policy;
}

function broadcastMutationSkillEffect(room, pairing, kind, payload = {}) {
  if (!pairing) return;
  const now = Date.now();
  broadcastMutationPairing(room, pairing.id, {
    type: 'mutationSkillEffect',
    kind,
    serverTime: now,
    ...payload,
  });
}

function mutationPhoenixReturn(room, id, reason = 'expired') {
  const runtime = mutationSkillRuntime(room, id);
  const state = room.states.get(id);
  const pairing = mutationSkillPairingFor(room, id);
  if (!runtime || runtime.state !== 'phoenixMark' || !runtime.mark || !state) return false;
  const mark = runtime.mark;
  const now = Date.now();
  Object.assign(state, {
    x: mark.x,
    y: mark.y,
    z: mark.z,
    hp: state.maxHp || 100,
    armor: mark.armor,
    aiming: false,
    aimStage: 0,
  });
  runtime.state = MUTATION_SKILL_PHOENIX_RETURN_LOCK_MS > 0
    ? 'phoenixReturnLock'
    : 'idle';
  runtime.stateEndsAt = MUTATION_SKILL_PHOENIX_RETURN_LOCK_MS > 0
    ? now + MUTATION_SKILL_PHOENIX_RETURN_LOCK_MS
    : 0;
  runtime.mark = null;
  runtime.used = true;
  broadcastMutationSkillEffect(room, pairing, 'phoenixReturn', {
    playerId: id,
    reason,
    x: mark.x,
    y: mark.y,
    z: mark.z,
    hp: state.hp,
    armor: state.armor,
    returnLockMs: MUTATION_SKILL_PHOENIX_RETURN_LOCK_MS,
  });
  sendMutationSkillState(room, id);
  return true;
}

function mutationClearCombatState(state) {
  if (!state) return;
  state.aiming = false;
  state.aimStage = 0;
  state.reloadRemain = 0;
  state.boltRemain = 0;
  state.meleeRemain = 0;
  state.meleeHeavy = false;
}

function mutationCloveActivate(room, id) {
  const runtime = mutationSkillRuntime(room, id);
  const pairing = mutationSkillPairingFor(room, id);
  if (!runtime || runtime.state !== 'cloveWait' || !pairing) return false;
  const now = Date.now();
  runtime.used = true;
  runtime.state = 'cloveRevive';
  mutationClearCombatState(room.states.get(id));
  runtime.waitEndsAt = 0;
  runtime.reviveEndsAt = now + MUTATION_SKILL_CLOVE_REVIVE_MS;
  broadcastMutationSkillEffect(room, pairing, 'cloveReviveStart', {
    playerId: id,
    remainMs: MUTATION_SKILL_CLOVE_REVIVE_MS,
  });
  sendMutationSkillState(room, id);
  return true;
}

function mutationCloveFinishRevive(room, id) {
  const runtime = mutationSkillRuntime(room, id);
  const state = room.states.get(id);
  const pairing = mutationSkillPairingFor(room, id);
  if (!runtime || runtime.state !== 'cloveRevive' || !state || !pairing) return false;
  const now = Date.now();
  runtime.state = 'cloveAlive';
  runtime.reviveEndsAt = 0;
  runtime.windowEndsAt = now + MUTATION_SKILL_CLOVE_WINDOW_MS;
  Object.assign(state, {
    hp: state.maxHp || 100,
    armor: 0,
    alive: true,
    downed: false,
    aiming: false,
    aimStage: 0,
  });
  broadcastMutationSkillEffect(room, pairing, 'cloveReviveComplete', {
    playerId: id,
    remainMs: MUTATION_SKILL_CLOVE_WINDOW_MS,
    x: state.x,
    y: state.y,
    z: state.z,
  });
  sendMutationSkillState(room, id);
  return true;
}

function mutationBeginCloveWait(room, target, attacker, pairing, weaponKey, part) {
  const runtime = mutationSkillRuntime(room, target.id);
  const state = room.states.get(target.id);
  if (!runtime || !state || runtime.used || runtime.state !== 'idle') return false;
  const now = Date.now();
  runtime.state = 'cloveWait';
  runtime.waitEndsAt = now + MUTATION_SKILL_CLOVE_WAIT_MS;
  runtime.attackerId = attacker && attacker.id !== target.id
    ? attacker.id
    : pairing.playerIds.find(id => id !== target.id) || null;
  runtime.weapon = weaponKey || 'rifle';
  runtime.part = part || 'body';
  runtime.autoActivateAt = target.isAI ? now + 300 : 0;
  Object.assign(state, {
    hp: 0,
    aiming: false,
    aimStage: 0,
    alive: true,
  });
  mutationClearCombatState(state);
  broadcastMutationSkillEffect(room, pairing, 'cloveWait', {
    playerId: target.id,
    attackerId: runtime.attackerId,
    remainMs: MUTATION_SKILL_CLOVE_WAIT_MS,
  });
  sendMutationSkillState(room, target.id);
  return true;
}

function mutationCompleteCloveWindow(room, attackerId) {
  const runtime = mutationSkillRuntime(room, attackerId);
  if (!runtime || runtime.state !== 'cloveAlive') return;
  runtime.state = 'idle';
  runtime.windowEndsAt = 0;
  runtime.used = true;
  sendMutationSkillState(room, attackerId);
}

function mutationFinalizeKill(room, pairing, target, attacker, weaponKey, part) {
  if (!pairing || pairing.resolved || !target) return;
  const targetState = room.states.get(target.id);
  if (!targetState || !targetState.alive) return;
  const targetRuntime = mutationSkillRuntime(room, target.id);
  if (targetRuntime) {
    targetRuntime.state = 'idle';
    targetRuntime.stateEndsAt = 0;
    targetRuntime.waitEndsAt = 0;
    targetRuntime.reviveEndsAt = 0;
    targetRuntime.windowEndsAt = 0;
    targetRuntime.arenaLocked = false;
  }
  targetState.alive = false;
  targetState.hp = 0;
  targetState.aiming = false;
  targetState.aimStage = 0;
  releaseSecurityController(room, target.id);
  if (attacker && attacker.id !== target.id) {
    attacker.matchKills = (attacker.matchKills || 0) + 1;
    mutationCompleteCloveWindow(room, attacker.id);
  }
  target.matchDeaths = (target.matchDeaths || 0) + 1;
  const killMessage = {
    type: 'kill',
    attackerId: attacker?.id || null,
    targetId: target.id,
    attackerName: attacker?.name || '玩家',
    targetName: target.name || '玩家',
    attackerTeam: 'mutation',
    targetTeam: 'mutation',
    weapon: weaponKey || 'rifle',
    headshot: part === 'head',
    assistIds: [],
    ffa: true,
    mutation: true,
  };
  broadcastMutationPairing(room, pairing.id, killMessage);
  if (attacker) sendFfaDeathReport(room, target, attacker, 'mutation');
  resolveMutationPairing(room, pairing, attacker?.id || null, 'kill');
  checkMutationRoundResolved(room);
}

function mutationTryInterceptLethal(room, attacker, target, pairing, weaponKey, part) {
  const runtime = mutationSkillRuntime(room, target.id);
  const state = room.states.get(target.id);
  if (!runtime || !state || !pairing || mutationSkillPairingActive(pairing)) return false;
  if (runtime.state === 'phoenixMark') {
    mutationPhoenixReturn(room, target.id, 'lethal');
    return true;
  }
  if (runtime.skillId === 'clove'
      && !runtime.used
      && runtime.state === 'idle'
      && state.mapId === pairing.mapId) {
    return mutationBeginCloveWait(room, target, attacker, pairing, weaponKey, part);
  }
  return false;
}

function mutationLaunchIsoCarpet(room, id, yawOverride = null) {
  const runtime = mutationSkillRuntime(room, id);
  const state = room.states.get(id);
  const pairing = mutationSkillPairingFor(room, id);
  if (!runtime || !state || !pairing || runtime.used || runtime.state !== 'idle'
      || pairing.skillDuel) return false;
  const now = Date.now();
  const yaw = Number.isFinite(Number(yawOverride)) ? Number(yawOverride) : Number(state.yaw) || 0;
  const carpet = {
    id: crypto.randomUUID(),
    ownerId: id,
    targetId: pairing.playerIds.find(playerId => playerId !== id) || null,
    mapId: pairing.mapId,
    x: state.x,
    y: state.y,
    z: state.z,
    dx: -Math.sin(yaw),
    dz: -Math.cos(yaw),
    yaw,
    length: MUTATION_SKILL_ISO_RANGE,
    width: MUTATION_SKILL_ISO_WIDTH,
    speed: MUTATION_SKILL_ISO_SPEED,
    startedAt: now,
    revealed: 0,
  };
  if (!Array.isArray(pairing.skillCarpets)) pairing.skillCarpets = [];
  pairing.skillCarpets.push(carpet);
  runtime.used = true;
  runtime.state = 'isoCarpet';
  broadcastMutationSkillEffect(room, pairing, 'isoCarpetStart', {
    playerId: id,
    carpetId: carpet.id,
    x: carpet.x,
    y: carpet.y,
    z: carpet.z,
    yaw,
    range: MUTATION_SKILL_ISO_RANGE,
    width: MUTATION_SKILL_ISO_WIDTH,
    speed: MUTATION_SKILL_ISO_SPEED,
    durationMs: Math.round(MUTATION_SKILL_ISO_RANGE / MUTATION_SKILL_ISO_SPEED * 1000),
  });
  sendMutationSkillState(room, id);
  return true;
}

function mutationUseSkill(room, id, options = {}) {
  if (!room || room.mode !== 'mutation' || !room.mutation
      || room.phase !== 'mutation_duel' || room.mutation.ended) return false;
  const state = room.states.get(id);
  const runtime = mutationSkillRuntime(room, id);
  const pairing = mutationSkillPairingFor(room, id);
  if (!state || !runtime || !pairing || pairing.resolved || !state.alive
      || state.mapId !== pairing.mapId || pairing.skillDuel
      || room.mutation.selectionOpen || !runtime.skillId) return false;
  if (runtime.arenaLocked) return false;
  if (runtime.skillId === 'clove') {
    if (runtime.state === 'cloveWait') return mutationCloveActivate(room, id);
    if (runtime.state === 'cloveRevive') return mutationCloveFinishRevive(room, id);
    return false;
  }
  if (runtime.skillId === 'omen' && runtime.state === 'omenShift') {
    return mutationCancelOmenShift(room, id, 'manual');
  }
  if (runtime.used || runtime.state !== 'idle') return false;
  if (runtime.skillId === 'phoenix') {
    const now = Date.now();
    runtime.used = true;
    runtime.state = 'phoenixMark';
    runtime.stateEndsAt = now + MUTATION_SKILL_PHOENIX_MS;
    runtime.mark = {
      mapId: pairing.mapId,
      x: state.x,
      y: state.y,
      z: state.z,
      armor: Math.max(0, Number(state.armor) || 0),
    };
    broadcastMutationSkillEffect(room, pairing, 'phoenixMark', {
      playerId: id,
      x: state.x,
      y: state.y,
      z: state.z,
      durationMs: MUTATION_SKILL_PHOENIX_MS,
    });
    sendMutationSkillState(room, id);
    return true;
  }
  if (runtime.skillId === 'iso') {
    return mutationLaunchIsoCarpet(room, id, options.yaw);
  }
  if (runtime.skillId === 'brimstone' || runtime.skillId === 'omen') {
    return mutationBeginSkillAim(room, id, runtime.skillId);
  }
  return false;
}

function mutationBeginSkillAim(room, id, skillId) {
  const runtime = mutationSkillRuntime(room, id);
  const pairing = mutationSkillPairingFor(room, id);
  if (!runtime || !pairing || runtime.used || runtime.state !== 'idle') return false;
  const now = Date.now();
  runtime.state = skillId === 'brimstone' ? 'brimstoneAim' : 'omenAim';
  runtime.aimEndsAt = now + MUTATION_SKILL_AIM_MS;
  runtime.target = null;
  broadcastMutationSkillEffect(room, pairing, 'mutationSkillAimStart', {
    playerId: id,
    skillId,
    remainMs: MUTATION_SKILL_AIM_MS,
  });
  sendMutationSkillState(room, id);
  return true;
}

function mutationCancelSkillAim(room, id, reason = 'manual') {
  const runtime = mutationSkillRuntime(room, id);
  const pairing = mutationSkillPairingFor(room, id);
  if (!runtime || !['brimstoneAim', 'omenAim'].includes(runtime.state)) return false;
  runtime.state = 'idle';
  runtime.aimEndsAt = 0;
  runtime.target = null;
  broadcastMutationSkillEffect(room, pairing, 'mutationSkillAimEnd', {
    playerId: id,
    skillId: runtime.skillId,
    reason,
  });
  sendMutationSkillState(room, id);
  return true;
}

function mutationOmenSurfaceValid(mapId, target) {
  if (!target || target.surface !== 'obstacle') return true;
  const mapData = MUTATION_LANDING_SURFACES?.maps?.[mapId];
  if (!mapData) return false;
  const surface = mapData.surfaces.find(item => item.id === target.surfaceId);
  if (!surface) return false;
  const x = Number(target.x);
  const y = Number(target.y);
  const z = Number(target.z);
  if (Math.abs(y - surface.top) > 0.06
      || x < surface.x0 + 0.08 || x > surface.x1 - 0.08
      || z < surface.z0 + 0.08 || z > surface.z1 - 0.08) return false;
  if (Number.isFinite(surface.floor)
      && Number(target.floor) !== Number(surface.floor)) return false;
  const radius = 0.42;
  const playerTop = surface.top + 1.84;
  for (const blocker of mapData.blockers) {
    if (x + radius <= blocker.x0 || x - radius >= blocker.x1
        || z + radius <= blocker.z0 || z - radius >= blocker.z1) continue;
    if (blocker.top > surface.top + 0.05 && blocker.bottom < playerTop - 0.05) {
      return false;
    }
  }
  return true;
}

function mutationSkillTargetValid(room, id, target) {
  const state = room?.states?.get(id);
  const pairing = mutationSkillPairingFor(room, id);
  if (!state || !pairing) return null;
  const x = Number(target?.x);
  const y = Number(target?.y);
  const z = Number(target?.z);
  const floor = Number(target?.floor);
  if (![x, y, z].every(Number.isFinite)) return null;
  const bounds = mapPingBounds(pairing.mapId);
  const limits = observerBounds(room, pairing.mapId);
  if (Math.abs(x) > bounds.halfX - 0.6
      || Math.abs(z) > bounds.halfZ - 0.6
      || y < -0.5
      || y > limits.maxY) return null;
  const multiFloor = pairing.mapId === 'medieval_manor'
    || pairing.mapId === 'abandoned_factory';
  let targetFloor = 0;
  const runtime = mutationSkillRuntime(room, id);
  if (multiFloor) {
    targetFloor = Number.isInteger(floor) ? floor : Math.round(y / 4.3);
    if (targetFloor < 0 || targetFloor > 2) return null;
    const baseY = targetFloor * 4.3;
    if (y < baseY - 0.25 || y > baseY + 3.65) return null;
    if (runtime?.skillId === 'omen'
        && String(target?.surface || 'ground') === 'ground'
        && Math.abs(y - baseY) > 0.08) return null;
  }
  const surface = String(target?.surface || 'ground').slice(0, 24);
  const surfaceId = String(target?.surfaceId || `ground:${targetFloor}`).slice(0, 80);
  if (runtime?.skillId === 'omen'
      && !mutationOmenSurfaceValid(pairing.mapId, {
        ...target,
        floor: multiFloor ? targetFloor : 0,
        surface,
        surfaceId,
      })) return null;
  return {
    x,
    y,
    z,
    floor: targetFloor,
    surface,
    surfaceId,
    mapId: pairing.mapId,
  };
}

function mutationConfirmSkillTarget(room, id, requestedTarget) {
  const runtime = mutationSkillRuntime(room, id);
  const pairing = mutationSkillPairingFor(room, id);
  if (!runtime || !pairing || pairing.resolved
      || !['brimstoneAim', 'omenAim'].includes(runtime.state)) return false;
  const target = mutationSkillTargetValid(room, id, requestedTarget);
  if (!target) return false;
  if (runtime.skillId === 'brimstone' && runtime.state !== 'brimstoneAim') return false;
  if (runtime.skillId === 'omen' && runtime.state !== 'omenAim') return false;
  const now = Date.now();
  runtime.aimEndsAt = 0;
  runtime.used = true;

  if (runtime.skillId === 'brimstone') {
    runtime.state = 'brimstoneStrike';
    runtime.target = { ...target };
    runtime.strikeId = crypto.randomUUID();
    runtime.strikeStartsAt = now + MUTATION_SKILL_BRIMSTONE_ALERT_MS;
    runtime.strikeEndsAt = runtime.strikeStartsAt + MUTATION_SKILL_BRIMSTONE_DURATION_MS;
    runtime.nextStrikeAt = runtime.strikeStartsAt;
    broadcastMutationSkillEffect(room, pairing, 'brimstoneTarget', {
      playerId: id,
      strikeId: runtime.strikeId,
      target: { ...target },
      alertMs: MUTATION_SKILL_BRIMSTONE_ALERT_MS,
      durationMs: MUTATION_SKILL_BRIMSTONE_DURATION_MS,
      radius: MUTATION_SKILL_BRIMSTONE_RADIUS,
      intervalMs: MUTATION_SKILL_BRIMSTONE_INTERVAL_MS,
      damage: MUTATION_SKILL_BRIMSTONE_DAMAGE,
    });
    sendMutationSkillState(room, id);
    return true;
  }

  const state = room.states.get(id);
  if (!state) return false;
  runtime.state = 'omenShift';
  runtime.omenOrigin = {
    mapId: state.mapId,
    x: state.x,
    y: state.y,
    z: state.z,
    yaw: state.yaw,
    pitch: state.pitch || 0,
  };
  runtime.omenTarget = { ...target };
  runtime.omenEndsAt = now + MUTATION_SKILL_OMEN_SHIFT_MS;
  runtime.shadowHp = MUTATION_SKILL_OMEN_SHADOW_HP;
  runtime.shadowMaxHp = MUTATION_SKILL_OMEN_SHADOW_HP;
  broadcastMutationSkillEffect(room, pairing, 'omenShiftStart', {
    playerId: id,
    origin: { ...runtime.omenOrigin },
    target: { ...runtime.omenTarget },
    remainMs: MUTATION_SKILL_OMEN_SHIFT_MS,
    shadowHp: runtime.shadowHp,
    shadowMaxHp: runtime.shadowMaxHp,
  });
  sendMutationSkillState(room, id);
  return true;
}

function mutationRestoreOmenOrigin(room, id) {
  const runtime = mutationSkillRuntime(room, id);
  const state = room?.states?.get(id);
  const origin = runtime?.omenOrigin;
  if (!runtime || !state || !origin) return false;
  Object.assign(state, {
    mapId: origin.mapId,
    x: origin.x,
    y: origin.y,
    z: origin.z,
    yaw: origin.yaw,
    pitch: origin.pitch || 0,
    aiming: false,
    aimStage: 0,
    positionReady: true,
  });
  runtime.omenOrigin = null;
  runtime.omenTarget = null;
  runtime.omenEndsAt = 0;
  runtime.shadowHp = 0;
  runtime.shadowMaxHp = 0;
  return true;
}

function mutationCancelOmenShift(room, id, reason = 'manual') {
  const runtime = mutationSkillRuntime(room, id);
  const pairing = mutationSkillPairingFor(room, id);
  if (!runtime || runtime.state !== 'omenShift') return false;
  const origin = runtime.omenOrigin ? { ...runtime.omenOrigin } : null;
  mutationRestoreOmenOrigin(room, id);
  runtime.state = 'idle';
  runtime.used = true;
  broadcastMutationSkillEffect(room, pairing, 'omenShiftCancel', {
    playerId: id,
    reason,
    origin,
  });
  sendMutationSkillState(room, id);
  return true;
}

function mutationFinishOmenShift(room, id) {
  const runtime = mutationSkillRuntime(room, id);
  const state = room?.states?.get(id);
  const pairing = mutationSkillPairingFor(room, id);
  if (!runtime || runtime.state !== 'omenShift' || !state || !runtime.omenTarget) return false;
  const requested = runtime.omenTarget;
  const bounds = mapPingBounds(requested.mapId);
  const opponentId = pairing?.playerIds?.find(playerId => playerId !== id) || null;
  const opponentState = room.states.get(opponentId);
  let target = null;
  for (const [ox, oz] of [
    [0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5],
    [1.2, 1.2], [-1.2, 1.2], [1.2, -1.2], [-1.2, -1.2],
  ]) {
    const x = requested.x + ox;
    const z = requested.z + oz;
    if (Math.abs(x) > bounds.halfX - 0.6 || Math.abs(z) > bounds.halfZ - 0.6) continue;
    if (opponentState
        && Math.hypot(opponentState.x - x, opponentState.z - z) < 0.9) continue;
    const candidate = { ...requested, x, z };
    if (!mutationOmenSurfaceValid(requested.mapId, candidate)) continue;
    target = candidate;
    break;
  }
  if (!target) return mutationCancelOmenShift(room, id, 'blocked');
  runtime.omenOrigin = null;
  runtime.omenTarget = null;
  runtime.omenEndsAt = 0;
  runtime.shadowHp = 0;
  runtime.shadowMaxHp = 0;
  Object.assign(state, {
    mapId: target.mapId,
    x: target.x,
    y: target.y,
    z: target.z,
    aiming: false,
    aimStage: 0,
    positionReady: true,
  });
  runtime.state = 'idle';
  runtime.used = true;
  broadcastMutationSkillEffect(room, pairing, 'omenShiftComplete', {
    playerId: id,
    target: { ...target },
  });
  sendMutationSkillState(room, id);
  return true;
}

function mutationStartSkillArena(room, pairing, actorId, targetId) {
  const actorState = room.states.get(actorId);
  const targetState = room.states.get(targetId);
  if (!actorState || !targetState || pairing.skillDuel) return;
  const now = Date.now();
  pairing.skillCarpets = [];
  const origin = {};
  for (const id of pairing.playerIds) {
    const state = room.states.get(id);
    origin[id] = {
      mapId: state.mapId,
      x: state.x,
      y: state.y,
      z: state.z,
      yaw: state.yaw,
      pitch: state.pitch || 0,
    };
  }
  for (const id of pairing.playerIds) {
    const runtime = mutationSkillRuntime(room, id);
    if (!runtime) continue;
    if (runtime.state === 'phoenixMark') {
      runtime.state = 'idle';
      runtime.stateEndsAt = 0;
      runtime.mark = null;
    } else if (runtime.state === 'isoCarpet') {
      runtime.state = 'idle';
    } else if (runtime.state === 'brimstoneAim' || runtime.state === 'omenAim') {
      mutationCancelSkillAim(room, id, 'arena');
    } else if (runtime.state === 'omenShift') {
      mutationCancelOmenShift(room, id, 'arena');
    } else if (runtime.state === 'brimstoneStrike') {
      const strikeId = runtime.strikeId;
      runtime.state = 'idle';
      runtime.target = null;
      runtime.strikeId = null;
      runtime.strikeStartsAt = 0;
      runtime.strikeEndsAt = 0;
      runtime.nextStrikeAt = 0;
      broadcastMutationSkillEffect(room, pairing, 'brimstoneEnd', {
        playerId: id,
        strikeId,
        reason: 'arena',
      });
      sendMutationSkillState(room, id);
    }
    runtime.arenaLocked = true;
  }
  const actorRuntime = mutationSkillRuntime(room, actorId);
  if (actorRuntime) actorRuntime.state = 'isoTransition';
  pairing.skillDuel = {
    actorId,
    targetId,
    phase: 'transition',
    enterAt: now + MUTATION_SKILL_ISO_TRANSITION_MS,
    wallsUntil: 0,
    endsAt: 0,
    wallsCleared: false,
    origin,
  };
  broadcastMutationSkillEffect(room, pairing, 'isoHit', {
    actorId,
    targetId,
    remainMs: MUTATION_SKILL_ISO_TRANSITION_MS,
  });
  sendMutationSkillState(room, actorId);
  sendMutationSkillState(room, targetId);
}

function mutationExitSkillArena(room, pairing) {
  const duel = pairing?.skillDuel;
  if (!duel || duel.phase !== 'fight') return false;
  for (const id of pairing.playerIds) {
    const origin = duel.origin[id];
    const state = room.states.get(id);
    const runtime = mutationSkillRuntime(room, id);
    if (state && origin) {
      Object.assign(state, {
        mapId: origin.mapId || pairing.mapId,
        x: origin.x,
        y: origin.y,
        z: origin.z,
        yaw: origin.yaw,
        pitch: origin.pitch || 0,
        aiming: false,
        aimStage: 0,
      });
    }
    if (runtime) {
      runtime.arenaLocked = false;
      if (id === duel.actorId) {
        runtime.state = 'idle';
        runtime.used = true;
      }
      if (runtime.state === 'isoTransition' || runtime.state === 'isoArena') {
        runtime.state = 'idle';
      }
    }
  }
  for (const id of pairing.playerIds) {
    const client = clients.get(id);
    const origin = duel.origin[id];
    if (!client?.ws || client.isAI || !origin) continue;
    send(client.ws, {
      type: 'mutationSkillArenaExit',
      pairingId: pairing.id,
      mapId: origin.mapId || pairing.mapId,
      spawn: {
        x: origin.x,
        y: origin.y,
        z: origin.z,
        yaw: origin.yaw,
      },
      returnToMap: true,
    });
  }
  broadcastMutationSkillEffect(room, pairing, 'isoArenaExit', {
    actorId: duel.actorId,
    targetId: duel.targetId,
  });
  pairing.skillDuel = null;
  sendMutationSkillState(room, pairing.playerIds[0]);
  sendMutationSkillState(room, pairing.playerIds[1]);
  return true;
}

function updateMutationSkillCarpets(room, pairing, now) {
  if (!pairing || pairing.resolved || pairing.skillDuel
      || !Array.isArray(pairing.skillCarpets)
      || pairing.skillCarpets.length === 0) return;
  for (let index = 0; index < pairing.skillCarpets.length; index++) {
    const carpet = pairing.skillCarpets[index];
    const elapsed = Math.max(0, (now - carpet.startedAt) / 1000);
    const revealed = Math.min(carpet.length, carpet.speed * elapsed);
    const targetState = room.states.get(carpet.targetId);
    const targetRuntime = mutationSkillRuntime(room, carpet.targetId);
    const targetValid = !!targetState
      && targetState.alive
      && targetState.mapId === carpet.mapId
      && targetRuntime?.state !== 'cloveWait'
      && targetRuntime?.state !== 'cloveRevive'
      && !targetRuntime?.arenaLocked;
    const offsetX = targetValid ? (Number(targetState.x) || 0) - carpet.x : 0;
    const offsetZ = targetValid ? (Number(targetState.z) || 0) - carpet.z : 0;
    const along = offsetX * carpet.dx + offsetZ * carpet.dz;
    const lateral = Math.abs(offsetX * -carpet.dz + offsetZ * carpet.dx);
    if (targetValid
        && along >= 0
        && along <= revealed
        && lateral <= carpet.width / 2) {
      const actorId = carpet.ownerId;
      const targetId = carpet.targetId;
      mutationStartSkillArena(room, pairing, actorId, targetId);
      return;
    }
    carpet.revealed = revealed;
    if (carpet.revealed >= carpet.length) {
      const runtime = mutationSkillRuntime(room, carpet.ownerId);
      if (runtime) {
        runtime.state = 'idle';
        runtime.used = true;
      }
      pairing.skillCarpets.splice(index, 1);
      broadcastMutationSkillEffect(room, pairing, 'isoCarpetEnd', {
        playerId: carpet.ownerId,
        carpetId: carpet.id,
      });
      sendMutationSkillState(room, carpet.ownerId);
      index--;
    }
  }
}

function updateMutationSkillArena(room, pairing, now) {
  const duel = pairing?.skillDuel;
  if (!duel || pairing.resolved) return;
  const nowDate = now || Date.now();
  if (duel.phase === 'transition' && nowDate >= duel.enterAt) {
    const actorSpawn = mutationSkillArenaSpawn('actor');
    const targetSpawn = mutationSkillArenaSpawn('target');
    for (const id of pairing.playerIds) {
      const state = room.states.get(id);
      if (!state) continue;
      const spawn = id === duel.actorId ? actorSpawn : targetSpawn;
      Object.assign(state, {
        mapId: MUTATION_SKILL_ARENA_MAP,
        x: spawn.x,
        y: spawn.y,
        z: spawn.z,
        yaw: spawn.yaw,
        pitch: 0,
        aiming: false,
        aimStage: 0,
        positionReady: true,
      });
    }
    duel.phase = 'fight';
    duel.wallsUntil = nowDate + MUTATION_SKILL_ISO_WALL_MS;
    duel.endsAt = nowDate + MUTATION_SKILL_ISO_ARENA_MS;
    sendMutationArenaMessage(room, pairing, 'mutationSkillArenaEnter', {
      wallsRemain: MUTATION_SKILL_ISO_WALL_MS,
      duelRemain: MUTATION_SKILL_ISO_ARENA_MS,
    });
    broadcastMutationSkillEffect(room, pairing, 'isoArenaStart', {
      actorId: duel.actorId,
      targetId: duel.targetId,
      wallsMs: MUTATION_SKILL_ISO_WALL_MS,
      durationMs: MUTATION_SKILL_ISO_ARENA_MS,
    });
    sendMutationSkillState(room, pairing.playerIds[0]);
    sendMutationSkillState(room, pairing.playerIds[1]);
    return;
  }
  if (duel.phase !== 'fight') return;
  if (!duel.wallsCleared && nowDate >= duel.wallsUntil) {
    duel.wallsCleared = true;
    broadcastMutationSkillEffect(room, pairing, 'isoWallsClear', {
      actorId: duel.actorId,
      targetId: duel.targetId,
    });
  }
  if (nowDate >= duel.endsAt) mutationExitSkillArena(room, pairing);
}

function mutationApplyBrimstoneStrikeTick(room, id, pairing) {
  const runtime = mutationSkillRuntime(room, id);
  if (!runtime || runtime.state !== 'brimstoneStrike' || !runtime.target) return;
  const attacker = clients.get(id);
  const targetId = pairing?.playerIds?.find(playerId => playerId !== id) || null;
  const target = clients.get(targetId);
  const targetState = room.states.get(targetId);
  const targetRuntime = mutationSkillRuntime(room, targetId);
  if (!attacker || !target || !targetState || !targetState.alive) return;
  const point = targetRuntime?.state === 'omenShift' && targetRuntime.omenTarget
    ? targetRuntime.omenTarget
    : targetState;
  if (!point) return;
  const distance = Math.hypot(
    (Number(point.x) || 0) - runtime.target.x,
    (Number(point.z) || 0) - runtime.target.z
  );
  if (distance > MUTATION_SKILL_BRIMSTONE_RADIUS) return;
  applyDamage(
    room,
    attacker,
    target,
    'orbital',
    'body',
    distance,
    MUTATION_SKILL_BRIMSTONE_DAMAGE,
    { allowDeadAttacker: true, ignoreRange: true }
  );
}

function updateMutationSkills(room, now) {
  const mutation = room?.mutation;
  if (!mutation || mutation.ended || mutation.phase !== 'duel') return;
  for (const pairing of mutation.pairings) {
    if (pairing.resolved || pairing.aiOnly) continue;
    updateMutationSkillCarpets(room, pairing, now);
    updateMutationSkillArena(room, pairing, now);
  }
  for (const id of mutationActiveIds(room)) {
    const runtime = mutationSkillRuntime(room, id);
    const state = room.states.get(id);
    const pairing = mutationSkillPairingFor(room, id);
    if (!runtime || !state || !pairing || pairing.resolved || pairing.aiOnly) continue;
    if (runtime.state === 'phoenixMark' && now >= runtime.stateEndsAt) {
      mutationPhoenixReturn(room, id, 'expired');
    } else if (runtime.state === 'phoenixReturnLock' && now >= runtime.stateEndsAt) {
      runtime.state = 'idle';
      runtime.stateEndsAt = 0;
      sendMutationSkillState(room, id);
    } else if (runtime.state === 'cloveWait') {
      const client = clients.get(id);
      if (client?.isAI && runtime.autoActivateAt && now >= runtime.autoActivateAt) {
        runtime.autoActivateAt = 0;
        mutationCloveActivate(room, id);
      } else if (now >= runtime.waitEndsAt) {
        const attacker = clients.get(runtime.attackerId);
        mutationFinalizeKill(room, pairing, client, attacker, runtime.weapon, runtime.part);
      }
    } else if (runtime.state === 'cloveRevive' && now >= runtime.reviveEndsAt) {
      mutationCloveFinishRevive(room, id);
    } else if (runtime.state === 'cloveAlive' && now >= runtime.windowEndsAt) {
      const attacker = clients.get(runtime.attackerId);
      mutationFinalizeKill(room, pairing, clients.get(id), attacker, runtime.weapon, runtime.part);
    } else if (runtime.state === 'brimstoneAim' || runtime.state === 'omenAim') {
      if (now >= runtime.aimEndsAt) mutationCancelSkillAim(room, id, 'timeout');
    } else if (runtime.state === 'brimstoneStrike') {
      let guard = 0;
      while (now >= runtime.nextStrikeAt
          && runtime.nextStrikeAt < runtime.strikeEndsAt
          && guard < 4) {
        mutationApplyBrimstoneStrikeTick(room, id, pairing);
        runtime.nextStrikeAt += MUTATION_SKILL_BRIMSTONE_INTERVAL_MS;
        guard++;
        if (pairing.resolved || !runtime.target) break;
      }
      if (runtime.state === 'brimstoneStrike' && now >= runtime.strikeEndsAt) {
        const strikeId = runtime.strikeId;
        runtime.state = 'idle';
        runtime.target = null;
        runtime.strikeId = null;
        runtime.strikeStartsAt = 0;
        runtime.strikeEndsAt = 0;
        runtime.nextStrikeAt = 0;
        broadcastMutationSkillEffect(room, pairing, 'brimstoneEnd', {
          playerId: id,
          strikeId,
        });
        sendMutationSkillState(room, id);
      }
    } else if (runtime.state === 'omenShift' && now >= runtime.omenEndsAt) {
      mutationFinishOmenShift(room, id);
    }
  }
  for (const pairing of mutation.pairings) {
    if (pairing.resolved || pairing.aiOnly || pairing.skillDuel) continue;
    for (const id of pairing.playerIds) {
      const client = clients.get(id);
      if (!client?.isAI) continue;
      const runtime = mutationSkillRuntime(room, id);
      const state = room.states.get(id);
      if (!runtime || !state || !state.alive || runtime.used || runtime.state !== 'idle') continue;
      const opponentId = pairing.playerIds.find(playerId => playerId !== id);
      const opponentState = room.states.get(opponentId);
      const opponentRuntime = mutationSkillRuntime(room, opponentId);
      if (!opponentState || !opponentState.alive
          || opponentRuntime?.state === 'cloveWait'
          || opponentRuntime?.state === 'cloveRevive'
          || opponentRuntime?.state === 'omenShift') continue;
      const dx = opponentState.x - state.x;
      const dz = opponentState.z - state.z;
      const distance = Math.hypot(dx, dz);
      if (runtime.skillId === 'phoenix') {
        const fallbackAt = (mutation.duelStartedAt || 0) + 4000;
        if (state.hp <= Math.max(35, (state.maxHp || 100) * 0.4) || now >= fallbackAt) {
          mutationUseSkill(room, id, { auto: true });
        }
      } else if (runtime.skillId === 'iso' && distance >= 4 && distance <= 18) {
        mutationUseSkill(room, id, {
          auto: true,
          yaw: Math.atan2(-dx, -dz),
        });
      } else if (runtime.skillId === 'brimstone' && distance >= 6) {
        const bounds = mapPingBounds(pairing.mapId);
        const target = {
          x: Math.max(-bounds.halfX + 1, Math.min(bounds.halfX - 1, opponentState.x)),
          y: opponentState.y,
          z: Math.max(-bounds.halfZ + 1, Math.min(bounds.halfZ - 1, opponentState.z)),
          floor: Number.isInteger(Number(opponentState.floor))
            ? Number(opponentState.floor)
            : Math.round((Number(opponentState.y) || 0) / 4.3),
        };
        if (mutationBeginSkillAim(room, id, 'brimstone')) {
          mutationConfirmSkillTarget(room, id, target);
        }
      } else if (runtime.skillId === 'omen'
          && (state.hp <= 55 || now >= (mutation.duelStartedAt || 0) + 6000)) {
        const bounds = mapPingBounds(pairing.mapId);
        const len = Math.max(0.001, distance);
        let tx = state.x - (dx / len) * 14;
        let tz = state.z - (dz / len) * 14;
        tx = Math.max(-bounds.halfX + 1, Math.min(bounds.halfX - 1, tx));
        tz = Math.max(-bounds.halfZ + 1, Math.min(bounds.halfZ - 1, tz));
        const target = {
          x: tx,
          y: state.y,
          z: tz,
          floor: Math.round((Number(state.y) || 0) / 4.3),
        };
        if (mutationBeginSkillAim(room, id, 'omen')) {
          mutationConfirmSkillTarget(room, id, target);
        }
      }
    }
  }
}

function mutationActiveIds(room) {
  return Array.from(room.memberIds).filter(id => {
    const client = clients.get(id);
    const state = room.states.get(id);
    return client
      && client.connected !== false
      && state
      && !room.mutation.eliminated.has(id);
  });
}

function mutationPairingForPlayer(room, id) {
  return room.mutation.pairings.find(pairing => (
    !pairing.resolved && pairing.playerIds.includes(id)
  )) || null;
}

function mutationPairingForAI(room, clientId, driverId) {
  return room.mutation.pairings.find(pairing => (
    !pairing.resolved
    && pairing.aiDriverId === driverId
    && pairing.playerIds.includes(clientId)
  )) || null;
}

function canControlAI(room, client, aiClientId) {
  if (!room || !client) return false;
  if (room.mode !== 'mutation') return room.ownerId === client.id;
  const aiState = room.states.get(aiClientId);
  if (room.phase === 'mutation_hub' || aiState?.mapId === 'mutation_hub') {
    return room.ownerId === client.id;
  }
  return !!mutationPairingForAI(room, aiClientId, client.id);
}

function mutationPublicPayload(room, client = null) {
  const mutation = room.mutation;
  if (!mutation) return null;
  const selfPairing = client ? mutationPairingForPlayer(room, client.id) : null;
  const energy = {};
  const eliminations = [];
  const records = {};
  for (const id of room.memberIds) {
    const member = clients.get(id);
    if (!member) continue;
    energy[id] = mutation.energy.get(id) ?? 0;
    records[id] = {
      wins: member.mutationWins || 0,
      losses: member.mutationLosses || 0,
      byes: member.mutationByes || 0,
      eliminated: mutation.eliminated.has(id),
      eliminatedRound: member.mutationEliminatedRound || null,
    };
    if (mutation.eliminated.has(id)) eliminations.push(id);
  }
  return {
    type: 'mutationState',
    phase: mutation.phase,
    round: mutation.round,
    energy,
    records,
    eliminated: eliminations,
    byeId: mutation.byeId || null,
    selfPairingId: selfPairing?.id || null,
    selfBye: !!client && mutation.byeId === client.id,
    pairings: mutation.pairings.map(pairing => ({
      id: pairing.id,
      mapId: pairing.mapId,
      playerIds: pairing.playerIds.slice(),
      aiDriverId: pairing.aiDriverId || null,
      aiOnly: !!pairing.aiOnly,
      resolved: !!pairing.resolved,
      returned: !!pairing.returned,
      winnerId: pairing.winnerId || null,
      loserIds: Array.isArray(pairing.loserIds) ? pairing.loserIds.slice() : [],
      reason: pairing.reason || null,
      skillArenaWallsRemain: pairing.skillDuel?.phase === 'fight'
        ? Math.max(0, pairing.skillDuel.wallsUntil - Date.now())
        : 0,
      skillArenaRemain: pairing.skillDuel?.phase === 'fight'
        ? Math.max(0, pairing.skillDuel.endsAt - Date.now())
        : 0,
    })),
    phaseRemain: Math.max(0, (mutation.phaseEnd || Date.now()) - Date.now()),
    duelRemain: mutation.phase === 'duel'
      ? Math.max(0, (mutation.duelEndsAt || Date.now()) - Date.now())
      : 0,
  };
}

function broadcastMutationState(room) {
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client?.ws) continue;
    send(client.ws, mutationPublicPayload(room, client));
  }
  broadcastMutationHubActivityState(room);
}

function mutationHubSpawnFor(room, id) {
  return mutationHubSpawn(Array.from(room.memberIds).indexOf(id));
}

function returnMutationPairingToHub(room, pairing) {
  if (!pairing || pairing.returned) return;
  pairing.returned = true;
  const mutation = room.mutation;
  for (const id of pairing.playerIds) {
    const client = clients.get(id);
    const state = room.states.get(id);
    if (!state) continue;
    if (client?.freeObserver?.enabled) setFreeObserver(room, client, false);
    releaseSecurityController(room, id);
    const previousMapId = state.mapId;
    const eliminated = mutation.eliminated.has(id);
    const spawn = mutationHubSpawnFor(room, id);
    Object.assign(state, {
      x: spawn.x,
      y: 0,
      z: spawn.z,
      yaw: spawn.yaw,
      pitch: 0,
      height: 1.84,
      alive: !eliminated,
      downed: false,
      hp: eliminated ? 0 : 100,
      maxHp: 100,
      armor: eliminated ? 0 : 50,
      aiming: false,
      aimStage: 0,
      reloadRemain: 0,
      boltRemain: 0,
      meleeRemain: 0,
      mapId: 'mutation_hub',
      pairingId: null,
      observer: false,
      positionReady: true,
    });
    if (client && !client.isAI && client.ws && previousMapId !== 'mutation_hub') {
      send(client.ws, {
        type: 'mutationPairingReturn',
        round: mutation.round,
        pairingId: pairing.id,
        spawn,
        active: !eliminated,
        winnerId: pairing.winnerId || null,
        loserIds: Array.isArray(pairing.loserIds) ? pairing.loserIds.slice() : [],
        reason: pairing.reason || '',
      });
    }
  }
}

function resolveMutationPairing(room, pairing, winnerId, reason) {
  if (!pairing || pairing.resolved) return null;
  clearMutationSkillForPairing(room, pairing);
  const mutation = room.mutation;
  const loserIds = reason === 'timeout'
    ? pairing.playerIds.slice()
    : pairing.playerIds.filter(id => id !== winnerId);
  pairing.resolved = true;
  pairing.winnerId = winnerId || null;
  pairing.loserIds = loserIds;
  pairing.reason = reason;
  for (const id of loserIds) {
    const energy = Math.max(0, (mutation.energy.get(id) ?? MUTATION_ENERGY_START) - MUTATION_ENERGY_LOSS);
    mutation.energy.set(id, energy);
    const client = clients.get(id);
    if (client) client.mutationLosses = (client.mutationLosses || 0) + 1;
    if (energy <= 0) {
      mutation.eliminated.add(id);
      if (client) client.mutationEliminatedRound = mutation.round;
      const state = room.states.get(id);
      if (state) state.alive = false;
    }
  }
  if (winnerId) {
    const winner = clients.get(winnerId);
    if (winner) winner.mutationWins = (winner.mutationWins || 0) + 1;
  }
  const result = {
    pairingId: pairing.id,
    mapId: pairing.mapId,
    winnerId: winnerId || null,
    loserIds: loserIds.slice(),
    reason,
    energy: Object.fromEntries(pairing.playerIds.map(id => [
      id, mutation.energy.get(id) ?? 0,
    ])),
  };
  mutation.results.push(result);
  returnMutationPairingToHub(room, pairing);
  broadcastMutationState(room);
  return result;
}

function checkMutationRoundResolved(room) {
  const mutation = room.mutation;
  if (!mutation || mutation.ended) return false;
  if (mutation.pairings.some(pairing => !pairing.resolved || !pairing.returned)) return false;
  mutation.phase = 'result';
  mutation.phaseEnd = Date.now() + MUTATION_RESULT_MS;
  room.phase = 'mutation_result';
  room.phaseEnd = mutation.phaseEnd;
  broadcastRoom(room, {
    type: 'mutationRoundResolved',
    results: mutation.results.slice(),
    phaseRemain: MUTATION_RESULT_MS,
  });
  broadcastMutationState(room);
  return true;
}

function createMutationPairings(room) {
  const mutation = room.mutation;
  mutation.round++;
  const active = mutationShuffle(mutationActiveIds(room));
  let byeId = null;
  if (active.length % 2 === 1) {
    const minimumByes = Math.min(...active.map(id => mutation.byeCounts.get(id) || 0));
    const candidates = active.filter(id => (mutation.byeCounts.get(id) || 0) === minimumByes);
    byeId = candidates[Math.floor(Math.random() * candidates.length)] || active[active.length - 1];
    active.splice(active.indexOf(byeId), 1);
    mutation.byeCounts.set(byeId, (mutation.byeCounts.get(byeId) || 0) + 1);
    const client = clients.get(byeId);
    if (client) client.mutationByes = (client.mutationByes || 0) + 1;
  }
  const pairings = [];
  const remaining = active.slice();
  const usedMaps = new Set();
  while (remaining.length >= 2) {
    const first = remaining.shift();
    let candidateIndex = remaining.findIndex(id => mutation.lastOpponents.get(first) !== id);
    if (candidateIndex < 0) candidateIndex = 0;
    const second = remaining.splice(candidateIndex, 1)[0];
    const availableMaps = MUTATION_MAPS.filter(mapId => (
      mapId !== mutation.lastMaps.get(first)
      && mapId !== mutation.lastMaps.get(second)
      && !usedMaps.has(mapId)
    ));
    const fallbackMaps = MUTATION_MAPS.filter(mapId => (
      mapId !== mutation.lastMaps.get(first)
      && mapId !== mutation.lastMaps.get(second)
    ));
    const forcedMap = String(process.env.MUTATION_FORCE_MAP || '').trim();
    const forcedPool = MUTATION_MAPS.includes(forcedMap) ? [forcedMap] : [];
    const pool = forcedPool.length
      ? forcedPool
      : (availableMaps.length ? availableMaps : (fallbackMaps.length ? fallbackMaps : MUTATION_MAPS));
    const mapId = pool[Math.floor(Math.random() * pool.length)];
    usedMaps.add(mapId);
    mutation.lastOpponents.set(first, second);
    mutation.lastOpponents.set(second, first);
    mutation.lastMaps.set(first, mapId);
    mutation.lastMaps.set(second, mapId);
    const firstClient = clients.get(first);
    const secondClient = clients.get(second);
    const aiOnly = !!firstClient?.isAI && !!secondClient?.isAI;
    let aiDriverId = null;
    if (firstClient?.isAI && !secondClient?.isAI) aiDriverId = second;
    else if (secondClient?.isAI && !firstClient?.isAI) aiDriverId = first;
    pairings.push({
      id: `m${mutation.round}-${pairings.length + 1}`,
      mapId,
      playerIds: [first, second],
      aiDriverId,
      resolved: false,
      winnerId: null,
      loserIds: [],
      reason: null,
      aiOnly,
      resolveAt: 0,
      returned: false,
      skillDuel: null,
      skillCarpets: [],
    });
  }
  mutation.byeId = byeId;
  mutation.pairings = pairings;
}

function setMutationHubStates(room) {
  let slot = 0;
  const spawns = new Map();
  for (const id of room.memberIds) {
    const client = clients.get(id);
    const state = room.states.get(id);
    if (!client || !state) continue;
    const eliminated = room.mutation.eliminated.has(id);
    const spawn = mutationHubSpawn(slot++);
    spawns.set(id, { spawn, eliminated });
    Object.assign(state, {
      x: spawn.x,
      y: 0,
      z: spawn.z,
      yaw: spawn.yaw,
      pitch: 0,
      height: 1.84,
      alive: !eliminated,
      downed: false,
      hp: eliminated ? 0 : 100,
      maxHp: 100,
      armor: eliminated ? 0 : 50,
      mapId: 'mutation_hub',
      pairingId: null,
      observer: false,
      positionReady: true,
    });
  }
  return spawns;
}

function prepareMutationRound(room, now) {
  const mutation = room.mutation;
  const active = mutationActiveIds(room);
  if (active.length <= 1) {
    finishMutationMatch(room, active[0] || null, active[0] ? 'lastAlive' : 'allEliminated');
    return;
  }
  mutation.results = [];
  createMutationPairings(room);
  resetMutationSkillsForRound(room);
  room.round = mutation.round;
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (client) client.roundStats = createRoundStats();
  }
  const preservePosition = mutation.round > 1;
  const hubSpawns = preservePosition
    ? new Map()
    : setMutationHubStates(room);
  if (preservePosition) {
    for (const id of room.memberIds) {
      const client = clients.get(id);
      const state = room.states.get(id);
      if (!client || !state) continue;
      const eliminated = mutation.eliminated.has(id);
      if (state.mapId !== 'mutation_hub') {
        const fallback = mutationHubSpawnFor(room, id);
        Object.assign(state, {
          x: fallback.x,
          y: 0,
          z: fallback.z,
          yaw: fallback.yaw,
          pitch: 0,
        });
      }
      Object.assign(state, {
        alive: !eliminated,
        downed: false,
        hp: eliminated ? 0 : 100,
        maxHp: 100,
        armor: eliminated ? 0 : 50,
        mapId: 'mutation_hub',
        pairingId: null,
        observer: false,
      });
      hubSpawns.set(id, {
        spawn: { x: state.x, z: state.z, yaw: state.yaw },
        eliminated,
      });
    }
  }
  resetSecurityState(room, false);
  mutation.phase = 'hub';
  mutation.phaseEnd = now + MUTATION_HUB_MS;
  mutation.duelEndsAt = 0;
  mutation.prepEndsAt = 0;
  mutation.ready.clear();
  room.phase = 'mutation_hub';
  room.phaseEnd = mutation.phaseEnd;
  broadcastRoom(room, {
    type: 'mutationRoundPrepared',
    round: mutation.round,
    hub: true,
    returnHub: mutation.round > 1,
    phaseRemain: MUTATION_HUB_MS,
  });
  for (const id of room.memberIds) {
    const client = clients.get(id);
    const entry = hubSpawns.get(id);
    if (!client?.ws || !entry) continue;
    send(client.ws, {
      type: 'mutationHubAssign',
      round: mutation.round,
      hub: true,
      active: !entry.eliminated,
      bye: mutation.byeId === id,
      spawn: entry.spawn,
      preservePosition,
      phaseRemain: MUTATION_HUB_MS,
    });
  }
  broadcastMutationSkillStates(room);
  broadcastMutationState(room);
}

function startMutationMatch(room) {
  const now = Date.now();
  room.phase = 'mutation_hub';
  room.round = 1;
  room.blueScore = 0;
  room.redScore = 0;
  room.roundWinner = null;
  room.roundEndsAt = 0;
  room.security = null;
  room.survival = null;
  room.ffa = null;
  room.finalProjectileFx?.clear();
  if (Array.isArray(room.mapPings)) room.mapPings.length = 0;
  room.returnedIds.clear();
  room.matchId = crypto.randomUUID();
  room.matchStartedAt = now;
  room.hubActivity = createMutationHubActivity();
  room.mutation = {
    round: 0,
    phase: 'hub',
    phaseEnd: 0,
    energy: new Map(),
    eliminated: new Set(),
    byeCounts: new Map(),
    lastOpponents: new Map(),
    lastMaps: new Map(),
    pairings: [],
    results: [],
    byeId: null,
    ready: new Set(),
    duelEndsAt: 0,
    prepEndsAt: 0,
    winnerId: null,
    finishReason: null,
    ended: false,
    startedAt: now,
    skills: new Map(),
    selectionOpen: true,
    selectionFinalized: false,
    duelStartedAt: 0,
  };
  clearTeamVision(room);
  let slot = 0;
  let numberSlot = 0;
  const totalPlayers = room.memberIds.size;
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client) continue;
    client.matchKills = 0;
    client.matchDeaths = 0;
    client.matchAssists = 0;
    client.matchDamage = 0;
    client.mutationWins = 0;
    client.mutationLosses = 0;
    client.mutationByes = 0;
    client.mutationEliminatedRound = null;
    client.team = 'mutation';
    client.ffaColor = 0xd54a3a;
    client.personalColor = 0xd54a3a;
    client.teamNumber = totalPlayers > 1 ? numberSlot++ : null;
    client.freeObserver = null;
    room.mutation.energy.set(id, MUTATION_ENERGY_START);
    room.mutation.byeCounts.set(id, 0);
    room.states.set(id, createMutationPlayerState('mutation_hub', mutationHubSpawn(slot++)));
    const offeredSkillIds = mutationAssignedOffers(Math.max(0, numberSlot - 1));
    room.mutation.skills.set(id, createMutationSkillRuntime({
      offeredSkillIds,
      skillId: client.isAI ? mutationRandomChoice(offeredSkillIds) : null,
      selectionOpen: true,
    }));
  }
  broadcastRoom(room, {
    type: 'matchStart',
    mode: 'mutation',
    mapId: 'mutation_hub',
  });
  broadcastVoicePresence(room);
  prepareMutationRound(room, now);
}

function startMutationDuelLoading(room) {
  const mutation = room.mutation;
  if (!mutation || mutation.ended) return;
  const now = Date.now();
  if (!mutation.pairings.some(pairing => !pairing.resolved)) {
    checkMutationRoundResolved(room);
    return;
  }
  finalizeMutationSkillSelections(room);
  mutation.phase = 'loading';
  mutation.ready.clear();
  room.phase = 'mutation_loading';
  let hasHumanDuelist = false;
  for (const pairing of mutation.pairings) {
    if (pairing.resolved) continue;
    const [firstId, secondId] = pairing.playerIds;
    const firstClient = clients.get(firstId);
    const secondClient = clients.get(secondId);
    for (const duelist of [firstClient, secondClient]) {
      if (duelist?.freeObserver?.enabled) {
        setFreeObserver(room, duelist, false);
      }
    }
    const firstSpawn = mutationDuelSpawn(pairing.mapId, 'blue');
    const secondSpawn = mutationDuelSpawn(pairing.mapId, 'red');
    const firstState = room.states.get(firstId);
    const secondState = room.states.get(secondId);
    if (firstState) {
      Object.assign(firstState, createMutationPlayerState(pairing.mapId, firstSpawn), {
        pairingId: pairing.id,
      });
    }
    if (secondState) {
      Object.assign(secondState, createMutationPlayerState(pairing.mapId, secondSpawn), {
        pairingId: pairing.id,
      });
    }
    for (const [humanClient, opponentClient, spawn, opponentSpawn] of [
      [firstClient, secondClient, firstSpawn, secondSpawn],
      [secondClient, firstClient, secondSpawn, firstSpawn],
    ]) {
      if (!humanClient || humanClient.isAI || !humanClient.ws) continue;
      hasHumanDuelist = true;
      send(humanClient.ws, {
        type: 'mutationDuelAssign',
        round: mutation.round,
        pairingId: pairing.id,
        mapId: pairing.mapId,
        spawn,
        opponentId: opponentClient?.id || null,
        opponentName: opponentClient?.name || '玩家',
        opponentSpawn,
        opponentIsAI: !!opponentClient?.isAI,
        aiDriverId: pairing.aiDriverId || null,
        duelMs: MUTATION_DUEL_MS,
      });
    }
  }
  for (const id of mutationActiveIds(room)) {
    const client = clients.get(id);
    if (!client || client.isAI || !client.ws) continue;
    if (mutation.byeId === id) {
      send(client.ws, {
        type: 'mutationByeWait',
        round: mutation.round,
        duelMs: MUTATION_DUEL_MS,
      });
    }
  }
  broadcastMutationState(room);
  if (!hasHumanDuelist) beginMutationPreparation(room);
}

function beginMutationPreparation(room) {
  const mutation = room.mutation;
  if (!mutation || mutation.ended || mutation.phase === 'prep') return;
  if (!mutation.pairings.some(pairing => !pairing.resolved)) {
    checkMutationRoundResolved(room);
    return;
  }
  const now = Date.now();
  mutation.phase = 'prep';
  mutation.prepEndsAt = now + MUTATION_PREP_MS;
  mutation.phaseEnd = mutation.prepEndsAt;
  room.phase = 'mutation_prep';
  room.phaseEnd = mutation.prepEndsAt;
  broadcastRoom(room, {
    type: 'mutationPrepStart',
    phaseRemain: MUTATION_PREP_MS,
  });
  broadcastMutationState(room);
}

function activateMutationDuels(room) {
  const mutation = room.mutation;
  if (!mutation || mutation.ended) return;
  const now = Date.now();
  mutation.phase = 'duel';
  mutation.duelStartedAt = now;
  mutation.duelEndsAt = now + MUTATION_DUEL_MS;
  mutation.phaseEnd = mutation.duelEndsAt;
  room.phase = 'mutation_duel';
  room.phaseEnd = mutation.duelEndsAt;
  for (const pairing of mutation.pairings) {
    if (!pairing.aiOnly || pairing.resolved) continue;
    const delay = MUTATION_AI_RESULT_MIN_MS
      + Math.random() * (MUTATION_AI_RESULT_MAX_MS - MUTATION_AI_RESULT_MIN_MS);
    pairing.resolveAt = now + Math.round(delay);
  }
  broadcastRoom(room, {
    type: 'mutationDuelStart',
    phaseRemain: MUTATION_DUEL_MS,
  });
  broadcastMutationSkillStates(room);
  broadcastMutationState(room);
}

function finishMutationMatch(room, winnerId, reason = 'lastAlive') {
  const mutation = room.mutation;
  if (!mutation || mutation.ended) return;
  const now = Date.now();
  mutation.ended = true;
  mutation.phase = 'matchEnd';
  mutation.phaseEnd = now;
  mutation.winnerId = winnerId || null;
  mutation.finishReason = reason;
  room.phase = 'matchEnd';
  room.phaseEnd = now;
  const players = Array.from(room.memberIds)
    .map(id => clients.get(id))
    .filter(Boolean)
    .map(client => ({
      id: client.id,
      name: client.name,
      isAI: !!client.isAI,
      energy: mutation.energy.get(client.id) || 0,
      eliminated: mutation.eliminated.has(client.id),
      eliminatedRound: client.mutationEliminatedRound || null,
      wins: client.mutationWins || 0,
      losses: client.mutationLosses || 0,
      byes: client.mutationByes || 0,
      kills: client.matchKills || 0,
      deaths: client.matchDeaths || 0,
      assists: 0,
    }))
    .sort((a, b) => (
      Number(b.id === winnerId) - Number(a.id === winnerId)
      || b.energy - a.energy
      || b.wins - a.wins
      || a.losses - b.losses
    ))
    .map((player, index) => ({
      ...player,
      rank: index + 1,
    }));
  broadcastRoom(room, {
    type: 'matchEnd',
    mode: 'mutation',
    matchId: room.matchId,
    mapId: 'mixed',
    rounds: mutation.round,
    playedAt: new Date(mutation.startedAt || room.matchStartedAt || now).toISOString(),
    durationMs: Math.max(0, now - (mutation.startedAt || room.matchStartedAt || now)),
    winnerId: winnerId || null,
    winners: winnerId ? [winnerId] : [],
    finishReason: reason,
    ranking: players,
    players,
  });
}

function finishMutationRound(room) {
  const mutation = room.mutation;
  if (!mutation || mutation.ended) return;
  const active = mutationActiveIds(room);
  if (active.length <= 1) {
    finishMutationMatch(room, active[0] || null, active[0] ? 'lastAlive' : 'allEliminated');
    return;
  }
  prepareMutationRound(room, Date.now());
}

function resolveMutationDisconnect(room, client) {
  if (room.mode !== 'mutation' || !room.mutation || room.mutation.ended) return false;
  const pairing = room.mutation.pairings.find(item => (
    !item.resolved && item.playerIds.includes(client.id)
  ));
  if (!pairing) return false;
  const winnerId = pairing.playerIds.find(id => id !== client.id) || null;
  resolveMutationPairing(room, pairing, winnerId, 'disconnect');
  checkMutationRoundResolved(room);
  return true;
}

function updateMutation(room, now) {
  const mutation = room.mutation;
  if (!mutation || mutation.ended) return;
  if (mutation.phase === 'hub' && now >= mutation.phaseEnd) {
    startMutationDuelLoading(room);
  } else if (mutation.phase === 'prep' && now >= mutation.prepEndsAt) {
    activateMutationDuels(room);
  } else if (mutation.phase === 'duel' && now >= mutation.duelEndsAt) {
    for (const pairing of mutation.pairings) {
      if (!pairing.resolved) resolveMutationPairing(room, pairing, null, 'timeout');
    }
    checkMutationRoundResolved(room);
  } else if (mutation.phase === 'duel') {
    updateMutationSkills(room, now);
    let resolvedAny = false;
    for (const pairing of mutation.pairings) {
      if (!pairing.aiOnly || pairing.resolved
          || !pairing.resolveAt || now < pairing.resolveAt) {
        continue;
      }
      const winnerId = Math.random() < 0.5
        ? pairing.playerIds[0]
        : pairing.playerIds[1];
      resolveMutationPairing(room, pairing, winnerId, 'ai');
      resolvedAny = true;
    }
    if (resolvedAny) checkMutationRoundResolved(room);
  } else if (mutation.phase === 'result' && now >= mutation.phaseEnd) {
    finishMutationRound(room);
  }
}

function startMatch(room) {
  if (room.mode === 'survival') {
    startSurvivalMatch(room);
    return;
  }
  if (room.mode === 'ffa') {
    startFfaMatch(room);
    return;
  }
  if (room.mode === 'mutation') {
    startMutationMatch(room);
    return;
  }
  const blue = teamPlayers(room, 'blue').length;
  const red = teamPlayers(room, 'red').length;
  if (!blue || !red) return;

  const teamSizes = { blue, red };
  const teamSlots = { blue: 0, red: 0 };
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client) continue;
    client.matchKills = 0;
    client.matchDeaths = 0;
    client.matchAssists = 0;
    client.matchDamage = 0;
    const team = client.team === 'red' ? 'red' : 'blue';
    client.personalColor = TEAM_COLORS[team];
    client.teamNumber = teamSizes[team] > 1 ? teamSlots[team]++ : null;
  }
  room.phase = 'prep';
  room.round = 1;
  room.blueScore = 0;
  room.redScore = 0;
  room.roundWinner = null;
  room.roundEndsAt = 0;
  room.returnedIds.clear();
  room.security = defaultSecurityState();
  room.matchId = crypto.randomUUID();
  room.matchStartedAt = Date.now();
  room.matchAllowedIps = new Set(
    Array.from(room.memberIds)
      .map(id => clients.get(id)?.ip)
      .filter(Boolean)
  );
  broadcastRoom(room, { type: 'matchStart', mapId: room.mapId });
  broadcastVoicePresence(room);
  beginPrep(room);
}

function endRound(room, winnerTeam) {
  if (room.phase !== 'round') return;
  if (winnerTeam === 'blue') room.blueScore++;
  else if (winnerTeam === 'red') room.redScore++;

  room.phase = 'roundEnd';
  room.phaseEnd = Date.now() + ROUND_END_MS;
  room.roundWinner = winnerTeam;
  if (room.security) {
    room.security.controllerId = null;
    broadcastSecurityState(room);
  }
  broadcastRoom(room, {
    type: 'roundEnd',
    winnerTeam,
    round: room.round,
    blueScore: room.blueScore,
    redScore: room.redScore,
    phaseMs: ROUND_END_MS,
  });
  for (const id of room.memberIds) {
    sendRoundReport(room, clients.get(id), 'roundEnd');
  }
}

function checkElimination(room) {
  if (room.phase !== 'round') return;
  const blueAlive = aliveCount(room, 'blue');
  const redAlive = aliveCount(room, 'red');
  if (blueAlive === 0 && redAlive === 0) endRound(room, null);
  else if (redAlive === 0) endRound(room, 'blue');
  else if (blueAlive === 0) endRound(room, 'red');
}

function roomTick(room) {
  const now = Date.now();
  updateMutationHubActivities(room, now);
  if (tickLanLoading(room, now)) return;
  if (room.mode === 'survival' && room.survival) {
    const survival = room.survival;
    if (survival.phase === 'prep' && now >= survival.phaseEnd) {
      survival.wave++;
      survival.phase = 'wave';
      survival.phaseEnd = 0;
      survival.activeAmmoDrop = null;
      for (const id of room.memberIds) {
        const client = clients.get(id);
        if (client) client.survivalWaveKills = 0;
      }
      broadcastSurvivalState(room);
    } else if (survival.phase === 'mapLoading') {
      finishSurvivalMapLoad(room, now);
    }
    processSurvivalHeals(room, now);
    processSurvivalRescue(room, now);
  } else if (room.mode === 'ffa' && room.ffa) {
    if (room.phase === 'prep' && now >= room.phaseEnd) {
      room.phase = 'ffa';
      room.ffa.startedAt = now;
      room.ffa.endsAt = now + FFA_DURATION_MS;
      room.phaseEnd = room.ffa.endsAt;
      broadcastRoom(room, {
        type: 'ffaState',
        phase: 'ffa',
        phaseRemain: FFA_DURATION_MS,
        killTarget: FFA_KILL_TARGET,
      });
    } else if (room.phase === 'ffa') {
      updateFfaRespawns(room, now);
      if (now >= room.ffa.endsAt) {
        endFfaMatch(room, null, 'timeout');
      }
    }
  } else if (room.mode === 'mutation' && room.mutation) {
    updateMutation(room, now);
  } else if (room.phase === 'prep' && now >= room.phaseEnd) {
    room.phase = 'round';
    room.phaseEnd = now + ROUND_LIMIT_MS;
    broadcastRoom(room, {
      type: 'round',
      phase: 'round',
      round: room.round,
      phaseMs: ROUND_LIMIT_MS,
    });
  } else if (room.phase === 'round' && now >= room.phaseEnd) {
    const blueAlive = aliveCount(room, 'blue');
    const redAlive = aliveCount(room, 'red');
    endRound(room, blueAlive === redAlive ? null : (blueAlive > redAlive ? 'blue' : 'red'));
  } else if (room.phase === 'roundEnd' && now >= room.phaseEnd) {
    if (room.blueScore >= MATCH_POINT || room.redScore >= MATCH_POINT) {
      room.phase = 'matchEnd';
      room.phaseEnd = now;
      room.returnedIds.clear();
      broadcastRoom(room, {
        type: 'matchEnd',
        matchId: room.matchId,
        winnerTeam: room.blueScore > room.redScore ? 'blue' : (room.redScore > room.blueScore ? 'red' : null),
        blueScore: room.blueScore,
        redScore: room.redScore,
        mapId: room.mapId,
        rounds: room.round,
        playedAt: new Date(room.matchStartedAt || now).toISOString(),
        durationMs: Math.max(0, now - (room.matchStartedAt || now)),
        players: Array.from(room.memberIds)
          .map(id => clients.get(id))
          .filter(Boolean)
          .map(client => ({
            id: client.id,
            name: client.name,
            team: client.team,
            kills: client.matchKills || 0,
            deaths: client.matchDeaths || 0,
            assists: client.matchAssists || 0,
            damage: client.matchDamage || 0,
          })),
      });
    } else {
      room.round++;
      beginPrep(room);
    }
  }

  const survivalMode = room.mode === 'survival' && room.survival;
  const ffaMode = room.mode === 'ffa' && room.ffa;
  const mutationMode = room.mode === 'mutation' && room.mutation;
  const teamMode = (room.mode || 'team') === 'team';
  const teamSizes = teamMode
    ? {
      blue: teamPlayers(room, 'blue').length,
      red: teamPlayers(room, 'red').length,
    }
    : { blue: 0, red: 0 };
  if (!survivalMode
      && !mutationMode
      && !['prep', 'ffa', 'round', 'roundEnd', 'matchEnd'].includes(room.phase)) {
    return;
  }
  const players = [];
  for (const id of room.memberIds) {
    const client = clients.get(id);
    const state = room.states.get(id);
    if (!client || !state) continue;
    const survivalProfile = survivalMode ? ensureSurvivalProfile(client) : null;
    if (survivalProfile) {
      state.maxHp = survivalMaxHp(survivalProfile);
      state.hp = Math.min(state.hp, state.maxHp);
    }
    const ammoWeapon = survivalProfile
      ? (SURVIVAL_WEAPONS[state.weapon] ? state.weapon : survivalProfile.selectedWeapon)
      : state.weapon;
    const ammoSlot = survivalProfile && ammoWeapon
      ? survivalProfile.weapons?.[ammoWeapon]
      : null;
    const mutationSkill = mutationMode ? mutationSkillRuntime(room, id) : null;
    const mutationActionPolicy = mutationMode
      ? mutationSkillActionPolicy(room, id)
      : null;
    players.push({
      id,
      name: client.name,
      team: client.team,
      isAI: !!client.isAI,
      x: state.x, y: state.y, z: state.z,
      yaw: state.yaw, pitch: state.pitch,
      height: state.height,
      weapon: state.weapon,
      aiming: !!state.aiming,
      ammo: ammoSlot ? Math.max(0, Number(ammoSlot.ammo) || 0) : Math.max(0, Number(state.ammo) || 0),
      reserve: ammoSlot ? Math.max(0, Number(ammoSlot.reserve) || 0) : Math.max(0, Number(state.reserve) || 0),
      medkits: survivalProfile
        ? Math.max(0, Number(survivalProfile.medkits) || 0)
        : Math.max(0, Number(state.medkits) || 0),
      smokeCharges: survivalProfile
        ? Math.max(0, Number(survivalProfile.smokeCharges) || 0)
        : Math.max(0, Number(state.smokeCharges) || 0),
      flashCharges: survivalProfile
        ? Math.max(0, Number(survivalProfile.flashCharges) || 0)
        : Math.max(0, Number(state.flashCharges) || 0),
      stunRemain: Math.max(0, (state.stunUntil || 0) - now),
      vulnerableRemain: Math.max(0, (state.vulnerableUntil || 0) - now),
      reloadRemain: state.reloadRemain || 0,
      boltRemain: state.boltRemain || 0,
      meleeRemain: state.meleeRemain || 0,
      meleeHeavy: !!state.meleeHeavy,
      crouching: !!state.crouching,
      rescuingTargetId: state.rescuingTargetId || null,
      alive: !!state.alive,
      observer: !!state.observer,
      downed: !!state.downed,
      connected: client.connected !== false,
      hp: state.hp,
      maxHp: state.maxHp || 100,
      armor: state.armor,
      spawnSlot: state.spawnSlot,
      spawnX: state.spawnX,
      spawnZ: state.spawnZ,
      spawnYaw: state.spawnYaw,
      positionReady: state.positionReady !== false,
      kills: client.matchKills || 0,
      deaths: client.matchDeaths || 0,
      assists: client.matchAssists || 0,
      damage: client.matchDamage || 0,
      teamNumber: teamMode
        ? (client.teamNumber ?? null)
        : ((ffaMode || mutationMode) && room.memberIds.size > 1
          ? (client.teamNumber ?? null)
          : null),
      teamSize: teamMode
        ? (teamSizes[client.team] || 0)
        : ((ffaMode || mutationMode) && room.memberIds.size > 1
          ? room.memberIds.size
          : 0),
      personalColor: client.personalColor || client.ffaColor || null,
      ffaColor: ffaMode ? (client.ffaColor || null) : null,
      mutationEnergy: mutationMode
        ? (room.mutation.energy.get(id) ?? 0)
        : null,
      mutationEliminated: mutationMode
        ? room.mutation.eliminated.has(id)
        : false,
      mutationWins: mutationMode ? (client.mutationWins || 0) : 0,
      mutationLosses: mutationMode ? (client.mutationLosses || 0) : 0,
      mutationByes: mutationMode ? (client.mutationByes || 0) : 0,
      mutationSkillState: mutationSkill?.state || null,
      mutationSkillUsed: !!mutationSkill?.used,
      mutationCanMove: mutationActionPolicy ? mutationActionPolicy.canMove : true,
      mutationCanUseWeapons: mutationActionPolicy
        ? mutationActionPolicy.canUseWeapons
        : true,
      mutationCanUseThrowables: mutationActionPolicy
        ? mutationActionPolicy.canUseThrowables
        : true,
      mutationSkillRemain: mutationSkill
        ? mutationSkillRemain(room, id, now)
        : 0,
      mutationSkillId: mutationSkill?.skillId || null,
      mutationSkillSelectionOpen: mutationMode
        ? (!!room.mutation.selectionOpen && !!mutationSkill?.selectionOpen)
        : false,
      mutationSkillTarget: mutationSkill?.target
        ? { ...mutationSkill.target }
        : (mutationSkill?.omenTarget ? { ...mutationSkill.omenTarget } : null),
      mutationShadowHp: mutationSkill?.omenTarget
        ? Math.max(0, Number(mutationSkill.shadowHp) || 0)
        : 0,
      mutationShadowMaxHp: mutationSkill?.omenTarget
        ? Math.max(0, Number(mutationSkill.shadowMaxHp) || 0)
        : 0,
      mapId: state.mapId || null,
      pairingId: state.pairingId || null,
      respawnRemain: ffaMode && !state.alive && state.respawnAt
        ? Math.max(0, state.respawnAt - now)
        : 0,
      invulnRemain: ffaMode ? Math.max(0, (state.invulnUntil || 0) - now) : 0,
      shotAgeMs: Math.max(0, now - (client.lastShotAt || 0)),
      survivalKills: client.survivalKills || 0,
      survivalWaveKills: client.survivalWaveKills || 0,
      survivalCoins: survivalProfile
        ? survivalProfile.coins
        : (client.survivalCoins || 0),
      skins: client.skins || {},
    });
  }

  const phase = survivalMode ? room.survival.phase : room.phase;
  const phaseRemain = survivalMode
    ? Math.max(0, room.survival.phaseEnd - now)
    : (mutationMode
      ? Math.max(0, (room.mutation.phaseEnd || 0) - now)
      : (ffaMode
      ? Math.max(0, (
        room.phase === 'prep'
          ? room.phaseEnd - now
          : (room.ffa.endsAt || room.phaseEnd) - now
      ))
      : Math.max(0, room.phaseEnd - now)));
  const snapshot = {
    type: 'snapshot',
    serverTime: now,
    phase,
    mode: room.mode || 'team',
    mapId: survivalMode
      ? room.survival.mapId
      : (mutationMode ? 'mutation_hub' : room.mapId),
    round: room.round,
    blueScore: room.blueScore,
    redScore: room.redScore,
    phaseRemain,
    ffa: ffaMode ? {
      killTarget: FFA_KILL_TARGET,
      winnerId: room.ffa.winnerId || null,
      finishReason: room.ffa.finishReason || null,
    } : null,
    killTarget: ffaMode ? FFA_KILL_TARGET : null,
    mutation: mutationMode ? {
      phase: room.mutation.phase,
      round: room.mutation.round,
      energy: Object.fromEntries(room.mutation.energy),
      records: Object.fromEntries(players.map(player => [
        player.id,
        {
          wins: player.mutationWins || 0,
          losses: player.mutationLosses || 0,
          byes: player.mutationByes || 0,
          eliminated: !!player.mutationEliminated,
          eliminatedRound: clients.get(player.id)?.mutationEliminatedRound || null,
        },
      ])),
      eliminated: Array.from(room.mutation.eliminated),
      byeId: room.mutation.byeId || null,
      pairings: room.mutation.pairings.map(pairing => ({
        id: pairing.id,
        mapId: pairing.mapId,
        playerIds: pairing.playerIds.slice(),
        aiDriverId: pairing.aiDriverId || null,
        aiOnly: !!pairing.aiOnly,
        resolved: !!pairing.resolved,
        returned: !!pairing.returned,
        winnerId: pairing.winnerId || null,
        loserIds: Array.isArray(pairing.loserIds) ? pairing.loserIds.slice() : [],
        reason: pairing.reason || null,
        skillArenaWallsRemain: pairing.skillDuel?.phase === 'fight'
          ? Math.max(0, pairing.skillDuel.wallsUntil - now)
          : 0,
        skillArenaRemain: pairing.skillDuel?.phase === 'fight'
          ? Math.max(0, pairing.skillDuel.endsAt - now)
          : 0,
      })),
      duelRemain: room.mutation.phase === 'duel'
        ? Math.max(0, room.mutation.duelEndsAt - now)
        : 0,
      winnerId: room.mutation.winnerId || null,
    } : null,
    players,
    security: securityPublicState(room),
    vision: aggregateTeamVision(room, now),
  };
  if (!mutationMode) {
    broadcastRoom(room, snapshot);
    return;
  }
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client?.ws) continue;
    const selfState = room.states.get(id);
    const gatheringPhase = room.phase === 'mutation_hub';
    const waitingOnHub = selfState?.mapId === 'mutation_hub';
    const eliminatedSpectator = room.mutation.eliminated.has(id);
    const scopedPlayers = gatheringPhase
      ? players
      : (eliminatedSpectator
        ? players
        : (waitingOnHub
        ? players.filter(player => player.mapId === 'mutation_hub')
        : players.filter(player => (
          player.id === id
          || (selfState?.pairingId && player.pairingId === selfState.pairingId)
        ))));
    send(client.ws, {
      ...snapshot,
      mapId: selfState?.mapId || 'mutation_hub',
      players: scopedPlayers,
      security: securityPublicState(room, id),
    });
  }
}

const WEAPON_DAMAGE = {
  rifle: { head: 160, body: 40, leg: 34, fireMs: 103 },
  revolver: {
    head: 159, body: 55, leg: 46,
    headFar: 145, bodyFar: 50, legFar: 42,
    falloffDistance: 30, fireMs: 250,
  },
  sniper: { head: 255, body: 150, leg: 120, fireMs: 850 },
  shotgun: { head: 44, body: 22, leg: 19, fireMs: 350 },
  odin: { head: 95, body: 38, leg: 32, fireMs: 65 },
};

function mutationApplyOmenShadowDamage(
  room,
  attacker,
  target,
  weaponKey,
  distance,
  damageOverride
) {
  if (room?.mode !== 'mutation' || room.phase !== 'mutation_duel') return false;
  const runtime = mutationSkillRuntime(room, target.id);
  if (!runtime || runtime.state !== 'omenShift' || !runtime.omenTarget) return false;
  const attackerState = room.states.get(attacker.id);
  const pairing = mutationSkillPairingFor(room, attacker.id);
  if (!attackerState || !pairing || pairing.resolved
      || !pairing.playerIds.includes(target.id)) return true;
  const point = runtime.omenTarget;
  const maxDistance = weaponKey === 'orbital'
    ? Infinity
    : (weaponKey === 'sniper' ? 300 : 160);
  const hitDistance = Math.hypot(
    attackerState.x - point.x,
    attackerState.y - point.y,
    attackerState.z - point.z
  );
  if (hitDistance > maxDistance) return true;
  let damage = Number(damageOverride);
  if (!Number.isFinite(damage)) {
    const weapon = WEAPON_DAMAGE[weaponKey];
    if (!weapon) return true;
    const farDistance = Number.isFinite(Number(distance))
      ? Number(distance)
      : hitDistance;
    damage = farDistance > Number(weapon.falloffDistance)
      && weapon.bodyFar !== undefined
      ? weapon.bodyFar
      : (weapon.body || 0);
    if (weaponKey === 'odin' && farDistance > 30) damage = Math.max(1, damage * 0.82);
  }
  damage = Math.max(0, Math.min(300, damage));
  runtime.shadowHp = Math.max(0, runtime.shadowHp - damage);
  attacker.matchDamage = (attacker.matchDamage || 0) + Math.round(damage);
  recordDamageInteraction(attacker, target, 'body', damage, weaponKey);
  broadcastMutationSkillEffect(room, pairing, 'omenShadowHit', {
    playerId: target.id,
    attackerId: attacker.id,
    damage: Math.round(damage),
    shadowHp: runtime.shadowHp,
    shadowMaxHp: runtime.shadowMaxHp,
    x: point.x,
    y: point.y,
    z: point.z,
  });
  sendMutationSkillState(room, target.id);
  if (runtime.shadowHp <= 0) mutationCancelOmenShift(room, target.id, 'destroyed');
  return true;
}

function applyDamage(room, attacker, target, weaponKey, part, distance, damageOverride, options = {}) {
  const survivalDamage = room.mode === 'survival'
    && room.phase === 'survival'
    && room.survival
    && !['defeat', 'victory'].includes(room.survival.phase);
  const ffaDamage = room.mode === 'ffa'
    && room.phase === 'ffa'
    && room.ffa
    && !room.ffa.ended;
  const mutationDamage = room.mode === 'mutation'
    && room.phase === 'mutation_duel'
    && room.mutation
    && !room.mutation.ended;
  if (room.phase !== 'round' && !survivalDamage && !ffaDamage && !mutationDamage) return;
  if (!attacker || !target) return;
  if (attacker.id === target.id && !options.allowSelf) return;
  if (!attacker.team) return;
  if (!ffaDamage && !mutationDamage && attacker.team === target.team && !options.allowFriendly) return;

  const attackerState = room.states.get(attacker.id);
  const targetState = room.states.get(target.id);
  if (!attackerState || !targetState) return;
  if (attackerState.observer || targetState.observer) return;
  const mutationPairing = mutationDamage
    ? mutationPairingForPlayer(room, attacker.id)
    : null;
  const mutationCombatMapId = mutationPairing?.skillDuel
    ? MUTATION_SKILL_ARENA_MAP
    : mutationPairing?.mapId;
  if (mutationDamage && (
    !mutationPairing
    || !mutationPairing.playerIds.includes(target.id)
    || attackerState.mapId !== mutationCombatMapId
    || targetState.mapId !== mutationCombatMapId
  )) return;
  if (!attackerState.alive && !options.allowDeadAttacker) return;
  if (!targetState.alive) return;
  if (mutationDamage
      && mutationApplyOmenShadowDamage(
        room,
        attacker,
        target,
        weaponKey,
        distance,
        damageOverride
      )) return;
  if (mutationDamage && mutationPairing
      && !mutationSkillTargetable(room, target.id)) return;
  if (ffaDamage && (targetState.invulnUntil || 0) > Date.now()) return;

  const dx = attackerState.x - targetState.x;
  const dz = attackerState.z - targetState.z;
  const maxHitDistance = weaponKey === 'sniper' ? 300 : 160;
  if (!options.ignoreRange && Math.hypot(dx, dz) > maxHitDistance) return;

  let damage = Number(damageOverride);
  if (!Number.isFinite(damage)) {
    const weapon = WEAPON_DAMAGE[weaponKey];
    if (!weapon) return;
    const farPart = `${part}Far`;
    damage = (
      Number(distance) > Number(weapon.falloffDistance)
      && weapon[farPart] !== undefined
    )
      ? weapon[farPart]
      : (weapon[part] || weapon.body);
    if (weaponKey === 'odin' && Number(distance) > 30) damage = Math.max(1, damage * 0.82);
  }
  if ((targetState.vulnerableUntil || 0) > Date.now()) damage *= 2;
  damage = Math.max(0, Math.min(300, damage));
  const isEnemyHit = (ffaDamage || mutationDamage)
    ? attacker.id !== target.id
    : attacker.team !== target.team;
  if (isEnemyHit) {
    attacker.matchDamage = (attacker.matchDamage || 0) + Math.round(damage);
  }
  if (!survivalDamage) {
    recordDamageInteraction(attacker, target, part, damage, weaponKey);
  }

  const absorb = Math.min(targetState.armor, damage * 0.66);
  targetState.armor = Math.max(0, targetState.armor - absorb);
  targetState.hp = Math.max(0, targetState.hp - (damage - absorb));
  const mutationIntercepted = targetState.hp <= 0
    && mutationDamage
    && mutationPairing
    && mutationTryInterceptLethal(
      room,
      attacker,
      target,
      mutationPairing,
      weaponKey,
      part
    );

  if (!options.suppressDamageBroadcast) {
    const damageMessage = {
      type: 'damage',
      attackerId: attacker.id,
      targetId: target.id,
      part,
      damage: Math.round(damage),
      hp: Math.round(targetState.hp),
      armor: Math.round(targetState.armor),
      mutationIntercepted: !!mutationIntercepted,
    };
    if (mutationDamage && mutationPairing) {
      broadcastMutationPairing(room, mutationPairing.id, damageMessage);
    } else {
      broadcastRoom(room, damageMessage);
    }
  }

  if (targetState.hp <= 0) {
    if (mutationDamage && mutationPairing) {
      if (!mutationIntercepted) {
        mutationFinalizeKill(room, mutationPairing, target, attacker, weaponKey, part);
      }
      return;
    }
    targetState.alive = false;
    releaseSecurityController(room, target.id);
    if (survivalDamage) {
      targetState.downed = true;
      targetState.hp = 0;
      targetState.aiming = false;
      targetState.aimStage = 0;
      target.survivalDowns = (target.survivalDowns || 0) + 1;
      broadcastRoom(room, {
        type: 'survivalPlayerDowned',
        playerId: target.id,
        attackerId: attacker.id,
        weapon: weaponKey,
      });
      checkSurvivalWipe(room);
      return;
    }
    if (mutationDamage && mutationPairing) {
      target.matchDeaths = (target.matchDeaths || 0) + 1;
      attacker.matchKills = (attacker.matchKills || 0) + 1;
      targetState.aiming = false;
      targetState.aimStage = 0;
      const killMessage = {
        type: 'kill',
        attackerId: attacker.id,
        targetId: target.id,
        attackerName: attacker.name || '玩家',
        targetName: target.name || '玩家',
        attackerTeam: 'mutation',
        targetTeam: 'mutation',
        weapon: weaponKey,
        headshot: part === 'head',
        assistIds: [],
        ffa: true,
        mutation: true,
      };
      broadcastMutationPairing(room, mutationPairing.id, killMessage);
      sendFfaDeathReport(room, target, attacker, 'mutation');
      resolveMutationPairing(room, mutationPairing, attacker.id, 'kill');
      checkMutationRoundResolved(room);
      return;
    }
    if (ffaDamage) {
      if (isEnemyHit) attacker.matchKills = (attacker.matchKills || 0) + 1;
      target.matchDeaths = (target.matchDeaths || 0) + 1;
      targetState.respawnAt = Date.now() + FFA_RESPAWN_MS;
      targetState.aiming = false;
      targetState.aimStage = 0;
      broadcastRoom(room, {
        type: 'kill',
        attackerId: attacker.id,
        targetId: target.id,
        attackerName: attacker.name || '玩家',
        targetName: target.name || '玩家',
        attackerTeam: attacker.team,
        targetTeam: target.team,
        weapon: weaponKey,
        headshot: part === 'head',
        assistIds: [],
        ffa: true,
        respawnMs: FFA_RESPAWN_MS,
      });
      sendFfaDeathReport(room, target, attacker);
      if (isEnemyHit && attacker.matchKills >= FFA_KILL_TARGET) {
        endFfaMatch(room, attacker.id, 'killTarget');
      }
      return;
    }
    if (isEnemyHit) attacker.matchKills = (attacker.matchKills || 0) + 1;
    target.matchDeaths = (target.matchDeaths || 0) + 1;
    const assistIds = recordKillInteraction(room, attacker, target);
    broadcastRoom(room, {
      type: 'kill',
      attackerId: attacker.id,
      targetId: target.id,
      attackerName: attacker.name || '玩家',
      targetName: target.name || '玩家',
      attackerTeam: attacker.team,
      targetTeam: target.team,
      weapon: weaponKey,
      headshot: part === 'head',
      assistIds,
    });
    sendRoundReport(room, target, 'death');
    if (!options.deferElimination) checkElimination(room);
  }
}

wss.on('connection', ws => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  const client = {
    id: 'p' + nextClientId++,
    ws,
    ip: normalizedIp(ws),
    connected: true,
    name: '玩家' + nextClientId,
    roomId: null,
    team: null,
    skins: {},
    ready: false,
    lastShotAt: 0,
    lastStateAt: 0,
    lastBarrelAt: 0,
    matchKills: 0,
    matchDeaths: 0,
    matchAssists: 0,
    matchDamage: 0,
    roundStats: createRoundStats(),
    voiceJoined: false,
    voiceMicEnabled: false,
    voiceSpeaking: false,
    lastVoiceStateAt: 0,
    freeObserver: null,
  };
  clients.set(client.id, client);
  send(ws, { type: 'welcome', id: client.id, serverTime: Date.now() });

  ws.on('message', raw => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'hello') {
      client.name = safeText(msg.name, 20) || client.name;
      client.skins = sanitizeSkins(msg.skins);
      send(ws, { type: 'hello', id: client.id, name: client.name, serverTime: Date.now() });
      const currentRoom = client.roomId ? rooms.get(client.roomId) : null;
      if (currentRoom) broadcastLobby(currentRoom);
      return;
    }

    if (msg.type === 'createRoom') {
      leaveRoom(client);
      const code = makeCode();
      const room = {
        code,
        ownerId: client.id,
        mapId: ['battlefield', 'desert', 'indoor_complex', 'medieval_manor', 'abandoned_factory'].includes(msg.mapId)
          ? msg.mapId
          : 'battlefield',
        mode: 'team',
        memberIds: new Set([client.id]),
        states: new Map(),
        returnedIds: new Set(),
        finalProjectileFx: new Set(),
        visionReports: new Map(),
        mapPings: [],
        nextAiNumber: 1,
        phase: 'lobby',
        round: 0,
        blueScore: 0,
        redScore: 0,
        security: defaultSecurityState(),
        phaseEnd: 0,
      };
      rooms.set(code, room);
      client.roomId = code;
      client.team = 'blue';
      broadcastLobby(room);
      return;
    }

    if (msg.type === 'joinRoom') {
      const code = safeText(msg.code, 5).toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        send(ws, { type: 'error', message: '房间不存在' });
        return;
      }
      if (room.phase !== 'lobby') {
        const reconnect = tryMatchReconnect(room, client);
        if (!reconnect.ok) {
          send(ws, { type: 'error', message: reconnect.message });
        }
        return;
      }
      leaveRoom(client);
      if (room.mode === 'survival') {
        if (room.memberIds.size >= MAX_SURVIVAL_PLAYERS) {
          send(ws, { type: 'error', message: '生存小队已满（最多 10 人）' });
          return;
        }
        room.memberIds.add(client.id);
        client.roomId = code;
        client.team = 'blue';
        client.ready = false;
        broadcastLobby(room);
        return;
      }
      if (room.mode === 'ffa') {
        if (room.memberIds.size >= MAX_FFA_PLAYERS) {
          send(ws, { type: 'error', message: '乱斗房间已满（最多 10 人）' });
          return;
        }
        room.memberIds.add(client.id);
        client.roomId = code;
        client.team = 'ffa';
        client.ready = false;
        broadcastLobby(room);
        return;
      }
      if (room.mode === 'mutation') {
        if (room.memberIds.size >= MAX_FFA_PLAYERS) {
          send(ws, { type: 'error', message: '异变轮战房间已满（最多 10 人）' });
          return;
        }
        room.memberIds.add(client.id);
        client.roomId = code;
        client.team = 'mutation';
        client.ready = false;
        broadcastLobby(room);
        return;
      }
      const blue = teamPlayers(room, 'blue').length;
      const red = teamPlayers(room, 'red').length;
      let team = null;
      if (blue <= red && blue < MAX_TEAM) team = 'blue';
      else if (red < MAX_TEAM) team = 'red';
      if (!team) {
        send(ws, { type: 'error', message: '房间已满' });
        return;
      }
      room.memberIds.add(client.id);
      client.roomId = code;
      client.team = team;
      client.ready = false;
      broadcastLobby(room);
      return;
    }

    const room = client.roomId ? rooms.get(client.roomId) : null;
    if (!room) return;

    if (msg.type === 'toggleFreeObserver') {
      if (client.isAI) return;
      const enabled = !!msg.enabled;
      const ok = setFreeObserver(room, client, enabled);
      const state = room.states.get(client.id);
      if (!ok) {
        send(ws, {
          type: 'survivalActionResult',
          ok: false,
          message: '当前状态无法进入自由旁观',
        });
      }
      send(ws, freeObserverPayload(state, ok && enabled));
      return;
    }

    if (msg.type === 'voiceJoin') {
      if (client.isAI) return;
      client.voiceJoined = true;
      client.voiceSpeaking = false;
      broadcastVoicePresence(room);
      return;
    }

    if (msg.type === 'voiceLeave') {
      resetClientVoice(client);
      broadcastVoicePresence(room);
      return;
    }

    if (msg.type === 'voiceState') {
      if (client.isAI || !client.voiceJoined) return;
      const now = Date.now();
      const micEnabled = !!msg.micEnabled;
      const speaking = micEnabled && !!msg.speaking;
      const micChanged = micEnabled !== !!client.voiceMicEnabled;
      if (!micChanged && now - (client.lastVoiceStateAt || 0) < 90) return;
      client.lastVoiceStateAt = now;
      client.voiceMicEnabled = micEnabled;
      client.voiceSpeaking = speaking;
      broadcastVoicePresence(room);
      return;
    }

    if (msg.type === 'voiceSignal') {
      if (client.isAI || !client.voiceJoined) return;
      const target = clients.get(String(msg.targetId || ''));
      if (!target || target.isAI || !target.voiceJoined || !canHearVoice(room, client, target)) {
        return;
      }
      const signal = msg.signal;
      if (!signal || typeof signal !== 'object' || Array.isArray(signal)) return;
      let serialized;
      try {
        serialized = JSON.stringify(signal);
      } catch {
        return;
      }
      if (!serialized || Buffer.byteLength(serialized, 'utf8') > 64 * 1024) return;
      send(target.ws, {
        type: 'voiceSignal',
        fromId: client.id,
        signal,
      });
      return;
    }

    if (msg.type === 'mapPing') {
      if (client.isAI) return;
      const survivalMode = room.mode === 'survival' && room.survival;
      const activePhase = survivalMode ? room.survival.phase : room.phase;
      const allowedPhases = survivalMode
        ? ['prep', 'wave', 'portal']
        : ['prep', 'round'];
      if (!allowedPhases.includes(activePhase)) return;
      const activeMapId = survivalMode ? room.survival.mapId : room.mapId;
      if (String(msg.mapId || '') !== activeMapId) return;
      const x = Number(msg.x);
      const z = Number(msg.z);
      const requestedFloor = Number(msg.floor);
      if (activeMapId === 'medieval_manor'
          && (!Number.isInteger(requestedFloor)
            || requestedFloor < 0
            || requestedFloor > 2)) {
        return;
      }
      const bounds = mapPingBounds(activeMapId);
      if (!Number.isFinite(x) || !Number.isFinite(z)
          || Math.abs(x) > bounds.halfX + 0.5
          || Math.abs(z) > bounds.halfZ + 0.5) {
        return;
      }
      const now = Date.now();
      const pingToken = safeText(msg.pingId, 40);
      if (!pingToken) return;
      const id = `${client.id}:${pingToken}`;
      const ping = {
        type: 'mapPing',
        id,
        ownerId: client.id,
        name: client.name || '玩家',
        team: client.team,
        mapId: activeMapId,
        floor: activeMapId === 'medieval_manor' ? requestedFloor : null,
        x,
        z,
        createdAt: now,
        expiresAt: now + 5000,
      };
      if (!Array.isArray(room.mapPings)) room.mapPings = [];
      room.mapPings = room.mapPings.filter(item =>
        item && Number(item.expiresAt) > now && item.id !== id);
      room.mapPings.push(ping);
      const teamPings = room.mapPings
        .filter(item => item.team === client.team)
        .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
      const removedIds = [];
      while (teamPings.length > 10) {
        const removed = teamPings.shift();
        removedIds.push(removed.id);
        room.mapPings = room.mapPings.filter(item => item.id !== removed.id);
      }
      broadcastTeam(room, client.team, {
        type: 'mapPing',
        ping,
        removedIds,
      });
      return;
    }

    if (msg.type === 'switchTeam') {
      if (room.phase !== 'lobby') return;
      if (room.mode === 'survival' || room.mode === 'ffa' || room.mode === 'mutation') return;
      const team = msg.team === 'red' ? 'red' : 'blue';
      if (teamPlayers(room, team).length >= MAX_TEAM) {
        send(ws, { type: 'error', message: '该队伍已满' });
        return;
      }
      client.team = team;
      client.ready = false;
      broadcastLobby(room);
      return;
    }

    if (msg.type === 'addAI') {
      if (room.ownerId !== client.id || room.phase !== 'lobby') {
        return;
      }
      const team = (room.mode === 'survival' || room.mode === 'ffa' || room.mode === 'mutation')
        ? 'blue'
        : (msg.team === 'red' ? 'red' : 'blue');
      const aiClient = addAIClient(room, team);
      if (!aiClient) {
        send(ws, {
          type: 'error',
          message: room.mode === 'survival'
            ? '生存小队已满（最多 10 人）'
            : ((room.mode === 'ffa' || room.mode === 'mutation')
              ? '房间已满（最多 10 人）'
              : '该队伍已满，无法添加电脑玩家'),
        });
        return;
      }
      broadcastLobby(room);
      return;
    }

    if (msg.type === 'removeAI') {
      if (room.ownerId !== client.id || room.phase !== 'lobby') return;
      const target = clients.get(String(msg.id || ''));
      if (!target?.isAI || target.roomId !== room.code) return;
      room.memberIds.delete(target.id);
      room.states.delete(target.id);
      clients.delete(target.id);
      broadcastLobby(room);
      return;
    }

    if (msg.type === 'ready') {
      if (room.phase !== 'lobby') return;
      client.ready = !!msg.ready;
      broadcastLobby(room);
      return;
    }

    if (msg.type === 'setMap') {
      if (room.ownerId !== client.id || room.phase !== 'lobby') return;
      if (room.mode === 'survival' || room.mode === 'mutation') return;
      if (['battlefield', 'desert', 'indoor_complex', 'medieval_manor', 'abandoned_factory'].includes(msg.mapId)) {
        room.mapId = msg.mapId;
        broadcastLobby(room);
      }
      return;
    }

    if (msg.type === 'setMode') {
      if (room.ownerId !== client.id || room.phase !== 'lobby') return;
      if (['team', 'survival', 'ffa', 'mutation'].includes(msg.mode)) {
        room.mode = msg.mode;
        if (room.mode === 'survival') {
          room.mapId = 'battlefield';
          for (const id of room.memberIds) {
            const member = clients.get(id);
            if (member) {
              member.team = 'blue';
              member.ready = !!member.isAI;
            }
          }
        } else if (room.mode === 'ffa') {
          for (const id of room.memberIds) {
            const member = clients.get(id);
            if (member) {
              member.team = 'ffa';
              member.ready = !!member.isAI;
            }
          }
        } else if (room.mode === 'mutation') {
          for (const id of room.memberIds) {
            const member = clients.get(id);
            if (member) {
              member.team = 'mutation';
              member.ready = !!member.isAI;
            }
          }
        } else {
          let index = 0;
          for (const id of room.memberIds) {
            const member = clients.get(id);
            if (member) {
              member.team = index++ % 2 === 0 ? 'blue' : 'red';
              member.ready = !!member.isAI;
            }
          }
        }
        broadcastLobby(room);
      }
      return;
    }

    if (msg.type === 'startMatch') {
      if (room.ownerId !== client.id || room.phase !== 'lobby') return;
      const members = room.memberIds.size;
      const allReady = room.memberIds.size > 0 && [...room.memberIds].every(id => clients.get(id)?.ready);
      if (room.mode === 'survival') {
        if (members < 1 || members > MAX_SURVIVAL_PLAYERS || !allReady) {
          send(ws, { type: 'error', message: '所有生存小队成员准备后才能开始' });
          return;
        }
      } else if (room.mode === 'ffa') {
        if (members < 1 || members > MAX_FFA_PLAYERS || !allReady) {
          send(ws, { type: 'error', message: '所有乱斗玩家准备后才能开始' });
          return;
        }
      } else if (room.mode === 'mutation') {
        if (members < 2 || members > MAX_FFA_PLAYERS || !allReady) {
          send(ws, { type: 'error', message: '至少两名玩家准备后才能开始异变轮战' });
          return;
        }
      } else if (!teamPlayers(room, 'blue').length
          || !teamPlayers(room, 'red').length
          || !allReady) {
        send(ws, { type: 'error', message: '双方至少各一人，且所有玩家准备后才能开始' });
        return;
      }
      beginLanLoading(room);
      return;
    }

    if (msg.type === 'lanLoadingProgress' || msg.type === 'lanLoadingComplete') {
      if (room.phase !== 'loading' || !room.loading) return;
      if (room.loading.progress[client.id] === undefined) return;
      const progress = msg.type === 'lanLoadingComplete'
        ? 1
        : Math.max(0, Math.min(1, Number(msg.progress) || 0));
      room.loading.progress[client.id] = Math.max(
        room.loading.progress[client.id],
        progress
      );
      broadcastLanLoadingStatus(room);
      return;
    }

    if (msg.type === 'visionUpdate') {
      if (room.mode !== 'team' || !['prep', 'round'].includes(room.phase)) return;
      const now = Date.now();
      if (now - (client.lastVisionAt || 0) < 80) return;
      client.lastVisionAt = now;
      const state = room.states.get(client.id);
      if (!state?.alive) return;
      const targets = [...new Set(
        (Array.isArray(msg.targets) ? msg.targets : [])
          .map(id => String(id || ''))
          .filter(id => room.memberIds.has(id))
      )].slice(0, 10);
      room.visionReports?.set(client.id, {
        targets,
        expiresAt: now + 550,
      });
      return;
    }

    if (msg.type === 'aiVision') {
      if (room.mode !== 'team' || room.ownerId !== client.id) return;
      if (!['prep', 'round'].includes(room.phase)) return;
      const now = Date.now();
      const reports = Array.isArray(msg.observers) ? msg.observers.slice(0, 10) : [];
      for (const item of reports) {
        const observer = clients.get(String(item?.id || ''));
        if (!observer?.isAI || observer.roomId !== room.code) continue;
        const state = room.states.get(observer.id);
        if (!state?.alive) {
          room.visionReports?.delete(observer.id);
          continue;
        }
        const targets = [...new Set(
          (Array.isArray(item.targets) ? item.targets : [])
            .map(id => String(id || ''))
            .filter(id => room.memberIds.has(id))
        )].slice(0, 10);
        room.visionReports?.set(observer.id, {
          targets,
          expiresAt: now + 550,
        });
      }
      return;
    }

    if (msg.type === 'securityEnter') {
      const state = room.states.get(client.id);
      if (!isSecurityAvailable(room, client.id)
          || !ensureSecurityState(room).powered
          || !state
          || !state.alive
          || state.downed
          || state.observer) {
        send(ws, { type: 'securityDenied', message: '当前无法使用监控终端' });
        return;
      }
      const security = ensureSecurityState(room);
      if (security.controllerId && security.controllerId !== client.id) {
        send(ws, { type: 'securityDenied', message: '监控终端正在被其他玩家使用' });
        return;
      }
      if (!securityNear(state, SECURITY_TERMINAL, SECURITY_TERMINAL.radius)) {
        send(ws, { type: 'securityDenied', message: '请靠近监控终端后按 F' });
        return;
      }
      security.controllerId = client.id;
      security.cameraIndex = 0;
      security.yaw = SECURITY_CAMERA_YAWS[0];
      security.pitch = SECURITY_BASE_PITCH;
      broadcastSecurityState(room);
      return;
    }

    if (msg.type === 'securityLook') {
      const security = room.security;
      if (!isSecurityAvailable(room, client.id)
          || !security
          || !security.powered
          || security.controllerId !== client.id) {
        return;
      }
      const index = Math.max(0, Math.min(
        SECURITY_CAMERA_COUNT - 1,
        Math.floor(Number(security.cameraIndex) || 0)
      ));
      const baseYaw = SECURITY_CAMERA_YAWS[index];
      const yaw = Number(msg.yaw);
      const pitch = Number(msg.pitch);
      if (Number.isFinite(yaw)) {
        security.yaw = Math.max(
          baseYaw - SECURITY_YAW_LIMIT,
          Math.min(baseYaw + SECURITY_YAW_LIMIT, yaw)
        );
      }
      if (Number.isFinite(pitch)) {
        security.pitch = Math.max(
          SECURITY_PITCH_MIN,
          Math.min(SECURITY_PITCH_MAX, pitch)
        );
      }
      return;
    }

    if (msg.type === 'securityCamera') {
      const security = room.security;
      if (!isSecurityAvailable(room, client.id)
          || !security
          || !security.powered
          || security.controllerId !== client.id) {
        return;
      }
      const direction = Number(msg.direction) < 0 ? -1 : 1;
      security.cameraIndex = (
        (security.cameraIndex + direction) % SECURITY_CAMERA_COUNT
        + SECURITY_CAMERA_COUNT
      ) % SECURITY_CAMERA_COUNT;
      security.yaw = SECURITY_CAMERA_YAWS[security.cameraIndex];
      security.pitch = SECURITY_BASE_PITCH;
      broadcastSecurityState(room);
      return;
    }

    if (msg.type === 'securityExit') {
      const security = room.security;
      if (!security || security.controllerId !== client.id) return;
      security.controllerId = null;
      broadcastSecurityState(room);
      return;
    }

    if (msg.type === 'securityPowerToggle') {
      if (!isSecurityAvailable(room, client.id)) {
        send(ws, { type: 'securityDenied', message: '当前地图没有可用的配电箱' });
        return;
      }
      const state = room.states.get(client.id);
      const security = ensureSecurityState(room);
      if (!state
          || !state.alive
          || state.downed
          || state.observer
          || !securityNear(state, SECURITY_POWER_PANEL, SECURITY_POWER_PANEL.radius)) {
        send(ws, { type: 'securityDenied', message: '请靠近配电箱后长按 F' });
        return;
      }
      const now = Date.now();
      if (now - (security.lastPowerAt || 0) < SECURITY_POWER_COOLDOWN_MS) return;
      security.lastPowerAt = now;
      security.powered = !security.powered;
      security.cameraIndex = 0;
      security.yaw = SECURITY_CAMERA_YAWS[0];
      security.pitch = SECURITY_BASE_PITCH;
      if (!security.powered) security.controllerId = null;
      broadcastSecurityState(room);
      return;
    }

    if (msg.type === 'vulnerabilityStart') {
      if (room.mode !== 'team' || room.phase !== 'round') return;
      const state = room.states.get(client.id);
      if (!state || !state.alive) return;
      const now = Date.now();
      const stunMs = Math.max(0, Math.min(1500, Number(msg.stunMs) || 0));
      const vulnMs = Math.max(0, Math.min(5000, Number(msg.vulnMs) || 0));
      state.stunUntil = stunMs > 0 ? now + stunMs : 0;
      state.vulnerableUntil = vulnMs > 0 ? now + vulnMs : 0;
      broadcastRoom(room, {
        type: 'vulnerability',
        playerId: client.id,
        stunMs,
        vulnMs,
        serverTime: now,
      });
      return;
    }

    if (msg.type === 'survivalSnapshot') {
      if (room.mode !== 'survival' || room.ownerId !== client.id || !room.survival) return;
      if (room.survival.phase !== 'wave') return;
      const nextZombies = new Map();
      const list = Array.isArray(msg.zombies) ? msg.zombies.slice(0, 45) : [];
      for (const item of list) {
        const netId = safeText(item.netId, 24);
        if (!netId || room.survival.deadZombies.has(netId)) continue;
        const x = Number(item.x);
        const y = Number(item.y);
        const z = Number(item.z);
        if (![x, y, z].every(Number.isFinite)) continue;
        nextZombies.set(netId, {
          netId,
          type: ['normal', 'small', 'big', 'musician', 'leaper', 'armored', 'splitter', 'summoner'].includes(item.type)
            ? item.type
            : 'normal',
          hp: Math.max(1, Math.min(10000, Math.round(Number(item.hp) || 1))),
          maxHp: Math.max(1, Math.min(10000, Math.round(Number(item.maxHp) || 1))),
          x, y, z,
          yaw: Number(item.yaw) || 0,
          specialState: ['charge', 'leap', 'howl'].includes(item.specialState)
            ? item.specialState
            : '',
          buffed: !!item.buffed,
          slowStartedAt: item.type === 'musician'
            ? (Number(room.survival.zombies.get(netId)?.slowStartedAt)
              || Date.now() - Math.max(0, Math.min(3600000, Number(item.slowElapsedMs) || 0)))
            : 0,
        });
      }
      room.survival.zombies = nextZombies;
      room.survival.queueRemaining = Math.max(0, Math.min(200, Number(msg.queueRemaining) || 0));
      broadcastRoom(room, {
        type: 'survivalSnapshot',
        serverTime: Date.now(),
        zombies: Array.from(nextZombies.values()).map(zombie => ({
          ...zombie,
          slowElapsedMs: zombie.slowStartedAt
            ? Math.max(0, Date.now() - zombie.slowStartedAt)
            : 0,
        })),
        queueRemaining: room.survival.queueRemaining,
      }, client);
      return;
    }

    if (msg.type === 'survivalProfileRequest') {
      if (room.mode === 'survival' && room.survival) {
        settleSurvivalReload(client, Date.now());
        sendSurvivalProfile(client);
      }
      return;
    }

    if (msg.type === 'survivalTestGrant'
        && process.env.HEROES_DUEL_E2E === '1') {
      if (room.mode !== 'survival' || !room.survival) return;
      const profile = ensureSurvivalProfile(client);
      profile.coins += Math.max(0, Math.min(1000, Number(msg.coins) || 0));
      if (msg.medkits != null) {
        profile.medkits = Math.max(0, Math.min(5, Number(msg.medkits) || 0));
      }
      client.survivalCoins = profile.coins;
      sendSurvivalProfile(client);
      return;
    }

    if (msg.type === 'survivalStatUpgrade') {
      if (room.mode !== 'survival' || !room.survival) return;
      if (!['prep', 'wave', 'portal'].includes(room.survival.phase)) return;
      const state = room.states.get(client.id);
      if (!state?.alive || state.downed) return;
      const profile = ensureSurvivalProfile(client);
      const stat = String(msg.stat || '');
      if (!['hp', 'damage', 'crit'].includes(stat)) return;
      const level = Math.max(1, Math.min(
        SURVIVAL_STAT_MAX_LEVEL,
        Number(profile.stats[stat]) || 1
      ));
      if (level >= SURVIVAL_STAT_MAX_LEVEL) return;
      const cost = SURVIVAL_STAT_COSTS[level - 1];
      if (profile.coins < cost) {
        send(ws, { type: 'survivalActionResult', ok: false, message: '金币不足' });
        sendSurvivalProfile(client);
        return;
      }
      profile.coins -= cost;
      client.survivalCoins = profile.coins;
      profile.stats[stat] = level + 1;
      if (stat === 'hp') {
        const oldMax = state.maxHp || survivalMaxHp(profile);
        const newMax = survivalMaxHp(profile);
        state.maxHp = newMax;
        state.hp = Math.min(newMax, state.hp + Math.max(0, newMax - oldMax));
      }
      send(ws, { type: 'survivalActionResult', ok: true, action: 'stat', stat });
      sendSurvivalProfile(client);
      return;
    }

    if (msg.type === 'survivalShopBuy') {
      if (room.mode !== 'survival' || !room.survival) return;
      if (!['prep', 'wave', 'portal'].includes(room.survival.phase)) return;
      const state = room.states.get(client.id);
      if (!state?.alive || state.downed) return;
      const profile = ensureSurvivalProfile(client);
      const kind = String(msg.kind || '');
      const key = String(msg.key || '');
      const reject = message => {
        send(ws, { type: 'survivalActionResult', ok: false, message });
        sendSurvivalProfile(client);
      };

      if (kind === 'weapon') {
        const def = SURVIVAL_WEAPONS[key];
        if (!def) return reject('未知武器');
        if (profile.unlockedWeapons.includes(key)) return reject('武器已解锁');
        if (profile.coins < def.price) return reject('金币不足');
        profile.coins -= def.price;
        profile.unlockedWeapons.push(key);
        profile.weapons[key] = { ammo: def.mag, reserve: def.startReserve };
        profile.selectedWeapon = key;
      } else if (kind === 'ammo') {
        const def = SURVIVAL_WEAPONS[key];
        const slot = profile.weapons[key];
        if (!def || !slot) return reject('未知武器');
        if (!profile.unlockedWeapons.includes(key)) return reject('武器尚未解锁');
        const space = Math.max(0, def.reserveMax - slot.reserve);
        if (space <= 0) return reject('备弹已满');
        const amount = Math.min(def.packAmount, space);
        const cost = Math.max(1, Math.round(amount * def.packCost / def.packAmount));
        if (profile.coins < cost) return reject('金币不足');
        profile.coins -= cost;
        slot.reserve += amount;
      } else if (kind === 'medkit') {
        if (profile.medkits >= SURVIVAL_MEDKIT_MAX) return reject('医疗包已满');
        if (profile.coins < SURVIVAL_MEDKIT_PRICE) return reject('金币不足');
        profile.coins -= SURVIVAL_MEDKIT_PRICE;
        profile.medkits += 1;
      } else {
        return;
      }
      client.survivalCoins = profile.coins;
      send(ws, { type: 'survivalActionResult', ok: true, action: kind, key });
      sendSurvivalProfile(client);
      return;
    }

    if (msg.type === 'survivalAmmoPickup') {
      if (room.mode !== 'survival' || !room.survival) return;
      const drop = room.survival.activeAmmoDrop;
      if (!drop) {
        sendSurvivalProfile(client);
        return;
      }
      if (drop.pickedBy?.has(client.id)) {
        sendSurvivalProfile(client);
        return;
      }
      const state = room.states.get(client.id);
      if (!state?.alive || state.downed) {
        sendSurvivalProfile(client);
        return;
      }
      if (Math.hypot(state.x - drop.x, state.z - drop.z) > 3.5) {
        send(ws, { type: 'survivalActionResult', ok: false, message: '距离弹药箱太远' });
        sendSurvivalProfile(client);
        return;
      }
      const profile = ensureSurvivalProfile(client);
      for (const [key, def] of Object.entries(SURVIVAL_WEAPONS)) {
        if (!profile.unlockedWeapons.includes(key)) continue;
        profile.weapons[key] = {
          ammo: def.mag,
          reserve: def.reserveMax,
        };
      }
      drop.pickedBy?.add(client.id);
      send(ws, { type: 'survivalActionResult', ok: true, action: 'ammoDrop' });
      sendSurvivalProfile(client);
      return;
    }

    if (msg.type === 'survivalShot') {
      if (room.mode !== 'survival' || !room.survival) return;
      if (!['prep', 'wave', 'portal'].includes(room.survival.phase)) return;
      if (client.freeObserver?.enabled) return;
      let shooter = client;
      if (msg.attackerId != null) {
        if (room.ownerId !== client.id) return;
        const requested = clients.get(String(msg.attackerId));
        if (!requested?.isAI || requested.roomId !== room.code) return;
        shooter = requested;
      }
      const shooterState = room.states.get(shooter.id);
      if (!shooterState?.alive || shooterState.downed) return;
      const profile = ensureSurvivalProfile(shooter);
      settleSurvivalReload(shooter, Date.now());
      const weaponKey = String(msg.weapon || '').slice(0, 16);
      const shotId = safeText(msg.shotId, 80);
      if (!shotId) return;
      if (profile.lastShot?.id === shotId) return;
      const now = Date.now();
      const isMelee = weaponKey === 'knife';
      const def = SURVIVAL_WEAPONS[weaponKey];
      if (!isMelee && !def) return;
      if (!isMelee && !profile.unlockedWeapons.includes(weaponKey)) {
        send(ws, { type: 'survivalShotRejected', reason: 'locked' });
        sendSurvivalProfile(shooter);
        return;
      }
      if (profile.reloadEnd > now) {
        send(ws, { type: 'survivalShotRejected', reason: 'reload' });
        return;
      }
      const cooldown = isMelee
        ? (msg.damageKind === 'heavy' ? 900 : SURVIVAL_MELEE.fireMs)
        : def.fireMs;
      if (now - (shooter.lastSurvivalShotAt || 0) < cooldown * 0.7) return;
      if (!isMelee) {
        if (profile.infiniteAmmo || def.infiniteReserve) {
          profile.weapons[weaponKey].reserve = def.reserveMax;
        }
        const slot = profile.weapons[weaponKey];
        if (!slot || slot.ammo <= 0) {
          send(ws, { type: 'survivalShotRejected', reason: 'empty' });
          sendSurvivalProfile(shooter);
          return;
        }
        slot.ammo -= 1;
      }
      shooter.lastSurvivalShotAt = now;
      profile.selectedWeapon = isMelee ? profile.selectedWeapon : weaponKey;
      const maxHits = isMelee
        ? SURVIVAL_MELEE.maxHits
        : Math.max(1, def.pellets * (1 + def.pierce));
      profile.lastShot = {
        id: shotId,
        weapon: weaponKey,
        damageKind: msg.damageKind === 'heavy' ? 'heavy' : 'light',
        remainingHits: maxHits,
        expiresAt: now + 2500,
      };
      sendSurvivalProfile(shooter);
      return;
    }

    if (msg.type === 'survivalReloadStart') {
      if (room.mode !== 'survival' || !room.survival) return;
      let shooter = client;
      if (msg.attackerId != null) {
        if (room.ownerId !== client.id) return;
        const requested = clients.get(String(msg.attackerId));
        if (!requested?.isAI || requested.roomId !== room.code) return;
        shooter = requested;
      }
      const profile = ensureSurvivalProfile(shooter);
      settleSurvivalReload(shooter, Date.now());
      const key = String(msg.weapon || profile.selectedWeapon || '');
      const def = SURVIVAL_WEAPONS[key];
      const slot = profile.weapons[key];
      if (!def || !slot || !profile.unlockedWeapons.includes(key)) return;
      if (slot.ammo >= def.mag || (!def.infiniteReserve && slot.reserve <= 0)) return;
      profile.selectedWeapon = key;
      profile.reloadEnd = Date.now() + def.reloadMs;
      sendSurvivalProfile(shooter);
      return;
    }

    if (msg.type === 'survivalReloadComplete') {
      if (room.mode !== 'survival' || !room.survival) return;
      let shooter = client;
      if (msg.attackerId != null) {
        if (room.ownerId !== client.id) return;
        const requested = clients.get(String(msg.attackerId));
        if (!requested?.isAI || requested.roomId !== room.code) return;
        shooter = requested;
      }
      const profile = ensureSurvivalProfile(shooter);
      if (!profile.reloadEnd) return;
      if (Date.now() + 80 < profile.reloadEnd) return;
      profile.reloadEnd = Date.now();
      settleSurvivalReload(shooter, Date.now());
      sendSurvivalProfile(shooter);
      return;
    }

    if (msg.type === 'survivalReloadCancel') {
      if (room.mode !== 'survival' || !room.survival) return;
      let shooter = client;
      if (msg.attackerId != null) {
        if (room.ownerId !== client.id) return;
        const requested = clients.get(String(msg.attackerId));
        if (!requested?.isAI || requested.roomId !== room.code) return;
        shooter = requested;
      }
      const profile = ensureSurvivalProfile(shooter);
      if (!profile.reloadEnd) return;
      profile.reloadEnd = 0;
      sendSurvivalProfile(shooter);
      return;
    }

    if (msg.type === 'survivalZombieHit') {
      if (room.mode !== 'survival' || !room.survival || room.survival.phase !== 'wave') return;
      if (client.freeObserver?.enabled) return;
      const zombie = room.survival.zombies.get(String(msg.zombieId || ''));
      if (!zombie || room.survival.deadZombies.has(zombie.netId)) return;
      let attacker = client;
      if (msg.attackerId != null) {
        if (room.ownerId !== client.id) return;
        const requestedAttacker = clients.get(String(msg.attackerId));
        if (!requestedAttacker?.isAI || requestedAttacker.roomId !== room.code) return;
        attacker = requestedAttacker;
      }
      const profile = ensureSurvivalProfile(attacker);
      const shot = profile.lastShot;
      const shotId = safeText(msg.shotId, 80);
      if (!shot || shot.id !== shotId || shot.remainingHits <= 0
          || shot.expiresAt < Date.now()) {
        return;
      }
      const resolved = survivalZombieDamage(
        attacker,
        shot.weapon,
        msg.part,
        msg.distance,
        shot.damageKind
      );
      if (!resolved) return;
      let damage = resolved.damage;
      let armorBlocked = false;
      if (zombie.type === 'armored' && resolved.part !== 'leg') {
        const attackerState = room.states.get(attacker.id);
        const ax = Number(attackerState?.x) - Number(zombie.x);
        const az = Number(attackerState?.z) - Number(zombie.z);
        const attackerDistance = Math.hypot(ax, az) || 1;
        const forwardX = -Math.sin(Number(zombie.yaw) || 0);
        const forwardZ = -Math.cos(Number(zombie.yaw) || 0);
        const frontDot = (ax / attackerDistance) * forwardX
          + (az / attackerDistance) * forwardZ;
        if (frontDot >= 0.25) {
          const multiplier = shot.weapon === 'knife'
            ? 0.65
            : (resolved.part === 'head' ? 0.55 : 0.3);
          damage = Math.max(1, Math.round(damage * multiplier));
          armorBlocked = true;
        }
      }
      const interruptedHowl = zombie.type === 'summoner'
        && zombie.specialState === 'howl'
        && damage >= 20;
      if (interruptedHowl) zombie.specialState = '';
      shot.remainingHits -= 1;
      zombie.hp = Math.max(0, zombie.hp - damage);
      let killed = false;
      let coinReward = 0;
      if (zombie.hp <= 0) {
        killed = true;
        room.survival.deadZombies.add(zombie.netId);
        room.survival.lastZombieDeath = {
          x: zombie.x,
          y: zombie.y,
          z: zombie.z,
        };
        attacker.survivalKills = (attacker.survivalKills || 0) + 1;
        attacker.survivalWaveKills = (attacker.survivalWaveKills || 0) + 1;
        coinReward = survivalZombieCoinReward(zombie.type);
        const profile = ensureSurvivalProfile(attacker);
        profile.coins += coinReward;
        attacker.survivalCoins = profile.coins;
        sendSurvivalProfile(attacker);
      }
      const split = killed
        && zombie.type === 'splitter'
        && resolved.part !== 'head';
      broadcastRoom(room, {
        type: 'survivalZombieDamaged',
        zombieId: zombie.netId,
        hp: zombie.hp,
        attackerId: attacker.id,
        part: resolved.part,
        damage,
        isCrit: resolved.isCrit,
        x: Number.isFinite(Number(msg.x)) ? Number(msg.x) : zombie.x,
        y: Number.isFinite(Number(msg.y)) ? Number(msg.y) : zombie.y,
        z: Number.isFinite(Number(msg.z)) ? Number(msg.z) : zombie.z,
        killed,
        killerId: killed ? attacker.id : null,
        coinReward,
        armorBlocked,
        split,
        splitX: killed && split ? zombie.x : undefined,
        splitY: killed && split ? zombie.y : undefined,
        splitZ: killed && split ? zombie.z : undefined,
        interruptedHowl,
      });
      return;
    }

    if (msg.type === 'survivalZombieAttack') {
      if (room.mode !== 'survival' || room.ownerId !== client.id || !room.survival) return;
      if (room.survival.phase !== 'wave') return;
      const target = clients.get(String(msg.targetId || ''));
      if (!target) return;
      const targetState = room.states.get(target.id);
      if (!targetState || !targetState.alive || targetState.downed || targetState.observer) return;
      applyDamage(
        room,
        client,
        target,
        'zombie',
        'body',
        0,
        Math.max(1, Math.min(100, Number(msg.damage) || 10)),
        {
          allowFriendly: true,
          allowSelf: true,
          allowDeadAttacker: true,
          deferElimination: true,
          suppressDamageBroadcast: true,
        }
      );
      const updatedState = room.states.get(target.id);
      if (updatedState) {
        send(target.ws, {
          type: 'survivalPlayerDamaged',
          playerId: target.id,
          hp: updatedState.hp,
          armor: updatedState.armor,
          source: 'zombie',
        });
      }
      return;
    }

    if (msg.type === 'survivalWaveClear') {
      if (room.mode !== 'survival' || room.ownerId !== client.id || !room.survival) return;
      if (room.survival.phase !== 'wave') return;
      const now = Date.now();
      const clearedWave = Math.max(1, Number(msg.wave) || room.survival.wave);
      if (isSurvivalAmmoDropWave(room, clearedWave)) {
        const dropKey = `${room.survival.endlessLoop || 0}:${room.survival.mapIndex || 0}:${clearedWave}`;
        if (room.survival.lastAmmoDropKey !== dropKey) {
          room.survival.lastAmmoDropKey = dropKey;
          const death = room.survival.lastZombieDeath;
          const center = survivalPortalCenter(room.survival.mapId);
          const drop = {
            id: dropKey,
            key: dropKey,
            x: Number.isFinite(death?.x) ? death.x : center.x,
            y: Number.isFinite(death?.y) ? death.y : 0,
            z: Number.isFinite(death?.z) ? death.z : center.z,
            pickedBy: new Set(),
          };
          room.survival.activeAmmoDrop = drop;
          broadcastRoom(room, {
            type: 'survivalAmmoDrop',
            id: drop.id,
            wave: clearedWave,
            x: drop.x,
            y: drop.y,
            z: drop.z,
          });
        }
      }
      const summary = buildSurvivalSummary(room);
      broadcastRoom(room, { type: 'survivalWaveSummary', summary });
      room.survival.lastZombieDeath = null;
      room.survival.zombies.clear();
      if (room.survival.wave >= 5) {
        reviveAllDowned(room, SURVIVAL_REVIVE_HP);
        if (room.survival.mapsCleared >= SURVIVAL_MAPS.length - 1
            && !room.survival.endlessMode) {
          room.survival.phase = 'endlessChoice';
          room.survival.phaseEnd = now;
          broadcastSurvivalState(room);
          broadcastRoom(room, {
            type: 'survivalEndlessChoice',
            hostId: room.ownerId,
          });
        } else {
          room.survival.phase = 'portal';
          room.survival.phaseEnd = 0;
          room.survival.portalReady.clear();
          broadcastSurvivalState(room);
        }
      } else {
        room.survival.phase = 'prep';
        room.survival.phaseEnd = now + SURVIVAL_PREP_MS;
        broadcastSurvivalState(room);
      }
      return;
    }

    if (msg.type === 'survivalRescueStart') {
      if (room.mode !== 'survival' || !room.survival) return;
      if (!['prep', 'wave', 'portal'].includes(room.survival.phase)) return;
      const requestedRescuerId = String(msg.rescuerId || '');
      let rescuer = client;
      if (requestedRescuerId && requestedRescuerId !== client.id) {
        const aiRescuer = clients.get(requestedRescuerId);
        if (room.ownerId !== client.id
            || !aiRescuer?.isAI
            || aiRescuer.roomId !== room.code
            || !room.memberIds.has(aiRescuer.id)) {
          send(ws, {
            type: 'survivalRescueCancel',
            rescuerId: requestedRescuerId || client.id,
            targetId: String(msg.targetId || ''),
            reason: 'invalid-rescuer',
          });
          return;
        }
        rescuer = aiRescuer;
      }
      const target = clients.get(String(msg.targetId || ''));
      const reject = reason => send(ws, {
        type: 'survivalRescueCancel',
        rescuerId: rescuer.id,
        targetId: String(msg.targetId || ''),
        reason,
      });
      if (!target || !room.memberIds.has(target.id) || target.id === rescuer.id) {
        reject('invalid-target');
        return;
      }
      const targetState = room.states.get(target.id);
      const rescuerState = room.states.get(rescuer.id);
      if (!targetState || !targetState.downed
          || !rescuerState || !rescuerState.alive || rescuerState.downed) {
        reject('invalid-target');
        return;
      }
      const dist = Math.hypot(targetState.x - rescuerState.x, targetState.z - rescuerState.z);
      if (dist > SURVIVAL_REVIVE_RANGE + 0.35
          || Math.abs(targetState.y - rescuerState.y) > 1.4) {
        reject('out-of-range');
        return;
      }
      const rescues = room.survival.activeRescues;
      const activeForTarget = Array.from(rescues.values())
        .find(rescue => rescue.targetId === target.id);
      if (activeForTarget) {
        send(ws, {
          type: 'survivalRescueStart',
          rescuerId: activeForTarget.rescuerId,
          targetId: activeForTarget.targetId,
          durationMs: Math.max(0, activeForTarget.endAt - Date.now()),
        });
        return;
      }
      if (rescues.has(rescuer.id)) {
        cancelSurvivalRescue(room, rescuer.id, 'rescuer-busy');
      }
      const now = Date.now();
      rescues.set(rescuer.id, {
        rescuerId: rescuer.id,
        targetId: target.id,
        startAt: now,
        endAt: now + 5000,
      });
      broadcastRoom(room, {
        type: 'survivalRescueStart',
        rescuerId: rescuer.id,
        targetId: target.id,
        durationMs: 5000,
      });
      return;
    }

    if (msg.type === 'survivalRescueCancel') {
      if (room.mode !== 'survival' || !room.survival?.activeRescues) return;
      const requestedRescuerId = String(msg.rescuerId || '');
      let rescuer = client;
      if (requestedRescuerId && requestedRescuerId !== client.id) {
        const aiRescuer = clients.get(requestedRescuerId);
        if (room.ownerId !== client.id
            || !aiRescuer?.isAI
            || aiRescuer.roomId !== room.code
            || !room.memberIds.has(aiRescuer.id)) {
          return;
        }
        rescuer = aiRescuer;
      }
      if (room.survival.activeRescues.has(rescuer.id)) {
        cancelSurvivalRescue(room, rescuer.id, 'released');
      }
      return;
    }

    if (msg.type === 'survivalSelfHealStart') {
      if (room.mode !== 'survival' || !room.survival) return;
      if (!['prep', 'wave', 'portal'].includes(room.survival.phase)) return;
      const state = room.states.get(client.id);
      if (!state?.alive || state.downed) return;
      const profile = ensureSurvivalProfile(client);
      if (profile.medkits <= 0) {
        send(ws, { type: 'survivalActionResult', ok: false, message: '没有医疗包' });
        send(ws, {
          type: 'survivalSelfHealCancel',
          playerId: client.id,
          reason: 'no-medkit',
        });
        return;
      }
      const maxHp = Math.max(100, Number(state.maxHp) || 100);
      if (state.hp >= maxHp) return;
      if (room.survival.activeHeals.has(client.id)) return;
      const now = Date.now();
      room.survival.activeHeals.set(client.id, {
        targetId: client.id,
        self: true,
        startAt: now,
        endAt: now + SURVIVAL_HEAL_MS,
      });
      broadcastRoom(room, {
        type: 'survivalSelfHealStart',
        playerId: client.id,
        durationMs: SURVIVAL_HEAL_MS,
      });
      return;
    }

    if (msg.type === 'survivalSelfHealCancel') {
      if (room.mode === 'survival' && room.survival) {
        cancelSurvivalHeal(room, client.id, 'released');
      }
      return;
    }

    if (msg.type === 'survivalHealStart') {
      if (room.mode !== 'survival' || !room.survival) return;
      if (!['prep', 'wave', 'portal'].includes(room.survival.phase)) return;
      const target = clients.get(String(msg.targetId || ''));
      if (!target || target === client) return;
      const healerState = room.states.get(client.id);
      const targetState = room.states.get(target.id);
      if (!healerState?.alive || healerState.downed
          || !targetState?.alive || targetState.downed) return;
      const healerProfile = ensureSurvivalProfile(client);
      if (healerProfile.medkits <= 0) {
        send(ws, { type: 'survivalActionResult', ok: false, message: '没有医疗包' });
        send(ws, {
          type: 'survivalHealCancel',
          healerId: client.id,
          targetId: target.id,
          reason: 'no-medkit',
        });
        return;
      }
      const distance = Math.hypot(
        healerState.x - targetState.x,
        healerState.z - targetState.z
      );
      if (distance > SURVIVAL_HEAL_RANGE) return;
      if (targetState.hp >= Math.max(100, Number(targetState.maxHp) || 100)) return;
      for (const [healerId, heal] of room.survival.activeHeals) {
        if (healerId === client.id) continue;
        if (heal.targetId === target.id) {
          send(ws, { type: 'error', message: '该队友正在接受治疗' });
          return;
        }
      }
      room.survival.activeHeals.set(client.id, {
        targetId: target.id,
        startAt: Date.now(),
        endAt: Date.now() + SURVIVAL_HEAL_MS,
      });
      broadcastRoom(room, {
        type: 'survivalHealStart',
        healerId: client.id,
        targetId: target.id,
        durationMs: SURVIVAL_HEAL_MS,
      });
      return;
    }

    if (msg.type === 'survivalHealCancel') {
      if (room.mode === 'survival' && room.survival) {
        cancelSurvivalHeal(room, client.id, 'released');
      }
      return;
    }

    if (msg.type === 'survivalEndlessChoice') {
      if (room.mode !== 'survival' || !room.survival) return;
      if (room.ownerId !== client.id || room.survival.phase !== 'endlessChoice') return;
      if (msg.endless) {
        room.survival.endlessMode = true;
        room.survival.endlessLoop = (room.survival.endlessLoop || 0) + 1;
        room.survival.mapsCleared = 0;
        room.survival.mapIndex = 0;
        room.survival.mapId = 'battlefield';
        room.survival.phase = 'mapLoading';
        room.survival.mapReady.clear();
        room.survival.portalReady.clear();
        room.survival.zombies.clear();
        room.survival.deadZombies.clear();
        room.survival.activeHeals.clear();
        for (const rescuerId of Array.from(room.survival.activeRescues.keys())) {
          cancelSurvivalRescue(room, rescuerId, 'map-change');
        }
        room.survival.activeAmmoDrop = null;
        broadcastSurvivalState(room);
        broadcastRoom(room, {
          type: 'survivalMapChange',
          mapId: room.survival.mapId,
          mapIndex: 0,
          endless: true,
          endlessLoop: room.survival.endlessLoop,
        });
      } else {
        room.survival.phase = 'victory';
        room.survival.phaseEnd = Date.now();
        room.phase = 'matchEnd';
        broadcastSurvivalState(room);
        broadcastRoom(room, { type: 'survivalEnd', victory: true });
      }
      return;
    }

    if (msg.type === 'survivalPortalReady') {
      if (room.mode !== 'survival' || !room.survival || room.survival.phase !== 'portal') return;
      const state = room.states.get(client.id);
      if (!state || !state.alive || state.downed) return;
      const center = survivalPortalCenter(room.survival.mapId);
      if (Math.hypot(state.x - center.x, state.z - center.z) > SURVIVAL_PORTAL_RADIUS + 0.5) return;
      room.survival.portalReady.add(client.id);
      const required = connectedHumanPlayers(room).map(player => player.id);
      broadcastRoom(room, {
        type: 'survivalPortalProgress',
        ready: Array.from(room.survival.portalReady),
        required,
      });
      if (required.length > 0 && required.every(id => room.survival.portalReady.has(id))) {
        const nextIndex = (room.survival.mapIndex + 1) % SURVIVAL_MAPS.length;
        room.survival.phase = 'mapLoading';
        room.survival.mapIndex = nextIndex;
        if (nextIndex === 0) {
          room.survival.mapsCleared = 0;
          if (room.survival.endlessMode) room.survival.endlessLoop++;
        } else {
          room.survival.mapsCleared++;
        }
        room.survival.mapId = SURVIVAL_MAPS[nextIndex];
        room.survival.mapReady.clear();
        room.survival.portalReady.clear();
        broadcastRoom(room, {
          type: 'survivalPortalComplete',
        });
        broadcastRoom(room, {
          type: 'survivalMapChange',
          mapId: room.survival.mapId,
          mapIndex: nextIndex,
        });
        broadcastSurvivalState(room);
      }
      return;
    }

    if (msg.type === 'survivalMapReady') {
      if (room.mode !== 'survival' || !room.survival || room.survival.phase !== 'mapLoading') return;
      room.survival.mapReady.add(client.id);
      finishSurvivalMapLoad(room, Date.now());
      return;
    }

    if (msg.type === 'mutationHubActivityRequest') {
      if (room.mode !== 'mutation' || !room.hubActivity) return;
      const activity = mutationHubPublicState(room, client);
      if (activity) send(ws, activity);
      return;
    }

    if (msg.type === 'mutationHubTargetResult') {
      if (room.mode !== 'mutation' || !room.mutation || !room.hubActivity) return;
      const state = room.states.get(client.id);
      if (!state || state.mapId !== 'mutation_hub' || !state.alive) return;
      const score = Math.max(0, Math.min(60, Math.floor(Number(msg.score) || 0)));
      const hits = Math.max(0, Math.min(60, Math.floor(Number(msg.hits) || 0)));
      const combo = Math.max(0, Math.min(60, Math.floor(Number(msg.bestCombo) || 0)));
      if (!score && !hits) return;
      const stat = mutationHubStat(room, client.id);
      const improved = score > stat.targetBest;
      stat.targetBest = Math.max(stat.targetBest, score);
      stat.targetHits = Math.max(stat.targetHits, hits);
      stat.targetBestCombo = Math.max(stat.targetBestCombo, combo);
      broadcastMutationHub(room, {
        type: 'mutationHubTargetResult',
        playerId: client.id,
        name: client.name || '玩家',
        score,
        hits,
        bestCombo: combo,
        improved,
      });
      broadcastMutationHubActivityState(room);
      return;
    }

    if (msg.type === 'mutationHubParkourResult') {
      if (room.mode !== 'mutation' || !room.mutation || !room.hubActivity) return;
      const state = room.states.get(client.id);
      if (!state || state.mapId !== 'mutation_hub' || !state.alive) return;
      const timeMs = Math.round(Number(msg.timeMs));
      if (!Number.isFinite(timeMs) || timeMs < 1000 || timeMs > 120000) return;
      const stat = mutationHubStat(room, client.id);
      const improved = !stat.parkourBestMs || timeMs < stat.parkourBestMs;
      if (improved) stat.parkourBestMs = timeMs;
      broadcastMutationHub(room, {
        type: 'mutationHubParkourResult',
        playerId: client.id,
        name: client.name || '玩家',
        timeMs,
        improved,
      });
      broadcastMutationHubActivityState(room);
      return;
    }

    if (msg.type === 'mutationHubBasketGrab') {
      if (room.mode !== 'mutation' || !room.mutation || !room.hubActivity) return;
      const state = room.states.get(client.id);
      if (!state || state.mapId !== 'mutation_hub' || !state.alive || state.freeObserver) return;
      const ballId = safeText(msg.ballId, 20);
      const ball = room.hubActivity.balls.find(item => item.id === ballId);
      if (!ball || ball.ownerId || ball.resetAt) return;
      const distance = Math.hypot(
        (Number(state.x) || 0) - ball.x,
        ((Number(state.y) || 0) + 1) - ball.y,
        (Number(state.z) || 0) - ball.z
      );
      if (distance > 2.8) return;
      const now = Date.now();
      ball.ownerId = client.id;
      ball.throwerId = null;
      ball.vx = 0;
      ball.vy = 0;
      ball.vz = 0;
      ball.resetAt = 0;
      ball.scored = false;
      ball.heldAt = now;
      broadcastMutationHub(room, {
        type: 'mutationHubBallState',
        mapId: 'mutation_hub',
        balls: room.hubActivity.balls.map(mutationHubBallState),
      });
      return;
    }

    if (msg.type === 'mutationHubBasketHold') {
      if (room.mode !== 'mutation' || !room.mutation || !room.hubActivity) return;
      const ball = room.hubActivity.balls.find(item => item.id === safeText(msg.ballId, 20));
      if (!ball || ball.ownerId !== client.id) return;
      const now = Date.now();
      if (now - (ball.heldAt || 0) < 60) return;
      const x = Number(msg.x);
      const y = Number(msg.y);
      const z = Number(msg.z);
      if (![x, y, z].every(Number.isFinite)
          || Math.abs(x) > 12.5
          || y < 0.14
          || y > 7
          || Math.abs(z) > 12.5) return;
      const state = room.states.get(client.id);
      const distance = Math.hypot(
        x - (Number(state?.x) || 0),
        y - ((Number(state?.y) || 0) + 1),
        z - (Number(state?.z) || 0)
      );
      if (distance > 4.2) return;
      ball.x = x;
      ball.y = y;
      ball.z = z;
      ball.heldAt = now;
      broadcastMutationHub(room, {
        type: 'mutationHubBallState',
        mapId: 'mutation_hub',
        balls: room.hubActivity.balls.map(mutationHubBallState),
      }, client);
      return;
    }

    if (msg.type === 'mutationHubBasketDrop') {
      if (room.mode !== 'mutation' || !room.mutation || !room.hubActivity) return;
      const ball = room.hubActivity.balls.find(item => item.id === safeText(msg.ballId, 20));
      if (!ball || ball.ownerId !== client.id) return;
      ball.ownerId = null;
      ball.throwerId = client.id;
      ball.vx = 0;
      ball.vy = 0;
      ball.vz = 0;
      ball.resetAt = Date.now() + 6000;
      broadcastMutationHub(room, {
        type: 'mutationHubBallState',
        mapId: 'mutation_hub',
        balls: room.hubActivity.balls.map(mutationHubBallState),
      });
      return;
    }

    if (msg.type === 'mutationHubBasketThrow') {
      if (room.mode !== 'mutation' || !room.mutation || !room.hubActivity) return;
      const ball = room.hubActivity.balls.find(item => item.id === safeText(msg.ballId, 20));
      if (!ball || ball.ownerId !== client.id) return;
      const x = Number(msg.x);
      const y = Number(msg.y);
      const z = Number(msg.z);
      const vx = Number(msg.vx);
      const vy = Number(msg.vy);
      const vz = Number(msg.vz);
      const speed = Math.hypot(vx, vy, vz);
      if (![x, y, z, vx, vy, vz].every(Number.isFinite)
          || Math.abs(x) > 12.5
          || y < 0.14
          || y > 7
          || Math.abs(z) > 12.5
          || speed <= 0
          || speed > 18) return;
      ball.x = x;
      ball.y = y;
      ball.z = z;
      ball.vx = vx;
      ball.vy = vy;
      ball.vz = vz;
      ball.ownerId = null;
      ball.throwerId = client.id;
      ball.thrownAt = Date.now();
      ball.resetAt = 0;
      ball.scored = false;
      const stat = mutationHubStat(room, client.id);
      stat.basketballShots++;
      broadcastMutationHub(room, {
        type: 'mutationHubBallState',
        mapId: 'mutation_hub',
        balls: room.hubActivity.balls.map(mutationHubBallState),
      });
      return;
    }

    if (msg.type === 'mutationSkillSelect') {
      if (room.mode !== 'mutation' || !room.mutation || client.isAI
          || client.freeObserver?.enabled) return;
      mutationSelectSkill(room, client.id, String(msg.skillId || ''));
      return;
    }

    if (msg.type === 'mutationSkillTarget') {
      if (room.mode !== 'mutation' || room.phase !== 'mutation_duel'
          || !room.mutation || room.mutation.ended
          || client.isAI || client.freeObserver?.enabled) return;
      const pairing = mutationSkillPairingFor(room, client.id);
      if (!pairing || pairing.aiOnly) return;
      mutationConfirmSkillTarget(room, client.id, msg.target || msg);
      return;
    }

    if (msg.type === 'mutationSkillLook') {
      if (room.mode !== 'mutation' || room.phase !== 'mutation_duel'
          || !room.mutation || room.mutation.ended || client.isAI) return;
      const runtime = mutationSkillRuntime(room, client.id);
      const state = room.states.get(client.id);
      if (!runtime || runtime.state !== 'omenShift' || !state) return;
      const yaw = Number(msg.yaw);
      const pitch = Number(msg.pitch);
      if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) return;
      state.yaw = yaw;
      state.pitch = Math.max(-1.35, Math.min(1.35, pitch));
      return;
    }

    if (msg.type === 'mutationSkillCancel') {
      if (room.mode !== 'mutation' || room.phase !== 'mutation_duel'
          || !room.mutation || room.mutation.ended
          || client.isAI || client.freeObserver?.enabled) return;
      const pairing = mutationSkillPairingFor(room, client.id);
      if (!pairing || pairing.aiOnly) return;
      const runtime = mutationSkillRuntime(room, client.id);
      if (runtime?.state === 'omenShift') {
        mutationCancelOmenShift(room, client.id, 'manual');
      } else {
        mutationCancelSkillAim(room, client.id, 'manual');
      }
      return;
    }

    if (msg.type === 'mutationSkillUse') {
      if (room.mode !== 'mutation' || room.phase !== 'mutation_duel'
          || !room.mutation || room.mutation.ended
          || client.isAI || client.freeObserver?.enabled) return;
      const pairing = mutationSkillPairingFor(room, client.id);
      if (!pairing || pairing.aiOnly) return;
      mutationUseSkill(room, client.id, {
        yaw: Number.isFinite(Number(msg.yaw)) ? Number(msg.yaw) : undefined,
      });
      return;
    }

    if (msg.type === 'mutationMapReady') {
      if (room.mode !== 'mutation' || !room.mutation || room.phase !== 'mutation_loading') return;
      const pairing = mutationPairingForPlayer(room, client.id);
      if (!pairing || pairing.id !== String(msg.pairingId || '')) return;
      room.mutation.ready.add(client.id);
      const waiting = Array.from(room.mutation.pairings)
        .filter(pairing => !pairing.resolved)
        .flatMap(pairing => pairing.playerIds)
        .filter(id => {
          const member = clients.get(id);
          return member && !member.isAI;
        });
      if (waiting.length > 0 && waiting.every(id => room.mutation.ready.has(id))) {
        beginMutationPreparation(room);
      }
      return;
    }

    if (msg.type === 'lanAIStates') {
      if (room.mode !== 'mutation' && room.ownerId !== client.id) return;
      const survivalMode = room.mode === 'survival' && room.survival;
      if (survivalMode) {
        if (!['prep', 'wave', 'portal'].includes(room.survival.phase)) return;
      } else if (room.mode === 'ffa') {
        if (!['prep', 'ffa'].includes(room.phase)) return;
      } else if (room.mode === 'mutation') {
        if (!['mutation_hub', 'mutation_prep', 'mutation_duel'].includes(room.phase)) return;
      } else if (room.mode !== 'team' || !['prep', 'round'].includes(room.phase)) {
        return;
      }
      const list = Array.isArray(msg.states) ? msg.states.slice(0, 10) : [];
      const now = Date.now();
      for (const item of list) {
        const aiClient = clients.get(String(item?.id || ''));
        if (!aiClient?.isAI || aiClient.roomId !== room.code) continue;
        if (!canControlAI(room, client, aiClient.id)) continue;
        const state = room.states.get(aiClient.id);
        if (!state || !state.alive) continue;
      if (mutationSkillBlocksMovement(room, aiClient.id)) continue;
        if (now - (aiClient.lastStateAt || 0) < 16) continue;
        aiClient.lastStateAt = now;

        const x = Number(item.x);
        const y = Number(item.y);
        const z = Number(item.z);
        if (![x, y, z].every(Number.isFinite)) continue;
        if (Math.abs(x) > 180 || Math.abs(y) > 80 || Math.abs(z) > 180) continue;
        const prevAt = aiClient._prevStateServerAt || 0;
        if ((room.phase === 'round'
          || room.phase === 'ffa'
          || room.phase === 'mutation_duel'
          || room.survival?.phase === 'wave') && prevAt > 0) {
          const elapsed = Math.max(0.016, (now - prevAt) / 1000);
          const dist = Math.hypot(x - state.x, y - state.y, z - state.z);
          if (dist / elapsed > 20) continue;
        }

        state.x = x;
        state.y = y;
        state.z = z;
        state.positionReady = true;
        state.yaw = Number(item.yaw) || 0;
        state.pitch = Number(item.pitch) || 0;
        state.height = Math.max(0.8, Math.min(2.2, Number(item.height) || 1.84));
        state.weapon = String(item.weapon || 'rifle').slice(0, 16);
        state.crouching = !!item.crouching;
        state.aiming = !!item.aiming;
        state.aimStage = Math.max(0, Math.min(2, Number(item.aimStage) || 0));
        state.ammo = Math.max(0, Math.min(9999, Number(item.ammo) || 0));
        state.reserve = Math.max(0, Math.min(9999, Number(item.reserve) || 0));
        state.medkits = Math.max(0, Math.min(99, Number(item.medkits) || 0));
        state.smokeCharges = Math.max(0, Math.min(99, Number(item.smokeCharges) || 0));
        state.flashCharges = Math.max(0, Math.min(99, Number(item.flashCharges) || 0));
        state.reloadRemain = Math.max(0, Math.min(10000, Number(item.reloadRemain) || 0));
        const rescuingTargetId = String(item.rescuingTargetId || '');
        state.rescuingTargetId = rescuingTargetId
          && rescuingTargetId !== state.id
          && room.memberIds.has(rescuingTargetId)
          ? rescuingTargetId
          : null;
        aiClient._prevStateServerAt = now;
      }
      return;
    }

    if (msg.type === 'lanAIShot') {
      if (room.mode !== 'mutation' && room.ownerId !== client.id) return;
      const survivalShot = room.mode === 'survival' && room.survival?.phase === 'wave';
      const ffaShot = room.mode === 'ffa' && room.phase === 'ffa';
      const mutationShot = room.mode === 'mutation' && room.phase === 'mutation_duel';
      if (!survivalShot && !ffaShot && !mutationShot
          && (room.mode !== 'team' || room.phase !== 'round')) return;
      const attacker = clients.get(String(msg.attackerId || ''));
      if (!attacker?.isAI || attacker.roomId !== room.code) return;
      if (!canControlAI(room, client, attacker.id)) return;
      if (mutationShot && mutationSkillBlocksCombat(room, attacker.id)) return;
      const weapon = WEAPON_DAMAGE[msg.weapon];
      if (!weapon) return;
      const now = Date.now();
      if (now - (attacker.lastShotAt || 0) < weapon.fireMs * 0.7) return;
      attacker.lastShotAt = now;
      const pairing = room.mode === 'mutation'
        ? mutationPairingForPlayer(room, attacker.id)
        : null;

      if (msg.visual) {
        const v = msg.visual;
        if ([v.sx, v.sy, v.sz, v.ex, v.ey, v.ez].every(Number.isFinite)) {
          const visualMessage = {
            type: 'shotVisual',
            shooterId: attacker.id,
            weapon: msg.weapon,
            payload: {
              sx: v.sx, sy: v.sy, sz: v.sz,
              ex: v.ex, ey: v.ey, ez: v.ez,
            },
          };
          if (pairing) {
            broadcastMutationPairing(room, pairing.id, visualMessage, client);
          } else {
            broadcastRoom(room, visualMessage, client);
          }
        }
      }
      const impacts = sanitizeShotImpacts(msg.impacts);
      if (impacts.length > 0) {
        const impactsMessage = {
          type: 'shotImpacts',
          shooterId: attacker.id,
          weapon: msg.weapon,
          impacts,
        };
        if (pairing) {
          broadcastMutationPairing(room, pairing.id, impactsMessage, client);
        } else {
          broadcastRoom(room, impactsMessage, client);
        }
      }
      const hits = survivalShot
        ? []
        : (Array.isArray(msg.hits) ? msg.hits.slice(0, 16) : []);
      for (const hit of hits) {
        const target = clients.get(String(hit?.targetId || ''));
        if (!target || target.roomId !== room.code) continue;
        const part = ['head', 'body', 'leg'].includes(hit.part) ? hit.part : 'body';
        applyDamage(room, attacker, target, msg.weapon, part, hit.distance);
      }
      return;
    }

    if (msg.type === 'state') {
      if (room.phase === 'lobby' || room.phase === 'matchEnd') return;
      const state = room.states.get(client.id);
      if (!state) return;
      if (room.mode === 'mutation' && mutationSkillBlocksMovement(room, client.id)) return;
      if (room.mode === 'ffa' && !state.alive) return;
      if (room.mode === 'mutation'
          && !['mutation_hub', 'mutation_loading', 'mutation_prep', 'mutation_duel', 'mutation_result'].includes(room.phase)
          && state.mapId !== 'mutation_hub') return;
      if (room.mode === 'mutation' && !state.alive) return;
      const now = Date.now();
      if (now - client.lastStateAt < 16) return;
      client.lastStateAt = now;

      let x = Number(msg.x), y = Number(msg.y), z = Number(msg.z);
      if (![x, y, z].every(Number.isFinite)) return;
      if (Math.abs(x) > 180 || Math.abs(y) > 80 || Math.abs(z) > 180) return;
      if (room.phase === 'prep' && msg.spawnReady !== true) return;
      if (state.observer) {
        const bounds = observerBounds(room, state.mapId || room.mapId);
        x = Math.max(-bounds.halfX + 0.8, Math.min(bounds.halfX - 0.8, x));
        z = Math.max(-bounds.halfZ + 0.8, Math.min(bounds.halfZ - 0.8, z));
        y = Math.max(0, Math.min(bounds.maxY, y));
      } else if ((room.phase === 'round'
          || room.phase === 'ffa'
          || (room.phase === 'mutation_duel' && state.mapId !== 'mutation_hub'))
          && client.lastStateAt > 0) {
        const elapsed = Math.max(0.016, (now - client._prevStateServerAt) / 1000);
        const horizontalSpeed = Math.hypot(x - state.x, z - state.z) / elapsed;
        const verticalSpeed = Math.abs(y - state.y) / elapsed;
        if (horizontalSpeed > 20 || verticalSpeed > 45) return;
      }
      state.x = x; state.y = y; state.z = z;
      state.positionReady = true;
      state.yaw = Number(msg.yaw) || 0;
      state.pitch = Number(msg.pitch) || 0;
      state.height = Math.max(0.8, Math.min(2.2, Number(msg.height) || 1.84));
      const mutationCombatBlocked = room.mode === 'mutation'
        && mutationSkillBlocksCombat(room, client.id);
      if (room.mode === 'survival') {
        const profile = ensureSurvivalProfile(client);
        state.maxHp = survivalMaxHp(profile);
        const requestedWeapon = String(msg.weapon || 'rifle').slice(0, 16);
        if (SURVIVAL_WEAPONS[requestedWeapon]
            && profile.unlockedWeapons.includes(requestedWeapon)) {
          profile.selectedWeapon = requestedWeapon;
        }
        state.weapon = requestedWeapon;
      } else if (!mutationCombatBlocked) {
        state.maxHp = Math.max(100, Math.min(300, Number(msg.maxHp) || 100));
        state.weapon = String(msg.weapon || 'rifle').slice(0, 16);
      }
      state.crouching = !!msg.crouching;
      if (mutationCombatBlocked) {
        state.aiming = false;
        state.aimStage = 0;
        state.reloadRemain = 0;
        state.boltRemain = 0;
        state.meleeRemain = 0;
        state.meleeHeavy = false;
      } else {
        state.aiming = !!msg.aiming;
        state.aimStage = Math.max(0, Math.min(2, Number(msg.aimStage) || 0));
        state.ammo = Math.max(0, Math.min(9999, Number(msg.ammo) || 0));
        state.reserve = Math.max(0, Math.min(9999, Number(msg.reserve) || 0));
        state.medkits = Math.max(0, Math.min(99, Number(msg.medkits) || 0));
        state.smokeCharges = Math.max(0, Math.min(99, Number(msg.smokeCharges) || 0));
        state.flashCharges = Math.max(0, Math.min(99, Number(msg.flashCharges) || 0));
        state.reloadRemain = Math.max(0, Math.min(10000, Number(msg.reloadRemain) || 0));
        state.boltRemain = Math.max(0, Math.min(5000, Number(msg.boltRemain) || 0));
        state.meleeRemain = Math.max(0, Math.min(5000, Number(msg.meleeRemain) || 0));
        state.meleeHeavy = !!msg.meleeHeavy;
      }
      client._prevStateServerAt = now;
      return;
    }

    if (msg.type === 'shot') {
      if (client.freeObserver?.enabled) return;
      const mutationShooterState = room.mode === 'mutation'
        ? room.states.get(client.id)
        : null;
      const mutationShooterPairing = room.mode === 'mutation'
        && room.phase === 'mutation_duel'
        ? mutationPairingForPlayer(room, client.id)
        : null;
      if (room.mode === 'mutation' && mutationSkillBlocksCombat(room, client.id)) return;
      if (room.mode === 'mutation') {
        const onGatheringPlatform = mutationShooterState?.mapId === 'mutation_hub';
        const canShootInRound = room.phase === 'mutation_duel' && !!mutationShooterPairing;
        if (!onGatheringPlatform && !canShootInRound) return;
        if (room.phase === 'matchEnd') return;
        if (room.phase === 'mutation_result' && !onGatheringPlatform) return;
      }
      const now = Date.now();
      const weapon = WEAPON_DAMAGE[msg.weapon];
      if (!weapon) return;
      if (now - client.lastShotAt < weapon.fireMs * 0.7) return;
      client.lastShotAt = now;
      const hits = Array.isArray(msg.hits) ? msg.hits.slice(0, 16) : [];
      if (msg.visual) {
        const v = msg.visual;
        if ([v.sx, v.sy, v.sz, v.ex, v.ey, v.ez].every(Number.isFinite)) {
          const visualMessage = {
            type: 'shotVisual',
            shooterId: client.id,
            weapon: msg.weapon,
            payload: {
              sx: v.sx, sy: v.sy, sz: v.sz,
              ex: v.ex, ey: v.ey, ez: v.ez,
            },
          };
          const pairing = room.mode === 'mutation'
            ? mutationShooterPairing
            : null;
          if (pairing) {
            broadcastMutationPairing(room, pairing.id, visualMessage, client);
          } else if (room.mode === 'mutation') {
            broadcastMutationHub(room, visualMessage, client);
          } else {
            broadcastRoom(room, visualMessage, client);
          }
        }
      }
      const impacts = sanitizeShotImpacts(msg.impacts);
      if (impacts.length > 0) {
        const impactsMessage = {
          type: 'shotImpacts',
          shooterId: client.id,
          weapon: msg.weapon,
          impacts,
        };
        const pairing = room.mode === 'mutation'
          ? mutationShooterPairing
          : null;
        if (pairing) {
          broadcastMutationPairing(room, pairing.id, impactsMessage, client);
        } else if (room.mode === 'mutation') {
          broadcastMutationHub(room, impactsMessage, client);
        } else {
          broadcastRoom(room, impactsMessage, client);
        }
      }
      for (const hit of hits) {
        const target = clients.get(hit.targetId);
        if (!target) continue;
        const part = ['head', 'body', 'leg'].includes(hit.part) ? hit.part : 'body';
        applyDamage(room, client, target, msg.weapon, part, hit.distance);
      }
      return;
    }

    if (msg.type === 'melee') {
      const attackerState = room.states.get(client.id);
      if (!attackerState) return;
      if (attackerState.observer) return;
      if (room.mode === 'mutation' && mutationSkillBlocksCombat(room, client.id)) return;
      const mutationMode = room.mode === 'mutation';
      const mutationPairing = mutationMode
        ? mutationPairingForPlayer(room, client.id)
        : null;
      const onGatheringPlatform = mutationMode && attackerState.mapId === 'mutation_hub';
      if (mutationMode) {
        if (room.phase === 'matchEnd') return;
        if (room.phase === 'mutation_result' && !onGatheringPlatform) return;
        if (!onGatheringPlatform && (room.phase !== 'mutation_duel' || !mutationPairing)) {
          return;
        }
      }
      const now = Date.now();
      if (now - client.lastShotAt < 250) return;
      client.lastShotAt = now;
      const requestedTargets = Array.isArray(msg.targets)
        ? msg.targets.slice(0, MAX_TEAM)
        : [{ targetId: msg.targetId, damage: msg.damage }];
      const seenTargets = new Set();
      let applied = false;

      const impact = sanitizeImpact(msg.impact);
      if (impact) {
        const impactMessage = {
          type: 'slashMark',
          ...impact,
          yaw: Number(msg.impact.yaw) || 0,
          isVertical: !!msg.impact.isVertical,
        };
        if (onGatheringPlatform) {
          broadcastMutationHub(room, impactMessage, client);
        } else if (mutationPairing) {
          broadcastMutationPairing(room, mutationPairing.id, impactMessage, client);
        } else {
          broadcastRoom(room, impactMessage, client);
        }
      }

      for (const requested of requestedTargets) {
        const target = clients.get(requested.targetId);
        if (!target || seenTargets.has(target.id)) continue;
        const targetState = room.states.get(target.id);
        if (!targetState) continue;
        const dx = attackerState.x - targetState.x;
        const dz = attackerState.z - targetState.z;
        if (Math.hypot(dx, dz) > MELEE_SERVER_RANGE) continue;
        seenTargets.add(target.id);
        applyDamage(
          room,
          client,
          target,
          'melee',
          'body',
          1,
          Math.min(150, Math.max(0, Number(requested.damage) || 50)),
          { deferElimination: true }
        );
        applied = true;
      }
      if (applied) checkElimination(room);
      return;
    }

    if (msg.type === 'barrel') {
      if (client.freeObserver?.enabled) return;
      if (room.mode === 'mutation' && mutationSkillBlocksThrowables(room, client.id)) return;
      const mutationBarrel = room.mode === 'mutation';
      const mutationPairing = mutationBarrel
        ? mutationPairingForPlayer(room, client.id)
        : null;
      if (mutationBarrel && (room.phase !== 'mutation_duel' || !mutationPairing)) return;
      const now = Date.now();
      if (now - client.lastBarrelAt < 300) return;
      client.lastBarrelAt = now;
      const x = Number(msg.x), y = Number(msg.y), z = Number(msg.z);
      if (![x, y, z].every(Number.isFinite)) return;

      const barrelMessage = { type: 'barrel', x, y, z, fromId: client.id };
      if (mutationPairing) {
        broadcastMutationPairing(room, mutationPairing.id, barrelMessage, client);
      } else {
        broadcastRoom(room, barrelMessage, client);
      }
      for (const target of room.memberIds) {
        const targetClient = clients.get(target);
        const state = room.states.get(target);
        if (!targetClient || targetClient.connected === false || !state || !state.alive) continue;
        const dx = state.x - x;
        const dy = state.y + state.height * 0.5 - y;
        const dz = state.z - z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist > 6) continue;
        const damage = 200 * Math.pow(1 - dist / 6, 1.5);
        if (damage > 1) {
          applyDamage(
            room,
            client,
            targetClient,
            'barrel',
            'body',
            dist,
            damage,
            {
              allowSelf: true,
              allowFriendly: true,
              allowDeadAttacker: true,
              deferElimination: true,
            }
          );
        }
      }
      if (room.mode === 'survival' && room.survival?.phase === 'wave') {
        for (const zombie of room.survival.zombies.values()) {
          if (room.survival.deadZombies.has(zombie.netId)) continue;
          const dist = Math.hypot(zombie.x - x, zombie.z - z);
          if (dist > 6) continue;
          const damage = 200 * Math.pow(1 - dist / 6, 1.5);
          if (damage <= 1) continue;
          zombie.hp = Math.max(0, zombie.hp - Math.round(damage));
          let killed = false;
          let coinReward = 0;
          if (zombie.hp <= 0) {
            killed = true;
            room.survival.deadZombies.add(zombie.netId);
            client.survivalKills = (client.survivalKills || 0) + 1;
            client.survivalWaveKills = (client.survivalWaveKills || 0) + 1;
            coinReward = survivalZombieCoinReward(zombie.type);
            const profile = ensureSurvivalProfile(client);
            profile.coins += coinReward;
            client.survivalCoins = profile.coins;
            sendSurvivalProfile(client);
          }
          broadcastRoom(room, {
            type: 'survivalZombieDamaged',
            zombieId: zombie.netId,
            hp: zombie.hp,
            killed,
            killerId: killed ? client.id : null,
            coinReward,
          });
        }
      }
      checkElimination(room);
      return;
    }

    if (msg.type === 'fx') {
      if (client.freeObserver?.enabled) return;
      if (room.mode === 'mutation' && mutationSkillBlocksThrowables(room, client.id)) return;
      const mutationFx = room.mode === 'mutation';
      const mutationState = mutationFx ? room.states.get(client.id) : null;
      const onGatheringPlatform = mutationFx && mutationState?.mapId === 'mutation_hub';
      const mutationPairing = mutationFx
        ? mutationPairingForPlayer(room, client.id)
        : null;
      if (mutationFx) {
        if (room.phase === 'matchEnd') return;
        if (room.phase === 'mutation_result' && !onGatheringPlatform) return;
        if (!onGatheringPlatform && (room.phase !== 'mutation_duel' || !mutationPairing)) {
          return;
        }
      }
      const kind = msg.kind;
      const payload = msg.payload || {};
      if (kind === 'smokePop' || kind === 'flashDetonate') {
        const x = Number(payload.px);
        const y = Number(payload.py);
        const z = Number(payload.pz);
        if (![x, y, z].every(Number.isFinite)) return;
        if (payload.id == null) return;
        const id = String(payload.id).slice(0, 96);
        if (!room.finalProjectileFx) room.finalProjectileFx = new Set();
        const key = `${client.id}:${kind}:${id}`;
        if (room.finalProjectileFx.has(key)) return;
        room.finalProjectileFx.add(key);
        if (kind === 'flashDetonate' && Array.isArray(payload.targets)) {
          payload.targets = payload.targets
            .map(targetId => String(targetId || ''))
            .filter(targetId => room.memberIds.has(targetId))
            .slice(0, 10);
          payload.durationMs = Math.max(
            100,
            Math.min(10000, Number(payload.durationMs) || 3000)
          );
        }
        if (kind === 'flashDetonate') {
          payload.skinId = payload.skinId === 'sharingan' ? 'sharingan' : 'default';
        }
      } else if (kind === 'flash') {
        payload.skinId = payload.skinId === 'sharingan' ? 'sharingan' : 'default';
      }
      const fxMessage = {
        type: 'fx',
        fromId: client.id,
        kind,
        payload,
      };
      if (onGatheringPlatform) {
        broadcastMutationHub(room, fxMessage, client);
      } else if (mutationPairing) {
        broadcastMutationPairing(room, mutationPairing.id, fxMessage, client);
      } else {
        broadcastRoom(room, fxMessage, client);
      }
      return;
    }

    if (msg.type === 'chat') {
      const text = safeText(msg.text, 60);
      if (text) {
        broadcastRoom(room, {
          type: 'chat',
          fromId: client.id,
          fromName: client.name,
          text,
        }, client);
      }
      return;
    }

    if (msg.type === 'returnLobby') {
      if (room.mode !== 'survival'
          && (room.phase === 'matchEnd' || room.phase === 'lobby')) {
        if (room.phase === 'matchEnd') {
          for (const id of Array.from(room.memberIds)) {
            const member = clients.get(id);
            if (member && member.connected !== false) continue;
            room.memberIds.delete(id);
            room.states.delete(id);
            if (member) clients.delete(id);
          }
          room.phase = 'lobby';
          room.round = 0;
          room.blueScore = 0;
          room.redScore = 0;
          room.ffa = null;
          room.mutation = null;
          room.hubActivity = null;
          room.states.clear();
          clearTeamVision(room);
          resetSecurityState(room, false);
          room.matchAllowedIps = null;
          room.returnedIds?.clear();
          for (const id of room.memberIds) {
            const member = clients.get(id);
            if (member) {
              member.ready = !!member.isAI;
              member.ffaColor = null;
              member.personalColor = null;
              member.freeObserver = null;
            }
          }
        }
        client.ready = false;
        broadcastVoicePresence(room);
        send(ws, {
          type: 'returnedToLobby',
          room: roomLobby(room),
        });
        return;
      }
      if (room.ownerId !== client.id) {
        return;
      }
      for (const id of Array.from(room.memberIds)) {
        const member = clients.get(id);
        if (member && member.connected !== false) continue;
        room.memberIds.delete(id);
        room.states.delete(id);
        if (member) clients.delete(id);
      }
      room.phase = 'lobby';
      room.round = 0;
      room.blueScore = 0;
      room.redScore = 0;
      room.ffa = null;
      room.mutation = null;
      room.hubActivity = null;
      room.states.clear();
      clearTeamVision(room);
      resetSecurityState(room, false);
      room.survival = null;
      room.matchAllowedIps = null;
      room.returnedIds?.clear();
      for (const id of room.memberIds) {
        const member = clients.get(id);
        if (member) {
          member.ready = !!member.isAI;
          member.ffaColor = null;
          member.personalColor = null;
          member.freeObserver = null;
        }
      }
      broadcastLobby(room);
      return;
    }

    if (msg.type === 'ping') {
      send(ws, { type: 'pong', t: msg.t, serverTime: Date.now() });
    }
  });

  ws.on('close', () => {
    const room = client.roomId ? rooms.get(client.roomId) : null;
    if (room && room.ownerId === client.id) {
      room.phase = 'closed';
      broadcastRoom(room, { type: 'hostLeft', message: '房主已退出游戏，房间已关闭' });
      for (const id of room.memberIds) {
        const member = clients.get(id);
        if (!member || !member.ws) continue;
        try { member.ws.close(4001, 'Host left'); } catch {}
      }
      rooms.delete(room.code);
      client.roomId = null;
      clients.delete(client.id);
      return;
    }

    if (room && room.phase !== 'lobby') {
      client.connected = false;
      client.ws = null;
      client.ready = false;
      releaseSecurityController(room, client.id);
      resetClientVoice(client);
      broadcastVoicePresence(room);
      resolveMutationDisconnect(room, client);
      checkElimination(room);
      return;
    }

    leaveRoom(client);
    clients.delete(client.id);
  });
});

setInterval(() => {
  for (const client of clients.values()) {
    if (!client.ws || client.connected === false) continue;
    if (!client.ws.isAlive) {
      try { client.ws.terminate(); } catch {}
      continue;
    }
    client.ws.isAlive = false;
    try { client.ws.ping(); } catch {}
  }
}, 10000);

setInterval(() => {
  for (const room of rooms.values()) roomTick(room);
}, TICK_MS);

function lanAddresses() {
  const result = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list || []) {
      if (item.family === 'IPv4' && !item.internal) {
        result.push(`http://${item.address}:${PORT}`);
      }
    }
  }
  return result;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('双雄对决 · 局域网多人服务器已启动');
  console.log(`本机: http://127.0.0.1:${PORT}`);
  for (const url of lanAddresses()) console.log(`局域网: ${url}`);
  console.log('让同一局域网内的玩家打开上面的局域网地址。');
  console.log('');
});
