// ===== js/lan/lan_hub_activities.js – 异变轮战集结平台互动玩法 =====
(function () {
    'use strict';

    const TARGET_BAYS = [-5.4, -1.8, 1.8, 5.4];
    const TARGET_Z = -12.24;
    const TARGET_STAND_Z = -9.3;
    const TARGET_DURATION_MS = 15000;
    const PARKOUR_COURSE_VERSION = 3;
    const PARKOUR_START = Object.freeze({ x: -10, y: 0, z: -5.3, radius: 0.9 });
    const PARKOUR_FINISH = Object.freeze({ x: -9.8, y: 4.9, z: 3.4, radius: 0.85 });
    const PARKOUR_BOUNDS = Object.freeze({
        minX: -11.25,
        maxX: -5.95,
        minZ: -6.05,
        maxZ: 6.05,
    });
    const PARKOUR_CHECKPOINTS = Object.freeze([
        Object.freeze({ x: -8.2, y: 1.65, z: -3.0, radius: 0.58 }),
        Object.freeze({ x: -8.2, y: 2.95, z: -0.7, radius: 0.58 }),
        Object.freeze({ x: -9.9, y: 3.6, z: 0.5, radius: 0.43 }),
        Object.freeze({ x: -8.2, y: 4.25, z: 1.8, radius: 0.58 }),
    ]);
    const BALL_RADIUS = 0.14;
    const MAP_NAMES = Object.freeze({
        battlefield: '战场',
        desert: '沙漠',
        indoor_complex: '设备间',
        medieval_manor: '庄园',
        abandoned_factory: '废弃工厂',
    });

    const HUB = {
        snapshot: null,
        mutation: null,
        mutationReceivedAt: 0,
        mapReady: false,
        targetMeshes: [],
        targetTexture: null,
        balls: new Map(),
        infoScreen: null,
        infoCanvas: null,
        infoContext: null,
        infoTexture: null,
        infoSignature: '',
        infoOpen: false,
        infoLastRenderAt: 0,
        promptText: '',
        promptKey: '',
        hudSignature: '',
        challenge: null,
        parkour: {
            active: false,
            elapsedMs: 0,
            nextCheckpoint: 0,
            respawn: null,
            fallLockUntil: 0,
            falls: 0,
        },
        heldBallId: null,
        charging: false,
        charge: 0,
        lastHoldSentAt: 0,
        pendingGrabId: null,
        lastTargetHitAt: 0,
        rngSeed: 17,
        localBests: null,
    };

    function _el(id) {
        return document.getElementById(id);
    }

    function _interactLabel() {
        return window.KEYBINDS_Label?.('interact') || 'E';
    }

    function _inHubMap() {
        return typeof window.LAN !== 'undefined'
            && LAN.active
            && LAN.mode === 'mutation'
            && typeof getCurrentMapId === 'function'
            && getCurrentMapId() === 'mutation_hub';
    }

    function _localPlayerActive() {
        return _inHubMap()
            && typeof p1 !== 'undefined'
            && p1
            && p1.deadUntil !== Infinity
            && !(typeof window.LAN_OBSERVER_isActive === 'function'
                && window.LAN_OBSERVER_isActive());
    }

    function _name(id) {
        const player = HUB.snapshot?.players?.find(item => item.id === id);
        return player?.name || (id === LAN.selfId ? '我' : '玩家');
    }

    function _escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, ch => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;',
        })[ch]);
    }

    function _notify(text, duration = 1800) {
        if (typeof lanNotify === 'function') lanNotify(text, duration);
    }

    function _localBests() {
        if (HUB.localBests) return HUB.localBests;
        let parsed = null;
        try {
            parsed = JSON.parse(localStorage.getItem('lanHubBests') || 'null');
        } catch {}
        HUB.localBests = {
            target: Math.max(0, Math.floor(Number(parsed?.target) || 0)),
            parkourMs: Math.max(0, Math.round(Number(parsed?.parkourCourseV3Ms) || 0)),
            parkourCourseV3Ms: Math.max(
                0,
                Math.round(Number(parsed?.parkourCourseV3Ms) || 0)
            ),
        };
        return HUB.localBests;
    }

    function _persistLocalBests() {
        try {
            const bests = _localBests();
            localStorage.setItem('lanHubBests', JSON.stringify({
                target: bests.target,
                parkourCourseV3Ms: bests.parkourMs,
            }));
        } catch {}
    }

    function _formatTime(ms) {
        const safe = Math.max(0, Number(ms) || 0);
        return `${(safe / 1000).toFixed(2)}s`;
    }

    function _phaseRemainMs() {
        const base = Math.max(0, Number(HUB.mutation?.phaseRemain) || 0);
        if (!base || !HUB.mutationReceivedAt) return base;
        return Math.max(0, base - (performance.now() - HUB.mutationReceivedAt));
    }

    function _targetTexture() {
        if (HUB.targetTexture) return HUB.targetTexture;
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.clearRect(0, 0, 256, 256);
        const rings = [
            [128, 124, '#e8edf0'],
            [100, 2, '#24343a'],
            [78, 104, '#e34d49'],
            [51, 4, '#f2f4f2'],
            [31, 112, '#e34d49'],
            [15, 4, '#f2d46b'],
            [8, 132, '#f2d46b'],
        ];
        for (const [radius, width, color] of rings) {
            ctx.beginPath();
            ctx.arc(128, 128, radius, 0, Math.PI * 2);
            ctx.fillStyle = color;
            ctx.fill();
            if (width > 6) {
                ctx.lineWidth = width;
                ctx.strokeStyle = color;
                ctx.stroke();
            }
        }
        const texture = new THREE.CanvasTexture(canvas);
        if ('colorSpace' in texture && THREE.SRGBColorSpace) {
            texture.colorSpace = THREE.SRGBColorSpace;
        }
        texture.needsUpdate = true;
        HUB.targetTexture = texture;
        return texture;
    }

    function _removeFromShotTargets(mesh) {
        if (typeof wallMeshes === 'undefined' || !Array.isArray(wallMeshes)) return;
        const index = wallMeshes.indexOf(mesh);
        if (index >= 0) wallMeshes.splice(index, 1);
    }

    function _disposeSceneObjects() {
        for (const mesh of HUB.targetMeshes) {
            if (mesh.parent) mesh.parent.remove(mesh);
            _removeFromShotTargets(mesh);
            mesh.geometry?.dispose();
            mesh.material?.dispose();
        }
        HUB.targetMeshes.length = 0;

        if (HUB.infoScreen) {
            if (HUB.infoScreen.parent) HUB.infoScreen.parent.remove(HUB.infoScreen);
            HUB.infoScreen.geometry?.dispose();
            HUB.infoScreen.material?.dispose();
            HUB.infoTexture?.dispose();
        }
        HUB.infoScreen = null;
        HUB.infoCanvas = null;
        HUB.infoContext = null;
        HUB.infoTexture = null;
        HUB.infoSignature = '';

        for (const mesh of HUB.balls.values()) {
            if (mesh.parent) mesh.parent.remove(mesh);
            mesh.geometry?.dispose();
            mesh.material?.dispose();
        }
        HUB.balls.clear();
    }

    function _createTargets() {
        if (!_inHubMap() || typeof scene === 'undefined' || !scene) return;
        const texture = _targetTexture();
        for (let bay = 0; bay < TARGET_BAYS.length; bay++) {
            const material = new THREE.MeshBasicMaterial({
                map: texture,
                transparent: true,
                alphaTest: 0.05,
                side: THREE.DoubleSide,
                depthWrite: false,
                toneMapped: false,
            });
            const mesh = new THREE.Mesh(
                new THREE.CircleGeometry(0.34, 28),
                material
            );
            const baseX = TARGET_BAYS[bay];
            mesh.position.set(baseX, 2.15, TARGET_Z);
            mesh.name = `hub-target-${bay}`;
            const now = performance.now();
            mesh.userData.hubTarget = {
                bay,
                baseX,
                active: true,
                waitUntil: 0,
                phase: bay * 1.37,
                speed: 0.72 + bay * 0.07,
            };
            scene.add(mesh);
            HUB.targetMeshes.push(mesh);
            if (Array.isArray(wallMeshes)) wallMeshes.push(mesh);
            mesh.userData.hubTarget.lastMoveAt = now;
        }
        if (typeof window.markShotTargetsDirty === 'function') {
            window.markShotTargetsDirty();
        }
    }

    function _createInfoScreen() {
        if (!_inHubMap() || typeof scene === 'undefined' || !scene) return;
        const canvas = document.createElement('canvas');
        canvas.width = 1024;
        canvas.height = 420;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const texture = new THREE.CanvasTexture(canvas);
        if ('colorSpace' in texture && THREE.SRGBColorSpace) {
            texture.colorSpace = THREE.SRGBColorSpace;
        }
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;
        const material = new THREE.MeshBasicMaterial({
            map: texture,
            toneMapped: false,
        });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6.42, 2.64), material);
        mesh.position.set(0, 2.12, 12.2);
        mesh.rotation.y = Math.PI;
        mesh.name = 'hub-info-screen';
        scene.add(mesh);
        HUB.infoScreen = mesh;
        HUB.infoCanvas = canvas;
        HUB.infoContext = ctx;
        HUB.infoTexture = texture;
        HUB.infoSignature = '';
        _drawInfoScreen(true);
    }

    function _ensureBallMesh(id) {
        let mesh = HUB.balls.get(id);
        if (mesh) return mesh;
        if (!_inHubMap() || typeof scene === 'undefined' || !scene) return null;
        const material = new THREE.MeshLambertMaterial({ color: 0xd9792f });
        mesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 14, 9), material);
        mesh.name = `hub-basketball-${id}`;
        mesh.castShadow = true;
        mesh.userData.target = new THREE.Vector3(7.35, 0.28, id.endsWith('b') ? 3 : -3);
        scene.add(mesh);
        HUB.balls.set(id, mesh);
        return mesh;
    }

    function _applyBallState(balls, snap = false) {
        if (!_inHubMap() || !Array.isArray(balls)) return;
        for (const ball of balls) {
            if (!ball?.id) continue;
            const mesh = _ensureBallMesh(String(ball.id));
            if (!mesh) continue;
            const x = Number(ball.x);
            const y = Number(ball.y);
            const z = Number(ball.z);
            if (![x, y, z].every(Number.isFinite)) continue;
            mesh.userData.target.set(x, y, z);
            if (snap) mesh.position.set(x, y, z);

            if (ball.ownerId === LAN.selfId) {
                if (!HUB.heldBallId) {
                    HUB.heldBallId = String(ball.id);
                    HUB.charging = false;
                    HUB.charge = 0;
                }
            } else if (HUB.heldBallId === String(ball.id)) {
                HUB.heldBallId = null;
                HUB.charging = false;
                HUB.charge = 0;
            }
            if (ball.ownerId) HUB.pendingGrabId = null;
        }
    }

    function _initHubScene() {
        if (HUB.mapReady || !_inHubMap()) return;
        HUB.mapReady = true;
        HUB.infoOpen = false;
        _createTargets();
        _createInfoScreen();
        if (HUB.snapshot?.balls) _applyBallState(HUB.snapshot.balls, true);
        if (typeof window.LANNET !== 'undefined') {
            window.LANNET.send({ type: 'mutationHubActivityRequest' });
        }
    }

    function _releaseHeldBall(sendDrop = true) {
        if (!HUB.heldBallId) return;
        const ballId = HUB.heldBallId;
        HUB.heldBallId = null;
        HUB.charging = false;
        HUB.charge = 0;
        if (sendDrop && typeof window.LANNET !== 'undefined') {
            window.LANNET.send({ type: 'mutationHubBasketDrop', ballId });
        }
    }

    function _restoreRangeWeapon(challenge) {
        if (!challenge?.weaponKey || !p1) return;
        if (typeof setWeapon === 'function') setWeapon(p1, challenge.weaponKey);
        if (challenge.ammoState) {
            p1.ammo = challenge.ammoState.ammo;
            p1.reserve = challenge.ammoState.reserve;
            p1.reloadEnd = challenge.ammoState.reloadEnd;
            p1.boltEnd = challenge.ammoState.boltEnd;
        }
    }

    function _cancelTargetChallenge() {
        if (!HUB.challenge) return;
        _restoreRangeWeapon(HUB.challenge);
        HUB.challenge = null;
    }

    function _cancelParkour() {
        HUB.parkour.active = false;
        HUB.parkour.elapsedMs = 0;
        HUB.parkour.nextCheckpoint = 0;
        HUB.parkour.respawn = null;
        HUB.parkour.fallLockUntil = 0;
        HUB.parkour.falls = 0;
    }

    window.LAN_HUB_reset = function (reason = 'reset') {
        if (reason === 'match-start') {
            HUB.snapshot = null;
            HUB.mutation = null;
        }
        if (reason === 'mutation-scene' || reason === 'disconnect') {
            _releaseHeldBall(true);
        } else {
            _releaseHeldBall(false);
        }
        _cancelTargetChallenge();
        _cancelParkour();
        HUB.infoOpen = false;
        HUB.pendingGrabId = null;
        HUB.promptText = '';
        HUB.promptKey = '';
        _setPrompt('');
        _setChallengeHud('');
        const info = _el('lanHubInfoOverlay');
        if (info) info.style.display = 'none';
        if (reason === 'mutation-scene' || reason === 'dispose' || reason === 'match-start') {
            _disposeSceneObjects();
            HUB.mapReady = false;
        }
    };

    function _startTargetChallenge(now) {
        if (!_localPlayerActive() || HUB.challenge || HUB.parkour.active) return;
        if (Math.abs(p1.pos.z - TARGET_STAND_Z) > 1.65) return;
        let bay = -1;
        let nearest = 1.65;
        for (let i = 0; i < TARGET_BAYS.length; i++) {
            const distance = Math.abs(p1.pos.x - TARGET_BAYS[i]);
            if (distance < nearest) {
                nearest = distance;
                bay = i;
            }
        }
        if (bay < 0) return;
        const weaponKey = p1.weaponKey;
        if (p1.isMelee || p1.isSmoke || p1.isFlash || p1.isMedkit) {
            if (typeof setWeapon === 'function') {
                setWeapon(p1, p1.primaryWeaponKey || 'rifle');
            }
        }
        HUB.challenge = {
            type: 'target',
            bay,
            elapsedMs: 0,
            durationMs: TARGET_DURATION_MS,
            score: 0,
            hits: 0,
            combo: 0,
            bestCombo: 0,
            weaponKey,
            ammoState: {
                ammo: Number(p1.ammo) || 0,
                reserve: Number(p1.reserve) || 0,
                reloadEnd: Number(p1.reloadEnd) || 0,
                boltEnd: Number(p1.boltEnd) || 0,
            },
        };
        const target = HUB.targetMeshes[bay];
        if (target) {
            target.userData.hubTarget.active = true;
            target.userData.hubTarget.waitUntil = 0;
            target.visible = true;
        }
        _notify('移动靶挑战开始 · 15 秒', 1500);
        void now;
    }

    function _finishTargetChallenge() {
        const challenge = HUB.challenge;
        if (!challenge) return;
        const result = {
            score: challenge.score,
            hits: challenge.hits,
            bestCombo: challenge.bestCombo,
        };
        const bests = _localBests();
        const localRecord = result.score > bests.target;
        if (localRecord) {
            bests.target = result.score;
            _persistLocalBests();
        }
        HUB.challenge = null;
        _restoreRangeWeapon(challenge);
        if (result.hits > 0 && window.LANNET) {
            window.LANNET.send({
                type: 'mutationHubTargetResult',
                ...result,
            });
        }
        _notify(
            `射击挑战结束 · ${result.score} 分 · 命中 ${result.hits} 个靶${
                localRecord ? ' · 新纪录' : ''
            }`,
            2600
        );
    }

    window.LAN_HUB_handleTargetHit = function (mesh, point) {
        const target = mesh?.userData?.hubTarget;
        if (!target || !target.active || !mesh.visible) return false;
        const now = performance.now();
        target.active = false;
        mesh.visible = false;
        target.waitUntil = now + (HUB.challenge?.bay === target.bay ? 260 : 520);
        const bullseye = point
            ? Math.hypot(
                Number(point.x) - mesh.position.x,
                Number(point.y) - mesh.position.y
            ) <= 0.11
            : false;
        if (typeof spawnSparks === 'function' && point) {
            spawnSparks(point, bullseye ? 0xffd24a : 0xff6654);
        }
        if (HUB.challenge?.type === 'target' && HUB.challenge.bay === target.bay) {
            const gained = bullseye ? 2 : 1;
            HUB.challenge.score += gained;
            HUB.challenge.hits++;
            HUB.challenge.combo++;
            HUB.challenge.bestCombo = Math.max(
                HUB.challenge.bestCombo,
                HUB.challenge.combo
            );
            HUB.lastTargetHitAt = now;
        }
        return true;
    };

    function _updateTargets(dt, now) {
        for (const mesh of HUB.targetMeshes) {
            const target = mesh.userData.hubTarget;
            if (!target) continue;
            if (!target.active) {
                if (target.waitUntil && now >= target.waitUntil) {
                    target.active = true;
                    target.phase = (target.phase + 1.31) % (Math.PI * 2);
                    mesh.visible = true;
                }
                continue;
            }
            const movingFast = HUB.challenge?.bay === target.bay;
            const speed = target.speed * (movingFast ? 1.38 : 0.8);
            target.phase += dt * speed;
            mesh.position.x = target.baseX + Math.sin(target.phase) * 0.72;
            mesh.position.y = 2.12 + Math.sin(target.phase * 0.73 + target.bay) * 0.55;
        }
    }

    function _updateTargetChallenge(dt) {
        if (HUB.challenge?.type !== 'target') return;
        HUB.challenge.elapsedMs += dt * 1000;
        if (p1 && p1.ammo <= 0 && p1.weapon?.mag) {
            p1.reserve = Math.max(p1.reserve, p1.weapon.mag);
        }
        if (HUB.challenge.elapsedMs >= HUB.challenge.durationMs) {
            _finishTargetChallenge();
        }
    }

    function _parkourTeleport(point, yaw = Math.PI) {
        if (!p1 || !point) return;
        const y = Math.max(0, Number(point.y) || 0);
        p1.pos.set(Number(point.x) || 0, y, Number(point.z) || 0);
        p1.prevY = y;
        p1.vy = 0;
        p1.onGround = true;
        p1.yaw = yaw;
        p1.pitch = 0;
        p1.mesh.position.copy(p1.pos);
        p1.mesh.rotation.y = yaw;
        p1.cam.position.set(p1.pos.x, y + p1.eyeH, p1.pos.z);
        p1.cam.rotation.set(0, yaw, 0);
        if (p1.input) {
            p1.input.forward = 0;
            p1.input.right = 0;
            p1.input.jump = false;
            p1.input.fire = false;
            p1.input.aim = false;
        }
        if (typeof mouse !== 'undefined') {
            mouse.leftDown = false;
            mouse.aim = false;
        }
        if (window.PHYSICS?.isReady?.()) {
            try { window.PHYSICS.teleportPlayerBody(p1); } catch {}
        }
    }

    function _startParkour(now = performance.now()) {
        HUB.parkour.active = true;
        HUB.parkour.elapsedMs = 0;
        HUB.parkour.nextCheckpoint = 0;
        HUB.parkour.respawn = { ...PARKOUR_START };
        HUB.parkour.fallLockUntil = now + 500;
        HUB.parkour.falls = 0;
        _parkourTeleport(PARKOUR_START);
        _notify('跑酷开始 · 按检查点顺序前进', 1400);
    }

    function _finishParkour() {
        const timeMs = Math.round(HUB.parkour.elapsedMs);
        const falls = HUB.parkour.falls;
        HUB.parkour.active = false;
        HUB.parkour.nextCheckpoint = 0;
        HUB.parkour.respawn = null;
        HUB.parkour.fallLockUntil = 0;
        HUB.parkour.falls = 0;
        if (timeMs >= 1000 && window.LANNET) {
            window.LANNET.send({
                type: 'mutationHubParkourResult',
                courseVersion: PARKOUR_COURSE_VERSION,
                timeMs,
            });
        }
        const bests = _localBests();
        const localRecord = !bests.parkourMs || timeMs < bests.parkourMs;
        if (localRecord) {
            bests.parkourMs = timeMs;
            bests.parkourCourseV3Ms = timeMs;
            _persistLocalBests();
        }
        _notify(
            `跑酷完成 · ${_formatTime(timeMs)} · 掉落 ${falls} 次${
                localRecord ? ' · 新纪录' : ''
            }`,
            2400
        );
    }

    function _parkourAtStart() {
        return Math.hypot(
            p1.pos.x - PARKOUR_START.x,
            p1.pos.z - PARKOUR_START.z
        ) <= PARKOUR_START.radius && p1.pos.y <= 0.35;
    }

    function _updateParkour(dt, now) {
        if (!_localPlayerActive()) {
            if (HUB.parkour.active) _cancelParkour();
            return;
        }
        if (!HUB.parkour.active) return;
        HUB.parkour.elapsedMs += dt * 1000;
        const outside = p1.pos.x < PARKOUR_BOUNDS.minX
            || p1.pos.x > PARKOUR_BOUNDS.maxX
            || p1.pos.z < PARKOUR_BOUNDS.minZ
            || p1.pos.z > PARKOUR_BOUNDS.maxZ;
        if (outside || HUB.parkour.elapsedMs > 120000) {
            _cancelParkour();
            _notify('离开跑酷区域 · 挑战取消', 1500);
            return;
        }
        if (now < HUB.parkour.fallLockUntil) return;

        if (HUB.parkour.nextCheckpoint < PARKOUR_CHECKPOINTS.length) {
            const checkpoint = PARKOUR_CHECKPOINTS[HUB.parkour.nextCheckpoint];
            const distance = Math.hypot(
                p1.pos.x - checkpoint.x,
                p1.pos.z - checkpoint.z
            );
            if (distance <= checkpoint.radius
                && Math.abs(p1.pos.y - checkpoint.y) <= 0.42) {
                HUB.parkour.nextCheckpoint++;
                HUB.parkour.respawn = { ...checkpoint };
                HUB.parkour.fallLockUntil = now + 180;
                _notify(
                    `跑酷检查点 ${HUB.parkour.nextCheckpoint}/${PARKOUR_CHECKPOINTS.length}`,
                    900
                );
                return;
            }
        } else if (Math.hypot(
            p1.pos.x - PARKOUR_FINISH.x,
            p1.pos.z - PARKOUR_FINISH.z
        ) <= PARKOUR_FINISH.radius
            && Math.abs(p1.pos.y - PARKOUR_FINISH.y) <= 0.38) {
            _finishParkour();
            return;
        }

        const respawn = HUB.parkour.respawn;
        if (respawn
            && respawn.y >= 0.75
            && p1.pos.y < respawn.y - 0.55) {
            HUB.parkour.falls++;
            HUB.parkour.fallLockUntil = now + 450;
            _parkourTeleport(respawn);
            _notify('掉落 · 已返回最近检查点', 1200);
        }
    }

    function _nearestFreeBall() {
        if (!_localPlayerActive()) return null;
        const balls = HUB.snapshot?.balls || [];
        let best = null;
        let bestDistance = 2.35;
        for (const ball of balls) {
            if (ball.ownerId) continue;
            const distance = Math.hypot(
                p1.pos.x - Number(ball.x),
                (p1.pos.y + 1) - Number(ball.y),
                p1.pos.z - Number(ball.z)
            );
            if (distance < bestDistance) {
                bestDistance = distance;
                best = ball;
            }
        }
        return best;
    }

    function _heldBallPosition(out = new THREE.Vector3()) {
        const forward = new THREE.Vector3(0, 0, -1)
            .applyQuaternion(p1.cam.quaternion);
        const right = new THREE.Vector3(1, 0, 0)
            .applyQuaternion(p1.cam.quaternion);
        return out.copy(p1.cam.position)
            .addScaledVector(forward, 0.82)
            .addScaledVector(right, 0.28);
    }

    function _beginBallCharge() {
        if (!HUB.heldBallId || !_localPlayerActive()) return false;
        HUB.charging = true;
        HUB.charge = 0;
        return true;
    }

    function _throwHeldBall() {
        if (!HUB.heldBallId || !HUB.charging) return false;
        const ballId = HUB.heldBallId;
        const position = _heldBallPosition();
        const direction = new THREE.Vector3(0, 0, -1)
            .applyQuaternion(p1.cam.quaternion);
        const speed = 7 + HUB.charge * 7;
        const velocity = direction.multiplyScalar(speed);
        velocity.y += 3.5 + HUB.charge * 1.5;
        const totalSpeed = velocity.length();
        if (totalSpeed > 17.5) velocity.multiplyScalar(17.5 / totalSpeed);
        HUB.charging = false;
        HUB.charge = 0;
        HUB.heldBallId = null;
        const mesh = HUB.balls.get(ballId);
        if (mesh) {
            mesh.position.copy(position);
            mesh.userData.target.copy(position);
        }
        if (window.LANNET) {
            window.LANNET.send({
                type: 'mutationHubBasketThrow',
                ballId,
                x: position.x,
                y: position.y,
                z: position.z,
                vx: velocity.x,
                vy: velocity.y,
                vz: velocity.z,
            });
        }
        return true;
    }

    function _updateBasketball(dt, now) {
        if (!_localPlayerActive()) {
            _releaseHeldBall(true);
            return;
        }
        const owned = (HUB.snapshot?.balls || []).find(ball => (
            ball.id === HUB.heldBallId && ball.ownerId === LAN.selfId
        ));
        if (!owned) {
            if (HUB.heldBallId) _releaseHeldBall(false);
            return;
        }
        if (HUB.charging) {
            HUB.charge = Math.min(1, HUB.charge + dt / 1.15);
        }
        const position = _heldBallPosition();
        const mesh = _ensureBallMesh(HUB.heldBallId);
        if (mesh) {
            mesh.position.copy(position);
            mesh.userData.target.copy(position);
        }
        if (now - HUB.lastHoldSentAt >= 70 && window.LANNET) {
            HUB.lastHoldSentAt = now;
            window.LANNET.send({
                type: 'mutationHubBasketHold',
                ballId: HUB.heldBallId,
                x: position.x,
                y: position.y,
                z: position.z,
            });
        }
    }

    function _updateBallMeshes(dt) {
        if (!_inHubMap()) return;
        const k = 1 - Math.exp(-20 * Math.max(0, dt));
        for (const [id, mesh] of HUB.balls) {
            if (id === HUB.heldBallId) continue;
            const target = mesh.userData.target;
            if (!target) continue;
            mesh.visible = true;
            mesh.position.lerp(target, k);
        }
    }

    function _promptCandidate() {
        if (!_inHubMap()) return null;
        if (HUB.infoOpen) {
            return { key: 'info-close', text: `按 ${_interactLabel()} 关闭轮战信息墙` };
        }
        if (HUB.challenge?.type === 'target') {
            return { key: 'target-active', text: '移动靶挑战进行中 · 击中圆心得双倍分数' };
        }
        if (HUB.parkour.active) {
            if (_localPlayerActive() && _parkourAtStart()) {
                return {
                    key: 'parkour-restart',
                    text: `按 ${_interactLabel()} 重新开始跑酷`,
                };
            }
            return {
                key: 'parkour-active',
                text: `跑酷进行中 · 检查点 ${HUB.parkour.nextCheckpoint}/${PARKOUR_CHECKPOINTS.length}`,
            };
        }
        if (HUB.heldBallId) {
            return { key: 'ball-held', text: '按住左键蓄力，松开投球' };
        }
        if (!_localPlayerActive()) return null;
        if (p1.pos.z > 9.1 && Math.abs(p1.pos.x) < 3.65) {
            return { key: 'info', text: `按 ${_interactLabel()} 展开轮战信息墙` };
        }
        if (_parkourAtStart()) {
            return { key: 'parkour-start', text: `按 ${_interactLabel()} 开始障碍跑酷` };
        }
        if (Math.abs(p1.pos.z - TARGET_STAND_Z) <= 1.55) {
            let nearest = 1.55;
            for (const bayX of TARGET_BAYS) {
                nearest = Math.min(nearest, Math.abs(p1.pos.x - bayX));
            }
            if (nearest <= 1.55) {
                return {
                    key: 'target',
                    text: `按 ${_interactLabel()} 开始 15 秒移动靶挑战`,
                };
            }
        }
        const ball = _nearestFreeBall();
        if (ball) {
            return { key: `ball-${ball.id}`, text: `按 ${_interactLabel()} 拿起篮球` };
        }
        return null;
    }

    function _setPrompt(text) {
        const el = _el('lanHubPrompt');
        if (!el) return;
        el.textContent = text || '';
        el.style.display = text ? 'block' : 'none';
    }

    function _setChallengeHud(html) {
        const el = _el('lanHubChallenge');
        if (!el) return;
        if (!html) {
            el.style.display = 'none';
            el.innerHTML = '';
            return;
        }
        el.style.display = 'block';
        el.innerHTML = html;
    }

    function _drawInfoHeader(ctx, title, subtitle) {
        ctx.fillStyle = '#10161a';
        ctx.fillRect(0, 0, 1024, 420);
        const gradient = ctx.createLinearGradient(0, 0, 1024, 0);
        gradient.addColorStop(0, '#e6b950');
        gradient.addColorStop(0.5, '#fff0b3');
        gradient.addColorStop(1, '#c88d2d');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 1024, 7);
        ctx.fillStyle = '#f6d36e';
        ctx.font = '800 38px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(title, 34, 28);
        ctx.fillStyle = '#99a8ae';
        ctx.font = '500 19px "Microsoft YaHei", sans-serif';
        ctx.fillText(subtitle, 36, 78);
        ctx.strokeStyle = 'rgba(246, 211, 110, 0.28)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(34, 108);
        ctx.lineTo(990, 108);
        ctx.stroke();
    }

    function _drawInfoCurrent(ctx) {
        const mutation = HUB.mutation || LAN.mutation || {};
        const phaseNames = {
            hub: '平台集结',
            loading: '地图载入',
            prep: '准备阶段',
            duel: '对决进行中',
            result: '本轮结算',
            matchEnd: '轮战结束',
        };
        _drawInfoHeader(
            ctx,
            `异变轮战 · 第 ${Math.max(1, Number(mutation.round) || Number(HUB.snapshot?.round) || 1)} 轮`,
            `${phaseNames[mutation.phase] || '集结平台'} · ${
                _phaseRemainMs() ? `剩余 ${Math.ceil(_phaseRemainMs() / 1000)} 秒` : '当前房间状态'
            }`
        );
        const players = [...(HUB.snapshot?.players || [])]
            .filter(player => !player.ai)
            .sort((a, b) => b.energy - a.energy || b.wins - a.wins)
            .slice(0, 6);
        ctx.font = '700 22px "Microsoft YaHei", sans-serif';
        ctx.fillStyle = '#eef2f3';
        ctx.fillText('存活与能量', 38, 134);
        players.forEach((player, index) => {
            const y = 180 + index * 34;
            ctx.fillStyle = player.eliminated ? '#6f777b' : '#d9e4e7';
            ctx.font = '600 20px "Microsoft YaHei", sans-serif';
            ctx.fillText(`${index + 1}. ${player.name || '玩家'}`, 44, y);
            ctx.textAlign = 'right';
            ctx.fillStyle = player.eliminated ? '#7b6868' : '#f2cf70';
            ctx.fillText(player.eliminated ? '已淘汰' : `${player.energy} 能量 · ${player.wins} 胜`, 480, y);
            ctx.textAlign = 'left';
        });
        ctx.fillStyle = '#eef2f3';
        ctx.font = '700 22px "Microsoft YaHei", sans-serif';
        ctx.fillText('平台活动', 556, 134);
        const self = HUB.snapshot?.selfStat || {};
        const localBest = _localBests();
        const rows = [
            ['移动靶最高', `${Math.max(self.targetBest || 0, localBest.target)} 分`],
            ['篮球得分', `${self.basketballScore || 0} 分`],
            ['跑酷最快', (() => {
                const roomBest = Number(self.parkourBestMs) || 0;
                const best = localBest.parkourMs && roomBest
                    ? Math.min(localBest.parkourMs, roomBest)
                    : (localBest.parkourMs || roomBest);
                return best ? _formatTime(best) : '--';
            })()],
        ];
        rows.forEach((row, index) => {
            const y = 184 + index * 48;
            ctx.fillStyle = '#8f9da2';
            ctx.font = '500 18px "Microsoft YaHei", sans-serif';
            ctx.fillText(row[0], 562, y);
            ctx.fillStyle = '#f6d36e';
            ctx.font = '800 23px "Microsoft YaHei", sans-serif';
            ctx.fillText(row[1], 722, y - 2);
        });
    }

    function _drawInfoPairings(ctx) {
        const mutation = HUB.mutation || LAN.mutation || {};
        _drawInfoHeader(
            ctx,
            '本轮对决',
            mutation.phase === 'duel' ? '当前正在进行正式对决' : '当前轮次的对手与地图'
        );
        const items = HUB.snapshot?.pairings || [];
        if (!items.length) {
            ctx.fillStyle = '#93a0a5';
            ctx.font = '700 26px "Microsoft YaHei", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('当前没有待进行的对决', 512, 205);
            ctx.textAlign = 'left';
            return;
        }
        items.slice(0, 4).forEach((item, index) => {
            const col = index % 2;
            const row = Math.floor(index / 2);
            const x = 34 + col * 492;
            const y = 132 + row * 126;
            ctx.fillStyle = 'rgba(255,255,255,0.045)';
            ctx.fillRect(x, y, 464, 104);
            ctx.fillStyle = '#f6d36e';
            ctx.font = '700 18px "Microsoft YaHei", sans-serif';
            ctx.fillText(MAP_NAMES[item.mapId] || item.mapId, x + 18, y + 14);
            const first = item.players[0]?.name || '玩家';
            const second = item.players[1]?.name || '玩家';
            ctx.fillStyle = '#eef2f3';
            ctx.font = '700 23px "Microsoft YaHei", sans-serif';
            ctx.fillText(`${first}   VS   ${second}`, x + 18, y + 45);
            let status = '等待开始';
            if (item.resolved && item.winnerId) {
                status = `胜者：${item.players.find(player => player.id === item.winnerId)?.name || '玩家'}`;
            } else if (mutation.phase === 'duel') {
                status = '对决进行中';
            }
            ctx.fillStyle = '#93a3a8';
            ctx.font = '500 17px "Microsoft YaHei", sans-serif';
            ctx.fillText(status, x + 18, y + 77);
        });
    }

    function _drawInfoLeaderboard(ctx) {
        _drawInfoHeader(ctx, '集结平台榜单', '每个榜单显示当前房间前五名');
        const boards = [
            ['移动靶最高分', HUB.snapshot?.leaderboards?.target || [], value => `${value} 分`],
            ['篮球最高得分', HUB.snapshot?.leaderboards?.basketball || [], value => `${value} 分`],
            ['跑酷最快时间', HUB.snapshot?.leaderboards?.parkour || [], value => _formatTime(value)],
        ];
        boards.forEach(([title, rows, format], index) => {
            const width = 300;
            const x = 32 + index * 325;
            ctx.fillStyle = 'rgba(255,255,255,0.04)';
            ctx.fillRect(x, 132, width, 250);
            ctx.fillStyle = '#f6d36e';
            ctx.font = '700 19px "Microsoft YaHei", sans-serif';
            ctx.fillText(title, x + 14, 148);
            if (!rows.length) {
                ctx.fillStyle = '#728087';
                ctx.font = '500 18px "Microsoft YaHei", sans-serif';
                ctx.fillText('等待记录', x + 14, 200);
                return;
            }
            rows.slice(0, 5).forEach((row, rowIndex) => {
                const y = 190 + rowIndex * 35;
                ctx.fillStyle = rowIndex === 0 ? '#fff2bd' : '#d3dde0';
                ctx.font = rowIndex === 0
                    ? '700 17px "Microsoft YaHei", sans-serif'
                    : '500 16px "Microsoft YaHei", sans-serif';
                ctx.fillText(`${rowIndex + 1}. ${row.name}`, x + 14, y);
                ctx.textAlign = 'right';
                ctx.fillText(format(row.value), x + width - 14, y);
                ctx.textAlign = 'left';
            });
        });
    }

    function _drawInfoScreen(force = false) {
        if (!HUB.infoContext || !HUB.infoCanvas || !HUB.infoTexture) return;
        const page = Math.floor(performance.now() / 8000) % 3;
        const signature = [
            HUB.snapshot?.updatedAt || 0,
            HUB.mutation?.phase || '',
            HUB.mutation?.round || 0,
            LAN.mutation?.phase || '',
            LAN.mutation?.round || 0,
            Math.ceil(_phaseRemainMs() / 1000),
            page,
        ].join('|');
        if (!force && signature === HUB.infoSignature) return;
        HUB.infoSignature = signature;
        const ctx = HUB.infoContext;
        if (page === 0) _drawInfoCurrent(ctx);
        else if (page === 1) _drawInfoPairings(ctx);
        else _drawInfoLeaderboard(ctx);
        HUB.infoTexture.needsUpdate = true;
    }

    function _renderInfoOverlay() {
        const node = _el('lanHubInfoOverlayBody');
        if (!node || !HUB.infoOpen) return;
        const mutation = HUB.mutation || LAN.mutation || {};
        const players = [...(HUB.snapshot?.players || [])]
            .sort((a, b) => b.energy - a.energy || b.wins - a.wins);
        const pairings = HUB.snapshot?.pairings || [];
        const boardHtml = [
            ['移动靶', HUB.snapshot?.leaderboards?.target || [], value => `${value} 分`],
            ['篮球', HUB.snapshot?.leaderboards?.basketball || [], value => `${value} 分`],
            ['跑酷', HUB.snapshot?.leaderboards?.parkour || [], value => _formatTime(value)],
        ].map(([title, rows, format]) => `
            <section>
                <h3>${title}</h3>
                ${rows.length
                    ? rows.map((row, index) => `
                        <div><span>${index + 1}. ${_escapeHtml(row.name)}</span><b>${format(row.value)}</b></div>
                    `).join('')
                    : '<p>等待记录</p>'}
            </section>
        `).join('');
        node.innerHTML = `
            <div class="lan-hub-info-head">
                <div>
                    <span>异变轮战 · 第 ${Math.max(1, Number(mutation.round) || Number(HUB.snapshot?.round) || 1)} 轮</span>
                    <strong>${mutation.phase === 'duel' ? '对决进行中' : '集结平台信息墙'}</strong>
                </div>
                <small>${_phaseRemainMs()
                    ? `剩余 ${Math.ceil(_phaseRemainMs() / 1000)} 秒 · `
                    : ''}按 ${_interactLabel()} 关闭</small>
            </div>
            <div class="lan-hub-info-columns">
                <section class="lan-hub-info-players">
                    <h3>玩家状态</h3>
                    ${players.slice(0, 8).map(player => `
                        <div>
                            <span>${_escapeHtml(player.name)}</span>
                            <b>${player.eliminated ? '已淘汰' : `${player.energy} 能量 · ${player.wins} 胜`}</b>
                        </div>
                    `).join('')}
                </section>
                <section class="lan-hub-info-pairings">
                    <h3>本轮对决</h3>
                    ${pairings.length
                        ? pairings.map(item => `
                            <div>
                                <span>${_escapeHtml(item.players[0]?.name || '玩家')} VS ${_escapeHtml(item.players[1]?.name || '玩家')}</span>
                                <b>${MAP_NAMES[item.mapId] || item.mapId}</b>
                            </div>
                        `).join('')
                        : '<p>当前没有待进行的对决</p>'}
                </section>
                <div class="lan-hub-info-records">${boardHtml}</div>
            </div>
        `;
    }

    function _updateHud(dt) {
        const prompt = _promptCandidate();
        const nextPrompt = prompt?.text || '';
        const nextPromptKey = prompt?.key || '';
        if (nextPromptKey !== HUB.promptKey || nextPrompt !== HUB.promptText) {
            HUB.promptKey = nextPromptKey;
            HUB.promptText = nextPrompt;
            _setPrompt(nextPrompt);
        }

        let challengeHtml = '';
        if (HUB.challenge?.type === 'target') {
            const remain = Math.max(0, HUB.challenge.durationMs - HUB.challenge.elapsedMs);
            challengeHtml = `
                <div class="lan-hub-card-kicker">移动靶挑战</div>
                <div class="lan-hub-challenge-score">${HUB.challenge.score} <small>分</small></div>
                <div class="lan-hub-challenge-row"><span>剩余 ${(remain / 1000).toFixed(1)}s</span><span>连中 ${HUB.challenge.combo}</span></div>
            `;
        } else if (HUB.parkour.active) {
            challengeHtml = `
                <div class="lan-hub-card-kicker">逐层跑酷</div>
                <div class="lan-hub-challenge-score">${_formatTime(HUB.parkour.elapsedMs)}</div>
                <div class="lan-hub-challenge-row"><span>检查点 ${HUB.parkour.nextCheckpoint}/${PARKOUR_CHECKPOINTS.length}</span><span>掉落 ${HUB.parkour.falls} 次</span></div>
            `;
        } else if (HUB.charging) {
            const percent = Math.round(HUB.charge * 100);
            challengeHtml = `
                <div class="lan-hub-card-kicker">篮球蓄力</div>
                <div class="lan-hub-charge"><i style="width:${percent}%"></i></div>
                <div class="lan-hub-challenge-row"><span>${percent}%</span><span>松开左键投球</span></div>
            `;
        }
        if (challengeHtml !== HUB.hudSignature) {
            HUB.hudSignature = challengeHtml;
            _setChallengeHud(challengeHtml);
        }
        if (HUB.infoOpen) {
            _drawInfoScreen(false);
            if (performance.now() - HUB.infoLastRenderAt > 400) {
                HUB.infoLastRenderAt = performance.now();
                _renderInfoOverlay();
            }
        }
        void dt;
    }

    window.LAN_HUB_handleMessage = function (msg) {
        if (!msg || typeof msg.type !== 'string') return false;
        if (msg.type === 'matchStart' && msg.mode === 'mutation') {
            HUB.snapshot = null;
            HUB.mutation = null;
            HUB.mutationReceivedAt = 0;
            return false;
        }
        if (msg.type === 'mutationState') {
            HUB.mutation = msg;
            HUB.mutationReceivedAt = performance.now();
            return false;
        }
        if (msg.type === 'mutationHubActivityState') {
            HUB.snapshot = msg;
            _applyBallState(msg.balls || [], true);
            return true;
        }
        if (msg.type === 'mutationHubBallState') {
            if (msg.mapId && msg.mapId !== 'mutation_hub') return true;
            _applyBallState(msg.balls || [], false);
            if (HUB.snapshot) HUB.snapshot.balls = msg.balls || [];
            return true;
        }
        if (msg.type === 'mutationHubBasketScore') {
            _notify(
                msg.playerId === LAN.selfId
                    ? `篮球命中 · 当前 ${Number(msg.score) || 0} 分`
                    : `${msg.name || '玩家'} 投进篮球`,
                1700
            );
            return true;
        }
        if (msg.type === 'mutationHubTargetResult') {
            if (msg.playerId !== LAN.selfId) {
                _notify(
                    `${msg.name || '玩家'} 靶场 ${Number(msg.score) || 0} 分`,
                    1600
                );
            }
            return true;
        }
        if (msg.type === 'mutationHubParkourResult') {
            if (msg.playerId !== LAN.selfId) {
                _notify(
                    `${msg.name || '玩家'} 跑酷 ${_formatTime(msg.timeMs)}`,
                    1600
                );
            }
            return true;
        }
        return false;
    };

    window.LAN_HUB_HandleKeyDown = function (event) {
        if (!event || event.repeat || typeof LAN === 'undefined' || LAN.mode !== 'mutation') {
            return false;
        }
        const interact = window.KEYBINDS_Matches('interact', event);
        if (_inHubMap() && interact) {
            if (HUB.infoOpen) {
                HUB.infoOpen = false;
                const info = _el('lanHubInfoOverlay');
                if (info) info.style.display = 'none';
                return true;
            }
            const prompt = _promptCandidate();
            if (prompt?.key === 'info') {
                HUB.infoOpen = true;
                const info = _el('lanHubInfoOverlay');
                if (info) info.style.display = 'flex';
                _renderInfoOverlay();
                _drawInfoScreen(true);
                return true;
            }
            if (prompt?.key === 'target') {
                _startTargetChallenge(performance.now());
                return true;
            }
            if (prompt?.key === 'parkour-start' || prompt?.key === 'parkour-restart') {
                _startParkour(performance.now());
                return true;
            }
            if (prompt?.key?.startsWith('ball-')) {
                HUB.pendingGrabId = prompt.key.slice(5);
                if (window.LANNET) {
                    window.LANNET.send({
                        type: 'mutationHubBasketGrab',
                        ballId: HUB.pendingGrabId,
                    });
                }
                return true;
            }
            return false;
        }
        return false;
    };

    window.LAN_HUB_HandleMouseDown = function (event) {
        if (!event || !window.KEYBINDS_Matches?.('fire', event)
            || !_inHubMap() || !HUB.heldBallId) return false;
        return _beginBallCharge();
    };

    window.LAN_HUB_HandleMouseUp = function (event) {
        if (!event || !window.KEYBINDS_Matches?.('fire', event)
            || !HUB.charging) return false;
        return _throwHeldBall();
    };

    window.LAN_HUB_tick = function (dt, now) {
        if (typeof LAN === 'undefined' || !LAN.active || LAN.mode !== 'mutation') {
            if (HUB.mapReady) {
                _disposeSceneObjects();
                HUB.mapReady = false;
            }
            return;
        }
        if (!_inHubMap()) {
            if (HUB.mapReady) {
                _releaseHeldBall(false);
                _cancelTargetChallenge();
                _cancelParkour();
                HUB.infoOpen = false;
                _setPrompt('');
                _setChallengeHud('');
                _disposeSceneObjects();
                HUB.mapReady = false;
            }
            return;
        }
        _initHubScene();
        _updateTargets(dt, now);
        _updateTargetChallenge(dt);
        _updateParkour(dt, now);
        _updateBasketball(dt, now);
        _updateBallMeshes(dt);
        _drawInfoScreen(false);
        _updateHud(dt);
    };

    window.LAN_HUB_STATE = HUB;
})();
