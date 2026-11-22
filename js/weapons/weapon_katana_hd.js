// ===== js/weapons/weapon_katana_hd.js – 高细节日本武士刀皮肤 =====
(function () {
    'use strict';

    if (typeof THREE === 'undefined') return;
    const U = window.HD_UTIL;
    if (!U) {
        console.error('[weapon_katana_hd] 缺少 HD_UTIL');
        return;
    }

    const IS_TOUCH_LOW = !!U.IS_TOUCH_LOW;
    const CURVE_SEGMENTS = IS_TOUCH_LOW ? 52 : 88;
    let _materials = null;
    let _envMap = null;

    function _steelTextures() {
        const size = IS_TOUCH_LOW ? 256 : 512;
        const { c, ctx, img, d } = U.newHeightData(size);
        const mask = size - 1;

        for (let i = 0; i < size * size * 0.72; i++) {
            const x = (Math.random() * size) | 0;
            const y = (Math.random() * size) | 0;
            const v = 128 + ((Math.random() - 0.5) * 24) | 0;
            const idx = (y * size + x) << 2;
            d[idx] = d[idx + 1] = d[idx + 2] = v;
        }
        for (let i = 0; i < size * 2.2; i++) {
            let x = (Math.random() * size) | 0;
            let y = (Math.random() * size) | 0;
            const length = 5 + Math.random() * 25;
            const value = 116 + Math.random() * 28;
            for (let j = 0; j < length; j++) {
                const idx = (((y + j) & mask) * size + (x & mask)) << 2;
                d[idx] = d[idx + 1] = d[idx + 2] = value | 0;
            }
        }
        ctx.putImageData(img, 0, 0);
        return {
            normal: U.normalMapFromHeight(c, 0.42),
            roughness: U.roughMapFromHeight(c, 0.07, 0.17, 1.0),
        };
    }

    function _raySkinTexture() {
        const size = IS_TOUCH_LOW ? 256 : 512;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#201c18';
        ctx.fillRect(0, 0, size, size);

        for (let y = 8; y < size; y += 18) {
            for (let x = 8; x < size; x += 18) {
                const cx = x + (Math.random() - 0.5) * 4;
                const cy = y + (Math.random() - 0.5) * 4;
                const radius = 4.5 + Math.random() * 2.4;
                const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
                gradient.addColorStop(0, 'rgba(214,205,184,0.92)');
                gradient.addColorStop(0.5, 'rgba(133,126,112,0.86)');
                gradient.addColorStop(1, 'rgba(45,40,35,0.15)');
                ctx.fillStyle = gradient;
                ctx.beginPath();
                ctx.arc(cx, cy, radius, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.sRGBEncoding !== undefined) tex.encoding = THREE.sRGBEncoding;
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(2.2, 1.0);
        return tex;
    }

    function _getEnvMap() {
        if (_envMap) return _envMap;
        _envMap = U.buildEnvMap({
            key: 'katana_env',
            width: IS_TOUCH_LOW ? 1024 : 2048,
            gradient: [
                [0.00, '#020406'],
                [0.18, '#0a1118'],
                [0.38, '#33414d'],
                [0.49, '#84939f'],
                [0.55, '#2e3741'],
                [0.76, '#11171d'],
                [1.00, '#010203'],
            ],
            softboxes: [
                { ncx: 0.28, ncy: 0.18, nw: 0.28, nh: 0.12, rgb: '255,249,232', alpha: 1.0 },
                { ncx: 0.70, ncy: 0.24, nw: 0.16, nh: 0.08, rgb: '218,235,255', alpha: 0.92 },
                { ncx: 0.50, ncy: 0.62, nw: 0.34, nh: 0.05, rgb: '255,222,173', alpha: 0.62 },
            ],
        });
        return _envMap;
    }

    function _getMaterials() {
        if (_materials) return _materials;
        const tex = _steelTextures();
        const ray = _raySkinTexture();
        const env = _getEnvMap();

        const blade = new THREE.MeshPhysicalMaterial({
            color: 0xe6ecef,
            metalness: 1.0,
            roughness: 0.13,
            roughnessMap: tex.roughness,
            normalMap: tex.normal,
            normalScale: new THREE.Vector2(0.12, 0.12),
            envMap: env,
            envMapIntensity: 3.8,
            clearcoat: 0.3,
            clearcoatRoughness: 0.12,
        });
        const edge = new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            metalness: 1.0,
            roughness: 0.045,
            envMap: env,
            envMapIntensity: 4.5,
            side: THREE.DoubleSide,
        });
        const hamon = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.56,
            depthWrite: false,
            side: THREE.DoubleSide,
            toneMapped: false,
        });
        const iron = new THREE.MeshPhysicalMaterial({
            color: 0x202327,
            metalness: 0.85,
            roughness: 0.3,
            envMap: env,
            envMapIntensity: 1.5,
        });
        const brass = new THREE.MeshPhysicalMaterial({
            color: 0x8f6a2e,
            metalness: 0.88,
            roughness: 0.24,
            envMap: env,
            envMapIntensity: 2.2,
        });
        const silk = new THREE.MeshPhysicalMaterial({
            color: 0x171b20,
            metalness: 0.02,
            roughness: 0.72,
            clearcoat: 0.12,
            clearcoatRoughness: 0.68,
            envMap: env,
            envMapIntensity: 0.65,
        });
        const raySkin = new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            map: ray,
            metalness: 0.02,
            roughness: 0.62,
            clearcoat: 0.18,
            clearcoatRoughness: 0.72,
            envMap: env,
            envMapIntensity: 0.8,
        });
        _materials = { blade, edge, hamon, iron, brass, silk, raySkin };
        return _materials;
    }

    function _curveY(t) {
        return 0.052 * t * t + 0.008 * Math.sin(t * Math.PI * 0.72);
    }

    function _halfWidth(t) {
        if (t < 0.82) return 0.0175 * (1 - t * 0.22);
        const u = (t - 0.82) / 0.18;
        return 0.01365 * Math.pow(1 - u, 0.72) + 0.0012;
    }

    function _halfThickness(t) {
        if (t < 0.76) return 0.0042 * (1 - t * 0.24);
        const u = (t - 0.76) / 0.24;
        return 0.0032 * Math.pow(1 - u, 0.72) + 0.00025;
    }

    function _buildBladeGeometry() {
        const rootX = 0.018;
        const length = 0.69;
        const section = [
            [1.0, 0.0],
            [0.58, 0.82],
            [-0.34, 0.76],
            [-1.0, 0.0],
            [-0.34, -0.76],
            [0.58, -0.82],
        ];
        const positions = [];
        const indices = [];
        for (let i = 0; i <= CURVE_SEGMENTS; i++) {
            const t = i / CURVE_SEGMENTS;
            const x = rootX + length * t;
            const cy = _curveY(t);
            const hw = _halfWidth(t);
            const ht = _halfThickness(t);
            for (const [qy, qz] of section) {
                positions.push(x, cy + qy * hw, qz * ht);
            }
        }
        const n = section.length;
        for (let i = 0; i < CURVE_SEGMENTS; i++) {
            for (let j = 0; j < n; j++) {
                const jn = (j + 1) % n;
                const a = i * n + j;
                const b = i * n + jn;
                const c = (i + 1) * n + jn;
                const d = (i + 1) * n + j;
                indices.push(a, d, c, a, c, b);
            }
        }
        const rootCenter = positions.length / 3;
        positions.push(rootX, _curveY(0), 0);
        for (let j = 0; j < n; j++) indices.push(rootCenter, (j + 1) % n, j);

        const tipCenter = positions.length / 3;
        positions.push(rootX + length, _curveY(1), 0);
        const tipBase = CURVE_SEGMENTS * n;
        for (let j = 0; j < n; j++) indices.push(tipCenter, tipBase + j, tipBase + (j + 1) % n);

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        U.applyTriplanarUV(geo, 34);
        return geo;
    }

    function _buildRibbonGeometry(side, edgeOnly) {
        const rootX = 0.0185;
        const length = 0.688;
        const positions = [];
        const indices = [];
        const segs = CURVE_SEGMENTS;
        for (let i = 0; i <= segs; i++) {
            const t = i / segs;
            const x = rootX + length * t;
            const cy = _curveY(t);
            const hw = _halfWidth(t);
            const ht = _halfThickness(t) * 1.015 * side;
            const baseY = edgeOnly ? -hw : -hw * (0.47 + 0.09 * Math.sin(t * 34));
            const width = edgeOnly ? 0.0024 : 0.0019;
            positions.push(x, cy + baseY - width, ht);
            positions.push(x, cy + baseY + width, ht);
            if (i < segs) {
                const a = i * 2;
                indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
            }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return geo;
    }

    function _buildTsubaGeometry() {
        const shape = new THREE.Shape();
        shape.absellipse(0, 0, 0.044, 0.055, 0, Math.PI * 2, false, 0);
        const holeA = new THREE.Path();
        holeA.absarc(-0.018, 0.006, 0.007, 0, Math.PI * 2, true);
        const holeB = new THREE.Path();
        holeB.absarc(0.018, -0.006, 0.007, 0, Math.PI * 2, true);
        shape.holes.push(holeA, holeB);
        const geo = new THREE.ExtrudeGeometry(shape, {
            depth: 0.008,
            bevelEnabled: true,
            bevelThickness: 0.0013,
            bevelSize: 0.0012,
            bevelSegments: 2,
            curveSegments: IS_TOUCH_LOW ? 30 : 56,
        });
        geo.rotateY(Math.PI / 2);
        geo.translate(-0.004, 0, 0);
        geo.computeVertexNormals();
        U.applyTriplanarUV(geo, 18);
        return geo;
    }

    function buildKatanaModel() {
        const MAT = _getMaterials();
        const root = new THREE.Group();
        const inner = new THREE.Group();
        root.add(inner);

        function add(geometry, material, x, y, z, rx, ry, rz, parent) {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.set(x || 0, y || 0, z || 0);
            mesh.rotation.set(rx || 0, ry || 0, rz || 0);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            (parent || inner).add(mesh);
            return mesh;
        }

        add(_buildBladeGeometry(), MAT.blade, 0, 0, 0);
        add(_buildRibbonGeometry(1, false), MAT.hamon, 0, 0, 0);
        add(_buildRibbonGeometry(-1, false), MAT.hamon, 0, 0, 0);
        add(_buildRibbonGeometry(1, true), MAT.edge, 0, 0, 0);
        add(_buildRibbonGeometry(-1, true), MAT.edge, 0, 0, 0);

        // Habaki / seppa / tsuba
        add(new THREE.BoxGeometry(0.035, 0.042, 0.026), MAT.brass, 0.006, 0.001, 0);
        add(new THREE.CylinderGeometry(0.027, 0.027, 0.004, 24), MAT.brass,
            -0.015, 0, 0, 0, 0, Math.PI / 2);
        add(_buildTsubaGeometry(), MAT.iron, -0.028, 0, 0);
        add(new THREE.TorusGeometry(0.051, 0.0021, 8, 44), MAT.brass,
            -0.029, 0, 0, 0, Math.PI / 2, 0);
        add(new THREE.CylinderGeometry(0.027, 0.027, 0.005, 24), MAT.brass,
            -0.041, 0, 0, 0, 0, Math.PI / 2);

        // Tsuka core with ray-skin texture.
        const handleX0 = -0.272;
        const handleX1 = -0.043;
        const handleLen = handleX1 - handleX0;
        const handleCenter = (handleX0 + handleX1) / 2;
        add(new THREE.CylinderGeometry(0.019, 0.016, handleLen, 16, 1, false),
            MAT.raySkin, handleCenter, 0, 0, 0, 0, Math.PI / 2);

        // Crossed silk ito wrapping.
        const wrapCount = IS_TOUCH_LOW ? 9 : 12;
        for (let i = 0; i < wrapCount; i++) {
            const t = (i + 0.5) / wrapCount;
            const x = handleX0 + handleLen * t;
            const scale = 1 - t * 0.10;
            for (const side of [-1, 1]) {
                const wrap = add(
                    new THREE.BoxGeometry(0.0105, 0.038 * scale, 0.029 * scale),
                    MAT.silk,
                    x,
                    0,
                    0,
                    0,
                    side * 0.58,
                    side * 0.48
                );
                wrap.geometry.computeVertexNormals();
            }
        }

        // Fuchi and kashira.
        add(new THREE.CylinderGeometry(0.022, 0.022, 0.018, 20), MAT.iron,
            handleX1 - 0.004, 0, 0, 0, 0, Math.PI / 2);
        add(new THREE.CylinderGeometry(0.020, 0.022, 0.022, 20), MAT.brass,
            handleX0 - 0.011, 0, 0, 0, 0, Math.PI / 2);
        add(new THREE.SphereGeometry(0.021, 24, 16), MAT.iron,
            handleX0 - 0.023, 0, 0);

        // Menuki ornaments.
        for (const side of [-1, 1]) {
            add(new THREE.CylinderGeometry(0.007, 0.007, 0.004, 16), MAT.brass,
                handleCenter + 0.012, side * 0.020, 0, Math.PI / 2, 0, 0);
        }

        const muzzlePoint = new THREE.Object3D();
        muzzlePoint.name = 'muzzlePoint';
        muzzlePoint.position.set(0.018 + 0.69, _curveY(1), 0);
        inner.add(muzzlePoint);

        const bladeTip = new THREE.Object3D();
        bladeTip.name = 'bladeTip';
        bladeTip.position.copy(muzzlePoint.position);
        inner.add(bladeTip);

        const attackPoint = new THREE.Object3D();
        attackPoint.name = 'attackPoint';
        attackPoint.position.set(0.02, 0, 0);
        inner.add(attackPoint);

        const gripAnchor = new THREE.Object3D();
        gripAnchor.name = 'gripAnchor';
        gripAnchor.position.set((handleX0 + handleX1) / 2, 0, 0);
        inner.add(gripAnchor);

        const bbox = new THREE.Box3().setFromObject(inner);
        const center = bbox.getCenter(new THREE.Vector3());
        // Keep the grip, not the blade midpoint, at the player's hand anchor.
        const gripCenterX = (handleX0 + handleX1) / 2;
        inner.position.set(-gripCenterX, -center.y, -center.z);

        root.rotation.y = Math.PI / 2;
        root.userData.muzzlePoint = muzzlePoint;
        root.userData.bladeTip = bladeTip;
        root.userData.attackPoint = attackPoint;
        root.userData.gripAnchor = gripAnchor;
        root.userData.basePos = new THREE.Vector3(0, 0, 0);
        root.userData.baseRot = new THREE.Euler(0, Math.PI / 2, 0);
        root.userData.adsPos = root.userData.basePos.clone();
        root.userData.adsRot = root.userData.baseRot.clone();
        root.userData.weaponSkinId = 'katana';
        return root;
    }

    function buildKatanaWorld() {
        return buildKatanaModel();
    }

    function buildKatanaViewmodel() {
        const model = buildKatanaModel();
        const basePos = new THREE.Vector3(0.31, -0.29, -0.52);
        const baseRot = new THREE.Euler(0.08, Math.PI / 2 - 0.30, 0.18);
        model.scale.setScalar(0.82);
        model.position.copy(basePos);
        model.rotation.copy(baseRot);
        model.userData.basePos = basePos.clone();
        model.userData.baseRot = baseRot.clone();
        model.userData.adsPos = basePos.clone();
        model.userData.adsRot = baseRot.clone();
        model.traverse(object => {
            if (!object.isMesh) return;
            object.castShadow = false;
            object.receiveShadow = false;
            object.frustumCulled = false;
        });
        return model;
    }

    window.__HD_KATANA = {
        buildWorld: buildKatanaWorld,
        buildViewmodel: buildKatanaViewmodel,
        preload() {
            _getMaterials();
            buildKatanaViewmodel();
            buildKatanaWorld();
        },
    };

    console.log('[weapon_katana_hd] 日本武士刀皮肤已注册');
})();
