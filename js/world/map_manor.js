// ===== js/world/map_manor.js – 庄园（大厅 + 双翼 + 塔楼） =====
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

    const timberTex = canvasTex(256, (ctx, s) => {
        ctx.fillStyle = '#3a2418';
        ctx.fillRect(0, 0, s, s);
        for (let i = 0; i < 24; i++) {
            const y = Math.random() * s;
            ctx.strokeStyle = i % 3
                ? 'rgba(117, 73, 39, 0.2)'
                : 'rgba(12, 7, 4, 0.45)';
            ctx.lineWidth = 1 + Math.random() * 2.2;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.bezierCurveTo(s * 0.32, y + 7, s * 0.7, y - 6, s, y + 3);
            ctx.stroke();
        }
        ctx.fillStyle = 'rgba(194, 135, 72, 0.08)';
        for (let i = 0; i < 30; i++) {
            ctx.fillRect(Math.random() * s, Math.random() * s, 10 + Math.random() * 34, 1);
        }
    }, 2, 2);

    const stoneFloorTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#5f5a50';
        ctx.fillRect(0, 0, s, s);
        const cell = s / 4;
        for (let row = 0; row < 4; row++) {
            for (let col = 0; col < 4; col++) {
                const shade = 78 + ((row + col) % 2) * 18 + (Math.random() * 12 | 0);
                ctx.fillStyle = `rgb(${shade + 12},${shade + 8},${shade})`;
                ctx.fillRect(col * cell + 3, row * cell + 3, cell - 6, cell - 6);
                ctx.strokeStyle = 'rgba(30, 27, 23, 0.44)';
                ctx.lineWidth = 2;
                ctx.strokeRect(col * cell + 3, row * cell + 3, cell - 6, cell - 6);
            }
        }
        noise(ctx, s, 700, 0.1);
    }, 5, 5);

    const rugTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#661c20';
        ctx.fillRect(0, 0, s, s);
        ctx.strokeStyle = '#c99a3c';
        ctx.lineWidth = 18;
        ctx.strokeRect(20, 20, s - 40, s - 40);
        ctx.lineWidth = 5;
        ctx.strokeRect(44, 44, s - 88, s - 88);
        ctx.strokeStyle = 'rgba(229, 190, 90, 0.62)';
        ctx.lineWidth = 4;
        for (let r = 0; r < 4; r++) {
            const inset = 90 + r * 42;
            ctx.beginPath();
            ctx.moveTo(s / 2, inset);
            ctx.lineTo(s - inset, s / 2);
            ctx.lineTo(s / 2, s - inset);
            ctx.lineTo(inset, s / 2);
            ctx.closePath();
            ctx.stroke();
        }
        noise(ctx, s, 350, 0.08);
    });

    function heraldicTexture(baseColor) {
        return canvasTex(256, (ctx, s) => {
            ctx.fillStyle = baseColor;
            ctx.fillRect(0, 0, s, s);
            ctx.strokeStyle = '#d2a747';
            ctx.lineWidth = 10;
            ctx.strokeRect(10, 10, s - 20, s - 20);
            ctx.fillStyle = '#d2a747';
            ctx.fillRect(s * 0.43, s * 0.18, s * 0.14, s * 0.64);
            ctx.fillRect(s * 0.2, s * 0.43, s * 0.6, s * 0.14);
            ctx.beginPath();
            ctx.moveTo(s * 0.5, s * 0.66);
            ctx.lineTo(s * 0.66, s * 0.82);
            ctx.lineTo(s * 0.5, s * 0.76);
            ctx.lineTo(s * 0.34, s * 0.82);
            ctx.closePath();
            ctx.fill();
        });
    }

    const tapestryTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#21352d';
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = '#a98943';
        ctx.fillRect(0, 0, s, 18);
        ctx.fillRect(0, s - 18, s, 18);
        ctx.fillStyle = '#56704b';
        for (let i = 0; i < 9; i++) {
            const x = 28 + i * 58;
            ctx.beginPath();
            ctx.moveTo(x, s * 0.72);
            ctx.lineTo(x + 18, s * 0.32);
            ctx.lineTo(x + 36, s * 0.72);
            ctx.closePath();
            ctx.fill();
            ctx.fillRect(x + 15, s * 0.64, 7, s * 0.22);
        }
        ctx.fillStyle = '#c7b37b';
        ctx.beginPath();
        ctx.arc(s * 0.72, s * 0.24, 22, 0, Math.PI * 2);
        ctx.fill();
        noise(ctx, s, 500, 0.08);
    });

    const stoneMat = _getStaticMat(stoneTex);
    const plasterMat = _getStaticMat(plasterTex);
    const floorMat = _getStaticMat(woodFloorTex);
    const stoneFloorMat = _getStaticMat(stoneFloorTex);
    const roofMat = _getStaticMat(roofTex);
    const grassMat = _getStaticMat(grassTex);
    const pathMat = _getStaticMat(pathTex);
    const timberMat = _getStaticMat(timberTex);
    const darkMat = _getColorMat(0x151b1b);
    const ironMat = _getColorMat(0x2b2c29);
    const glassMat = new THREE.MeshBasicMaterial({ color: 0x25343a, toneMapped: false });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffb868, toneMapped: false });
    const candleMat = new THREE.MeshBasicMaterial({ color: 0xffe9b0, toneMapped: false });
    const clothRedMat = new THREE.MeshLambertMaterial({ color: 0x6e171b, side: THREE.DoubleSide });
    const clothBlueMat = new THREE.MeshLambertMaterial({ color: 0x172d4d, side: THREE.DoubleSide });
    const clothGreenMat = new THREE.MeshLambertMaterial({ color: 0x284128, side: THREE.DoubleSide });
    const rugMat = _getStaticMat(rugTex);
    const bannerRedMat = _getStaticMat(heraldicTexture('#781d22'));
    const bannerBlueMat = _getStaticMat(heraldicTexture('#18365e'));
    const bannerGreenMat = _getStaticMat(heraldicTexture('#284b2d'));
    const tapestryMat = _getStaticMat(tapestryTex);
    const goldMat = new THREE.MeshLambertMaterial({ color: 0xa77a2c });
    const linenMat = _getColorMat(0xd8ceb5);
    const bookMats = [
        _getColorMat(0x6b1f22),
        _getColorMat(0x1f3b4c),
        _getColorMat(0x3f5224),
        _getColorMat(0x73562a),
    ];
    const plateGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.035, 12);
    plateGeo._shared = true;
    const gobletGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.22, 8);
    gobletGeo._shared = true;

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
        addGableRoofCollidersZ(cx, cz, width, depth, baseY, rise);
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
        addGableRoofCollidersX(cx, cz, width, depth, baseY, rise);
    }

    function addGableRoofCollidersZ(cx, cz, width, depth, baseY, rise) {
        const half = width / 2 + 0.7;
        const steps = 12;
        const strip = half / steps;
        const thickness = 0.3;
        const z0 = cz - depth / 2 - 0.65;
        const z1 = cz + depth / 2 + 0.65;
        for (let side = -1; side <= 1; side += 2) {
            for (let i = 0; i < steps; i++) {
                const t0 = i / steps;
                const t1 = (i + 1) / steps;
                const top = baseY + rise * ((t0 + t1) / 2);
                let x0;
                let x1;
                if (side < 0) {
                    x0 = cx - half + i * strip;
                    x1 = x0 + strip + 0.02;
                } else {
                    x1 = cx + half - i * strip;
                    x0 = x1 - strip - 0.02;
                }
                colliders.push({
                    x0, x1, z0, z1,
                    bottom: top - thickness,
                    top,
                    roofCollider: true,
                    minimapHidden: true,
                });
            }
        }
    }

    function addGableRoofCollidersX(cx, cz, width, depth, baseY, rise) {
        const half = depth / 2 + 0.7;
        const steps = 12;
        const strip = half / steps;
        const thickness = 0.3;
        const x0 = cx - width / 2 - 0.65;
        const x1 = cx + width / 2 + 0.65;
        for (let side = -1; side <= 1; side += 2) {
            for (let i = 0; i < steps; i++) {
                const t0 = i / steps;
                const t1 = (i + 1) / steps;
                const top = baseY + rise * ((t0 + t1) / 2);
                let z0;
                let z1;
                if (side < 0) {
                    z0 = cz - half + i * strip;
                    z1 = z0 + strip + 0.02;
                } else {
                    z1 = cz + half - i * strip;
                    z0 = z1 - strip - 0.02;
                }
                colliders.push({
                    x0, x1, z0, z1,
                    bottom: top - thickness,
                    top,
                    roofCollider: true,
                    minimapHidden: true,
                });
            }
        }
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

    function addRug(x, z, w, d, y, material = rugMat) {
        const rug = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
        rug.rotation.x = -Math.PI / 2;
        rug.position.set(x, y + 0.012, z);
        rug.receiveShadow = true;
        currentMapGroup.add(rug);
        addBox(x, y + 0.02, z - d / 2 + 0.08, w, 0.02, 0.16, goldMat, {
            collider: false,
            castShadow: false,
        });
        addBox(x, y + 0.02, z + d / 2 - 0.08, w, 0.02, 0.16, goldMat, {
            collider: false,
            castShadow: false,
        });
    }

    function addTable(x, z, w, d, baseY, floor) {
        addBox(x, baseY + 0.76, z, w, 0.16, d, timberMat, {
            minimapKind: 'obstacle',
            minimapFloor: floor,
        });
        for (const dx of [-w * 0.38, w * 0.38]) {
            for (const dz of [-d * 0.34, d * 0.34]) {
                addBox(x + dx, baseY, z + dz, 0.16, 0.76, 0.16, timberMat, {
                    collider: false,
                    platform: false,
                });
            }
        }
    }

    function addBench(x, z, w, d, baseY, floor) {
        addBox(x, baseY + 0.42, z, w, 0.14, d, timberMat, {
            minimapKind: 'lowCover',
            minimapFloor: floor,
        });
        for (const dx of [-w * 0.4, w * 0.4]) {
            addBox(x + dx, baseY, z, 0.15, 0.42, d, timberMat, {
                collider: false,
                platform: false,
            });
        }
    }

    function addChair(x, z, baseY, facing = 0, floor = 0) {
        addBox(x, baseY + 0.42, z, 0.72, 0.13, 0.68, timberMat, {
            minimapKind: 'lowCover',
            minimapFloor: floor,
        });
        addBox(x, baseY + 0.55, z + (facing >= 0 ? 0.3 : -0.3), 0.78, 1.05, 0.12, timberMat, {
            collider: false,
            platform: false,
        });
    }

    function addBannerZ(x, y, z, width, height, facing, material = clothRedMat) {
        if (material === clothRedMat) material = bannerRedMat;
        else if (material === clothBlueMat) material = bannerBlueMat;
        else if (material === clothGreenMat) material = bannerGreenMat;
        const banner = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
        banner.position.set(x, y, z + facing * 0.055);
        banner.rotation.y = facing > 0 ? 0 : Math.PI;
        currentMapGroup.add(banner);
        addBox(x, y + height / 2, z + facing * 0.07, width + 0.2, 0.12, 0.12, goldMat, {
            collider: false,
            platform: false,
        });
        addBox(x, y, z + facing * 0.075, 0.13, height, 0.1, goldMat, {
            collider: false,
            platform: false,
        });
    }

    function addBannerX(x, y, z, width, height, facing, material = clothBlueMat) {
        if (material === clothRedMat) material = bannerRedMat;
        else if (material === clothBlueMat) material = bannerBlueMat;
        else if (material === clothGreenMat) material = bannerGreenMat;
        const banner = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
        banner.position.set(x + facing * 0.055, y, z);
        banner.rotation.y = facing > 0 ? Math.PI / 2 : -Math.PI / 2;
        currentMapGroup.add(banner);
        addBox(x + facing * 0.07, y + height / 2, z, 0.12, 0.12, width + 0.2, goldMat, {
            collider: false,
            platform: false,
        });
        addBox(x + facing * 0.075, y, z, 0.1, height, 0.13, goldMat, {
            collider: false,
            platform: false,
        });
    }

    function addChandelier(x, ceilingY, z) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.07, 8, 28), ironMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(x, ceilingY - 1.25, z);
        ring.castShadow = true;
        currentMapGroup.add(ring);
        addBox(x, ceilingY - 1.22, z, 0.08, 1.22, 0.08, ironMat, {
            collider: false,
            platform: false,
        });
        for (let i = 0; i < 10; i++) {
            const angle = i * Math.PI * 2 / 10;
            const cx = x + Math.cos(angle) * 1.55;
            const cz = z + Math.sin(angle) * 1.55;
            addBox(cx, ceilingY - 1.2, cz, 0.08, 0.35, 0.08, candleMat, {
                collider: false,
                platform: false,
                castShadow: false,
            });
        }
    }

    function addFireplaceZ(x, z, baseY, width = 4.6, facing = -1) {
        addBox(x - width / 2, baseY, z, 0.55, 3.0, 0.78, stoneMat, {
            minimapKind: 'obstacle',
            minimapFloor: Math.round(baseY / STOREY_H),
        });
        addBox(x + width / 2, baseY, z, 0.55, 3.0, 0.78, stoneMat, {
            minimapKind: 'obstacle',
            minimapFloor: Math.round(baseY / STOREY_H),
        });
        addBox(x, baseY + 2.55, z, width + 0.55, 0.55, 0.85, stoneMat, {
            minimapKind: 'obstacle',
            minimapFloor: Math.round(baseY / STOREY_H),
            platform: false,
        });
        addBox(x, baseY + 0.15, z + facing * 0.05, width - 0.8, 1.9, 0.12, darkMat, {
            collider: false,
            platform: false,
        });
        addBox(x, baseY + 0.18, z + facing * 0.15, width - 1.7, 0.13, 0.16, glowMat, {
            collider: false,
            platform: false,
            castShadow: false,
        });
    }

    function addBed(x, z, baseY, floor, blanketMat = clothBlueMat) {
        addBox(x, baseY + 0.35, z, 3.0, 0.32, 4.1, timberMat, {
            minimapKind: 'obstacle',
            minimapFloor: floor,
        });
        addBox(x, baseY + 0.62, z + 0.1, 2.75, 0.35, 3.6, linenMat, {
            collider: false,
            platform: false,
        });
        addBox(x, baseY + 0.82, z + 0.65, 2.8, 0.16, 2.2, blanketMat, {
            collider: false,
            platform: false,
        });
        for (const dx of [-1.35, 1.35]) {
            for (const dz of [-1.9, 1.9]) {
                addBox(x + dx, baseY, z + dz, 0.16, 2.4, 0.16, timberMat, {
                    collider: false,
                    platform: false,
                });
            }
        }
        addBox(x, baseY + 2.38, z, 3.2, 0.18, 4.35, clothBlueMat, {
            collider: false,
            platform: false,
        });
    }

    function addBookshelfX(x, z, baseY, floor, width = 3.2, height = 2.35, facing = 1) {
        addBox(x, baseY, z, 0.5, height, width, timberMat, {
            minimapKind: 'obstacle',
            minimapFloor: floor,
        });
        for (let row = 0; row < 4; row++) {
            const y = baseY + 0.35 + row * 0.48;
            for (let i = 0; i < 7; i++) {
                const bookH = 0.26 + (i % 3) * 0.035;
                addBox(x + facing * 0.27, y, z - width * 0.4 + i * width * 0.13,
                    0.15, bookH, 0.2, bookMats[(row + i) % bookMats.length], {
                        collider: false,
                        platform: false,
                        castShadow: false,
                    });
            }
        }
    }

    function addArmorStand(x, z, baseY, floor) {
        addBox(x, baseY, z, 1.0, 0.25, 1.0, stoneMat, {
            minimapKind: 'lowCover',
            minimapFloor: floor,
        });
        addBox(x, baseY + 0.25, z, 0.22, 1.15, 0.22, ironMat, {
            collider: false,
            platform: false,
        });
        addBox(x, baseY + 1.35, z, 0.85, 0.65, 0.38, ironMat, {
            collider: false,
            platform: false,
        });
        addBox(x, baseY + 1.95, z, 0.43, 0.55, 0.4, ironMat, {
            collider: false,
            platform: false,
        });
        const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.8, 8), timberMat);
        spear.position.set(x + 0.72, baseY + 1.6, z);
        spear.castShadow = true;
        currentMapGroup.add(spear);
    }

    function addWoodBarrel(x, y, z) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.48, 1.0, 12), timberMat);
        barrel.position.set(x, y + 0.5, z);
        barrel.castShadow = barrel.receiveShadow = true;
        barrel.userData.mapStatic = true;
        currentMapGroup.add(barrel);
        wallMeshes.push(barrel);
        colliders.push({
            x0: x - 0.48, x1: x + 0.48,
            z0: z - 0.48, z1: z + 0.48,
            bottom: y, top: y + 1.0,
            minimapKind: 'lowCover',
            minimapFloor: Math.round(y / STOREY_H),
        });
    }

    function addSconceTorch(x, y, z) {
        addBox(x, y, z, 0.18, 0.55, 0.18, ironMat, {
            collider: false,
            platform: false,
        });
        addBox(x, y + 0.55, z, 0.14, 0.28, 0.14, glowMat, {
            collider: false,
            platform: false,
            castShadow: false,
        });
    }

    function addTableSetting(x, y, z) {
        const plate = new THREE.Mesh(plateGeo, goldMat);
        plate.position.set(x, y, z);
        plate.castShadow = false;
        currentMapGroup.add(plate);
        const goblet = new THREE.Mesh(gobletGeo, goldMat);
        goblet.position.set(x + 0.28, y + 0.09, z);
        goblet.castShadow = false;
        currentMapGroup.add(goblet);
    }

    function addChest(x, z, baseY, floor, rotationY = 0) {
        addBox(x, baseY, z, 1.7, 0.75, 0.95, timberMat, {
            minimapKind: 'obstacle',
            minimapFloor: floor,
            rotationY,
        });
        addBox(x, baseY + 0.63, z, 1.76, 0.12, 1.0, ironMat, {
            collider: false,
            platform: false,
            rotationY,
        });
    }

    function addPaintingZ(x, y, z, width, height, facing, color = 0x345065) {
        const painting = new THREE.Mesh(
            new THREE.PlaneGeometry(width, height),
            _getColorMat(color)
        );
        painting.position.set(x, y, z + facing * 0.045);
        painting.rotation.y = facing > 0 ? 0 : Math.PI;
        currentMapGroup.add(painting);
        addBox(x, y - height / 2 - 0.09, z + facing * 0.06, width + 0.25, 0.15, 0.12, goldMat, {
            collider: false,
            platform: false,
        });
        addBox(x, y + height / 2 + 0.09, z + facing * 0.06, width + 0.25, 0.15, 0.12, goldMat, {
            collider: false,
            platform: false,
        });
        addBox(x - width / 2 - 0.09, y, z + facing * 0.06, 0.15, height + 0.22, 0.12, goldMat, {
            collider: false,
            platform: false,
        });
        addBox(x + width / 2 + 0.09, y, z + facing * 0.06, 0.15, height + 0.22, 0.12, goldMat, {
            collider: false,
            platform: false,
        });
    }

    function addCurtainsZ(x, y, z, width, height, facing, material = clothRedMat) {
        addBox(x - width / 2 - 0.2, y - height / 2, z + facing * 0.08, 0.42, height, 0.18, material, {
            collider: false,
            platform: false,
        });
        addBox(x + width / 2 + 0.2, y - height / 2, z + facing * 0.08, 0.42, height, 0.18, material, {
            collider: false,
            platform: false,
        });
    }

    registerMap('medieval_manor', {
        name: '庄园',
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
            p2: { x: 0, z: -26, yaw: Math.PI },
        },

        build() {
            addFlatRect(0, -0.02, 0, HALF_X * 2, HALF_Z * 2, grassMat);
            addFlatRect(0, 0.005, 25, 8.5, 21, pathMat);
            addFlatRect(0, 0.006, 18, 14, 8, pathMat);
            addFlatRect(0, 0.007, -25, 7, 21, pathMat);
            addFlatRect(0, 0.012, 2.5, 22, 23, stoneFloorMat);
            addFlatRect(-17, 0.012, 1, 12, 18, stoneFloorMat);
            addFlatRect(17.5, 0.012, 1, 13, 20, stoneFloorMat);
            addFlatRect(0, 0.012, -17, 12, 10, stoneFloorMat);
            addFlatRect(-18, 0.012, -14.5, 10, 11, stoneFloorMat);
            addFlatRect(0, 0.012, 26.75, 6.2, 6.5, stoneFloorMat);

            // 庄园外墙与入口。
            addBox(0, 0, HALF_Z, HALF_X * 2, 2.6, 0.9, stoneMat, { minimapKind: 'wall' });
            addBox(0, 0, -HALF_Z, HALF_X * 2, 2.6, 0.9, stoneMat, { minimapKind: 'wall' });
            addBox(-HALF_X, 0, 0, 0.9, 2.6, HALF_Z * 2, stoneMat, { minimapKind: 'wall' });
            addBox(HALF_X, 0, 0, 0.9, 2.6, HALF_Z * 2, stoneMat, { minimapKind: 'wall' });
            for (const x of [-40, -28, -16, -4, 8, 20, 32, 40]) {
                addBox(x, 2.6, -HALF_Z, 1.15, 0.22, 1.12, stoneMat, {
                    collider: false,
                    platform: false,
                });
                addBox(x, 2.6, HALF_Z, 1.15, 0.22, 1.12, stoneMat, {
                    collider: false,
                    platform: false,
                });
            }
            for (const z of [-30, -18, -6, 6, 18, 30]) {
                addBox(-HALF_X, 2.6, z, 1.12, 0.22, 1.15, stoneMat, {
                    collider: false,
                    platform: false,
                });
                addBox(HALF_X, 2.6, z, 1.12, 0.22, 1.15, stoneMat, {
                    collider: false,
                    platform: false,
                });
            }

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
            addRug(0, 4.2, 6.2, 15.5, 0.015);
            addRug(0, -4.8, 8.2, 3.0, 0.64, clothRedMat);
            addTable(-3.8, 5.6, 2.8, 7.4, 0, 0);
            addTable(2.8, 5.6, 2.2, 7.4, 0, 0);
            addBench(-2.0, 5.6, 0.55, 6.1, 0, 0);
            addBench(1.35, 5.6, 0.55, 6.1, 0, 0);
            addTable(0, -5.15, 7.8, 1.35, 0.62, 0);
            addChair(-3.1, -6.35, 0.62, -1, 0);
            addChair(0, -6.45, 0.62, -1, 0);
            addChair(3.1, -6.35, 0.62, -1, 0);
            addFireplaceZ(6.5, -8.55, 0, 4.4, 1);
            addArmorStand(-8.4, -6.0, 0, 0);
            addArmorStand(8.3, -2.2, 0, 0);
            addBannerZ(-10.68, 5.2, -2.0, 1.6, 3.2, 1, clothRedMat);
            addBannerZ(10.68, 5.2, 3.8, 1.6, 3.2, -1, clothBlueMat);
            addBannerZ(-6.7, 5.6, 13.65, 1.45, 3.0, -1, clothGreenMat);
            addBannerZ(6.7, 5.6, 13.65, 1.45, 3.0, -1, clothRedMat);
            addBannerZ(-10.64, 3.1, 7.5, 2.5, 2.6, 1, tapestryMat);
            addBannerZ(10.64, 3.1, -5.8, 2.5, 2.6, -1, tapestryMat);
            for (const [x, z] of [[-3.8, 3.1], [-3.8, 7.8], [2.8, 3.1], [2.8, 7.8], [-2.7, -5.1], [2.7, -5.1]]) {
                addBox(x, 0.92, z, 0.07, 0.5, 0.07, candleMat, {
                    collider: false,
                    platform: false,
                    castShadow: false,
                });
            }
            for (const z of [2.8, 4.5, 6.2, 7.9]) {
                addTableSetting(-3.8, 0.95, z);
                addTableSetting(2.8, 0.95, z);
                addTableSetting(-3.25, 0.95, z + 0.18);
                addTableSetting(3.35, 0.95, z - 0.18);
            }
            for (const x of [-2.5, 0, 2.5]) {
                addTableSetting(x, 1.57, -5.15);
            }
            for (const x of [-8.5, -4.2, 4.2, 8.5]) {
                addCurtainsZ(x, 6.3, 14.18, 1.6, 3.15, 1, clothRedMat);
            }
            addChest(-2.2, 12.1, 0, 0, Math.PI / 2);
            addChest(2.2, 12.1, 0, 0, -Math.PI / 2);
            addChandelier(0, 9.0, 4.2);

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
            // 东翼一层楼梯的井口覆盖整段梯跑，并保留顶部连接平台。
            addFloorPiece(17.5, -3.6, 2.2, 10.8, 1);
            addFloorPiece(17.5, 1.75, 2.2, 0.9, 1);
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

            // 五条主楼梯：大厅西侧、大厅中央、东翼下层、东翼上层、西翼上层。
            // 大厅中央楼梯位于挑空中，避免蓝队出生侧独占二楼入口。
            addStairRun(-8.5, 12.7, 2.2, 0, 0);
            addStairRun(4.9, 0, 1.8, 0, 0, 1);
            addFloorPiece(5.1, 7.8, 1.8, 2.0, 1);
            addStairRun(17.5, 10, 2.2, 0, 0);
            addStairRun(21, 2, 2.2, F2, 1);
            addStairRun(-18.5, 8, 2.2, F2, 1);
            // 两侧和南侧护栏防止从二楼直接跌入东翼楼梯井。
            addRailX(F2, 16.42, 2.2, 10, 1);
            addRailX(F2, 18.58, 2.2, 10, 1);
            addRailZ(F2, 10, 16.4, 18.6, 1);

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
            addTable(-17.1, 3.7, 5.4, 2.0, 0, 0);
            addBench(-17.1, 5.2, 4.3, 0.48, 0, 0);
            addBox(-21.8, 0, -3.6, 1.4, 2.9, 4.5, stoneMat, {
                minimapKind: 'obstacle',
                minimapFloor: 0,
            });
            addBox(-21.05, 0.18, -3.6, 0.14, 1.35, 3.3, glowMat, {
                collider: false,
                platform: false,
                castShadow: false,
            });
            for (const [x, z] of [[-20.8, 7.6], [-19.5, 8.2], [-13.2, 7.4]]) {
                addWoodBarrel(x, 0, z);
            }
            for (const x of [-19.0, -17.2, -15.4]) {
                addTableSetting(x, 0.95, 4.0);
            }
            addBookshelfX(-22.55, 4.2, 0, 0, 3.4, 2.35, 1);
            addArmorStand(-12.2, -5.8, 0, 0);
            addBed(-20.0, -3.8, F2, 1, clothGreenMat);
            addTable(-21.0, 4.6, 2.7, 1.6, F2, 1);
            addChair(-21.0, 6.0, F2, 1, 1);
            addRug(-17.0, 2.4, 7.4, 9.5, F2 + 0.015, clothBlueMat);
            addFireplaceZ(-15.0, 9.68, F2, 4.0, -1);
            addBannerX(-22.7, 6.5, 1.3, 1.5, 2.8, 1, clothBlueMat);
            addChest(-21.3, -6.5, F2, 1, Math.PI / 2);
            addChest(-12.3, -5.6, F2, 1, -Math.PI / 2);
            addPaintingZ(-17.0, 6.1, 10.62, 2.3, 1.65, -1, 0x40536b);
            addCurtainsZ(-17.0, 6.2, 10.18, 1.6, 2.6, 1, clothBlueMat);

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
            addBookshelfX(23.4, -5.3, 0, 0, 4.0, 2.4, -1);
            addBookshelfX(23.4, 5.2, 0, 0, 3.4, 2.4, -1);
            for (const [x, z] of [[13.1, 7.4], [14.2, 8.1], [22.5, -7.3]]) {
                addWoodBarrel(x, 0, z);
            }
            addTable(16.8, -0.4, 4.6, 2.0, 0, 0);
            for (const x of [15.5, 17.0, 18.5]) addTableSetting(x, 0.95, -0.4);
            addArmorStand(13.3, -6.1, 0, 0);
            addArmorStand(22.1, 8.1, 0, 0);

            addRug(14.1, -2.1, 5.0, 9.8, F2 + 0.015, clothBlueMat);
            addBed(14.2, -4.0, F2, 1, clothBlueMat);
            addTable(14.6, 5.2, 3.2, 1.8, F2, 1);
            addChair(14.6, 6.7, F2, 1, 1);
            addBookshelfX(23.45, 5.8, F2, 1, 3.4, 2.45, -1);
            addFireplaceZ(18.1, 10.65, F2, 4.1, -1);
            addBannerZ(13.8, 6.4, 10.65, 1.55, 3.1, -1, clothBlueMat);
            addBannerZ(21.0, 6.4, 10.65, 1.55, 3.1, -1, clothRedMat);
            addArmorStand(22.2, -2.6, F2, 1);
            addChest(22.0, -8.2, F2, 1, Math.PI / 2);
            addChest(12.4, 8.2, F2, 1, -Math.PI / 2);
            addPaintingZ(16.4, 6.9, 10.58, 2.2, 1.7, -1, 0x59452b);
            addCurtainsZ(14.0, 6.4, 10.18, 1.35, 2.6, 1, clothBlueMat);
            addCurtainsZ(21.0, 6.4, 10.18, 1.35, 2.6, 1, clothRedMat);
            addRug(14.2, -1.5, 5.2, 8.8, F3 + 0.015, clothGreenMat);
            addBed(14.2, -3.7, F3, 2, clothGreenMat);
            addTable(14.5, 5.4, 3.0, 1.7, F3, 2);
            addBookshelfX(23.45, 4.3, F3, 2, 3.2, 2.35, -1);
            addBannerX(23.68, 10.8, 0.8, 1.45, 2.8, -1, clothGreenMat);
            addChest(23.2, -8.0, F3, 2, Math.PI / 2);
            addChest(12.4, 8.1, F3, 2, -Math.PI / 2);
            addPaintingZ(16.2, 11.0, 10.58, 2.2, 1.6, -1, 0x334323);
            addCurtainsZ(14.0, 10.6, 10.18, 1.35, 2.5, 1, clothGreenMat);
            addCurtainsZ(21.0, 10.6, 10.18, 1.35, 2.5, 1, clothGreenMat);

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
            addTable(0, -17.1, 5.6, 2.1, 0, 0);
            addArmorStand(-4.1, -18.4, 0, 0);
            addArmorStand(4.1, -18.4, 0, 0);
            addBannerZ(-3.2, 5.2, -11.65, 1.35, 3.0, -1, clothRedMat);
            addBannerZ(3.2, 5.2, -11.65, 1.35, 3.0, -1, clothBlueMat);
            addBed(-2.1, -18.1, F2, 1, clothRedMat);
            addTable(3.8, -17.0, 2.8, 1.8, F2, 1);
            addChair(3.8, -15.8, F2, 1, 1);
            addRug(0, -17.0, 7.2, 7.8, F3 + 0.015, clothRedMat);
            addTable(0, -17.0, 6.2, 2.4, F3, 2);
            for (const [x, z] of [[-3.8, -17], [3.8, -17], [0, -19.4]]) {
                addChair(x, z, F3, z < -17 ? 1 : -1, 2);
            }
            addBannerZ(-3.5, 11.3, -11.65, 1.35, 3.0, -1, clothBlueMat);
            addBannerZ(3.5, 11.3, -11.65, 1.35, 3.0, -1, clothRedMat);
            addSconceTorch(-5.62, 5.5, -16.8);
            addSconceTorch(5.62, 5.5, -16.8);

            // 小礼拜堂：西北侧高窄山墙，打破左右对称。
            wallZ(-9, 0, -23, -13, [[-19, -16]], stoneMat, 0, 7.7);
            wallZ(-20, 0, -23, -13, [[-19, -17]], stoneMat, 0, 7.7);
            wallX(-23, 0, -20, -9, [], stoneMat, 0, 7.7);
            wallX(-13, 0, -20, -9, [[-16, -13]], stoneMat, 0, 7.7);
            addGableRoofZ(-18, -14.5, 10.4, 11, 7.7, 4.2);
            addWindowZ(-19.6, 5.0, -8.72, 1.25, 3.4, 1);
            addWindowZ(-16.2, 5.0, -8.72, 1.25, 3.4, 1);
            addTable(-18, -18.5, 5.4, 1.45, 0, 0);
            addBox(-18, 1.0, -18.5, 3.8, 0.14, 0.7, goldMat, {
                collider: false,
                platform: false,
            });
            for (const z of [-11.5, -13.2, -14.9]) {
                addBench(-20.1, z, 3.2, 0.55, 0, 0);
                addBench(-15.9, z, 3.2, 0.55, 0, 0);
            }
            for (const x of [-20.2, -18, -15.8]) {
                addBox(x, 1.12, -18.45, 0.08, 0.52, 0.08, candleMat, {
                    collider: false,
                    platform: false,
                    castShadow: false,
                });
            }
            addBannerZ(-18, 4.7, -8.7, 2.0, 3.8, 1, clothGreenMat);
            addSconceTorch(-22.6, 3.2, -14.5);
            addSconceTorch(-13.4, 3.2, -14.5);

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
            addBannerZ(-6.0, 4.5, 23.15, 1.45, 3.0, -1, clothRedMat);
            addBannerZ(6.0, 4.5, 23.15, 1.45, 3.0, -1, clothBlueMat);
            addSconceTorch(-2.8, 2.0, 23.2);
            addSconceTorch(2.8, 2.0, 23.2);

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
            addPointLight(6.5, 1.9, -7.2, 0.68);
            addPointLight(-17, 5.8, 1, 0.55);
            addPointLight(18, 10, 1, 0.58);
            addPointLight(18.1, 5.8, 9.1, 0.48);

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
