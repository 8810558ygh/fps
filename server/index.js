'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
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

function voiceScopeFor(room) {
  if (room.phase === 'lobby' || room.phase === 'loading' || room.mode === 'survival') {
    return 'room';
  }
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

function securityPublicState(room) {
  if (!room || (room.mode || 'team') !== 'team') return null;
  const security = ensureSecurityState(room);
  return {
    powered: security.powered,
    controllerId: security.controllerId,
    cameraIndex: security.cameraIndex,
    yaw: security.yaw,
    pitch: security.pitch,
  };
}

function broadcastSecurityState(room) {
  if (!room || room.mode !== 'team') return;
  broadcastRoom(room, {
    type: 'securityState',
    security: securityPublicState(room),
  });
}

function resetSecurityState(room, broadcast = true) {
  if (room.mode !== 'team') {
    room.security = null;
    return;
  }
  room.security = defaultSecurityState();
  if (broadcast) broadcastSecurityState(room);
}

function isSecurityAvailable(room) {
  return room
    && room.mode === 'team'
    && room.mapId === 'indoor_complex'
    && (room.phase === 'prep' || room.phase === 'round');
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
    .filter(client => client && client.connected !== false);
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
  const normalizedTeam = survival ? 'blue' : (team === 'red' ? 'red' : 'blue');
  const count = survival ? room.memberIds.size : teamPlayers(room, normalizedTeam).length;
  const limit = survival ? MAX_SURVIVAL_PLAYERS : MAX_TEAM;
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
  const connected = connectedSurvivalPlayers(room);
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
  if (mapId === 'desert') return { halfX: 80, halfZ: 80 };
  return { halfX: 26, halfZ: 26 };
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
  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client) continue;
    client.team = 'blue';
    client.survivalKills = 0;
    client.survivalWaveKills = 0;
    client.survivalCoins = 0;
    client.matchAssists = 0;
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
    mapId: room.mode === 'survival' ? 'battlefield' : room.mapId,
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

function startMatch(room) {
  if (room.mode === 'survival') {
    startSurvivalMatch(room);
    return;
  }
  const blue = teamPlayers(room, 'blue').length;
  const red = teamPlayers(room, 'red').length;
  if (!blue || !red) return;

  for (const id of room.memberIds) {
    const client = clients.get(id);
    if (!client) continue;
    client.matchKills = 0;
    client.matchDeaths = 0;
    client.matchAssists = 0;
    client.matchDamage = 0;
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
  if (!survivalMode && !['prep', 'round', 'roundEnd', 'matchEnd'].includes(room.phase)) return;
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
    : Math.max(0, room.phaseEnd - now);
  broadcastRoom(room, {
    type: 'snapshot',
    serverTime: now,
    phase,
    mode: room.mode || 'team',
    mapId: survivalMode ? room.survival.mapId : room.mapId,
    round: room.round,
    blueScore: room.blueScore,
    redScore: room.redScore,
    phaseRemain,
    players,
    security: securityPublicState(room),
    vision: aggregateTeamVision(room, now),
  });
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

function applyDamage(room, attacker, target, weaponKey, part, distance, damageOverride, options = {}) {
  const survivalDamage = room.mode === 'survival'
    && room.phase === 'survival'
    && room.survival
    && !['defeat', 'victory'].includes(room.survival.phase);
  if (room.phase !== 'round' && !survivalDamage) return;
  if (!attacker || !target) return;
  if (attacker.id === target.id && !options.allowSelf) return;
  if (!attacker.team) return;
  if (attacker.team === target.team && !options.allowFriendly) return;

  const attackerState = room.states.get(attacker.id);
  const targetState = room.states.get(target.id);
  if (!attackerState || !targetState) return;
  if (!attackerState.alive && !options.allowDeadAttacker) return;
  if (!targetState.alive) return;

  const dx = attackerState.x - targetState.x;
  const dz = attackerState.z - targetState.z;
  const maxHitDistance = weaponKey === 'sniper' ? 300 : 160;
  if (Math.hypot(dx, dz) > maxHitDistance) return;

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
  const isEnemyHit = attacker.team !== target.team;
  if (isEnemyHit) {
    attacker.matchDamage = (attacker.matchDamage || 0) + Math.round(damage);
  }
  if (!survivalDamage) recordDamageInteraction(attacker, target, part, damage, weaponKey);

  const absorb = Math.min(targetState.armor, damage * 0.66);
  targetState.armor = Math.max(0, targetState.armor - absorb);
  targetState.hp = Math.max(0, targetState.hp - (damage - absorb));

  if (!options.suppressDamageBroadcast) {
    broadcastRoom(room, {
      type: 'damage',
      attackerId: attacker.id,
      targetId: target.id,
      part,
      damage: Math.round(damage),
      hp: Math.round(targetState.hp),
      armor: Math.round(targetState.armor),
    });
  }

  if (targetState.hp <= 0) {
    targetState.alive = false;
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
        mapId: ['battlefield', 'desert', 'indoor_complex', 'medieval_manor'].includes(msg.mapId)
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
      if (room.mode === 'survival') return;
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
      const team = room.mode === 'survival' ? 'blue' : (msg.team === 'red' ? 'red' : 'blue');
      const aiClient = addAIClient(room, team);
      if (!aiClient) {
        send(ws, {
          type: 'error',
          message: room.mode === 'survival'
            ? '生存小队已满（最多 10 人）'
            : '该队伍已满，无法添加电脑玩家',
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
      if (room.mode === 'survival') return;
      if (['battlefield', 'desert', 'indoor_complex', 'medieval_manor'].includes(msg.mapId)) {
        room.mapId = msg.mapId;
        broadcastLobby(room);
      }
      return;
    }

    if (msg.type === 'setMode') {
      if (room.ownerId !== client.id || room.phase !== 'lobby') return;
      if (['team', 'survival'].includes(msg.mode)) {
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
      if (!isSecurityAvailable(room)
          || !ensureSecurityState(room).powered
          || !state
          || !state.alive) {
        send(ws, { type: 'securityDenied', message: '当前无法使用监控终端' });
        return;
      }
      const security = ensureSecurityState(room);
      if (security.controllerId && security.controllerId !== client.id) {
        send(ws, { type: 'securityDenied', message: '监控终端正在被队友使用' });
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
      if (!isSecurityAvailable(room)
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
      if (!isSecurityAvailable(room)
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
      if (!isSecurityAvailable(room)) {
        send(ws, { type: 'securityDenied', message: '当前地图没有可用的配电箱' });
        return;
      }
      const state = room.states.get(client.id);
      const security = ensureSecurityState(room);
      if (!state
          || !state.alive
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
          type: ['normal', 'small', 'big', 'musician'].includes(item.type)
            ? item.type
            : 'normal',
          hp: Math.max(1, Math.min(10000, Math.round(Number(item.hp) || 1))),
          maxHp: Math.max(1, Math.min(10000, Math.round(Number(item.maxHp) || 1))),
          x, y, z,
          yaw: Number(item.yaw) || 0,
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
      const damage = resolved.damage;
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
        coinReward = (zombie.type === 'big' || zombie.type === 'musician') ? 2 : 1;
        const profile = ensureSurvivalProfile(attacker);
        profile.coins += coinReward;
        attacker.survivalCoins = profile.coins;
        sendSurvivalProfile(attacker);
      }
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
      });
      return;
    }

    if (msg.type === 'survivalZombieAttack') {
      if (room.mode !== 'survival' || room.ownerId !== client.id || !room.survival) return;
      if (room.survival.phase !== 'wave') return;
      const target = clients.get(String(msg.targetId || ''));
      if (!target) return;
      const targetState = room.states.get(target.id);
      if (!targetState || !targetState.alive || targetState.downed) return;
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

    if (msg.type === 'lanAIStates') {
      if (room.ownerId !== client.id) return;
      const survivalMode = room.mode === 'survival' && room.survival;
      if (survivalMode) {
        if (!['prep', 'wave', 'portal'].includes(room.survival.phase)) return;
      } else if (room.mode !== 'team' || !['prep', 'round'].includes(room.phase)) {
        return;
      }
      const list = Array.isArray(msg.states) ? msg.states.slice(0, MAX_TEAM * 2) : [];
      const now = Date.now();
      for (const item of list) {
        const aiClient = clients.get(String(item?.id || ''));
        if (!aiClient?.isAI || aiClient.roomId !== room.code) continue;
        const state = room.states.get(aiClient.id);
        if (!state || !state.alive) continue;
        if (now - (aiClient.lastStateAt || 0) < 16) continue;
        aiClient.lastStateAt = now;

        const x = Number(item.x);
        const y = Number(item.y);
        const z = Number(item.z);
        if (![x, y, z].every(Number.isFinite)) continue;
        if (Math.abs(x) > 180 || Math.abs(y) > 80 || Math.abs(z) > 180) continue;
        const prevAt = aiClient._prevStateServerAt || 0;
        if ((room.phase === 'round' || room.survival?.phase === 'wave') && prevAt > 0) {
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
      if (room.ownerId !== client.id) return;
      const survivalShot = room.mode === 'survival' && room.survival?.phase === 'wave';
      if (!survivalShot && (room.mode !== 'team' || room.phase !== 'round')) return;
      const attacker = clients.get(String(msg.attackerId || ''));
      if (!attacker?.isAI || attacker.roomId !== room.code) return;
      const weapon = WEAPON_DAMAGE[msg.weapon];
      if (!weapon) return;
      const now = Date.now();
      if (now - (attacker.lastShotAt || 0) < weapon.fireMs * 0.7) return;
      attacker.lastShotAt = now;

      if (msg.visual) {
        const v = msg.visual;
        if ([v.sx, v.sy, v.sz, v.ex, v.ey, v.ez].every(Number.isFinite)) {
          broadcastRoom(room, {
            type: 'shotVisual',
            shooterId: attacker.id,
            weapon: msg.weapon,
            payload: {
              sx: v.sx, sy: v.sy, sz: v.sz,
              ex: v.ex, ey: v.ey, ez: v.ez,
            },
          }, client);
        }
      }
      const impacts = sanitizeShotImpacts(msg.impacts);
      if (impacts.length > 0) {
        broadcastRoom(room, {
          type: 'shotImpacts',
          shooterId: attacker.id,
          weapon: msg.weapon,
          impacts,
        }, client);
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
      const now = Date.now();
      if (now - client.lastStateAt < 16) return;
      client.lastStateAt = now;

      const x = Number(msg.x), y = Number(msg.y), z = Number(msg.z);
      if (![x, y, z].every(Number.isFinite)) return;
      if (Math.abs(x) > 180 || Math.abs(y) > 80 || Math.abs(z) > 180) return;
      if (room.phase === 'prep' && msg.spawnReady !== true) return;
      if (room.phase === 'round' && client.lastStateAt > 0) {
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
      if (room.mode === 'survival') {
        const profile = ensureSurvivalProfile(client);
        state.maxHp = survivalMaxHp(profile);
        const requestedWeapon = String(msg.weapon || 'rifle').slice(0, 16);
        if (SURVIVAL_WEAPONS[requestedWeapon]
            && profile.unlockedWeapons.includes(requestedWeapon)) {
          profile.selectedWeapon = requestedWeapon;
        }
        state.weapon = requestedWeapon;
      } else {
        state.maxHp = Math.max(100, Math.min(300, Number(msg.maxHp) || 100));
        state.weapon = String(msg.weapon || 'rifle').slice(0, 16);
      }
      state.crouching = !!msg.crouching;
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
      client._prevStateServerAt = now;
      return;
    }

    if (msg.type === 'shot') {
      const now = Date.now();
      const weapon = WEAPON_DAMAGE[msg.weapon];
      if (!weapon) return;
      if (now - client.lastShotAt < weapon.fireMs * 0.7) return;
      client.lastShotAt = now;
      const hits = Array.isArray(msg.hits) ? msg.hits.slice(0, 16) : [];
      if (msg.visual) {
        const v = msg.visual;
        if ([v.sx, v.sy, v.sz, v.ex, v.ey, v.ez].every(Number.isFinite)) {
          broadcastRoom(room, {
            type: 'shotVisual',
            shooterId: client.id,
            weapon: msg.weapon,
            payload: {
              sx: v.sx, sy: v.sy, sz: v.sz,
              ex: v.ex, ey: v.ey, ez: v.ez,
            },
          }, client);
        }
      }
      const impacts = sanitizeShotImpacts(msg.impacts);
      if (impacts.length > 0) {
        broadcastRoom(room, {
          type: 'shotImpacts',
          shooterId: client.id,
          weapon: msg.weapon,
          impacts,
        }, client);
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
        broadcastRoom(room, {
          type: 'slashMark',
          ...impact,
          yaw: Number(msg.impact.yaw) || 0,
          isVertical: !!msg.impact.isVertical,
        }, client);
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
      const now = Date.now();
      if (now - client.lastBarrelAt < 300) return;
      client.lastBarrelAt = now;
      const x = Number(msg.x), y = Number(msg.y), z = Number(msg.z);
      if (![x, y, z].every(Number.isFinite)) return;

      broadcastRoom(room, { type: 'barrel', x, y, z, fromId: client.id }, client);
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
            coinReward = (zombie.type === 'big' || zombie.type === 'musician') ? 2 : 1;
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
      }
      broadcastRoom(room, {
        type: 'fx',
        fromId: client.id,
        kind,
        payload,
      }, client);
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
          room.states.clear();
          clearTeamVision(room);
          resetSecurityState(room, false);
          room.matchAllowedIps = null;
          room.returnedIds?.clear();
          for (const id of room.memberIds) {
            const member = clients.get(id);
            if (member) member.ready = !!member.isAI;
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
      room.states.clear();
      clearTeamVision(room);
      resetSecurityState(room, false);
      room.survival = null;
      room.matchAllowedIps = null;
      room.returnedIds?.clear();
      for (const id of room.memberIds) {
        const member = clients.get(id);
        if (member) member.ready = !!member.isAI;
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
      resetClientVoice(client);
      broadcastVoicePresence(room);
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
