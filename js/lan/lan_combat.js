// ===== js/lan/lan_combat.js – 多人射线射击与近战 =====

function LAN_tryFire(p, now, weaponCfg, precomputedSpread) {
    if (!LAN.active || p !== p1 || !weaponCfg) return;
    if (LAN.mode === 'mutation'
        && LAN.phase !== 'mutation_duel'
        && LAN.phase !== 'mutation_hub'
        && getCurrentMapId() !== 'mutation_hub') return;
    if (typeof window.LAN_OBSERVER_isActive === 'function'
        && window.LAN_OBSERVER_isActive()) return;

    const w = weaponCfg;
    const hitRange = typeof _weaponHitRange === 'function'
        ? _weaponHitRange(w)
        : (w.key === 'sniper' ? 300 : 150);
    const survivalShotId = LAN.mode === 'survival'
        && typeof window.LAN_SURVIVAL_sendShot === 'function'
        ? window.LAN_SURVIVAL_sendShot(w.key, 'light')
        : null;
    p.cam.getWorldPosition(_rcOrigin);
    _rcDir.set(0, 0, -1).applyQuaternion(p.cam.quaternion);

    const targets = prepareShotTargets();
    const enemies = LAN_getEnemies(p);
    const meshToPlayer = new Map();
    const meshToZombie = new Map();

    for (const enemy of enemies) {
        const shadowMeshes = window.LAN_MUTATION_SKILLS_getOmenShadowMeshes?.(enemy.netId) || [];
        if (enemy._lanMutationShadowTarget && shadowMeshes.length === 0) continue;
        const meshes = shadowMeshes.length > 0 ? shadowMeshes : getPlayerHitMeshes(enemy);
        for (const mesh of meshes) {
            if (!mesh) continue;
            mesh.userData.lanPlayerRef = enemy;
            targets.push(mesh);
            meshToPlayer.set(mesh, enemy);
        }
    }
    if (LAN.mode === 'survival' && typeof getAllZombies === 'function') {
        for (const zombie of getAllZombies()) {
            if (!zombie.alive) continue;
            for (const mesh of zombie.hitMeshes || []) {
                if (!mesh) continue;
                mesh.userData.lanZombieRef = zombie;
                targets.push(mesh);
                meshToZombie.set(mesh, zombie);
            }
        }
        if (typeof PlayerZombie !== 'undefined'
            && PlayerZombie.active
            && PlayerZombie.active.alive
            && !PlayerZombie.active.dead) {
            const musician = PlayerZombie.active;
            for (const mesh of musician.hitMeshes || []) {
                if (!mesh) continue;
                mesh.userData.lanZombieRef = musician;
                targets.push(mesh);
                meshToZombie.set(mesh, musician);
            }
        }
    }

    const pellets = Math.max(1, w.pellets || 1);
    const spread = Number.isFinite(precomputedSpread)
        ? Math.max(0, precomputedSpread)
        : (typeof _getEffectiveWeaponSpread === 'function'
            ? _getEffectiveWeaponSpread(p)
            : (w.spread || 0)
                + (typeof _getMovementSpread === 'function' ? _getMovementSpread(p) : 0));
    const muzzleStart = muzzleWorld(p, _rcMuzzle).clone();
    const hitsToSend = [];
    const impactsToSend = [];
    let showedHitmark = false;
    let firstEnd = null;

    for (let i = 0; i < pellets; i++) {
        _rcRandDir.copy(_rcDir);
        if (spread > 0) {
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(1 - Math.random() * (1 - Math.cos(spread)));
            _rcAxis.crossVectors(_rcDir, _rcUp).normalize();
            if (_rcAxis.length() < 0.01) _rcAxis.set(1, 0, 0);
            _rcQ1.setFromAxisAngle(_rcAxis, phi);
            _rcQ2.setFromAxisAngle(_rcDir, theta);
            _rcRandDir.applyQuaternion(_rcQ1).applyQuaternion(_rcQ2);
        }

        _ray.set(_rcOrigin, _rcRandDir);
        _ray.near = 0;
        _ray.far = hitRange;
        const intersections = _ray.intersectObjects(targets, false);
        _rcEnd.copy(_rcOrigin).addScaledVector(_rcRandDir, hitRange);
        const pierced = new Set();
        let pierceLeft = w.pierce || 0;

        if (intersections.length > 0) {
            for (const hit of intersections) {
                _rcEnd.copy(hit.point);
                const hubTarget = hit.object.userData.hubTarget;
                if (hubTarget) {
                    if (!hubTarget.active) continue;
                    window.LAN_HUB_handleTargetHit?.(hit.object, hit.point, w.key);
                    emitWorldSound('hit', hit.point.x, hit.point.y, hit.point.z, true);
                    if (!showedHitmark) {
                        showedHitmark = true;
                        hitmark(p1);
                        sHit(1);
                    }
                    break;
                }
                const zombie = meshToZombie.get(hit.object) || hit.object.userData.lanZombieRef;
                if (zombie && zombie.alive) {
                    const rawPart = hit.object.userData.part || '';
                    const part = rawPart.includes('head') ? 'head'
                        : rawPart.includes('leg') ? 'leg' : 'body';
                    if (typeof window.LAN_SURVIVAL_handleZombieHit === 'function') {
                        window.LAN_SURVIVAL_handleZombieHit(
                            zombie, 0, part, hit.point,
                            null, survivalShotId, w.key, hit.distance
                        );
                    }
                    spawnSparks(hit.point, part === 'head' ? 0xffd24a : 0xff5040);
                    if (!showedHitmark) {
                        showedHitmark = true;
                        hitmark(p1);
                        sHit(1);
                    }
                    if (pierceLeft > 0) {
                        pierceLeft--;
                        continue;
                    }
                    break;
                }
                const target = meshToPlayer.get(hit.object) || hit.object.userData.lanPlayerRef;
                if (target) {
                    if ((!target.baseVisible && !target._lanMutationShadowTarget)
                        || (!LAN_isFreeForAllMode() && target.team === p1.team)
                        || pierced.has(target)) continue;
                    pierced.add(target);

                    const part = hit.object.userData.part || 'body';
                    hitsToSend.push({
                        targetId: target.netId,
                        part,
                        distance: Number(hit.distance.toFixed(2)),
                    });
                    spawnSparks(hit.point, 0xff5040);
                    emitWorldSound('hit', hit.point.x, hit.point.y, hit.point.z, true);
                    if (!showedHitmark) {
                        showedHitmark = true;
                        hitmark(p1);
                        sHit(1);
                    }

                    if (pierceLeft > 0) {
                        pierceLeft--;
                        continue;
                    }
                    break;
                }

                const barrel = hit.object.userData.barrelRef;
                if (barrel && !barrel.exploded && !pierced.has(barrel)) {
                    pierced.add(barrel);
                    if (typeof hitBarrel === 'function') {
                        hitBarrel(barrel, w.dmgBody || 30, p1, hit.point);
                    }
                    emitWorldSound('hit', hit.point.x, hit.point.y, hit.point.z, true);
                    if (!showedHitmark) {
                        showedHitmark = true;
                        hitmark(p1);
                        sHit(1);
                    }
                    if (!barrel.exploded || !(w.pierce > 0)) break;
                    continue;
                }

                spawnSparks(hit.point, 0xffd28a);
                const normal = getHitWorldNormal(hit);
                spawnBulletHole(hit.point, normal);
                impactsToSend.push({
                    x: hit.point.x,
                    y: hit.point.y,
                    z: hit.point.z,
                    nx: normal.x,
                    ny: normal.y,
                    nz: normal.z,
                });
                emitWorldSound('hit', hit.point.x, hit.point.y, hit.point.z, true);
                break;
            }
        }

        if (i === 0) {
            spawnTracer(muzzleStart, _rcEnd);
            firstEnd = _rcEnd.clone();
        }
    }

    if (w.recoil && typeof applyRecoil === 'function') {
        applyRecoil(p, w, now);
    }
    LAN_onLocalShot(hitsToSend, w.key, firstEnd ? {
        sx: muzzleStart.x, sy: muzzleStart.y, sz: muzzleStart.z,
        ex: firstEnd.x, ey: firstEnd.y, ez: firstEnd.z,
    } : null, impactsToSend);
}

function LAN_tryMelee(p, now, isHeavy) {
    if (!LAN.active || p !== p1) return;
    if (LAN.mode === 'mutation'
        && LAN.phase !== 'mutation_duel'
        && LAN.phase !== 'mutation_hub'
        && getCurrentMapId() !== 'mutation_hub') return;
    if (typeof window.LAN_OBSERVER_isActive === 'function'
        && window.LAN_OBSERVER_isActive()) return;
    const survivalShotId = LAN.mode === 'survival'
        && typeof window.LAN_SURVIVAL_sendShot === 'function'
        ? window.LAN_SURVIVAL_sendShot('knife', isHeavy ? 'heavy' : 'light')
        : null;

    p.cam.getWorldPosition(_rcOrigin);
    _rcDir.set(0, 0, -1).applyQuaternion(p.cam.quaternion);

    const worldTargets = prepareShotTargets();
    const targets = worldTargets.slice();
    const enemies = LAN_getEnemies(p);
    for (const enemy of enemies) {
        const shadowMeshes = window.LAN_MUTATION_SKILLS_getOmenShadowMeshes?.(enemy.netId) || [];
        if (enemy._lanMutationShadowTarget && shadowMeshes.length === 0) continue;
        const meshes = shadowMeshes.length > 0 ? shadowMeshes : getPlayerHitMeshes(enemy);
        for (const mesh of meshes) {
            if (!mesh) continue;
            mesh.userData.lanPlayerRef = enemy;
            targets.push(mesh);
        }
    }

    _ray.set(_rcOrigin, _rcDir);
    _ray.near = 0;
    _ray.far = MELEE.range;
    const hits = _ray.intersectObjects(targets, false);
    const hit = hits[0] || null;
    const directTarget = hit ? hit.object.userData.lanPlayerRef : null;
    const coneTargets = (typeof findMeleeTargetsInCone === 'function'
        ? findMeleeTargetsInCone(p1, enemies, worldTargets)
        : []).filter(item => !item.target._lanMutationShadowTarget);
    let zombieConeTargets = [];
    if (LAN.mode === 'survival'
        && typeof getAllZombies === 'function'
        && typeof findMeleeTargetsInCone === 'function') {
        const zombies = getAllZombies().filter(zombie => zombie.alive);
        if (typeof PlayerZombie !== 'undefined'
            && PlayerZombie.active
            && PlayerZombie.active.alive
            && !PlayerZombie.active.dead) {
            zombies.push(PlayerZombie.active);
        }
        zombieConeTargets = findMeleeTargetsInCone(
            p1,
            zombies,
            worldTargets,
            { isAlive: zombie => zombie.alive, getTeam: () => null }
        );
    }
    const attackTargets = new Map();

    for (const item of zombieConeTargets) {
        if (typeof window.LAN_SURVIVAL_handleZombieHit === 'function') {
            window.LAN_SURVIVAL_handleZombieHit(
                item.target, 0, 'body', item.point,
                null, survivalShotId, 'knife', 0
            );
        }
        spawnSparks(item.point, 0xff5040);
    }
    if (zombieConeTargets.length > 0) {
        hitmark(p);
        sHit(1);
    }

    for (const item of coneTargets) {
        if (!item.target.baseVisible && !item.target._lanMutationShadowTarget) continue;
        attackTargets.set(item.target.netId, {
            target: item.target,
            point: item.point,
        });
    }
    if (directTarget
        && (directTarget.baseVisible || directTarget._lanMutationShadowTarget)) {
        attackTargets.set(directTarget.netId, {
            target: directTarget,
            point: hit.point,
        });
    }

    const barrel = hit ? hit.object.userData.barrelRef : null;
    if (barrel && !barrel.exploded && typeof hitBarrel === 'function') {
        const damage = isHeavy ? MELEE.dmgHeavy : MELEE.dmgLight;
        hitBarrel(barrel, damage, p1, hit.point);
    }

    if (attackTargets.size === 0) {
        if (!hit) return;
        if (!barrel) {
            spawnSparks(hit.point, 0xffd28a);
            const normal = getHitWorldNormal(hit);
            const impact = {
                x: hit.point.x,
                y: hit.point.y,
                z: hit.point.z,
                nx: normal.x,
                ny: normal.y,
                nz: normal.z,
                yaw: p.yaw,
                isVertical: !!isHeavy,
            };
            if (typeof spawnSlashMark === 'function') {
                spawnSlashMark(hit.point, normal, p.yaw, isHeavy);
            }
            LAN_onLocalMelee([], 0, impact);
        }
        return;
    }

    const appliedTargets = [];
    let firstHitPoint = null;
    for (const item of attackTargets.values()) {
        const target = item.target;
        if ((!target.baseVisible && !target._lanMutationShadowTarget)
            || (!LAN_isFreeForAllMode() && target.team === p.team)) continue;
        let damage = isHeavy ? MELEE.dmgHeavy : MELEE.dmgLight;
        if (typeof isBackAttack === 'function' && isBackAttack(p, target)) {
            damage *= MELEE.backMultiplier;
        }
        appliedTargets.push({
            targetId: target.netId,
            damage,
        });
        if (!firstHitPoint) firstHitPoint = item.point;
        spawnSparks(item.point, 0xff5040);
    }

    if (appliedTargets.length === 0) return;
    emitWorldSound('hit', firstHitPoint.x, firstHitPoint.y, firstHitPoint.z, true);
    hitmark(p);
    sHit(1);
    LAN_onLocalMelee(appliedTargets, 0, null);
}

window.LAN_tryFire = LAN_tryFire;
window.LAN_tryMelee = LAN_tryMelee;
