// ===== js/ai.js – 人机对战 AI（不使用近战刀，防御性确保始终持枪） =====

const AI_CFG = {
    aimTurnSpeed: 3.5,
    pitchSpeed: 6,
    aimErrorMax: 0.052,
    fireAngle: 0.105,
    reactionTime: 260,
    reactionJitterMs: 150,
    memoryMs: 3600,
    holdMinMs: 420,
    holdMaxMs: 980,
    jumpCooldown: 3500,
    jumpChance: 0.18,
};

const ai = {
    targetYaw: 0,
    targetPitch: 0,
    aimJitterYaw: 0,
    aimJitterPitch: 0,
    nextJitterAt: 0,

    nextJumpAt: 0,
    nextShotReady: 0,

    lastVisibilityCheck: 0,
    lastVisibilityResult: false,

    reservedWeaponKey: 'rifle',
    route: null,
    routeIndex: 0,
    tacticalGoal: null,
    tacticalPath: [],
    tacticalPathIndex: 0,
    nextPathAt: 0,
    holdUntil: 0,
    brainState: 'advance',
    lastKnownPos: null,
    lastVisibleAt: 0,
    lastContactAt: 0,
    reactionDeadline: 0,
    burstRemaining: 0,
    burstPauseUntil: 0,
    nextStrafeAt: 0,
    strafeDir: 1,
    coverGoal: null,
    coverUntil: 0,
    lastHp: 100,
    nextDecisionAt: 0,
};

const _aiRay          = new THREE.Raycaster();
const _aiSightOrigin  = new THREE.Vector3();
const _aiSightTarget  = new THREE.Vector3();
const _aiSightDir     = new THREE.Vector3();

const _aiEye     = new THREE.Vector3();
const _aiDir     = new THREE.Vector3();
const _aiEuler   = new THREE.Euler(0, 0, 0, 'YXZ');
const _aiRandDir = new THREE.Vector3();
const _aiEnd     = new THREE.Vector3();
const _aiUp      = new THREE.Vector3(0, 1, 0);
const _aiAxis    = new THREE.Vector3();
const _aiQ1      = new THREE.Quaternion();
const _aiQ2      = new THREE.Quaternion();

function aiResetRound(now) {
    // ★ 靶子模式：不再随机换枪，保持当前武器；只重置内部 AI 状态
    if (!aiEnabled) {
        ai.targetYaw = p2.yaw;
        ai.targetPitch = 0;
        ai.aimJitterYaw = 0;
        ai.aimJitterPitch = 0;
        ai.nextJitterAt = now;
        ai.nextJumpAt = now + 999999;
        ai.nextShotReady = now;
        ai.lastVisibilityCheck = 0;
        ai.lastVisibilityResult = false;
        ai.route = null;
        ai.tacticalGoal = null;
        ai.tacticalPath = [];
        ai.lastKnownPos = null;
        ai.lastVisibleAt = 0;
        ai.lastContactAt = 0;
        ai.reactionDeadline = 0;
        ai.burstRemaining = 0;
        ai.coverGoal = null;
        ai.lastHp = p2.hp;
        return;
    }

    const tacticalSlot = Math.max(0, Number(roundNumber) || 0);
    ai.route = window.AI_TACTICS?.routeFor(p2.team || 'red', tacticalSlot)
        || { points: [], laneIndex: 0, role: 'entry' };
    ai.reservedWeaponKey = window.AI_TACTICS?.weaponFor({
        mode: gameMode === 'survival' ? 'survival' : 'team',
        mapId: ai.route.mapId,
        slot: tacticalSlot,
    }) || 'rifle';

    setWeapon(p2, ai.reservedWeaponKey);
    p2.isMelee = false;
    p2.equipEnd = 0;

    ai.targetYaw = p2.yaw;
    ai.targetPitch = 0;
    ai.aimJitterYaw = 0;
    ai.aimJitterPitch = 0;
    ai.nextJitterAt = now;
    ai.nextJumpAt = now + 3000;
    ai.nextShotReady = now;
    ai.lastVisibilityCheck = 0;
    ai.lastVisibilityResult = false;
    ai.routeIndex = 0;
    ai.tacticalGoal = null;
    ai.tacticalPath = [];
    ai.tacticalPathIndex = 0;
    ai.nextPathAt = 0;
    ai.holdUntil = now + 300 + Math.random() * 500;
    ai.brainState = 'advance';
    ai.lastKnownPos = null;
    ai.lastVisibleAt = 0;
    ai.lastContactAt = 0;
    ai.reactionDeadline = 0;
    ai.burstRemaining = 0;
    ai.burstPauseUntil = 0;
    ai.nextStrafeAt = now + 500;
    ai.strafeDir = Math.random() < 0.5 ? -1 : 1;
    ai.coverGoal = null;
    ai.coverUntil = 0;
    ai.lastHp = p2.hp;
    ai.nextDecisionAt = now;
}

function aiCanSeePlayer(now) {
    if (now - ai.lastVisibilityCheck < 80) {
        return ai.lastVisibilityResult;
    }
    ai.lastVisibilityCheck = now;

    if (p1.deadUntil > now) {
        ai.lastVisibilityResult = false;
        return false;
    }

    const eyeY = p2.pos.y + p2.eyeH;
    _aiSightOrigin.set(p2.pos.x, eyeY, p2.pos.z);
    const targetY = p1.pos.y + p1.eyeH * 0.85;
    _aiSightTarget.set(p1.pos.x, targetY, p1.pos.z);

    _aiSightDir.copy(_aiSightTarget).sub(_aiSightOrigin);
    const dist = _aiSightDir.length();
    if (dist > 0.5) {
        const toPlayerYaw = Math.atan2(
            -(p1.pos.x - p2.pos.x),
            -(p1.pos.z - p2.pos.z)
        );
        let fovDiff = toPlayerYaw - p2.yaw;
        while (fovDiff > Math.PI) fovDiff -= Math.PI * 2;
        while (fovDiff < -Math.PI) fovDiff += Math.PI * 2;
        if (dist > 2.8 && Math.abs(fovDiff) > 1.12) {
            ai.lastVisibilityResult = false;
            return false;
        }
    }
    if (dist < 0.5) {
        ai.lastVisibilityResult = true;
        ai.lastKnownPos = { x: p1.pos.x, y: p1.pos.y, z: p1.pos.z };
        ai.lastVisibleAt = now;
        ai.lastContactAt = now;
        return true;
    }
    _aiSightDir.normalize();

    _aiRay.set(_aiSightOrigin, _aiSightDir);
    _aiRay.near = 0;
    _aiRay.far = dist;
    const targets = wallMeshes.concat(crateMeshes);
    const hits = _aiRay.intersectObjects(targets, false);

    if (hits.length > 0 && hits[0].distance < dist - 0.3) {
        ai.lastVisibilityResult = false;
        return false;
    }
    ai.lastVisibilityResult = true;
    ai.lastKnownPos = { x: p1.pos.x, y: p1.pos.y, z: p1.pos.z };
    ai.lastVisibleAt = now;
    ai.lastContactAt = now;
    return true;
}

function aiStartReload(now) {
    if (p2.isMelee) return;
    const w = p2.weapon;
    if (p2.reloadEnd > 0 || p2.ammo === w.mag || p2.reserve <= 0) return;
    p2.reloadEnd = now + w.reloadMs;
    sReload(p2.id);
}

function aiFire(now) {
    if (gameState !== 'combat') return;
    if (!aiEnabled) return;              // ★ 靶子不开火
    if (p2.isMelee) return;
    if (now < p2.nextShot || p2.reloadEnd > now) return;
    if (p2.deadUntil > now) return;

    const w = p2.weapon;
    if (p2.ammo <= 0) {
        emitWorldSound('empty', p2.pos.x, p2.pos.y + p2.eyeH, p2.pos.z, false);
        p2.nextShot = now + 300;
        aiStartReload(now);
        return;
    }
    p2.ammo--;

    const currentFireMs = _computeFireInterval(p2, w, now);
    p2.nextShot = now + currentFireMs;
    p2.lastShotTime = now;

    const _aiEyeY = p2.pos.y + p2.eyeH;
    switch (w.key) {
        case 'sniper':  emitWorldSound('sniper',  p2.pos.x, _aiEyeY, p2.pos.z, false); break;
        case 'shotgun': emitWorldSound('shotgun', p2.pos.x, _aiEyeY, p2.pos.z, false); break;
        case 'odin':    emitWorldSound('odin',    p2.pos.x, _aiEyeY, p2.pos.z, false); break;
        default:        emitWorldSound('rifle',   p2.pos.x, _aiEyeY, p2.pos.z, false); break;
    }

    p2.muzzle.intensity = 2.2;

    const eyeY = p2.pos.y + p2.eyeH;
    _aiEye.set(p2.pos.x, eyeY, p2.pos.z);
    _aiEuler.set(p2.pitch, p2.yaw, 0, 'YXZ');
    _aiDir.set(0, 0, -1).applyEuler(_aiEuler);

    const pellets = w.pellets || 1;
    const spread = (w.spread || 0) + (typeof _getMovementSpread === 'function' ? _getMovementSpread(p2) : 0);

    const targets = prepareShotTargets();
    if (now >= p1.deadUntil) {
        const parts = getPlayerHitMeshes(p1);
        for (let i = 0; i < parts.length; i++) targets.push(parts[i]);
    }

    // 如果是生存模式，AI 也会打僵尸（虽然目前人机模式没有，但为了扩展性）
    if (gameMode === 'survival') {
        if (typeof getAllZombies === 'function') {
            const zombies = getAllZombies();
            for (let zi = 0; zi < zombies.length; zi++) {
                const z = zombies[zi];
                if (!z.alive) continue;
                for (let pi = 0; pi < z.hitMeshes.length; pi++) targets.push(z.hitMeshes[pi]);
            }
        }
    }

    for (let i = 0; i < pellets; i++) {
        _aiRandDir.copy(_aiDir);
        if (spread > 0) {
            const theta = Math.random() * 2 * Math.PI;
            const phi = Math.acos(1 - Math.random() * (1 - Math.cos(spread)));
            _aiAxis.crossVectors(_aiDir, _aiUp).normalize();
            if (_aiAxis.length() < 0.01) _aiAxis.set(1, 0, 0);
            _aiQ1.setFromAxisAngle(_aiAxis, phi);
            _aiQ2.setFromAxisAngle(_aiDir, theta);
            _aiRandDir.applyQuaternion(_aiQ1).applyQuaternion(_aiQ2);
        }

        _aiRay.set(_aiEye, _aiRandDir);
        _aiRay.near = 0;
        _aiRay.far = 150;
        const hits = _aiRay.intersectObjects(targets, false);

        _aiEnd.copy(_aiEye).addScaledVector(_aiRandDir, 150);

        if (hits.length > 0) {
            let pierceLeft = w.pierce || 0;
            const hitTargets = new Set(); // 防止穿透打中同一目标的不同部位

            for (let j = 0; j < hits.length; j++) {
                const h = hits[j];
                _aiEnd.copy(h.point); // 曳光弹终点更新

                const barrelRef = h.object.userData.barrelRef;
                const part = h.object.userData.part;
                const zombieRef = h.object.userData.zombieRef;

                if (barrelRef) {
                    // 打中油桶
                    const dmg = w.dmgBody || 30;
                    if (typeof window.hitBarrel === 'function') {
                        window.hitBarrel(barrelRef, dmg, p2, h.point);
                    }
                    spawnSparks(h.point, 0xff5040);
                    emitWorldSound('hit', h.point.x, h.point.y, h.point.z, false);
                    
                    if (pierceLeft > 0) pierceLeft--;
                    else break;

                } else if (part && part.startsWith('zombie_')) {
                    // 打中僵尸
                    if (zombieRef && zombieRef.alive) {
                        if (hitTargets.has(zombieRef)) continue;
                        hitTargets.add(zombieRef);
                        
                        const dmgPart = (part === 'zombie_head') ? 'head' : (part === 'zombie_leg') ? 'leg' : 'body';
                        const dmg = _resolveDamage(w, dmgPart, h.distance);
                        if (zombieRef._isPlayerZombie) {
                            if (typeof PlayerZombie !== 'undefined') PlayerZombie.damage(dmg, p2);
                        } else if (typeof damageZombie === 'function') {
                            damageZombie(zombieRef, dmg, p2);
                        }
                        spawnSparks(h.point, 0xff5040);
                        emitWorldSound('hit', h.point.x, h.point.y, h.point.z, false);
                        
                        if (pierceLeft > 0) pierceLeft--;
                        else break;
                    }
                } else if (part) {
                    // 打中玩家 p1
                    if (hitTargets.has(p1)) continue;
                    hitTargets.add(p1);

                    const dmg = _resolveDamage(w, part, h.distance);
                    if (!p2.damageDealt[1]) p2.damageDealt[1] = { body: 0, head: 0, leg: 0, total: 0 };
                    if (part === 'head') p2.damageDealt[1].head += dmg;
                    else if (part === 'leg') p2.damageDealt[1].leg += dmg;
                    else p2.damageDealt[1].body += dmg;
                    p2.damageDealt[1].total += dmg;

                    spawnSparks(h.point, 0xff5040);
                    damage(p1, dmg, p2, { weapon: w.key, headshot: part === 'head' });
                    emitWorldSound('hit', h.point.x, h.point.y, h.point.z, false);

                    if (pierceLeft > 0) pierceLeft--;
                    else break;
                } else {
                    // 打中墙壁/箱子/地面
                    spawnSparks(h.point, 0xffd28a);
                    if (typeof spawnBulletHole === 'function' && typeof getHitWorldNormal === 'function') {
                        spawnBulletHole(h.point, getHitWorldNormal(h));
                    }
                    break; // 子弹遇到墙壁直接停止
                }
            }
        }
        if (i === 0) spawnTracer(_aiEye.clone(), _aiEnd);
    }
}

function aiPreferredRange(w) {
    if (w.key === 'sniper') return 22;
    if (w.key === 'shotgun') return 4;
    if (w.key === 'odin') return 12;
    return 10;
}

function _aiRouteGoal(now) {
    const route = ai.route;
    if (!route?.points?.length) return null;
    let point = ai.tacticalGoal
        || window.AI_TACTICS?.routeWaypoint(route, ai.routeIndex)
        || null;
    if (!point) return null;
    if (!ai.tacticalGoal) {
        ai.tacticalGoal = { x: point.x, z: point.z };
    }

    if (Math.hypot(p2.pos.x - ai.tacticalGoal.x, p2.pos.z - ai.tacticalGoal.z) < 0.85
        && now >= ai.holdUntil) {
        const atRouteEnd = ai.routeIndex >= route.points.length - 1;
        if (!atRouteEnd) ai.routeIndex++;
        const next = atRouteEnd
            ? null
            : window.AI_TACTICS?.routeWaypoint(route, ai.routeIndex);
        if (next) {
            ai.tacticalGoal = { x: next.x, z: next.z };
            ai.tacticalPath = [];
            ai.tacticalPathIndex = 0;
            ai.nextPathAt = 0;
            ai.holdUntil = now + (ai.routeIndex % 2 === 0
                ? AI_CFG.holdMinMs + Math.random()
                    * (AI_CFG.holdMaxMs - AI_CFG.holdMinMs)
                : 140);
        } else {
            ai.holdUntil = now + 1800 + Math.random() * 1600;
        }
    }
    return ai.tacticalGoal;
}

function _aiMoveTowardGoal(goal, dt, speed, now, faceMovement) {
    if (!goal) return { moved: false, dirX: 0, dirZ: 0 };
    const nav = window.LAN_AI_NAV;
    const pathExpired = !ai.tacticalPath.length || now >= ai.nextPathAt;
    if (pathExpired && nav && typeof nav.findPath === 'function') {
        ai.tacticalPath = nav.findPath(p2.pos, goal) || [];
        ai.tacticalPathIndex = 0;
        ai.nextPathAt = now + 650;
    }

    while (ai.tacticalPathIndex < ai.tacticalPath.length) {
        const node = ai.tacticalPath[ai.tacticalPathIndex];
        if (!node
            || Math.hypot(node.x - p2.pos.x, node.z - p2.pos.z) > 0.55) {
            break;
        }
        ai.tacticalPathIndex++;
    }
    const waypoint = ai.tacticalPath[ai.tacticalPathIndex] || goal;
    let dx = waypoint.x - p2.pos.x;
    let dz = waypoint.z - p2.pos.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.04) return { moved: false, dirX: 0, dirZ: 0 };
    dx /= length;
    dz /= length;

    const maxStep = speed * dt;
    p2.pos.x += dx * maxStep;
    p2.pos.z += dz * maxStep;

    if (faceMovement) {
        const moveYaw = Math.atan2(-dx, -dz);
        let diff = moveYaw - p2.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const maxTurn = AI_CFG.aimTurnSpeed * dt;
        p2.yaw += Math.max(-maxTurn, Math.min(maxTurn, diff));
    }
    return { moved: true, dirX: dx, dirZ: dz };
}

function _aiFindCombatCover(threatPos, now) {
    if (!threatPos || !window.LAN_AI_NAV?.findCover) return null;
    if (now < ai.nextDecisionAt) return ai.coverGoal;
    ai.nextDecisionAt = now + 900;
    const cover = window.LAN_AI_NAV.findCover(p2.pos, threatPos, 9.5);
    if (!cover) return null;
    ai.coverGoal = cover;
    ai.coverUntil = now + 2200;
    ai.tacticalPath = [];
    ai.tacticalPathIndex = 0;
    ai.nextPathAt = 0;
    return cover;
}

function aiUpdate(dt, now) {
    if (p2.deadUntil > now) {
        p2.baseVisible = false;
        return;
    }
    p2.baseVisible = true;

    // ============================================================
    // ★ AI 关闭：站桩靶子模式
    // ============================================================
    if (!aiEnabled) {
        p2.prevY = p2.pos.y;
        p2.vy -= GRAV * dt;
        p2.pos.y += p2.vy * dt;
        p2._vyBeforeLand = p2.vy;

        collideWorld(p2);
        if (p2.pos.y <= 0) {
            p2.pos.y = 0;
            p2.vy = 0;
            p2.onGround = true;
        }
        const _ghStand = terrainGroundAt(p2.pos.x, p2.pos.z);
        if (p2.pos.y < _ghStand) {
            p2.pos.y = _ghStand;
            p2.vy = 0;
            p2.onGround = true;
        }

        p2.mesh.position.copy(p2.pos);
        p2.mesh.rotation.y = p2.yaw;
        p2.mesh.scale.y = p2.height / HEIGHT_STAND;
        return;
    }

    if (p2.isMelee || p2.isSmoke || p2.isFlash) {
        const key = (WEAPONS[ai.reservedWeaponKey]) ? ai.reservedWeaponKey : 'rifle';
        setWeapon(p2, key);

        p2.equipEnd = 0;
        p2.meleeEnd = 0;
        p2.meleeRecovery = 0;
        p2.meleeIsHeavy = false;
        p2.throwFuseActive = false;
        p2.throwFuseType = null;
        p2.throwFuseInHand = false;
    }

    if (p2.reloadEnd > 0 && now >= p2.reloadEnd) {
        const w = p2.weapon;
        const need = w.mag - p2.ammo;
        const take = Math.min(need, p2.reserve);
        p2.ammo += take;
        p2.reserve -= take;
        p2.reloadEnd = 0;
    }

    if (gameState !== 'combat') {
        p2.mesh.position.copy(p2.pos);
        p2.mesh.rotation.y = p2.yaw;
        p2.mesh.scale.y = p2.height / HEIGHT_STAND;
        return;
    }

    if (p2.hp < ai.lastHp - 0.5) {
        ai.lastContactAt = now;
        if (p2.hp <= 45) {
            ai.coverGoal = null;
            ai.nextDecisionAt = 0;
        }
    }
    ai.lastHp = p2.hp;

    const hadRecentContact = ai.lastContactAt > 0
        && now - ai.lastContactAt <= AI_CFG.reactionTime + AI_CFG.reactionJitterMs;
    const visible = aiCanSeePlayer(now);
    if (!visible && ai.lastKnownPos
        && now - Math.max(ai.lastVisibleAt, ai.lastContactAt) > AI_CFG.memoryMs) {
        ai.lastKnownPos = null;
    }

    const w = p2.weapon;
    const prefRange = aiPreferredRange(w);
    let aimPos = null;
    let goal = null;
    let crouch = false;
    let faceMovement = false;
    let dist3D = 0;

    if (visible) {
        aimPos = p1.pos;
        ai.brainState = 'engage';
        if (!hadRecentContact) {
            ai.reactionDeadline = now + AI_CFG.reactionTime
                + Math.random() * AI_CFG.reactionJitterMs;
            ai.burstRemaining = 0;
            ai.burstPauseUntil = 0;
        }

        if (p2.hp <= 45 || (p2.reloadEnd > now && p2.ammo < w.mag * 0.5)) {
            if (ai.coverGoal && now >= ai.coverUntil) ai.coverGoal = null;
            goal = ai.coverGoal || _aiFindCombatCover(p1.pos, now);
            crouch = true;
            if (goal) ai.brainState = 'take-cover';
        }

        if (!goal) {
            const dx = p1.pos.x - p2.pos.x;
            const dz = p1.pos.z - p2.pos.z;
            const distH = Math.hypot(dx, dz);
            if (now >= ai.nextStrafeAt) {
                ai.strafeDir *= -1;
                ai.nextStrafeAt = now + 620 + Math.random() * 760;
            }
            const nx = distH > 0.001 ? dx / distH : 0;
            const nz = distH > 0.001 ? dz / distH : 0;
            const tx = -nz * ai.strafeDir;
            const tz = nx * ai.strafeDir;
            const roleOffset = ai.route?.role === 'entry' ? -2
                : ai.route?.role === 'marksman' ? 2.5 : 0;
            const keepDistance = Math.max(2.8, Math.min(28, prefRange + roleOffset));
            goal = {
                x: p1.pos.x - nx * keepDistance + tx * 2.1,
                y: p1.pos.y,
                z: p1.pos.z - nz * keepDistance + tz * 2.1,
            };
            if (window.LAN_AI_NAV?.isWalkable
                && !window.LAN_AI_NAV.isWalkable(goal.x, goal.z, 0.45)) {
                goal = window.LAN_AI_NAV.randomPointNear(
                    p2.pos.x,
                    p2.pos.z,
                    5,
                    2
                );
            }
        }
    } else if (ai.lastKnownPos && now - ai.lastVisibleAt <= AI_CFG.memoryMs) {
        ai.brainState = 'investigate';
        aimPos = ai.lastKnownPos;
        goal = ai.lastKnownPos;
        faceMovement = false;
    } else {
        ai.brainState = 'advance';
        goal = _aiRouteGoal(now);
        const holding = !!goal
            && Math.hypot(p2.pos.x - goal.x, p2.pos.z - goal.z) < 0.9
            && now < ai.holdUntil;
        aimPos = holding ? null : goal;
        faceMovement = !holding;
        ai.coverGoal = null;
        ai.reactionDeadline = 0;
        ai.burstRemaining = 0;
    }

    let speed = SPEED * (w.speedMul || 1);
    if (crouch) speed = SPEED_CROUCH * (w.speedMul || 1);
    _aiMoveTowardGoal(goal, dt, speed, now, faceMovement);

    const eyeY = p2.pos.y + p2.eyeH;
    let wantYaw = p2.yaw;
    let wantPitch = 0;
    let distH = 0;
    if (aimPos) {
        const dx = aimPos.x - p2.pos.x;
        const dz = aimPos.z - p2.pos.z;
        const targetY = visible
            ? p1.pos.y + p1.eyeH * 0.9
            : (aimPos.y || p2.pos.y) + 1.35;
        const dy = targetY - eyeY;
        distH = Math.hypot(dx, dz);
        dist3D = Math.hypot(dx, dy, dz);
        wantYaw = Math.atan2(-dx, -dz);
        wantPitch = Math.atan2(dy, Math.max(distH, 0.001));
    }

    let yawDiff = wantYaw - p2.yaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    const maxYawStep = AI_CFG.aimTurnSpeed * dt;
    p2.yaw += Math.max(-maxYawStep, Math.min(maxYawStep, yawDiff));
    p2.pitch += (wantPitch - p2.pitch) * Math.min(1, dt * AI_CFG.pitchSpeed);
    if (ai.brainState === 'advance' && !aimPos) {
        p2.yaw += Math.sin(now * 0.0016) * dt * 0.55;
    }

    if (visible && now > ai.nextJitterAt) {
        ai.nextJitterAt = now + 210 + Math.random() * 420;
        const trackingBonus = Math.min(0.35, (now - ai.lastContactAt) / 1800);
        ai.aimJitterYaw = (Math.random() - 0.5)
            * AI_CFG.aimErrorMax * (1 - trackingBonus);
        ai.aimJitterPitch = (Math.random() - 0.5)
            * AI_CFG.aimErrorMax * 0.55 * (1 - trackingBonus);
    } else if (!visible) {
        ai.aimJitterYaw = 0;
        ai.aimJitterPitch = 0;
    }

    const targetH = crouch ? HEIGHT_CROUCH : HEIGHT_STAND;
    const heightK = Math.min(1, dt * 10);
    p2.height += (targetH - p2.height) * heightK;
    p2.eyeH += (stanceEye(targetH) - p2.eyeH) * heightK;

    if (visible && !crouch && now > ai.nextJumpAt && p2.onGround
        && Math.random() < AI_CFG.jumpChance * dt * 1.5) {
        p2.vy = JUMP_V;
        p2.onGround = false;
        ai.nextJumpAt = now + AI_CFG.jumpCooldown;
    }

    p2.prevY = p2.pos.y;
    p2.vy -= GRAV * dt;
    p2.pos.y += p2.vy * dt;
    p2._vyBeforeLand = p2.vy;
    collideWorld(p2);
    if (p2.pos.y <= 0) {
        p2.pos.y = 0;
        p2.vy = 0;
        p2.onGround = true;
    }
    const _gh2 = terrainGroundAt(p2.pos.x, p2.pos.z);
    if (p2.pos.y < _gh2) {
        p2.pos.y = _gh2;
        p2.vy = 0;
        p2.onGround = true;
    }

    const settledYaw = wantYaw - p2.yaw;
    const settledPitch = wantPitch - p2.pitch;
    const aimed = Math.abs(settledYaw) + Math.abs(ai.aimJitterYaw) < AI_CFG.fireAngle
        && Math.abs(settledPitch) + Math.abs(ai.aimJitterPitch)
            < AI_CFG.fireAngle * 1.4;

    if (visible) {
        ai.nextShotReady = Math.max(ai.nextShotReady, ai.reactionDeadline);
        p2.aiming = !!w.scope && dist3D > 12;
        p2.aimStage = p2.aiming && w.key === 'sniper'
            ? Math.min(2, p2.aimStage + dt * 3)
            : 0;

        if (aimed && now >= ai.nextShotReady && now >= p1.deadUntil) {
            const burst = w.key === 'sniper' ? { shots: 1, pause: 430 }
                : w.key === 'shotgun' ? { shots: 2, pause: 320 }
                : w.key === 'odin' ? { shots: 8, pause: 240 }
                : { shots: 4, pause: 180 };
            if (ai.burstRemaining <= 0 && now >= ai.burstPauseUntil) {
                ai.burstRemaining = burst.shots;
            }
            if (ai.burstRemaining > 0) {
                const savedYaw = p2.yaw;
                const savedPitch = p2.pitch;
                const ammoBefore = p2.ammo;
                p2.yaw += ai.aimJitterYaw;
                p2.pitch += ai.aimJitterPitch;
                aiFire(now);
                p2.yaw = savedYaw;
                p2.pitch = savedPitch;
                if (p2.ammo < ammoBefore) {
                    ai.burstRemaining--;
                    if (ai.burstRemaining <= 0) {
                        ai.burstPauseUntil = now + burst.pause;
                    }
                }
            }
        }
    } else {
        p2.aiming = false;
        p2.aimStage = 0;
    }

    if ((p2.ammo === 0 || (!visible && p2.ammo < w.mag * 0.45))
        && p2.reloadEnd === 0
        && p2.reserve > 0) {
        aiStartReload(now);
    }

    if (ai.coverGoal && now >= ai.coverUntil
        && p2.reloadEnd <= now
        && p2.hp > 45) {
        ai.coverGoal = null;
    }

    p2.mesh.position.copy(p2.pos);
    p2.mesh.rotation.y = p2.yaw;
    p2.mesh.scale.y = p2.height / HEIGHT_STAND;
}
