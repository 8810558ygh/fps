// ===== js/online/online_client.js – 客户端接收房主状态 + 输入上报 =====
// 从 online_game.js 拆出，不改变任何对外接口
// 依赖：online_serialize.js 提供 _mergeDelta / _clientPlayerState

// ============================================================
// ★ 客户端处理房主状态
// ============================================================
function handleHostState(data) {
    if (NET.isHost) return;
    if (data.security && typeof window.SECURITY_ApplyPeerState === 'function') {
        window.SECURITY_ApplyPeerState(data.security);
    }
    NET.lastHostState = data;
    if (data.hostSeat) NET.hostSeat = data.hostSeat;
    if (typeof stateEndTime !== 'undefined') stateEndTime = performance.now() + data.stateEndTimeRemain;
    if (typeof roundNumber !== 'undefined' && data.roundNumber) roundNumber = data.roundNumber;

    const bluePlayer = _mergeDelta('blue', data.bluePlayer);
    const redPlayer  = _mergeDelta('red',  data.redPlayer);

    if (!bluePlayer || !redPlayer) return;

    if (NET.role === 'player') {
        const mySeat = NET.mySeat;
        const myData  = mySeat === 'blue' ? bluePlayer : redPlayer;
        const oppData = mySeat === 'blue' ? redPlayer  : bluePlayer;

        const now = performance.now();

        if (typeof p1 !== 'undefined' && p1) {
            const targetKey = myData.isMelee ? 'knife' : (myData.isSmoke ? 'smoke' : (myData.isFlash ? 'flash' : myData.weapon));
            const currentKey = p1.isMelee ? 'knife' : (p1.isSmoke ? 'smoke' : (p1.isFlash ? 'flash' : p1.weaponKey));
            if (targetKey !== currentKey) {
                applyWeaponToPlayer(p1, targetKey, true);
            }

            const authX = myData.x, authY = myData.y, authZ = myData.z;
            const pingLead = Math.min(0.12, Math.max(0, (NET.ping || 0) * 0.0005));
            const vel = p1._netVelocity;
            const predX = authX + (vel ? vel.x * pingLead : 0);
            const predY = authY + (vel ? vel.y * pingLead : 0);
            const predZ = authZ + (vel ? vel.z * pingLead : 0);
            const dx = predX - p1.pos.x;
            const dy = predY - p1.pos.y;
            const dz = predZ - p1.pos.z;
            const errSq = dx * dx + dy * dy + dz * dz;

            const HARD_RESYNC_SQ = 6.25; // 2.5m 以上才允许硬回拉
            NET._lastDrift = Math.sqrt(errSq);

            const localZipActive = !!(p1.zipline && p1.zipline.active);
            if (errSq > HARD_RESYNC_SQ && !localZipActive) {
                p1.pos.set(authX, authY, authZ);
                p1.vy = 0;
                p1.prevY = authY;
                if (p1._netTargetPos) p1._netTargetPos.set(authX, authY, authZ);

                if (typeof console !== 'undefined') {
                    const nowLog = performance.now();
                    if (!NET._lastHardSyncLogTime || nowLog - NET._lastHardSyncLogTime > 2000) {
                        NET._lastHardSyncLogTime = nowLog;
                        console.log('[net] 客户端位置硬同步，漂移:', NET._lastDrift.toFixed(2), 'm');
                    }
                }
            } else if (errSq > 0.0225 && !localZipActive) {
                // 0.15m 以上的误差不直接瞬移，而是分几帧吸收。
                // 预测位置已按 ping 向前补偿，因此不会一直产生“逆行阻力”。
                const absorb = errSq > 1.0 ? 0.28 : 0.16;
                p1.pos.x += dx * absorb;
                p1.pos.y += dy * absorb;
                p1.pos.z += dz * absorb;
            }

            p1.hp = myData.hp;
            p1.armor = myData.armor;
            p1.score = myData.score;
            p1.ammo = myData.ammo;
            p1.reserve = myData.reserve;
            p1.smokeCharges = myData.smokeCharges;
            p1.flashCharges = myData.flashCharges;

            // 本地蹲姿由输入和 updatePlayer 平滑预测。
            // 房主的 crouching 字段带有网络延迟，过渡期间会与本地插值
            // 相互拉扯，因此不能拿它覆盖 p1.height / eyeH。
            // 头顶空间由本地 canFit() 检查；位置偏差仍由上方逻辑校正。

            p1.meleeIsHeavy = !!myData.meleeIsHeavy;

            p1.reloadEnd     = myData.reloadRemain > 0     ? now + myData.reloadRemain     : 0;
            p1.boltEnd       = myData.boltRemain > 0       ? now + myData.boltRemain       : 0;
            p1.equipEnd      = myData.equipRemain > 0      ? now + myData.equipRemain      : 0;
            p1.meleeEnd      = myData.meleeEndRemain > 0   ? now + myData.meleeEndRemain   : 0;
            p1.meleeRecovery = myData.meleeRecoveryRemain > 0 ? now + myData.meleeRecoveryRemain : 0;

            if (myData.dead) {
                if (p1.deadUntil !== Infinity
                    && typeof window.DEATH_TRANSITION_start === 'function') {
                    window.DEATH_TRANSITION_start(now);
                }
                p1.deadUntil = Infinity;
                p1.baseVisible = false;
                p1.aiming = false;
                p1.input.aim = false;
                p1.aimStage = 0;
            } else {
                if (p1.deadUntil === Infinity) {
                    p1.deadUntil = 0;
                    if (typeof window.DEATH_TRANSITION_reset === 'function') {
                        window.DEATH_TRANSITION_reset();
                    }
                }
                p1.baseVisible = true;
            }

            p1.throwFuseActive = !!myData.throwFuseActive;
            p1.throwFuseType = myData.throwFuseType || null;
            p1.throwFuseInHand = !!myData.throwFuseInHand;
            if (myData.throwFuseActive && myData.throwFuseEndRemain > 0) {
                p1.throwFuseEnd = now + myData.throwFuseEndRemain;
            } else {
                p1.throwFuseEnd = 0;
            }

            if (myData.flashRemain > 0) {
                p1.flashUntil = now + myData.flashRemain;
            } else {
                p1.flashUntil = 0;
            }
        }

        if (typeof p2 !== 'undefined' && p2) {
            const p2WasOnZipline = !!(p2.zipline && p2.zipline.active);
            const p2IsOnZipline  = !!oppData.ziplineActive;

            if (p2IsOnZipline) {
                if (!p2.zipline) p2.zipline = { active: false, lineIdx: -1, t: 0, dir: 1 };
                p2.zipline.active  = true;
                p2.zipline.lineIdx = oppData.ziplineLineIdx;
                p2.zipline.t       = oppData.ziplineT;
                p2.zipline.dir     = oppData.ziplineDir;

                if (p2._netTargetPos) {
                    p2._netTargetPos.set(oppData.x, oppData.y, oppData.z);
                    p2._netTargetYaw = oppData.yaw;
                }
                p2.pos.set(oppData.x, oppData.y, oppData.z);
                p2.yaw = oppData.yaw;
            } else {
                if (p2WasOnZipline) {
                    if (p2.zipline) p2.zipline.active = false;
                    p2.pos.set(oppData.x, oppData.y, oppData.z);
                    p2.yaw = oppData.yaw;
                    if (p2._netTargetPos) {
                        p2._netTargetPos.set(oppData.x, oppData.y, oppData.z);
                        p2._netTargetYaw = oppData.yaw;
                    }
                }

                if (p2._netTargetPos) {
                    p2._netTargetPos.set(oppData.x, oppData.y, oppData.z);
                    p2._netTargetYaw = oppData.yaw;
                } else {
                    p2.pos.set(oppData.x, oppData.y, oppData.z);
                    p2.yaw = oppData.yaw;
                }
            }

            {
                const snapDx = oppData.x - p2.pos.x;
                const snapDy = oppData.y - p2.pos.y;
                const snapDz = oppData.z - p2.pos.z;
                const snapSq = snapDx * snapDx + snapDy * snapDy + snapDz * snapDz;
                if (snapSq > 25 && !p2IsOnZipline) {
                    p2.pos.set(oppData.x, oppData.y, oppData.z);
                    if (p2._netTargetPos) p2._netTargetPos.set(oppData.x, oppData.y, oppData.z);
                    if (p2._netTargetYaw !== undefined) p2._netTargetYaw = oppData.yaw;

                    p2._prevStepX = p2.pos.x;
                    p2._prevStepZ = p2.pos.z;
                    p2._stepAccum = 0;
                    p2._prevOnGround = true;
                    p2._vyBeforeLand = 0;
                }
            }

            p2.pitch = oppData.pitch;
            if (!p2._netVelocity) p2._netVelocity = new THREE.Vector3();
            p2._netVelocity.set(oppData.vx || 0, oppData.vy || 0, oppData.vz || 0);

            if (oppData.onGround !== undefined) {
                p2.onGround = !!oppData.onGround;
            }

            p2.hp = oppData.hp;
            p2.armor = oppData.armor;
            p2.score = oppData.score;
            p2.baseVisible = oppData.visible;

            // ============================================================
            // ★ 蹲起平滑：
            //   不直接赋值 p2.height（会瞬间跳变），改为写 _netTargetHeight，
            //   由 main_loop.js 的 interpolateRemotePlayer 每帧平滑逼近。
            //   时间常数 12 与房主端 updatePlayer 里 `dt * 12` 一致。
            // ============================================================
            if (p2._netTargetHeight === undefined) p2._netTargetHeight = p2.height;
            p2._netTargetHeight = oppData.crouching ? HEIGHT_CROUCH : HEIGHT_STAND;

            p2.aiming = !!oppData.aiming;
            p2.aimStage = oppData.aimStage || 0;
            p2.meleeIsHeavy = !!oppData.meleeIsHeavy;

            if (oppData.flashRemain > 0) {
                p2.flashUntil = now + oppData.flashRemain;
            } else {
                p2.flashUntil = 0;
            }

            // ★ 同步对手的易伤状态（用于显示 p2 身上的紫光）
            if (oppData.vulnerableRemain > 0) {
                p2.vulnerableUntil = now + oppData.vulnerableRemain;
            } else {
                p2.vulnerableUntil = 0;
            }

            p2.reloadEnd = oppData.reloadRemain > 0 ? now + oppData.reloadRemain : 0;
            p2.boltEnd   = oppData.boltRemain > 0   ? now + oppData.boltRemain   : 0;
            p2.meleeEnd  = oppData.meleeEndRemain > 0 ? now + oppData.meleeEndRemain : 0;
            p2.meleeRecovery = oppData.meleeRecoveryRemain > 0 ? now + oppData.meleeRecoveryRemain : 0;

            if (oppData.dead) {
                p2.deadUntil = Infinity;
                p2.mesh.visible = false;
            } else {
                p2.deadUntil = 0;
                p2.mesh.visible = true;
            }

            const targetKey = oppData.isMelee ? 'knife' : (oppData.isSmoke ? 'smoke' : (oppData.isFlash ? 'flash' : oppData.weapon));
            const currentKey = p2.isMelee ? 'knife' : (p2.isSmoke ? 'smoke' : (p2.isFlash ? 'flash' : p2.weaponKey));
            const nextSkins = oppData.skins && typeof oppData.skins === 'object'
                ? oppData.skins
                : {};
            const skinChanged = JSON.stringify(nextSkins) !== JSON.stringify(p2.skinIds || {});
            p2.skinIds = nextSkins;
            if (targetKey !== currentKey || skinChanged) {
                applyWeaponToPlayer(p2, targetKey, false);
            }
        }
    } else if (NET.role === 'spectator') {
        NET.spectatorBlueData = bluePlayer;
        NET.spectatorRedData  = redPlayer;
    }
}

// ============================================================
// ★ 客户端上报
// ============================================================
window.NET_sendClientInput = function () {
    if (NET.isHost || NET.role !== 'player') return;
    if (!NET.roomId) return;
    if (typeof p1 === 'undefined' || !p1) return;

    const inp = p1.input;

    const hasPending = NET.pendingWeaponSwitch || NET.pendingReload
        || NET.pendingFuseStart || NET.pendingFuseRelease
        || NET.pendingMelee
        || NET.pendingClientShots.length > 0
        || NET.pendingZiplineMount || NET.pendingZiplineDismount
        || NET.pendingVulnerableStart;

    const last = NET._lastSentInput;

    // 视角变化立即发送；同时保留 30Hz 心跳，避免慢速瞄准时
    // 因变化量低于阈值而让房主长时间看到旧朝向。
    const AIM_EPS = 0.0015;
    const now = performance.now();
    const heartbeatDue = now - (NET._lastInputPacketAt || 0) >= 33;

    const changed = !last
        || last.f !== inp.forward || last.r !== inp.right
        || last.j !== inp.jump || last.c !== inp.crouch
        || last.fire !== inp.fire || last.aim !== inp.aim
        || Math.abs(last.yaw   - p1.yaw)   > AIM_EPS
        || Math.abs(last.pitch - p1.pitch) > AIM_EPS
        || last.aimStage !== p1.aimStage
        || hasPending
        || heartbeatDue;

    if (!changed) return;

    NET._lastSentInput = {
        f: inp.forward, r: inp.right,
        j: inp.jump,    c: inp.crouch,
        fire: inp.fire, aim: inp.aim,
        yaw: p1.yaw, pitch: p1.pitch,
        aimStage: p1.aimStage
    };
    NET._lastInputPacketAt = now;

    sendToHost({
        type: 'clientInput',
        seq: NET.inputSeq++,
        input: {
            forward: inp.forward,
            right: inp.right,
            jump: inp.jump,
            crouch: inp.crouch,
            fire: inp.fire,
            aim: inp.aim
        },
        yaw: p1.yaw,
        pitch: p1.pitch,
        aimStage: p1.aimStage,
        skins: typeof window.WEAPON_SKIN_GetAll === 'function'
            ? window.WEAPON_SKIN_GetAll()
            : {},

        weaponSwitch: NET.pendingWeaponSwitch,
        reload: NET.pendingReload,
        fuseStart: NET.pendingFuseStart,
        fuseRelease: NET.pendingFuseRelease,   // ★ 现在可以是对象
        melee: NET.pendingMelee,
        meleeHeavy: NET.pendingMeleeHeavy,
        clientShots: NET.pendingClientShots.slice(),

        ziplineMount: NET.pendingZiplineMount,
        ziplineDismount: NET.pendingZiplineDismount,
        vulnerableStart: NET.pendingVulnerableStart
    });

    NET.pendingWeaponSwitch = null;
    NET.pendingReload = false;
    NET.pendingFuseStart = null;
    NET.pendingFuseRelease = false;
    NET.pendingMelee = false;
    NET.pendingMeleeHeavy = false;
    NET.pendingClientShots.length = 0;

    NET.pendingZiplineMount = null;
    NET.pendingZiplineDismount = false;
    NET.pendingVulnerableStart = null;
};

window.NET_sendChat = function (text) {
    if (!NET.roomId) return;
    if (NET.isHost) broadcast({ type: 'chat', text: text });
    else sendToHost({ type: 'chat', text: text });
};
