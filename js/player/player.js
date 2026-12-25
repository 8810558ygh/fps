// ===== js/player.js – 玩家构造 + 武器切换（每把枪独立弹药） =====

function _weaponSkinFor(p, type) {
    return typeof window.WEAPON_SKIN_GetPlayerSkinId === 'function'
        ? window.WEAPON_SKIN_GetPlayerSkinId(p, type)
        : 'default';
}

function _weaponModelOptions(p, type) {
    return { skinId: _weaponSkinFor(p, type) };
}

function setWeapon(p, key) {
    if (typeof cancelPendingMelee === 'function') cancelPendingMelee(p);
    // ★ 切枪时若在治疗中，立即取消
    if (p.healing) {
        p.healing = false;
        p.healStart = 0;
        p.healEnd = 0;
    }
    if (p.healingTeammate) {
        if (p === p1 && typeof LANNET !== 'undefined' && LANNET.connected) {
            LANNET.send({ type: 'survivalHealCancel' });
        }
        p.healingTeammate = false;
        p.healingTargetId = null;
        p.healStart = 0;
        p.healEnd = 0;
    }

    if (p.throwFuseActive && p.throwFuseInHand) {
        const isClient = (typeof gameMode !== 'undefined'
            && gameMode === 'online'
            && typeof NET !== 'undefined'
            && !NET.isHost);
        if (!isClient) {
            const isCombat = (typeof gameState === 'undefined' || gameState === 'combat');
            if (isCombat && typeof window.dropFuseInPlace === 'function') {
                window.dropFuseInPlace(p);
            } else {
                p.throwFuseActive = false;
                p.throwFuseType = null;
                p.throwFuseInHand = false;
            }
        }
    }
    const simpleVisual = !!p._lanSimpleWeapon;

    // 保存当前枪的弹药
    if (!p.weaponAmmo) p.weaponAmmo = {};
    if (p.weapon && p.weapon.mag !== undefined
        && !p.isMelee && !p.isSmoke && !p.isFlash && !p.isMedkit) {
        p.weaponAmmo[p.weaponKey] = { ammo: p.ammo, reserve: p.reserve };
    }

    if (p.id === 1
        && p.reloadEnd > performance.now()
        && typeof gameMode !== 'undefined'
        && gameMode === 'lan'
        && window.LAN?.mode === 'survival'
        && typeof window.LANNET?.send === 'function') {
        window.LANNET.send({ type: 'survivalReloadCancel' });
    }

    if (key === 'knife') {
        p.weaponKey = 'knife'; p.weapon = MELEE;
        p.isMelee = true; p.isSmoke = false; p.isFlash = false; p.isMedkit = false;
        if (!simpleVisual) {
            while (p.gunHolder.children.length) p.gunHolder.remove(p.gunHolder.children[0]);
            p.gunHolder.add(makeWeaponModel('knife', p.mat, _weaponModelOptions(p, 'knife')));
            while (p.vm.children.length) p.vm.remove(p.vm.children[0]);
            p.vm.add(makeViewmodel('knife', p.mat, _weaponModelOptions(p, 'knife')));
        }
        p.reloadEnd = 0;
        p.aiming = false; p.aimStage = 0; p.boltEnd = 0;
        if (p.input) p.input.aim = false;
        p.equipEnd = performance.now() + MELEE.equipMs;
        p.meleeCombo = 0; p.meleeEnd = 0; p.meleeRecovery = 0;
        p.meleeIsHeavy = false; p.lastMeleeTime = 0;
        if (p._shadowDisabled) {
            p.gunHolder.traverse(o => { if (o.isMesh) o.castShadow = false; });
        }
        return;
    }

    if (key === 'smoke') {
        p.weaponKey = 'smoke'; p.weapon = SMOKE;
        p.isMelee = false; p.isSmoke = true; p.isFlash = false; p.isMedkit = false;
        if (!simpleVisual) {
            while (p.gunHolder.children.length) p.gunHolder.remove(p.gunHolder.children[0]);
            p.gunHolder.add(makeWeaponModel('smoke', p.mat, _weaponModelOptions(p, 'smoke')));
            while (p.vm.children.length) p.vm.remove(p.vm.children[0]);
            p.vm.add(makeViewmodel('smoke', p.mat, _weaponModelOptions(p, 'smoke')));
        }
        p.reloadEnd = 0;
        p.aiming = false; p.aimStage = 0; p.boltEnd = 0;
        if (p.input) p.input.aim = false;
        p.equipEnd = performance.now() + 400;
        if (p._shadowDisabled) {
            p.gunHolder.traverse(o => { if (o.isMesh) o.castShadow = false; });
        }
        return;
    }

    if (key === 'flash') {
        p.weaponKey = 'flash'; p.weapon = FLASH;
        p.isMelee = false; p.isSmoke = false; p.isFlash = true; p.isMedkit = false;
        if (!simpleVisual) {
            while (p.gunHolder.children.length) p.gunHolder.remove(p.gunHolder.children[0]);
            p.gunHolder.add(makeWeaponModel('flash', p.mat, _weaponModelOptions(p, 'flash')));
            while (p.vm.children.length) p.vm.remove(p.vm.children[0]);
            p.vm.add(makeViewmodel('flash', p.mat, _weaponModelOptions(p, 'flash')));
        }
        p.reloadEnd = 0;
        p.aiming = false; p.aimStage = 0; p.boltEnd = 0;
        if (p.input) p.input.aim = false;
        p.equipEnd = performance.now() + 400;
        if (p._shadowDisabled) {
            p.gunHolder.traverse(o => { if (o.isMesh) o.castShadow = false; });
        }
        return;
    }

    // ★ 医疗包分支
    if (key === 'medkit') {
        p.weaponKey = 'medkit'; p.weapon = MEDKIT;
        p.isMelee = false; p.isSmoke = false; p.isFlash = false; p.isMedkit = true;
        if (!simpleVisual) {
            while (p.gunHolder.children.length) p.gunHolder.remove(p.gunHolder.children[0]);
            p.gunHolder.add(makeWeaponModel('medkit', p.mat, _weaponModelOptions(p, 'medkit')));
            while (p.vm.children.length) p.vm.remove(p.vm.children[0]);
            p.vm.add(makeViewmodel('medkit', p.mat, _weaponModelOptions(p, 'medkit')));
        }
        p.reloadEnd = 0;
        p.aiming = false; p.aimStage = 0; p.boltEnd = 0;
        if (p.input) p.input.aim = false;
        p.equipEnd = performance.now() + 400;
        if (p._shadowDisabled) {
            p.gunHolder.traverse(o => { if (o.isMesh) o.castShadow = false; });
        }
        return;
    }

        // 枪械分支
    const w = window.getWeaponConfig(key);
    if (!w) return;

    p.weaponKey = key;
    if (typeof window.isPrimaryWeaponKey === 'function'
        ? window.isPrimaryWeaponKey(key)
        : ['rifle', 'sniper', 'shotgun', 'odin'].includes(key)) {
        p.primaryWeaponKey = key;
    }
    p.weapon = w;
    p.isMelee = false; p.isSmoke = false; p.isFlash = false; p.isMedkit = false;
    if (!simpleVisual) {
        while (p.gunHolder.children.length) p.gunHolder.remove(p.gunHolder.children[0]);
        p.gunHolder.add(makeWeaponModel(key, p.mat, _weaponModelOptions(p, key)));
        while (p.vm.children.length) p.vm.remove(p.vm.children[0]);
        p.vm.add(makeViewmodel(key, p.mat, _weaponModelOptions(p, key)));
    }

    if (!p.weaponAmmo[key]) {
        p.weaponAmmo[key] = { ammo: w.mag, reserve: w.startReserve };
    }
    p.ammo = p.weaponAmmo[key].ammo;
    p.reserve = p.weaponAmmo[key].reserve;

    p.reloadEnd = 0;

    p.aiming = false; p.aimStage = 0; p.boltEnd = 0;
    if (p.input) {
        p.input.aim = false;
        p.input.triggerPressed = false;
    }
    p.spinUpProgress = 0; p.lastShotTime = 0;
    p.damageDealt = {};
    p.recoilVertical = 0; p.recoilHorizontal = 0;
    p.shotCount = 0; p.lastRecoilTime = 0;
    p.equipEnd = performance.now() + (Number(w.equipMs) || 500);
    p.meleeCombo = 0; p.meleeEnd = 0; p.meleeRecovery = 0;
    p.meleeIsHeavy = false;

    if (p.recoil) {
        p.recoil.offsetPitch = 0;
        p.recoil.offsetYaw = 0;
        p.recoil.bulletCount = 0;
        p.recoil.lastShotTime = 0;
        p.recoil.horizontalDir = 1;
    }

    if (p._shadowDisabled) {
        p.gunHolder.traverse(o => { if (o.isMesh) o.castShadow = false; });
    }
}

// ============================================================
// ★ 通用武器模型切换函数（网络同步用，不改弹药）
// ============================================================
function applyWeaponToPlayer(p, key, withViewmodel) {
    if (!p) return;

    while (p.gunHolder.children.length) {
        p.gunHolder.remove(p.gunHolder.children[0]);
    }
    if (withViewmodel && p.vm) {
        while (p.vm.children.length) {
            p.vm.remove(p.vm.children[0]);
        }
    }

    let isMelee = false, isSmoke = false, isFlash = false, isMedkit = false;
    let weapon = null, weaponKey = null;

    if (key === 'knife') {
        isMelee = true; weaponKey = 'knife'; weapon = MELEE;
    } else if (key === 'smoke') {
        isSmoke = true; weaponKey = 'smoke'; weapon = SMOKE;
    } else if (key === 'flash') {
        isFlash = true; weaponKey = 'flash'; weapon = FLASH;
    } else if (key === 'medkit') {
        isMedkit = true; weaponKey = 'medkit'; weapon = MEDKIT;
    } else if (WEAPONS[key]) {
        weaponKey = key; weapon = WEAPONS[key];
    } else {
        return;
    }

    if (typeof makeWeaponModel === 'function') {
        p.gunHolder.add(makeWeaponModel(key, p.mat, _weaponModelOptions(p, key)));
    }
    if (withViewmodel && p.vm && typeof makeViewmodel === 'function') {
        p.vm.add(makeViewmodel(key, p.mat, _weaponModelOptions(p, key)));
    }

    if (p._shadowDisabled) {
        p.gunHolder.traverse(o => { if (o.isMesh) o.castShadow = false; });
    }

    p.isMelee   = isMelee;
    p.isSmoke   = isSmoke;
    p.isFlash   = isFlash;
    p.isMedkit  = isMedkit;
    p.weaponKey = weaponKey;
    p.weapon    = weapon;
}
window.applyWeaponToPlayer = applyWeaponToPlayer;

// ============================================================
// 暴露玩家可命中网格
// ============================================================
function getPlayerHitMeshes(p) {
    if (!p) return [];
    return [
        p.head, p.body, p.visor,
        p.legL, p.legR, p.footL, p.footR,
        p.armLUp, p.armLLow, p.armRUp, p.armRLow,
        p.handL, p.handR
    ].filter(Boolean);
}
window.getPlayerHitMeshes = getPlayerHitMeshes;

// ============================================================
// 异变轮战化蝶：粉色方块幽灵与正常模型切换
// ============================================================
function _makeMutationGhostMaterials() {
    return [
        new THREE.MeshBasicMaterial({
            color: 0xff70bd, transparent: true, opacity: 0.72,
            depthWrite: false,
        }),
        new THREE.MeshBasicMaterial({
            color: 0xffacd5, transparent: true, opacity: 0.62,
            depthWrite: false,
        }),
        new THREE.MeshBasicMaterial({
            color: 0xd93691, transparent: true, opacity: 0.68,
            depthWrite: false,
        }),
    ];
}

function _makeMutationGhostWorldModel() {
    const group = new THREE.Group();
    group.name = 'mutationCloveGhost';
    group.visible = false;
    const materials = _makeMutationGhostMaterials();
    const cubes = [
        [0.00, 1.70, -0.01, 0.28, 0.28, 0.28, 0],
        [0.00, 1.49,  0.00, 0.18, 0.12, 0.18, 1],
        [0.00, 1.27,  0.00, 0.34, 0.36, 0.24, 0],
        [-0.23, 1.31, 0.00, 0.12, 0.18, 0.18, 2],
        [ 0.23, 1.31, 0.00, 0.12, 0.18, 0.18, 1],
        [0.00, 0.98,  0.00, 0.30, 0.14, 0.20, 2],
        [-0.13, 0.67, 0.00, 0.12, 0.38, 0.16, 0],
        [ 0.13, 0.67, 0.00, 0.12, 0.38, 0.16, 1],
        [-0.13, 0.14, -0.03, 0.18, 0.10, 0.24, 2],
        [ 0.13, 0.14, -0.03, 0.18, 0.10, 0.24, 0],
        [-0.36, 1.34, 0.00, 0.10, 0.24, 0.12, 1],
        [ 0.36, 1.34, 0.00, 0.10, 0.24, 0.12, 2],
        [-0.38, 1.08, -0.02, 0.10, 0.24, 0.12, 0],
        [ 0.38, 1.08, -0.02, 0.10, 0.24, 0.12, 1],
        [-0.38, 0.88, -0.02, 0.12, 0.14, 0.14, 2],
        [ 0.38, 0.88, -0.02, 0.12, 0.14, 0.14, 0],
    ];
    for (const [x, y, z, w, h, d, materialIndex] of cubes) {
        const cube = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, d),
            materials[materialIndex]
        );
        cube.position.set(x, y, z);
        cube.castShadow = false;
        cube.receiveShadow = false;
        cube.renderOrder = 92;
        group.add(cube);
    }
    return group;
}

function _makeMutationGhostViewmodel() {
    const group = new THREE.Group();
    group.name = 'mutationCloveGhostView';
    group.visible = false;
    const materials = _makeMutationGhostMaterials();
    const cubes = [
        [-0.31, -0.29, -0.56, 0.13, 0.13, 0.30, 0, -0.28, 0.20],
        [-0.34, -0.39, -0.64, 0.14, 0.14, 0.16, 1, -0.28, 0.20],
        [-0.39, -0.39, -0.73, 0.10, 0.10, 0.10, 2, -0.28, 0.20],
        [ 0.31, -0.30, -0.56, 0.13, 0.13, 0.30, 2,  0.28, -0.20],
        [ 0.34, -0.40, -0.64, 0.14, 0.14, 0.16, 0,  0.28, -0.20],
        [ 0.39, -0.40, -0.73, 0.10, 0.10, 0.10, 1,  0.28, -0.20],
    ];
    for (const [x, y, z, w, h, d, materialIndex, rz, ry] of cubes) {
        const cube = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, d),
            materials[materialIndex]
        );
        cube.position.set(x, y, z);
        cube.rotation.set(0.10, ry, rz);
        cube.castShadow = false;
        cube.receiveShadow = false;
        cube.frustumCulled = false;
        cube.renderOrder = 120;
        group.add(cube);
    }
    return group;
}

function setPlayerMutationVisualMode(player, mode = 'normal') {
    if (!player) return;
    const normalized = mode === 'ghost'
        ? 'ghost'
        : (mode === 'hidden' ? 'hidden' : 'normal');
    player.mutationVisualMode = normalized;
    player.mutationSkillVisualMode = normalized;
    const showNormal = normalized === 'normal';
    const normalParts = player._mutationNormalParts || [];
    for (const part of normalParts) {
        if (part) part.visible = showNormal;
    }
    if (player.mutationGhost) player.mutationGhost.visible = normalized === 'ghost';
    if (normalized !== 'normal' && player.input) {
        player.input.fire = false;
        player.input.aim = false;
        player.input.triggerPressed = false;
    }
}
window.PLAYER_SetMutationVisualMode = setPlayerMutationVisualMode;

// ============================================================
// makePlayer
// ============================================================
function makePlayer(id, color, spawn, weaponKey, lightweight) {
    const mat = new THREE.MeshLambertMaterial({ color, transparent: true });
    const g = new THREE.Group();

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.30, 0.30), mat);
    head.position.y = 1.69;
    head.userData.part = 'head';

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.05), DARK_MAT);
    visor.position.set(0, 1.70, -0.17);
    visor.userData.part = 'head';

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.62, 0.32), mat);
    body.position.y = 1.23;
    body.userData.part = 'body';

    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.84, 0.24), mat);
    legL.position.set(-0.12, 0.50, 0);
    legL.userData.part = 'leg';
    const legR = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.84, 0.24), mat);
    legR.position.set( 0.12, 0.50, 0);
    legR.userData.part = 'leg';

    const footL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.34), DARK_MAT);
    footL.position.set(-0.12, 0.04, -0.06);
    footL.userData.part = 'leg';
    const footR = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.34), DARK_MAT);
    footR.position.set( 0.12, 0.04, -0.06);
    footR.userData.part = 'leg';

    const armLUp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.32, 0.16), mat);
    armLUp.position.set(-0.31, 1.32, 0);
    armLUp.userData.part = 'body';
    const armRUp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.32, 0.16), mat);
    armRUp.position.set( 0.31, 1.32, 0);
    armRUp.userData.part = 'body';

    const armLLow = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, 0.14), mat);
    armLLow.position.set(-0.31, 1.02, 0);
    armLLow.userData.part = 'body';
    const armRLow = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, 0.14), mat);
    armRLow.position.set( 0.31, 1.02, 0);
    armRLow.userData.part = 'body';

    const handL = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.16, 0.14), DARK_MAT);
    handL.position.set(-0.31, 0.80, 0);
    handL.userData.part = 'body';
    const handR = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.16, 0.14), DARK_MAT);
    handR.position.set( 0.31, 0.80, 0);
    handR.userData.part = 'body';

    const gunHolder = new THREE.Group();
    gunHolder.position.set(0.26, 1.28, -0.42);
    const light = new THREE.PointLight(0xffcc66, 0, 9);
    light.position.set(0.26, 1.3, -0.85);

    g.add(
        body, head, visor,
        legL, legR, footL, footR,
        armLUp, armLLow, armRUp, armRLow,
        handL, handR,
        gunHolder, light
    );

    // 闪光指示器
    const flashIndicator = new THREE.Group();
    flashIndicator.position.set(0, 1.69, -0.28);
    flashIndicator.visible = false;

    const fiSphereMat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.85,
        depthWrite: false, blending: THREE.AdditiveBlending
    });
    const fiSphere = new THREE.Mesh(new THREE.SphereGeometry(0.20, 16, 12), fiSphereMat);
    fiSphere.renderOrder = 100;
    fiSphere.castShadow = false;
    flashIndicator.add(fiSphere);

    const fiHaloMat = new THREE.MeshBasicMaterial({
        color: 0xfff4c0, transparent: true, opacity: 0.45,
        depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending
    });
    const fiHalo = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), fiHaloMat);
    fiHalo.renderOrder = 99;
    fiHalo.castShadow = false;
    flashIndicator.add(fiHalo);

    flashIndicator.userData.sphere = fiSphere;
    flashIndicator.userData.halo   = fiHalo;

    g.add(flashIndicator);

    // 易伤指示器
    const vulnIndicator = new THREE.Group();
    vulnIndicator.position.set(0, 1.0, 0);
    vulnIndicator.visible = false;

    const vulnSphereMat = new THREE.MeshBasicMaterial({
        color: 0xaa44ff, transparent: true, opacity: 0,
        depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
    });
    const vulnSphere = new THREE.Mesh(new THREE.SphereGeometry(1.05, 20, 14), vulnSphereMat);
    vulnSphere.renderOrder = 97;
    vulnSphere.castShadow = false;
    vulnIndicator.add(vulnSphere);

    const vulnCoreMat = new THREE.MeshBasicMaterial({
        color: 0xcc66ff, transparent: true, opacity: 0,
        depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const vulnCore = new THREE.Mesh(new THREE.SphereGeometry(0.72, 16, 12), vulnCoreMat);
    vulnCore.renderOrder = 98;
    vulnCore.castShadow = false;
    vulnIndicator.add(vulnCore);

    vulnIndicator.userData.sphere = vulnSphere;
    vulnIndicator.userData.core   = vulnCore;

    g.add(vulnIndicator);

    // 再火一回独立红色人体光晕；不复用易伤状态或伤害倍率。
    const phoenixIndicator = new THREE.Group();
    phoenixIndicator.position.set(0, 1.0, 0);
    phoenixIndicator.visible = false;

    const phoenixSphere = new THREE.Mesh(
        new THREE.SphereGeometry(1.05, 20, 14),
        new THREE.MeshBasicMaterial({
            color: 0xff3b30, transparent: true, opacity: 0,
            depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
        })
    );
    phoenixSphere.renderOrder = 97;
    phoenixSphere.castShadow = false;
    phoenixIndicator.add(phoenixSphere);

    const phoenixCore = new THREE.Mesh(
        new THREE.SphereGeometry(0.72, 16, 12),
        new THREE.MeshBasicMaterial({
            color: 0xff8275, transparent: true, opacity: 0,
            depthWrite: false, blending: THREE.AdditiveBlending,
        })
    );
    phoenixCore.renderOrder = 98;
    phoenixCore.castShadow = false;
    phoenixIndicator.add(phoenixCore);

    phoenixIndicator.userData.sphere = phoenixSphere;
    phoenixIndicator.userData.core = phoenixCore;
    g.add(phoenixIndicator);

    const mutationGhost = _makeMutationGhostWorldModel();
    g.add(mutationGhost);

    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    fiSphere.castShadow = false;
    fiHalo.castShadow = false;
    vulnSphere.castShadow = false;
    vulnCore.castShadow = false;
    phoenixIndicator.traverse(o => { if (o.isMesh) o.castShadow = false; });
    mutationGhost.traverse(o => { if (o.isMesh) o.castShadow = false; });
    scene.add(g);

    const cam = new THREE.PerspectiveCamera(BASE_FOV, window.innerWidth / window.innerHeight, 0.1, 250);
    cam.rotation.order = 'YXZ';
    scene.add(cam);
    const vm = new THREE.Group();
    cam.add(vm);
    const mutationGhostVm = _makeMutationGhostViewmodel();
    cam.add(mutationGhostVm);

    const p = {
        id, mesh: g, mat, muzzle: light, gunHolder, cam, vm,
        flashIndicator,
        vulnIndicator,
        phoenixIndicator,
        mutationGhost,
        mutationGhostVm,
        mutationVisualMode: 'normal',

        head, body, visor,
        legL, legR, footL, footR,
        armLUp, armLLow, armRUp, armRLow,
        handL, handR,

        weaponKey: weaponKey || 'rifle',
        primaryWeaponKey: weaponKey || 'rifle',
        secondaryWeaponKey: typeof SECONDARY_WEAPON_KEY !== 'undefined'
            ? SECONDARY_WEAPON_KEY
            : 'revolver',
        weapon: WEAPONS[weaponKey || 'rifle'],
        isMelee: false, isSmoke: false, isFlash: false, isMedkit: false,
        aiming: false, aimStage: 0, boltEnd: 0,
        pos: new THREE.Vector3(spawn.x, 0, spawn.z),
        spawn, yaw: spawn.yaw, pitch: 0,
        vy: 0, prevY: 0, onGround: true,
        height: HEIGHT_STAND, eyeH: EYE_STAND,
        hp: HP_MAX, armor: ARMOR_MAX,
        ammo: 30, reserve: 60, reloadEnd: 0, nextShot: 0,
        deadUntil: 0, invulnUntil: 0, score: 0,
        baseVisible: true,
        spinUpProgress: 0, lastShotTime: 0, damageDealt: {},
        recoilVertical: 0, recoilHorizontal: 0, shotCount: 0, lastRecoilTime: 0,
        equipEnd: 0,
        meleeCombo: 0, meleeEnd: 0, meleeRecovery: 0,
        meleeIsHeavy: false, lastMeleeTime: 0,
        meleeHitPending: false, meleeHitAt: 0,
        smokeCharges: SMOKE.maxPerRound,
        smokeCooldownEnd: 0,
        lastSmokeThrowAt: 0,
        flashCharges: FLASH.maxPerRound,
        flashCooldownEnd: 0,
        lastFlashThrowAt: 0,
        flashUntil: 0,
        throwFuseActive: false,
        throwFuseType: null,
        throwFuseStart: 0,
        throwFuseEnd: 0,
        throwFuseInHand: false,
        _shadowDisabled: false,

        // ★ 医疗包
        medkits: 0,
        healing: false,
        healStart: 0,
        healEnd: 0,
        healingTeammate: false,
        healingTargetId: null,
        beingHealed: false,

        // ★ 每把枪的独立弹药记录
        weaponAmmo: {},

        recoil: {
            offsetPitch: 0,
            offsetYaw: 0,
            bulletCount: 0,
            lastShotTime: 0,
            horizontalDir: 1,
        },

        _netTargetPos: new THREE.Vector3(spawn.x, 0, spawn.z),
        _netTargetYaw: spawn.yaw,

        zipline: { active: false, lineIdx: -1, t: 0, dir: 1 },
        _zipStunPending: false,
        stunUntil: 0,
        vulnerableUntil: 0,
        phoenixUltUntil: 0,
        phoenixUltDuration: 8000,

        input: {
            forward: 0, right: 0, jump: false,
            crouch: false, fire: false, aim: false,
            triggerPressed: false
        }
    };
    p._mutationNormalParts = [
        p.head, p.body, p.visor,
        p.legL, p.legR, p.footL, p.footR,
        p.armLUp, p.armLLow, p.armRUp, p.armRLow,
        p.handL, p.handR,
    ].filter(Boolean);

    if (window.PHYSICS && window.PHYSICS.isReady()) {
        window.PHYSICS.createPlayerBody(p);
    }

    if (!lightweight) setWeapon(p, weaponKey || 'rifle');
    p.equipEnd = 0;
    return p;
}

const p1 = makePlayer(1, 0x3a7bd5, { x: -21, z: -21, yaw: -3 * Math.PI / 4 }, 'rifle');
const p2 = makePlayer(2, 0xd54a3a, { x: 21, z: 21, yaw: Math.PI / 4 }, 'rifle');

p2.mesh.position.copy(p2.pos);
p2.mesh.rotation.y = p2.yaw;
p2.gunHolder.visible = false;

const players = [p1, p2];
const other = p => p === p1 ? p2 : p1;
