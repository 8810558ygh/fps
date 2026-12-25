// ===== js/world/map_mutation_hub.js – 异变轮战集结平台 =====
(function () {
    'use strict';

    const floorMat = _getColorMat(0x596367);
    const padMat = _getColorMat(0x778386);
    const edgeMat = _getColorMat(0x263035);
    const railMat = _getColorMat(0x9aa4a6);
    const rangeMat = _getColorMat(0x35545b);
    const courtMat = _getColorMat(0x694f3c);
    const parkourMat = _getColorMat(0x374f6b);
    const infoMat = _getColorMat(0x303a47);
    const targetMat = _getColorMat(0x293036);
    const boardMat = _getColorMat(0xc7d0d2);
    const rimMat = _getColorMat(0xd96831);
    const hurdleMat = _getColorMat(0x6f808a);

    function addBox(parent, x, y, z, w, h, d, material, collider = true) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        mesh.position.set(x, y + h / 2, z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        if (collider) {
            colliders.push({
                x0: x - w / 2, x1: x + w / 2,
                z0: z - d / 2, z1: z + d / 2,
                top: y + h, bottom: y,
                minimapKind: 'lowCover',
                minimapFloor: 0,
            });
            addPlatform(x, z, w, d, y + h);
        }
        return mesh;
    }

    function addLine(parent, x, z, w, d, material = edgeMat) {
        return addBox(parent, x, 0.045, z, w, 0.018, d, material, false);
    }

    function centerBorder(parent, half, thickness = 0.11, material = edgeMat) {
        const span = half * 2;
        addLine(parent, 0, -half, span, thickness, material);
        addLine(parent, 0, half, span, thickness, material);
        addLine(parent, -half, 0, thickness, span, material);
        addLine(parent, half, 0, thickness, span, material);
    }

    registerMap('mutation_hub', {
        name: '异变集结平台',
        hidden: true,
        hideGround: true,
        arenaHalf: 13,
        shadowHalf: 20,
        ambience: {
            background: 0x5f6e76,
            fog: 0x5f6e76,
            fogNear: 38,
            fogFar: 92,
        },
        spawns: {
            p1: { x: 0, z: 0, yaw: Math.PI },
            p2: { x: 0, z: 3, yaw: 0 },
        },
        build(parent) {
            addBox(parent, 0, -0.28, 0, 26, 0.28, 26, floorMat, false);
            addBox(parent, 0, -0.04, 0, 22, 0.08, 22, padMat, false);

            for (const z of [-13, 13]) {
                addBox(parent, 0, 0, z, 26, 1.05, 0.18, railMat);
            }
            for (const x of [-13, 13]) {
                addBox(parent, x, 0, 0, 0.18, 1.05, 26, railMat);
            }

            // 中央出生区保持完全空旷。
            centerBorder(parent, 5.2, 0.1, edgeMat);

            // 北侧：四个移动靶射击位。
            addBox(parent, 0, 0.04, -9.8, 15.6, 0.014, 4.8, rangeMat, false);
            for (const x of [-5.4, -1.8, 1.8, 5.4]) {
                addBox(parent, x, 0.04, -12.35, 2.35, 2.9, 0.12, targetMat, false);
                addBox(parent, x, 0.055, -9.3, 1.5, 0.018, 1.05, edgeMat, false);
            }

            // 东侧：两个篮筐和一条简化篮球场。
            addBox(parent, 9.55, 0.04, 0, 4.8, 0.014, 9.6, courtMat, false);
            addLine(parent, 9.55, -3.1, 4.2, 0.08, boardMat);
            addLine(parent, 9.55, 3.1, 4.2, 0.08, boardMat);
            addLine(parent, 7.45, 0, 0.08, 6.2, boardMat);
            for (const z of [-3, 3]) {
                addBox(parent, 12.2, 2.7, z, 0.12, 1.45, 1.9, boardMat, false);
                addBox(parent, 11.45, 3.26, z, 1.5, 0.09, 0.09, railMat, false);
                const rim = new THREE.Mesh(
                    new THREE.TorusGeometry(0.45, 0.035, 8, 20),
                    rimMat
                );
                rim.position.set(10.7, 3.05, z);
                rim.rotation.x = Math.PI / 2;
                rim.castShadow = true;
                parent.add(rim);
                addBox(parent, 7.35, 0.06, z, 0.95, 0.06, 0.95, edgeMat, false);
            }

            // 西侧：折返障碍跑酷。
            addBox(parent, -8.5, 0.04, 0, 4.8, 0.014, 11.6, parkourMat, false);
            addBox(parent, -10, 0.06, -5.3, 1.8, 0.035, 0.85, edgeMat, false);
            addBox(parent, -10.1, 0, -4.0, 1.7, 1.0, 1.4, hurdleMat);
            addBox(parent, -8.2, 0, -3.0, 1.35, 1.65, 1.35, hurdleMat);
            addBox(parent, -9.9, 0, -1.8, 0.82, 2.3, 1.35, hurdleMat);
            addBox(parent, -8.2, 0, -0.7, 1.3, 2.95, 1.3, hurdleMat);
            addBox(parent, -9.9, 0, 0.5, 0.7, 3.6, 1.55, hurdleMat);
            addBox(parent, -8.2, 0, 1.8, 1.3, 4.25, 1.35, hurdleMat);
            addBox(parent, -9.8, 0, 3.4, 2.1, 4.9, 1.5, hurdleMat);
            addBox(parent, -10.1, 1.02, -4.0, 0.72, 0.025, 0.72, edgeMat, false);
            addBox(parent, -8.2, 1.67, -3.0, 0.62, 0.025, 0.62, edgeMat, false);
            addBox(parent, -9.9, 2.32, -1.8, 0.46, 0.025, 0.72, edgeMat, false);
            addBox(parent, -8.2, 2.97, -0.7, 0.62, 0.025, 0.62, edgeMat, false);
            addBox(parent, -9.9, 3.62, 0.5, 0.38, 0.025, 0.78, edgeMat, false);
            addBox(parent, -8.2, 4.27, 1.8, 0.62, 0.025, 0.62, edgeMat, false);
            addBox(parent, -9.8, 4.92, 3.4, 1.0, 0.025, 0.78, edgeMat, false);

            // 南侧：轮战信息墙。动态画面由集结平台活动模块绘制。
            addBox(parent, 0, 0.04, 10.55, 7.2, 0.014, 2.7, infoMat, false);
            addBox(parent, -3.32, 0.78, 12.34, 0.16, 2.85, 0.18, edgeMat, false);
            addBox(parent, 3.32, 0.78, 12.34, 0.16, 2.85, 0.18, edgeMat, false);
            addBox(parent, 0, 3.58, 12.34, 6.8, 0.16, 0.18, edgeMat, false);
            addBox(parent, 0, 0.66, 12.34, 6.8, 0.16, 0.18, edgeMat, false);
        },
    });
})();
