// ===== js/world/map_manor.js – 中世纪庄园灰盒（大厅 + 双翼 + 塔楼） =====
(function () {
    'use strict';

    const HALF_X = 48;
    const HALF_Z = 38;
    const F2 = 4.3;
    const F3 = 8.6;
    const SLAB_H = 0.34;
    const STOREY_H = 4.3;
    const ROOF_TOP = 14.2;
    const WALL_T = 0.55;
    const DOOR_H = 3.05;

    const stoneTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#817d72';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 750, 0.15);
        const rowH = s / 8;
        ctx.lineWidth = 4;
        for (let row = 0; row < 8; row++) {
            const y = row * rowH;
            ctx.strokeStyle = 'rgba(40, 37, 32, 0.62)';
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
        ctx.fillStyle = 'rgba(221, 210, 184, 0.11)';
        for (let i = 0; i < 34; i++) {
            ctx.fillRect(Math.random() * s, Math.random() * s, 3 + Math.random() * 7, 1);
        }
    }, 3, 2);

    const plasterTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#c4b79d';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 900, 0.07);
        ctx.fillStyle = 'rgba(86, 65, 43, 0.15)';
        for (let i = 0; i < 22; i++) {
            ctx.beginPath();
            ctx.arc(Math.random() * s, Math.random() * s, 2 + Math.random() * 8, 0, Math.PI * 2);
            ctx.fill();
        }
    }, 3, 2);

    const woodFloorTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#4a3020';
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 9; i++) {
            const y = i * s / 9;
            ctx.fillStyle = i % 2 ? 'rgba(19, 11, 7, 0.28)' : 'rgba(145, 94, 54, 0.12)';
            ctx.fillRect(0, y, s, s / 9);
            ctx.strokeStyle = 'rgba(15, 9, 6, 0.58)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(s, y);
            ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(190, 135, 78, 0.13)';
        ctx.lineWidth = 1;
        for (let i = 0; i < 58; i++) {
            const y = Math.random() * s;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.bezierCurveTo(s * 0.3, y + 6, s * 0.7, y - 7, s, y + 3);
            ctx.stroke();
        }
    }, 5, 5);

    const roofTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#282c2d';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 1000, 0.14);
        ctx.strokeStyle = 'rgba(8, 10, 11, 0.78)';
        ctx.lineWidth = 5;
        for (let y = 0; y < s; y += s / 8) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(s, y);
            ctx.stroke();
            const offset = Math.floor(y / (s / 8)) % 2 ? s / 12 : 0;
            for (let x = offset; x < s; x += s / 6) {
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x, y + s / 8);
                ctx.stroke();
            }
        }
    }, 5, 3);

    const grassTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#4f603b';
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 2400; i++) {
            const green = 42 + Math.random() * 78 | 0;
            ctx.fillStyle = `rgba(${green * 0.68 | 0},${green},${green * 0.52 | 0},0.38)`;
            ctx.fillRect(Math.random() * s, Math.random() * s, 1.1, 2.5 + Math.random() * 4);
        }
    }, 9, 8);

    const pathTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#8d8169';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 1300, 0.17);
        ctx.strokeStyle = 'rgba(46, 40, 31, 0.48)';
        ctx.lineWidth = 3;
        for (let y = 0; y < s; y += s / 9) {
            for (let x = 0; x < s; x += s / 6) {
                const off = (Math.floor(y / (s / 9)) % 2) * s / 12;
                ctx.strokeRect(x + off, y, s / 6, s / 9);
            }
        }
    }, 5, 4);

    const stoneMat = _getStaticMat(stoneTex);
    const plasterMat = _getStaticMat(plasterTex);
    const floorMat = _getStaticMat(woodFloorTex);
    const roofMat = _getStaticMat(roofTex);
    const grassMat = _getStaticMat(grassTex);
    const pathMat = _getStaticMat(pathTex);
    const timberMat = _getColorMat(0x2d1c13);
    const darkMat = _getColorMat(0x151b1b);
    const ironMat = _getColorMat(0x2b2c29);
    const glassMat = new THREE.MeshBasicMaterial({ color: 0x25343a, toneMapped: false });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffb868, toneMapped: false });

    function addBox(x, y, z, w, h, d, material, options = {}) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        mesh.position.set(x, y + h / 2, z);
        mesh.castShadow = options.castShadow !== false;
        mesh.receiveShadow = options.receiveShadow !== false;
        if (options.rotationY) mesh.rotation.y = options.rotationY;
        if (options.rotationX) mesh.rotation.x = options.rotationX;
        if (options.rotationZ) mesh.rotation.z = options.rotationZ;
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

    function addFlatRect(x, y, z, w, d, material) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        currentMapGroup.add(mesh);
        return mesh;
    }

    function wallZ(z, baseY, x0, x1, gaps, material, floor, wallHeight) {
        const ordered = (gaps || []).slice().sort((a, b) => a[0] - b[0]);
        let cursor = x0;
        for (const [gapStart, gapEnd, openTop] of ordered) {
            if (gapStart > cursor) {
                addBox((cursor + gapStart) / 2, baseY, z, gapStart - cursor, wallHeight, WALL_T, material, {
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

    function wallX(x, baseY, z0, z1, gaps, material, floor, wallHeight) {
        const ordered = (gaps || []).slice().sort((a, b) => a[0] - b[0]);
        let cursor = z0;
        for (const [gapStart, gapEnd, openTop] of ordered) {
            if (gapStart > cursor) {
                addBox(x, baseY, (cursor + gapStart) / 2, WALL_T, wallHeight, gapStart - cursor, material, {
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
        addBox(x, floor * STOREY_H - SLAB_H, z, w, SLAB_H, d, floorMat, {
            minimapHidden: true,
            minimapFloor: floor,
        });
    }

    function addStairRun(x, startZ, width, baseY, floor, directionZ = -1) {
        const steps = 14;
        const depth = 0.56;
        const rise = STOREY_H / steps;
        for (let i = 0; i < steps; i++) {
            const top = baseY + rise * (i + 1);
            const z = startZ + directionZ * depth * (i + 0.5);
            addBox(x, baseY, z, width, top - baseY, depth, floorMat, {
                minimapHidden: true,
                minimapFloor: floor,
            });
        }
    }

    function addRailZ(baseY, z, x0, x1, floor) {
        addBox((x0 + x1) / 2, baseY, z, x1 - x0, 0.94, 0.24, timberMat, {
            minimapKind: 'lowCover',
            minimapFloor: floor,
        });
    }

    function addRailX(baseY, x, z0, z1, floor) {
        addBox(x, baseY, (z0 + z1) / 2, 0.24, 0.94, z1 - z0, timberMat, {
            minimapKind: 'lowCover',
            minimapFloor: floor,
        });
    }

    function addGableRoofZ(cx, cz, width, depth, baseY, rise, material = roofMat) {
        const half = width / 2 + 0.7;
        const slope = Math.hypot(half, rise);
        const angle = Math.atan2(rise, half);
        addBox(cx - half / 2, baseY + rise / 2, cz, slope, 0.3, depth + 1.3, material, {
            collider: false,
            rotationZ: angle,
        });
        addBox(cx + half / 2, baseY + rise / 2, cz, slope, 0.3, depth + 1.3, material, {
            collider: false,
            rotationZ: -angle,
        });
        addBox(cx, baseY + rise - 0.02, cz, 0.28, 0.28, depth + 1.4, timberMat, {
            collider: false,
        });
    }

    function addGableRoofX(cx, cz, width, depth, baseY, rise, material = roofMat) {
        const half = depth / 2 + 0.7;
        const slope = Math.hypot(half, rise);
        const angle = Math.atan2(rise, half);
        addBox(cx, baseY + rise / 2, cz - half / 2, width + 1.3, 0.3, slope, material, {
            collider: false,
            rotationX: -angle,
        });
        addBox(cx, baseY + rise / 2, cz + half / 2, width + 1.3, 0.3, slope, material, {
            collider: false,
            rotationX: angle,
        });
        addBox(cx, baseY + rise - 0.02, cz, width + 1.4, 0.28, 0.28, timberMat, {
            collider: false,
        });
    }

    function addWindowZ(x, y, z, width = 1.8, height = 2.2, facing = 1) {
        const glass = new THREE.Mesh(new THREE.PlaneGeometry(width, height), glassMat);
        glass.position.set(x, y, z + facing * 0.035);
        glass.rotation.y = facing > 0 ? 0 : Math.PI;
        currentMapGroup.add(glass);
        addBox(x, y - height / 2 - 0.12, z + facing * 0.07, width + 0.32, 0.18, 0.16, stoneMat, {
            collider: false,
        });
        addBox(x, y + height / 2 + 0.12, z + facing * 0.07, width + 0.18, 0.16, 0.16, stoneMat, {
            collider: false,
        });
        const mullion = addBox(x, y - height / 2, z + facing * 0.08, 0.11, height, 0.13, timberMat, {
            collider: false,
        });
        mullion.castShadow = false;
    }

    function addWindowX(x, y, z, width = 1.8, height = 2.2, facing = 1) {
        const glass = new THREE.Mesh(new THREE.PlaneGeometry(width, height), glassMat);
        glass.position.set(x + facing * 0.035, y, z);
        glass.rotation.y = facing > 0 ? Math.PI / 2 : -Math.PI / 2;
        currentMapGroup.add(glass);
        addBox(x + facing * 0.07, y - height / 2 - 0.12, z, 0.16, 0.18, width + 0.32, stoneMat, {
            collider: false,
        });
        addBox(x + facing * 0.07, y + height / 2 + 0.12, z, 0.16, 0.16, width + 0.18, stoneMat, {
            collider: false,
        });
        addBox(x + facing * 0.08, y - height / 2, z, 0.13, height, 0.11, timberMat, {
            collider: false,
        });
    }

    function addTimberZ(z, baseY, x0, x1, height, facing = 1) {
        addBox((x0 + x1) / 2, baseY, z + facing * 0.08, x1 - x0, 0.18, 0.16, timberMat, {
            collider: false,
        });
        addBox((x0 + x1) / 2, baseY + height - 0.18, z + facing * 0.08, x1 - x0, 0.18, 0.16, timberMat, {
            collider: false,
        });
        addBox((x0 + x1) / 2, baseY + height * 0.55, z + facing * 0.08, x1 - x0, 0.15, 0.14, timberMat, {
            collider: false,
        });
        const bays = Math.max(2, Math.round((x1 - x0) / 2.4));
        for (let i = 0; i <= bays; i++) {
            const x = x0 + (x1 - x0) * i / bays;
            addBox(x, baseY, z + facing * 0.08, 0.16, height, 0.15, timberMat, {
                collider: false,
            });
        }
    }

    function addTimberX(x, baseY, z0, z1, height, facing = 1) {
        addBox(x + facing * 0.08, baseY, (z0 + z1) / 2, 0.16, 0.18, z1 - z0, timberMat, {
            collider: false,
        });
        addBox(x + facing * 0.08, baseY + height - 0.18, (z0 + z1) / 2, 0.16, 0.18, z1 - z0, timberMat, {
            collider: false,
        });
        addBox(x + facing * 0.08, baseY + height * 0.55, (z0 + z1) / 2, 0.15, 0.15, z1 - z0, timberMat, {
            collider: false,
        });
        const bays = Math.max(2, Math.round((z1 - z0) / 2.4));
        for (let i = 0; i <= bays; i++) {
            const z = z0 + (z1 - z0) * i / bays;
            addBox(x + facing * 0.08, baseY, z, 0.15, height, 0.16, timberMat, {
                collider: false,
            });
        }
    }

    function addCrenellationsZ(z, x0, x1, y) {
        for (let x = x0 + 0.45; x <= x1 - 0.3; x += 1.05) {
            addBox(x, y, z, 0.62, 0.72, 0.7, stoneMat, { collider: false });
        }
    }

    function addCrenellationsX(x, z0, z1, y) {
        for (let z = z0 + 0.45; z <= z1 - 0.3; z += 1.05) {
            addBox(x, y, z, 0.7, 0.72, 0.62, stoneMat, { collider: false });
        }
    }

    function addChimney(x, z, baseY, height) {
        addBox(x, baseY, z, 1.25, height, 1.25, stoneMat, {
            minimapKind: 'wall',
        });
        addBox(x, baseY + height, z, 1.65, 0.28, 1.65, stoneMat, { collider: false });
        addBox(x, baseY + height + 0.28, z, 0.65, 0.45, 0.65, darkMat, { collider: false });
    }

    function addPointLight(x, y, z, intensity = 0.7) {
        const light = new THREE.PointLight(0xffb55f, intensity, 24, 2);
        light.position.set(x, y, z);
        currentMapGroup.add(light);
    }

    registerMap('medieval_manor', {
        name: '中世纪庄园',
        hideGround: true,
        arenaHalf: HALF_X,
        shadowHalf: 54,
        ambience: {
            background: 0x8e9a9c,
            fog: 0x8e9a9c,
            fogNear: 52,
            fogFar: 132,
        },
        spawns: {
            p1: { x: 0, z: 33, yaw: 0 },
            p2: { x: 0, z: -31, yaw: Math.PI },
        },

        build() {
            addFlatRect(0, -0.02, 0, HALF_X * 2, HALF_Z * 2, grassMat);
            addFlatRect(0, 0.005, 25, 8.5, 21, pathMat);
            addFlatRect(0, 0.006, 18, 14, 8, pathMat);
            addFlatRect(0, 0.007, -25, 7, 21, pathMat);

            // 庄园外墙与入口。
            addBox(0, 0, HALF_Z, HALF_X * 2, 2.6, 0.9, stoneMat, { minimapKind: 'wall' });
            addBox(-35, 0, -HALF_Z, 24, 2.6, 0.9, stoneMat, { minimapKind: 'wall' });
            addBox(35, 0, -HALF_Z, 24, 2.6, 0.9, stoneMat, { minimapKind: 'wall' });
            addBox(-HALF_X, 0, 0, 0.9, 2.6, HALF_Z * 2, stoneMat, { minimapKind: 'wall' });
            addBox(HALF_X, 0, 0, 0.9, 2.6, HALF_Z * 2, stoneMat, { minimapKind: 'wall' });

            // 中央大厅：石砌底层、高大山墙和陡坡屋顶。
            wallZ(14, 0, -11, 11, [[-3.2, 3.2]], stoneMat, 0, 9.1);
            wallZ(-9, 0, -11, 11, [[-2.5, 2.5]], stoneMat, 0, 9.1);
            wallX(-11, 0, -9, 14, [[-7, -3], [1, 5]], stoneMat, 0, F2);
            wallX(11, 0, -9, 14, [[-6, -2], [2, 6]], stoneMat, 0, F2);
            wallX(-11, F2, -9, 14, [[-6, -2], [2, 6]], stoneMat, 1, 4.8);
            wallX(11, F2, -9, 14, [[-6, -2], [2, 6]], stoneMat, 1, 4.8);
            addGableRoofZ(0, 2.5, 22, 23, 9.1, 4.55);

            // 大厅外部的石扶壁和高窗。
            for (const x of [-8.5, -4.2, 4.2, 8.5]) {
                addBox(x, 0, 14.38, 0.72, 7.4, 0.75, stoneMat, { collider: false });
                addWindowZ(x, 6.3, 14.34, 1.6, 2.7, 1);
            }
            for (const x of [-7.5, -3.8, 3.8, 7.5]) {
                addWindowZ(x, 5.8, -9.34, 1.55, 2.55, -1);
            }

            // 大厅内部：阶梯式高台、长桌和两层回廊。
            addBox(0, 0, -5.4, 10.5, 0.38, 4.2, stoneMat, {
                minimapKind: 'lowCover',
                minimapFloor: 0,
            });
            addBox(0, 0.38, -5.4, 7.6, 0.24, 1.45, timberMat, {
                minimapKind: 'lowCover',
                minimapFloor: 0,
            });
            addBox(-4.8, 0.38, -2.7, 0.9, 0.85, 3.8, timberMat, {
                minimapKind: 'obstacle',
                minimapFloor: 0,
            });
            addBox(4.8, 0.38, -2.7, 0.9, 0.85, 3.8, timberMat, {
                minimapKind: 'obstacle',
                minimapFloor: 0,
            });

            // 2F 回廊：中央大厅挑空，四边走道。
            addFloorPiece(-10.3, 2.5, 1.4, 23, 1);
            addFloorPiece(-6.7, 2.5, 1.4, 23, 1);
            addFloorPiece(-8.5, -2, 2.2, 14, 1);
            addFloorPiece(-8.5, 13.35, 2.2, 1.3, 1);
            addFloorPiece(8.5, 2.5, 5, 23, 1);
            addFloorPiece(0, 12, 12, 4, 1);
            addFloorPiece(0, -7, 12, 4, 1);
            for (const floor of [1, 2]) {
                const base = floor * STOREY_H;
                addRailZ(base, -5, -6, 6, floor);
                addRailZ(base, 10, -6, 6, floor);
                addRailX(base, -6, -5, 10, floor);
                addRailX(base, 6, -5, 10, floor);
            }

            // 东西翼楼板。东翼三层，西翼两层。
            addFloorPiece(13.7, 1, 5.4, 20, 1);
            addFloorPiece(21.3, 1, 5.4, 20, 1);
            addFloorPiece(17.5, -3.35, 2.2, 11.3, 1);
            addFloorPiece(17.5, 10.5, 2.2, 1, 1);
            addFloorPiece(-17, 1, 12, 18, 1);
            addFloorPiece(0, -15.5, 12, 13, 1);

            addFloorPiece(15.45, 1, 8.9, 20, 2);
            addFloorPiece(23.05, 1, 1.9, 20, 2);
            addFloorPiece(21, -7.35, 2.2, 3.3, 2);
            addFloorPiece(21, 6.5, 2.2, 9, 2);

            addFloorPiece(-21.3, 1, 3.4, 18, 2);
            addFloorPiece(-14.2, 1, 6.4, 18, 2);
            addFloorPiece(-18.5, -3.85, 2.2, 8.3, 2);
            addFloorPiece(-18.5, 9, 2.2, 2, 2);
            addFloorPiece(0, -15.5, 12, 13, 2);
            addFloorPiece(0, -7, 22, 4, 2);

            // 四条主楼梯：大厅西侧、东翼下层、东翼上层、西翼上层。
            addStairRun(-8.5, 12.7, 2.2, 0, 0);
            addStairRun(17.5, 10, 2.2, 0, 0);
            addStairRun(21, 2, 2.2, F2, 1);
            addStairRun(-18.5, 8, 2.2, F2, 1);

            // 西侧厨房/服务翼。
            const westLowerH = F2;
            wallZ(10, 0, -23, -11, [[-20, -16]], stoneMat, 0, westLowerH);
            wallZ(-8, 0, -23, -11, [[-20, -16]], stoneMat, 0, westLowerH);
            wallX(-23, 0, -8, 10, [[-1, 3]], stoneMat, 0, westLowerH);
            wallZ(10, F2, -23, -11, [], plasterMat, 1, 4.1);
            wallZ(-8, F2, -23, -11, [], plasterMat, 1, 4.1);
            wallX(-23, F2, -8, 10, [[-2, 2]], plasterMat, 1, 4.1);
            addTimberZ(10.3, F2, -22.6, -11.4, 3.7, 1);
            addTimberX(-23.3, F2, -7.6, 9.6, 3.7, -1);
            addGableRoofZ(-17, 1, 12.4, 18, 8.4, 2.9);
            addChimney(-22, -6.2, 0, 13.2);
            addWindowZ(-17, 2.2, 10.3, 1.6, 1.9, 1);
            addWindowZ(-20.3, 6.2, 10.3, 1.35, 1.85, 1);
            addWindowZ(-14, 6.2, 10.3, 1.35, 1.85, 1);

            // 东侧领主套房翼：石砌底层、木构上层、三层和烟囱。
            wallZ(11, 0, 11, 24, [[15, 19]], stoneMat, 0, F2);
            wallZ(-9, 0, 11, 24, [[15, 19]], stoneMat, 0, F2);
            wallX(24, 0, -9, 11, [[-2, 2]], stoneMat, 0, F2);
            wallZ(11, F2, 11, 24, [], plasterMat, 1, 4);
            wallZ(-9, F2, 11, 24, [], plasterMat, 1, 4);
            wallX(24, F2, -9, 11, [[-2, 2]], plasterMat, 1, 4);
            wallZ(11, F3, 11, 24, [], plasterMat, 2, 4);
            wallZ(-9, F3, 11, 24, [], plasterMat, 2, 4);
            wallX(24, F3, -9, 11, [[-1, 2]], plasterMat, 2, 4);
            addTimberZ(11.34, F2, 11.3, 23.7, 3.6, 1);
            addTimberX(24.34, F2, -8.7, 10.7, 3.6, 1);
            addTimberZ(11.34, F3, 11.3, 23.7, 3.6, 1);
            addTimberX(24.34, F3, -8.7, 10.7, 3.6, 1);
            addGableRoofZ(17.5, 1, 13.4, 20, 12.6, 3.15);
            addChimney(23, -6.2, 0, 16.1);
            for (const [x, y] of [[14, 2.1], [21, 2.1], [14, 6.4], [21, 6.4], [14, 10.6], [21, 10.6]]) {
                addWindowZ(x, y, 11.33, 1.35, 1.8, 1);
            }
            for (const [z, y] of [[-5, 2.1], [4, 2.1], [-5, 6.4], [4, 6.4], [-5, 10.6], [4, 10.6]]) {
                addWindowX(24.33, y, z, 1.35, 1.8, 1);
            }

            // 北侧石塔。
            const towerTop = 13.65;
            wallZ(-12, 0, -6, 6, [[-2.2, 2.2]], stoneMat, 0, towerTop);
            wallZ(-22, 0, -6, 6, [[-2.0, 2.0]], stoneMat, 0, towerTop);
            wallX(-6, 0, -22, -12, [], stoneMat, 0, towerTop);
            wallX(6, 0, -22, -12, [], stoneMat, 0, towerTop);
            addCrenellationsZ(-22.35, -6, 6, towerTop);
            addCrenellationsZ(-11.65, -6, 6, towerTop);
            addCrenellationsX(-6.35, -22, -12, towerTop);
            addCrenellationsX(6.35, -22, -12, towerTop);
            for (const y of [2.0, 6.2, 10.6]) {
                addWindowZ(-3.4, y, -12.34, 1.05, 1.7, -1);
                addWindowZ(3.4, y, -12.34, 1.05, 1.7, -1);
                addWindowZ(-3.4, y, -21.66, 1.05, 1.7, 1);
                addWindowZ(3.4, y, -21.66, 1.05, 1.7, 1);
            }
            addBox(0, towerTop - 0.18, -17, 12.5, 0.3, 10.5, roofMat, {
                collider: true,
                minimapHidden: true,
                minimapFloor: 2,
            });

            // 小礼拜堂：西北侧高窄山墙，打破左右对称。
            wallZ(-9, 0, -23, -13, [[-19, -16]], stoneMat, 0, 7.7);
            wallZ(-20, 0, -23, -13, [[-19, -17]], stoneMat, 0, 7.7);
            wallX(-23, 0, -20, -9, [], stoneMat, 0, 7.7);
            wallX(-13, 0, -20, -9, [[-16, -13]], stoneMat, 0, 7.7);
            addGableRoofZ(-18, -14.5, 10.4, 11, 7.7, 4.2);
            addWindowZ(-19.6, 5.0, -8.72, 1.25, 3.4, 1);
            addWindowZ(-16.2, 5.0, -8.72, 1.25, 3.4, 1);

            // 前门楼与双塔。
            wallZ(30, 0, -9, 9, [[-3.1, 3.1]], stoneMat, 0, 8.3);
            wallZ(23.5, 0, -9, 9, [[-3.1, 3.1]], stoneMat, 0, 8.3);
            wallX(-9, 0, 23.5, 30, [], stoneMat, 0, 8.3);
            wallX(9, 0, 23.5, 30, [], stoneMat, 0, 8.3);
            addBox(0, 4.0, 26.75, 6.2, 4.3, 6.5, stoneMat, {
                minimapHidden: true,
                minimapFloor: 0,
                platform: false,
            });
            addGableRoofZ(0, 26.75, 18.5, 6.8, 8.3, 2.5);
            addCrenellationsZ(29.7, -9, -3.2, 8.3);
            addCrenellationsZ(29.7, 3.2, 9, 8.3);
            addWindowZ(-6.2, 5.4, 30.3, 1.2, 1.7, 1);
            addWindowZ(6.2, 5.4, 30.3, 1.2, 1.7, 1);
            addBox(0, 0, 26.75, 6.2, 0.08, 6.5, pathMat, {
                collider: false,
                platform: false,
            });

            // 前院石墙、马厩、水井和花园。
            wallX(-30, 0, 14, 24, [[17, 21]], stoneMat, 0, 2.2);
            wallX(30, 0, 14, 24, [[17, 21]], stoneMat, 0, 2.2);
            addBox(-37, 0, 0, 15, 4.1, 18, stoneMat, {
                minimapKind: 'wall',
                minimapFloor: 0,
            });
            addGableRoofX(-37, 0, 15, 18, 4.1, 2.4);
            for (const z of [-7, 0, 7]) {
                addBox(-29.4, 0, z, 0.45, 3.7, 0.45, timberMat, {
                    minimapKind: 'obstacle',
                    minimapFloor: 0,
                });
            }
            addBox(0, 0, 19, 4.6, 0.9, 4.6, stoneMat, {
                minimapKind: 'obstacle',
                minimapFloor: 0,
            });
            addBox(0, 0.9, 19, 2.7, 0.5, 2.7, darkMat, {
                collider: false,
                platform: false,
            });
            for (const [x, z, w, d] of [
                [34, 16, 7, 1.2], [34, 20, 1.2, 5],
                [-34, 17, 6, 1.2], [-34, 21, 1.2, 5],
                [31, -21, 5, 1.2], [31, -25, 1.2, 5],
            ]) {
                addBox(x, 0, z, w, 1.55, d, stoneMat, {
                    minimapKind: 'obstacle',
                    minimapFloor: 0,
                });
            }

            // 庄园主门、后门和室内门洞的深色门板示意。
            addWindowZ(0, 1.55, 14.33, 5.4, 2.9, 1);
            addWindowZ(0, 1.55, -9.33, 4.4, 2.9, -1);
            addWindowZ(0, 1.55, 30.31, 3.0, 2.9, 1);
            addWindowZ(0, 1.55, 23.18, 3.0, 2.9, -1);

            // 大厅内部梁架、吊灯和暖色壁灯。
            for (const z of [-4, 0, 4, 8]) {
                addBox(0, 8.25, z, 21.2, 0.28, 0.32, timberMat, {
                    collider: false,
                    platform: false,
                });
            }
            for (const x of [-8, -4, 0, 4, 8]) {
                addBox(x, 7.8, 2.5, 0.28, 1.1, 0.28, timberMat, {
                    collider: false,
                    platform: false,
                });
            }
            for (const [x, z] of [[-9.7, -7.8], [9.7, -7.8], [-9.7, 12.8], [9.7, 12.8], [0, 18], [0, 31]]) {
                addBox(x, 2.3, z, 0.2, 0.62, 0.2, glowMat, {
                    collider: false,
                    shadow: false,
                });
            }
            addPointLight(0, 6.8, 2, 0.82);
            addPointLight(-17, 5.8, 1, 0.55);
            addPointLight(18, 10, 1, 0.58);

            // 陡坡屋顶和山墙在视觉上形成多段剪影。
            addBox(-11, 8.8, 2.5, 0.35, 4.7, 23.5, timberMat, {
                collider: false,
                platform: false,
            });
            addBox(11, 8.8, 2.5, 0.35, 4.7, 23.5, timberMat, {
                collider: false,
                platform: false,
            });
        },
    });
})();
