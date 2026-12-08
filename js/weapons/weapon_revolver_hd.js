// ===== js/weapons/weapon_revolver_hd.js – 正义左轮 =====
(function () {
    'use strict';
    if (typeof THREE === 'undefined') return;

    const U = window.HD_UTIL;
    if (!U) {
        console.error('[weapon_revolver_hd] 缺少 HD_UTIL');
        return;
    }

    const LOW = U.IS_TOUCH_LOW;
    const SEG = LOW ? 16 : 32;
    const CURVE = LOW ? 4 : 7;
    const BEVEL = 2;
    let _materials = null;

    function _materialsForRevolver() {
        if (_materials) return _materials;

        const env = U.buildEnvMap({
            key: 'revolver_env',
            width: 512,
            height: 256,
            gradient: [
                [0.00, '#080b10'],
                [0.35, '#263241'],
                [0.49, '#8d9aaa'],
                [0.51, '#4b5562'],
                [1.00, '#050608'],
            ],
            softboxes: [
                { ncx: 0.28, ncy: 0.18, nw: 0.18, nh: 0.14, rgb: '255,246,225', alpha: 0.9 },
                { ncx: 0.72, ncy: 0.22, nw: 0.13, nh: 0.11, rgb: '190,215,255', alpha: 0.7 },
            ],
        });
        const withEnv = material => {
            if (env) material.envMap = env;
            return material;
        };

        _materials = {
            steel: withEnv(new THREE.MeshPhysicalMaterial({
                color: 0x171a20,
                metalness: 0.96,
                roughness: 0.28,
                clearcoat: 0.22,
                clearcoatRoughness: 0.34,
                envMapIntensity: 1.55,
            })),
            steelLight: withEnv(new THREE.MeshPhysicalMaterial({
                color: 0x8f98a4,
                metalness: 1.0,
                roughness: 0.19,
                envMapIntensity: 1.9,
            })),
            black: withEnv(new THREE.MeshPhysicalMaterial({
                color: 0x090b0e,
                metalness: 0.72,
                roughness: 0.44,
                envMapIntensity: 1.05,
            })),
            wood: withEnv(new THREE.MeshPhysicalMaterial({
                color: 0x3a2115,
                metalness: 0.02,
                roughness: 0.72,
                clearcoat: 0.24,
                clearcoatRoughness: 0.55,
                envMapIntensity: 0.65,
            })),
            chamber: new THREE.MeshBasicMaterial({ color: 0x020203 }),
            brass: withEnv(new THREE.MeshPhysicalMaterial({
                color: 0xb88a35,
                metalness: 0.88,
                roughness: 0.3,
                envMapIntensity: 1.2,
            })),
        };
        return _materials;
    }

    function _roundedBoxX(length, height, width, radius) {
        return U.roundedBoxX(length, height, width, radius, 0.0015, 0, CURVE, BEVEL);
    }

    function _roundedBoxZ(width, height, depth, radius) {
        return U.roundedBoxZ(width, height, depth, radius, 0.0015, 0, CURVE, BEVEL);
    }

    function buildRevolverHD() {
        const M = _materialsForRevolver();
        const gun = new THREE.Group();
        gun.name = 'justiceRevolver';

        function part(geometry, material, x, y, z, rx = 0, ry = 0, rz = 0, parent = gun) {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.set(x, y, z);
            mesh.rotation.set(rx, ry, rz);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            parent.add(mesh);
            return mesh;
        }

        // 上下机匣与枪管组件
        part(_roundedBoxZ(0.090, 0.105, 0.36, 0.018), M.steel, 0, 0.022, -0.09);
        part(_roundedBoxZ(0.074, 0.042, 0.30, 0.010), M.steelLight, 0, 0.078, -0.17);

        part(new THREE.CylinderGeometry(0.025, 0.024, 0.42, SEG), M.steel, 0, 0.038, -0.39, Math.PI / 2, 0, 0);
        part(new THREE.CylinderGeometry(0.018, 0.018, 0.43, SEG), M.black, 0, 0.038, -0.405, Math.PI / 2, 0, 0);
        part(new THREE.CylinderGeometry(0.032, 0.027, 0.078, SEG), M.steelLight, 0, 0.038, -0.605, Math.PI / 2, 0, 0);
        part(new THREE.CylinderGeometry(0.014, 0.014, 0.014, SEG), M.chamber, 0, 0.038, -0.647, Math.PI / 2, 0, 0);

        // 枪管下方的配重导轨
        part(_roundedBoxZ(0.070, 0.055, 0.31, 0.012), M.steel, 0, -0.016, -0.36);
        for (let i = 0; i < 4; i++) {
            part(new THREE.BoxGeometry(0.050, 0.008, 0.016), M.black, 0, -0.045, -0.25 - i * 0.072);
        }

        // 六发转轮与弹巢
        const cylinderGroup = new THREE.Group();
        cylinderGroup.name = 'revolverCylinder';
        cylinderGroup.position.set(0, 0.028, -0.075);
        gun.add(cylinderGroup);
        part(new THREE.CylinderGeometry(0.072, 0.072, 0.115, SEG), M.steel,
            0, 0, 0, Math.PI / 2, 0, 0, cylinderGroup);
        for (let i = 0; i < 6; i++) {
            const angle = i / 6 * Math.PI * 2;
            const x = Math.cos(angle) * 0.043;
            const y = Math.sin(angle) * 0.043;
            part(new THREE.CylinderGeometry(0.0125, 0.0125, 0.128, 16), M.black,
                x, y, 0, Math.PI / 2, 0, 0, cylinderGroup);
            part(new THREE.CylinderGeometry(0.0085, 0.0085, 0.132, 12), M.chamber,
                x, y, 0, Math.PI / 2, 0, 0, cylinderGroup);
        }
        for (let i = 0; i < 6; i++) {
            const angle = i / 6 * Math.PI * 2;
            part(new THREE.BoxGeometry(0.009, 0.020, 0.070), M.black,
                Math.cos(angle) * 0.071, Math.sin(angle) * 0.071, 0,
                0, 0, angle, cylinderGroup);
        }
        part(new THREE.CylinderGeometry(0.009, 0.009, 0.17, 16), M.steelLight,
            0, 0, 0, 0, 0, Math.PI / 2, cylinderGroup);

        // 击锤、扳机护圈和扳机
        const hammer = new THREE.Group();
        hammer.name = 'revolverHammer';
        hammer.position.set(0, 0.088, 0.095);
        hammer.rotation.x = -0.22;
        gun.add(hammer);
        part(_roundedBoxZ(0.036, 0.070, 0.045, 0.007), M.steel, 0, 0.020, 0.006, 0, 0, 0, hammer);
        part(_roundedBoxZ(0.048, 0.026, 0.025, 0.005), M.steelLight, 0, 0.059, 0.020, 0, 0, 0, hammer);

        part(new THREE.TorusGeometry(0.050, 0.006, 8, LOW ? 20 : 36, Math.PI),
            M.steel, 0, -0.070, 0.045, 0, 0, Math.PI);
        part(_roundedBoxZ(0.012, 0.050, 0.014, 0.003), M.steelLight,
            0, -0.070, 0.047, -0.18, 0, 0);

        // 握把
        const grip = new THREE.Group();
        grip.position.set(0, -0.075, 0.155);
        grip.rotation.x = -0.34;
        gun.add(grip);
        part(_roundedBoxZ(0.085, 0.225, 0.105, 0.022), M.wood, 0, -0.065, 0, 0, 0, 0, grip);
        part(_roundedBoxZ(0.090, 0.036, 0.112, 0.010), M.steel, 0, 0.045, 0, 0, 0, 0, grip);
        for (let i = 0; i < 7; i++) {
            part(new THREE.BoxGeometry(0.084, 0.006, 0.008), M.black,
                0, -0.155 + i * 0.024, 0.057, 0, 0, 0, grip);
        }
        part(new THREE.SphereGeometry(0.010, 12, 8), M.brass, 0, 0.055, 0.060, 0, 0, 0, grip);

        // 照门、准星和枪口
        part(_roundedBoxZ(0.040, 0.016, 0.055, 0.004), M.black, 0, 0.105, 0.035);
        part(new THREE.BoxGeometry(0.006, 0.020, 0.010), M.black, 0, 0.112, 0.010);
        part(new THREE.BoxGeometry(0.006, 0.020, 0.010), M.black, 0, 0.112, 0.060);
        part(new THREE.BoxGeometry(0.006, 0.028, 0.026), M.steelLight, 0, 0.102, -0.545);
        part(new THREE.SphereGeometry(0.004, 10, 8), M.brass, 0, 0.102, -0.560);

        const muzzlePoint = new THREE.Object3D();
        muzzlePoint.name = 'muzzlePoint';
        muzzlePoint.position.set(0, 0.038, -0.655);
        gun.add(muzzlePoint);

        gun.userData.basePos = new THREE.Vector3();
        gun.userData.baseRot = new THREE.Euler();
        gun.userData.adsPos = gun.userData.basePos.clone();
        gun.userData.adsRot = gun.userData.baseRot.clone();
        gun.userData.muzzlePoint = muzzlePoint;
        gun.userData.revolverCylinder = cylinderGroup;
        gun.userData.revolverHammer = hammer;
        gun.updateMatrixWorld(true);
        return gun;
    }

    function buildRevolverViewmodelHD() {
        const gun = buildRevolverHD();
        const basePos = new THREE.Vector3(0.265, -0.265, -0.46);
        const baseRot = new THREE.Euler(-0.015, -0.07, 0.012);
        gun.position.copy(basePos);
        gun.rotation.copy(baseRot);
        gun.userData.basePos = basePos.clone();
        gun.userData.baseRot = baseRot.clone();
        gun.userData.adsPos = basePos.clone();
        gun.userData.adsRot = baseRot.clone();
        gun.traverse(object => {
            if (!object.isMesh) return;
            object.castShadow = false;
            object.frustumCulled = false;
        });
        return gun;
    }

    window.__HD_REVOLVER = {
        buildWorld: buildRevolverHD,
        buildViewmodel: buildRevolverViewmodelHD,
        preload: _materialsForRevolver,
    };

    console.log('[weapon_revolver_hd] 正义左轮模型已注册');
})();
