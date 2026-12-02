// ===== js/world/map_manor.js – 中世纪庄园灰盒 =====
(function () {
    'use strict';

    const HALF_X = 42;
    const HALF_Z = 32;
    const HOUSE_X = 26;
    const HOUSE_Z = 20;
    const FLOOR_H = 4.2;
    const SLAB_H = 0.32;
    const WALL_H = 3.9;
    const THIRD_FLOOR_H = 5.0;
    const ROOF_BASE_Y = FLOOR_H * 2 + THIRD_FLOOR_H;
    const WALL_T = 0.5;
    const DOOR_H = 3.0;

    const stoneTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#8f908a';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 650, 0.13);
        ctx.strokeStyle = 'rgba(42, 44, 42, 0.55)';
        ctx.lineWidth = 4;
        const rowH = s / 7;
        for (let row = 0; row < 7; row++) {
            const y = row * rowH;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(s, y);
            ctx.stroke();
            const offset = row % 2 ? s / 10 : 0;
            for (let x = offset; x < s; x += s / 5) {
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x, y + rowH);
                ctx.stroke();
            }
        }
        ctx.fillStyle = 'rgba(225, 222, 207, 0.08)';
        for (let i = 0; i < 28; i++) {
            ctx.fillRect(Math.random() * s, Math.random() * s, 2 + Math.random() * 5, 1);
        }
    }, 3, 2);

    const plasterTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#b9ad96';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 850, 0.07);
        ctx.fillStyle = 'rgba(67, 51, 36, 0.22)';
        ctx.fillRect(0, s - 30, s, 30);
        ctx.strokeStyle = 'rgba(86, 65, 43, 0.28)';
        ctx.lineWidth = 7;
        ctx.strokeRect(5, 5, s - 10, s - 10);
    }, 2, 2);

    const woodTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#4f3525';
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 8; i++) {
            const y = i * s / 8;
            ctx.fillStyle = i % 2 ? 'rgba(30, 17, 10, 0.24)' : 'rgba(129, 87, 53, 0.18)';
            ctx.fillRect(0, y, s, s / 8);
            ctx.strokeStyle = 'rgba(20, 12, 8, 0.52)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(s, y);
            ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(181, 132, 81, 0.13)';
        ctx.lineWidth = 1;
        for (let i = 0; i < 45; i++) {
            const y = Math.random() * s;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.bezierCurveTo(s * 0.3, y + 7, s * 0.7, y - 6, s, y + 2);
            ctx.stroke();
        }
    }, 4, 4);

    const grassTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#51653e';
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 2200; i++) {
            const green = 45 + Math.random() * 75 | 0;
            ctx.fillStyle = `rgba(${green * 0.7 | 0},${green},${green * 0.55 | 0},0.35)`;
            ctx.fillRect(Math.random() * s, Math.random() * s, 1.2, 2.5 + Math.random() * 4);
        }
    }, 8, 8);

    const pathTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#857c68';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 1200, 0.15);
        ctx.strokeStyle = 'rgba(45, 40, 32, 0.44)';
        ctx.lineWidth = 3;
        for (let y = 0; y < s; y += s / 8) {
            for (let x = 0; x < s; x += s / 6) {
                const off = (Math.floor(y / (s / 8)) % 2) * s / 12;
                ctx.strokeRect(x + off, y, s / 6, s / 8);
            }
        }
    }, 5, 3);

    const roofTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#292d31';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 900, 0.12);
        ctx.strokeStyle = 'rgba(8, 10, 12, 0.72)';
        ctx.lineWidth = 5;
        for (let y = 0; y < s; y += s / 7) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(s, y);
            ctx.stroke();
            const offset = Math.floor(y / (s / 7)) % 2 ? s / 12 : 0;
            for (let x = offset; x < s; x += s / 6) {
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x, y + s / 7);
                ctx.stroke();
            }
        }
    }, 5, 3);

    const stoneMat = _getStaticMat(stoneTex);
    const plasterMat = _getStaticMat(plasterTex);
    const woodMat = _getStaticMat(woodTex);
    const grassMat = _getStaticMat(grassTex);
    const pathMat = _getStaticMat(pathTex);
    const roofMat = _getStaticMat(roofTex);
    const darkMat = _getColorMat(0x1c2226);
    const railMat = _getColorMat(0x3a271a);
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffc978, toneMapped: false });

    function addBox(x, y, z, w, h, d, material, options = {}) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        mesh.position.set(x, y + h / 2, z);
        mesh.castShadow = options.castShadow !== false;
        mesh.receiveShadow = options.receiveShadow !== false;
        currentMapGroup.add(mesh);
        wallMeshes.push(mesh);
        if (options.collider !== false) {
            const collider = {
                x0: x - w / 2,
                x1: x + w / 2,
                z0: z - d / 2,
                z1: z + d / 2,
                bottom: y,
                top: y + h,
                minimapKind: options.minimapKind || (h >= 2.2 ? 'wall' : (h >= 0.85 ? 'obstacle' : 'lowCover')),
            };
            if (options.minimapHidden) collider.minimapHidden = true;
            if (Number.isFinite(options.minimapFloor)) {
                collider.minimapFloor = options.minimapFloor;
            }
            colliders.push(collider);
        }
        if (options.platform !== false && options.collider !== false) {
            addPlatform(x, z, w, d, y + h);
        }
        return mesh;
    }

    function addFlatRect(x, y, z, w, d, material, options = {}) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        currentMapGroup.add(mesh);
        if (options.wallTarget) wallMeshes.push(mesh);
        return mesh;
    }

    function wallZ(z, baseY, x0, x1, gaps, material, floor, wallHeight = WALL_H) {
        const ordered = (gaps || []).slice().sort((a, b) => a[0] - b[0]);
        let cursor = x0;
        for (const [gapStart, gapEnd, openTop] of ordered) {
            if (gapStart > cursor) {
                const width = gapStart - cursor;
                addBox((cursor + gapStart) / 2, baseY, z, width, wallHeight, WALL_T, material, {
                    minimapKind: 'wall',
                    minimapFloor: floor,
                });
            }
            if (gapEnd > gapStart && openTop !== true) {
                addBox((gapStart + gapEnd) / 2, baseY + DOOR_H, z,
                    gapEnd - gapStart, wallHeight - DOOR_H, WALL_T, material, {
                        minimapKind: 'wall',
                        minimapFloor: floor,
                        platform: false,
                    });
            }
            cursor = Math.max(cursor, gapEnd);
        }
        if (cursor < x1) {
            addBox((cursor + x1) / 2, baseY, z, x1 - cursor, wallHeight, WALL_T, material, {
                minimapKind: 'wall',
                minimapFloor: floor,
            });
        }
    }

    function wallX(x, baseY, z0, z1, gaps, material, floor, wallHeight = WALL_H) {
        const ordered = (gaps || []).slice().sort((a, b) => a[0] - b[0]);
        let cursor = z0;
        for (const [gapStart, gapEnd, openTop] of ordered) {
            if (gapStart > cursor) {
                const depth = gapStart - cursor;
                addBox(x, baseY, (cursor + gapStart) / 2, WALL_T, wallHeight, depth, material, {
                    minimapKind: 'wall',
                    minimapFloor: floor,
                });
            }
            if (gapEnd > gapStart && openTop !== true) {
                addBox(x, baseY + DOOR_H, (gapStart + gapEnd) / 2,
                    WALL_T, wallHeight - DOOR_H, gapEnd - gapStart, material, {
                        minimapKind: 'wall',
                        minimapFloor: floor,
                        platform: false,
                    });
            }
            cursor = Math.max(cursor, gapEnd);
        }
        if (cursor < z1) {
            addBox(x, baseY, (cursor + z1) / 2, WALL_T, wallHeight, z1 - cursor, material, {
                minimapKind: 'wall',
                minimapFloor: floor,
            });
        }
    }

    function addFloorPiece(x, z, w, d, floor) {
        const y = floor * FLOOR_H - SLAB_H;
        addBox(x, y, z, w, SLAB_H, d, woodMat, {
            minimapHidden: true,
            minimapFloor: floor,
        });
    }

    function addStairRun(startX, startZ, dirX, dirZ, width, baseY, rise, steps, depth, floor) {
        const stepH = rise / steps;
        for (let i = 0; i < steps; i++) {
            const top = baseY + stepH * (i + 1);
            const offset = depth * (i + 0.5);
            const x = startX + dirX * offset;
            const z = startZ + dirZ * offset;
            const w = Math.abs(dirX) > 0.5 ? depth : width;
            const d = Math.abs(dirZ) > 0.5 ? depth : width;
            addBox(x, baseY, z, w, top - baseY, d, stoneMat, {
                minimapHidden: true,
                minimapFloor: floor,
            });
        }
    }

    function addRailZ(baseY, z, x0, x1, floor) {
        addBox((x0 + x1) / 2, baseY, z, x1 - x0, 0.92, 0.24, railMat, {
            minimapKind: 'lowCover',
            minimapFloor: floor,
        });
    }

    function addRailX(baseY, x, z0, z1, floor) {
        addBox(x, baseY, (z0 + z1) / 2, 0.24, 0.92, z1 - z0, railMat, {
            minimapKind: 'lowCover',
            minimapFloor: floor,
        });
    }

    function addWindow(x, y, z, width, height, rotationY = 0) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), darkMat);
        mesh.position.set(x, y, z);
        mesh.rotation.y = rotationY;
        currentMapGroup.add(mesh);
    }

    function addSconce(x, y, z) {
        addBox(x, y, z, 0.22, 0.7, 0.22, glowMat, {
            collider: false,
            castShadow: false,
            receiveShadow: false,
        });
    }

    function addPointLight(x, y, z) {
        const light = new THREE.PointLight(0xffbf73, 0.72, 25, 2);
        light.position.set(x, y, z);
        currentMapGroup.add(light);
    }

    registerMap('medieval_manor', {
        name: '中世纪庄园',
        hideGround: true,
        arenaHalf: HALF_X,
        shadowHalf: 50,
        ambience: {
            background: 0x9aa7ad,
            fog: 0x9aa7ad,
            fogNear: 48,
            fogFar: 125,
        },
        spawns: {
            p1: { x: 0, z: 27, yaw: 0 },
            p2: { x: 0, z: -27, yaw: Math.PI },
        },

        build() {
            addFlatRect(0, -0.02, 0, HALF_X * 2, HALF_X * 2, grassMat);
            addFlatRect(0, 0.005, 25.5, 7.5, 13, pathMat);
            addFlatRect(0, 0.006, -25.5, 7.5, 13, pathMat);
            addFlatRect(0, 0.007, 0, 13, HOUSE_Z * 2, pathMat);

            // 外围庄园墙
            addBox(0, 0, HALF_Z, HALF_X * 2, 2.35, 0.85, stoneMat, { minimapKind: 'wall' });
            addBox(0, 0, -HALF_Z, HALF_X * 2, 2.35, 0.85, stoneMat, { minimapKind: 'wall' });
            addBox(-HALF_X, 0, 0, 0.85, 2.35, HALF_Z * 2, stoneMat, { minimapKind: 'wall' });
            addBox(HALF_X, 0, 0, 0.85, 2.35, HALF_Z * 2, stoneMat, { minimapKind: 'wall' });

            // 主楼外墙：一层保留正门、后门和两侧门洞。
            wallZ(HOUSE_Z, 0, -HOUSE_X, HOUSE_X, [[-3.4, 3.4]], stoneMat, 0);
            wallZ(-HOUSE_Z, 0, -HOUSE_X, HOUSE_X, [[-2.6, 2.6]], stoneMat, 0);
            wallX(-HOUSE_X, 0, -HOUSE_Z, HOUSE_Z, [[-2.2, 2.2]], stoneMat, 0);
            wallX(HOUSE_X, 0, -HOUSE_Z, HOUSE_Z, [[-2.2, 2.2]], stoneMat, 0);

            // 二、三层外墙。
            for (const floor of [1, 2]) {
                const base = floor * FLOOR_H;
                const height = floor === 2 ? THIRD_FLOOR_H : WALL_H;
                wallZ(HOUSE_Z, base, -HOUSE_X, HOUSE_X, [], plasterMat, floor, height);
                wallZ(-HOUSE_Z, base, -HOUSE_X, HOUSE_X, [], plasterMat, floor, height);
                wallX(-HOUSE_X, base, -HOUSE_Z, HOUSE_Z, [], plasterMat, floor, height);
                wallX(HOUSE_X, base, -HOUSE_Z, HOUSE_Z, [], plasterMat, floor, height);
            }

            // 二、三层楼板，中央挑空；楼梯上方留出洞口。
            addFloorPiece(0, -12.5, HOUSE_X * 2, 15, 1);
            addFloorPiece(0, 16.35, HOUSE_X * 2, 7.3, 1);
            addFloorPiece(-20.65, 8.85, 10.7, 7.7, 1);
            addFloorPiece(0, 8.85, 25.4, 7.7, 1);
            addFloorPiece(20.65, 8.85, 10.7, 7.7, 1);
            addFloorPiece(-16.5, 0, 19, 10, 1);
            addFloorPiece(16.5, 0, 19, 10, 1);

            addFloorPiece(0, -16.35, HOUSE_X * 2, 7.3, 2);
            addFloorPiece(-24.6, -8.85, 2.8, 7.7, 2);
            addFloorPiece(2.6, -8.85, 46.8, 7.7, 2);
            addFloorPiece(0, 16.35, HOUSE_X * 2, 7.3, 2);
            addFloorPiece(-23.4, 8.85, 5.2, 7.7, 2);
            addFloorPiece(-2.6, 8.85, 46.8, 7.7, 2);
            addFloorPiece(24.6, 8.85, 2.8, 7.7, 2);
            addFloorPiece(-16.5, 0, 19, 10, 2);
            addFloorPiece(16.5, 0, 19, 10, 2);

            // 中央挑空栏杆。
            for (const floor of [1, 2]) {
                const base = floor * FLOOR_H;
                addRailZ(base, -5, -7, 7, floor);
                addRailZ(base, 5, -7, 7, floor);
                addRailX(base, -7, -5, 5, floor);
                addRailX(base, 7, -5, 5, floor);
            }

            // 一层大厅与侧房隔墙。
            wallX(-14, 0, -HOUSE_Z, HOUSE_Z, [[-15, -11], [5, 13, true]], plasterMat, 0);
            wallX(14, 0, -HOUSE_Z, HOUSE_Z, [[-13, -9], [5, 13, true]], plasterMat, 0);
            wallZ(8, 0, -HOUSE_X, -14, [[-23, -19], [-16, -14, true]], plasterMat, 0);
            wallZ(8, 0, 14, HOUSE_X, [[14, 16, true], [19, 23]], plasterMat, 0);
            wallZ(-8, 0, -HOUSE_X, -14, [[-23, -19]], plasterMat, 0);
            wallZ(-8, 0, 14, HOUSE_X, [[19, 23]], plasterMat, 0);

            // 二层回廊与房间。
            wallX(-14, FLOOR_H, -HOUSE_Z, HOUSE_Z, [[-15, -11], [5, 13, true]], plasterMat, 1);
            wallX(14, FLOOR_H, -HOUSE_Z, HOUSE_Z, [[-14, -10], [5, 13, true]], plasterMat, 1);
            wallZ(-10, FLOOR_H, -HOUSE_X, -14, [[-23, -19, true]], plasterMat, 1);
            wallZ(-10, FLOOR_H, 14, HOUSE_X, [[19, 23]], plasterMat, 1);
            wallZ(10, FLOOR_H, -HOUSE_X, -14, [[-23, -19], [-16, -14, true]], plasterMat, 1);
            wallZ(10, FLOOR_H, 14, HOUSE_X, [[14, 16, true], [19, 23, true]], plasterMat, 1);

            // 三层阁楼隔墙。
            wallX(-13, FLOOR_H * 2, -HOUSE_Z, HOUSE_Z, [[-14, -10], [8, 12]], plasterMat, 2, THIRD_FLOOR_H);
            wallX(13, FLOOR_H * 2, -HOUSE_Z, HOUSE_Z, [[-12, -8], [11, 15]], plasterMat, 2, THIRD_FLOOR_H);
            wallZ(-8, FLOOR_H * 2, -HOUSE_X, -13, [[-23, -19]], plasterMat, 2, THIRD_FLOOR_H);
            wallZ(8, FLOOR_H * 2, 13, HOUSE_X, [[19, 23]], plasterMat, 2, THIRD_FLOOR_H);

            // 四条长楼梯：西侧大楼梯、东侧服务楼梯、西北阁楼楼梯、东南钟楼楼梯。
            addStairRun(-14, 12.7, 0, -1, 2.6, 0, FLOOR_H, 14, 0.55, 0);
            addStairRun(14, 12.7, 0, -1, 2.3, 0, FLOOR_H, 14, 0.55, 0);
            addStairRun(-22, -5, 0, -1, 2.3, FLOOR_H, FLOOR_H, 14, 0.55, 1);
            addStairRun(22, 5, 0, 1, 2.3, FLOOR_H, FLOOR_H, 14, 0.55, 1);

            // 一层掩体与家具灰盒。
            [
                [-20, 15, 4.8, 1.0, 1.2], [20, 15, 4.8, 1.0, 1.2],
                [-20, -15, 4.8, 1.0, 1.2], [20, -15, 4.8, 1.0, 1.2],
                [-4.5, -1.8, 3.0, 1.1, 1.2], [4.5, 2.0, 3.0, 1.1, 1.2],
                [-2.5, 11.5, 1.2, 1.7, 2.8], [2.5, -11.5, 1.2, 1.7, 2.8],
            ].forEach(([x, z, w, h, d], index) => {
                addBox(x, 0, z, w, h, d, index < 4 ? woodMat : stoneMat, {
                    minimapKind: index < 4 ? 'obstacle' : 'lowCover',
                    minimapFloor: 0,
                });
            });

            // 二层房间掩体。
            [
                [-21, -14.5, 4.2, 1.05, 1.2], [21, 14.5, 4.2, 1.05, 1.2],
                [-21, 14.5, 4.2, 1.05, 1.2], [21, -14.5, 4.2, 1.05, 1.2],
                [-20, 0, 1.2, 1.7, 4.2], [20, 0, 1.2, 1.7, 4.2],
            ].forEach(([x, z, w, h, d]) => {
                addBox(x, FLOOR_H, z, w, h, d, woodMat, {
                    minimapKind: 'obstacle',
                    minimapFloor: 1,
                });
            });

            // 三层小房间掩体。
            [
                [-20, -15, 3.2, 0.95, 1.1], [20, 15, 3.2, 0.95, 1.1],
                [-19, 14, 1.1, 1.55, 3.0], [19, -14, 1.1, 1.55, 3.0],
            ].forEach(([x, z, w, h, d]) => {
                addBox(x, FLOOR_H * 2, z, w, h, d, woodMat, {
                    minimapKind: 'obstacle',
                    minimapFloor: 2,
                });
            });

            // 屋顶与中央采光井。
            addBox(0, ROOF_BASE_Y - 0.08, -12.5, HOUSE_X * 2 + 3, 0.3, 15, roofMat, {
                minimapHidden: true,
                minimapFloor: 2,
                platform: false,
            });
            addBox(0, ROOF_BASE_Y - 0.08, 12.5, HOUSE_X * 2 + 3, 0.3, 15, roofMat, {
                minimapHidden: true,
                minimapFloor: 2,
                platform: false,
            });
            addBox(-16.5, ROOF_BASE_Y - 0.08, 0, 19, 0.3, 10, roofMat, {
                minimapHidden: true,
                minimapFloor: 2,
                platform: false,
            });
            addBox(16.5, ROOF_BASE_Y - 0.08, 0, 19, 0.3, 10, roofMat, {
                minimapHidden: true,
                minimapFloor: 2,
                platform: false,
            });

            // 立面窗户，只做灰盒视觉，不制造穿墙视线。
            for (const floor of [0, 1, 2]) {
                const y = floor * FLOOR_H + 2.15;
                for (const x of [-20, -12, 12, 20]) {
                    addWindow(x, y, HOUSE_Z + 0.27, 2.3, 1.8, 0);
                    addWindow(x, y, -HOUSE_Z - 0.27, 2.3, 1.8, Math.PI);
                }
                for (const z of [-14, -7, 7, 14]) {
                    addWindow(-HOUSE_X - 0.27, y, z, 2.2, 1.7, -Math.PI / 2);
                    addWindow(HOUSE_X + 0.27, y, z, 2.2, 1.7, Math.PI / 2);
                }
            }

            // 壁灯与少量固定光源。
            for (const floor of [0, 1, 2]) {
                const base = floor * FLOOR_H;
                for (const x of [-10, 10]) {
                    addSconce(x, base + 2.3, -5.45);
                    addSconce(x, base + 2.3, 5.45);
                }
                addPointLight(0, base + 3.0, 0);
            }

            // 庭院景观灰盒。
            addBox(13, 0, 24.5, 4.4, 0.9, 4.4, stoneMat, {
                minimapKind: 'obstacle',
                minimapFloor: 0,
            });
            addBox(-13, 0, -24.5, 4.4, 0.9, 4.4, stoneMat, {
                minimapKind: 'obstacle',
                minimapFloor: 0,
            });
            for (const [x, z, w, d] of [
                [-30, 24, 8, 1.2], [30, 24, 8, 1.2],
                [-30, -24, 8, 1.2], [30, -24, 8, 1.2],
                [-20, 29, 1.2, 5], [20, 29, 1.2, 5],
                [-20, -29, 1.2, 5], [20, -29, 1.2, 5],
            ]) {
                addBox(x, 0, z, w, 1.55, d, stoneMat, {
                    minimapKind: 'obstacle',
                    minimapFloor: 0,
                });
            }
        },
    });
})();
