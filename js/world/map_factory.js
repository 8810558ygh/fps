// ===== js/world/map_factory.js – 废弃工厂 =====
(function () {
    'use strict';

    const HALF = 44;
    const FLOOR_TOP = 4.3;
    const THIRD_FLOOR_TOP = 8.6;
    const ROOF_Y = 14.2;

    const wallTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#626b6d';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 1100, 0.12);
        ctx.strokeStyle = 'rgba(24, 30, 32, 0.52)';
        ctx.lineWidth = 5;
        for (let x = 0; x <= s; x += s / 4) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, s);
            ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(210, 220, 216, 0.11)';
        ctx.lineWidth = 2;
        for (let y = s * 0.18; y < s; y += s * 0.28) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(s, y);
            ctx.stroke();
        }
        ctx.fillStyle = 'rgba(25, 30, 31, 0.52)';
        for (let x = s / 8; x < s; x += s / 4) {
            for (let y = s / 8; y < s; y += s / 4) {
                ctx.beginPath();
                ctx.arc(x, y, 4, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }, 4, 4);

    const floorTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#666d6f';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 1500, 0.16);
        ctx.strokeStyle = 'rgba(24, 28, 30, 0.58)';
        ctx.lineWidth = 4;
        for (let p = 0; p <= s; p += s / 4) {
            ctx.beginPath();
            ctx.moveTo(p, 0);
            ctx.lineTo(p, s);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(0, p);
            ctx.lineTo(s, p);
            ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(210, 211, 202, 0.09)';
        ctx.lineWidth = 1;
        for (let i = 0; i < 40; i++) {
            const x = Math.random() * s;
            const y = Math.random() * s;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x + Math.random() * 32 - 16, y + Math.random() * 8 - 4);
            ctx.stroke();
        }
    }, 7, 7);

    const deckTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#51595c';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 900, 0.13);
        ctx.fillStyle = 'rgba(18, 22, 24, 0.7)';
        ctx.fillRect(0, 0, s, 8);
        ctx.fillRect(0, s - 8, s, 8);
        ctx.strokeStyle = 'rgba(15, 19, 20, 0.62)';
        ctx.lineWidth = 3;
        for (let x = 18; x < s; x += 38) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, s);
            ctx.stroke();
        }
        ctx.fillStyle = 'rgba(214, 160, 57, 0.28)';
        ctx.fillRect(0, s * 0.45, s, 10);
    }, 5, 5);

    const roofTex = canvasTex(512, (ctx, s) => {
        ctx.fillStyle = '#3f4749';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 850, 0.12);
        ctx.strokeStyle = 'rgba(15, 20, 21, 0.66)';
        ctx.lineWidth = 5;
        for (let y = 0; y < s; y += s / 8) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(s, y);
            ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(170, 184, 182, 0.12)';
        ctx.lineWidth = 2;
        for (let x = 0; x < s; x += s / 5) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, s);
            ctx.stroke();
        }
    }, 8, 8);

    const crateTex = canvasTex(256, (ctx, s) => {
        ctx.fillStyle = '#665b49';
        ctx.fillRect(0, 0, s, s);
        noise(ctx, s, 400, 0.18);
        ctx.strokeStyle = 'rgba(27, 22, 17, 0.72)';
        ctx.lineWidth = 9;
        ctx.strokeRect(8, 8, s - 16, s - 16);
        ctx.beginPath();
        ctx.moveTo(14, 14);
        ctx.lineTo(s - 14, s - 14);
        ctx.moveTo(s - 14, 14);
        ctx.lineTo(14, s - 14);
        ctx.stroke();
    }, 2, 2);

    const wallMat = _getStaticMat(wallTex);
    const floorMat = _getStaticMat(floorTex);
    const deckMat = _getStaticMat(deckTex);
    const roofMat = _getStaticMat(roofTex);
    const crateMat = _getStaticMat(crateTex);
    const metalMat = _getStaticMat(metalTex);
    const darkMetalMat = _getColorMat(0x23292b);
    const railMat = _getColorMat(0x9ba3a1);
    const glassMat = new THREE.MeshStandardMaterial({
        color: 0x73939a,
        transparent: true,
        opacity: 0.28,
        roughness: 0.22,
        metalness: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
    });
    const lampMat = new THREE.MeshStandardMaterial({
        color: 0xdde7e5,
        emissive: 0xa8c0c1,
        emissiveIntensity: 1.2,
        roughness: 0.35,
    });

    function addBox(parent, x, y, z, w, h, d, material, options = {}) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        mesh.position.set(x, y + h / 2, z);
        mesh.castShadow = options.castShadow !== false;
        mesh.receiveShadow = options.receiveShadow !== false;
        parent.add(mesh);
        if (options.sight !== false) wallMeshes.push(mesh);
        if (options.collider !== false) {
            colliders.push({
                x0: x - w / 2,
                x1: x + w / 2,
                z0: z - d / 2,
                z1: z + d / 2,
                top: y + h,
                bottom: y,
                minimapKind: options.minimapKind || undefined,
                minimapFloor: options.minimapFloor,
                minimapHidden: !!options.minimapHidden,
                roofCollider: !!options.roofCollider,
            });
        }
        if (options.platform) addPlatform(x, z, w, d, y + h);
        if (options.crate) crateMeshes.push(mesh);
        return mesh;
    }

    function addFloorPlane(parent, x, z, w, d, y, material) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    }

    function addRaisedStairs(parent, cx, cz, direction, width, steps, baseY, height, stepD) {
        const stepH = height / steps;
        for (let i = 0; i < steps; i++) {
            const stepTop = baseY + (steps - i) * stepH;
            const offset = i * stepD + stepD / 2;
            let x = cx;
            let z = cz;
            if (direction === 'N') z -= offset;
            if (direction === 'S') z += offset;
            if (direction === 'E') x += offset;
            if (direction === 'W') x -= offset;
            const alongZ = direction === 'N' || direction === 'S';
            const w = alongZ ? width : stepD;
            const d = alongZ ? stepD : width;
            addBox(parent, x, baseY, z, w, stepTop - baseY, d, deckMat, {
                platform: true,
                minimapKind: 'walkway',
                minimapFloor: 2,
            });
        }
    }

    function addRouteRail(parent, x, z, w, d, baseY, floor) {
        addBox(parent, x, baseY, z, w, 1.05, d, railMat, {
            minimapKind: 'lowCover',
            minimapFloor: floor,
        });
    }

    function addStairSideRails(parent, cx, cz, direction, width, steps, baseY, height, stepD, floor) {
        const stepH = height / steps;
        const alongZ = direction === 'N' || direction === 'S';
        for (let i = 0; i < steps; i++) {
            const stepTop = baseY + (steps - i) * stepH;
            const offset = i * stepD + stepD / 2;
            let x = cx;
            let z = cz;
            if (direction === 'N') z -= offset;
            if (direction === 'S') z += offset;
            if (direction === 'E') x += offset;
            if (direction === 'W') x -= offset;
            for (const side of [-1, 1]) {
                addBox(
                    parent,
                    alongZ ? x + side * (width / 2 - 0.04) : x,
                    stepTop,
                    alongZ ? z : z + side * (width / 2 - 0.04),
                    alongZ ? 0.08 : stepD,
                    0.98,
                    alongZ ? stepD : 0.08,
                    railMat,
                    {
                        collider: true,
                        sight: false,
                        minimapHidden: true,
                        minimapFloor: floor,
                    }
                );
            }
        }
    }

    function addCylinder(parent, x, y, z, radius, height, material, rotation = null, options = {}) {
        const mesh = new THREE.Mesh(
            new THREE.CylinderGeometry(radius, radius, height, 20),
            material
        );
        mesh.position.set(x, y + height / 2, z);
        if (rotation) mesh.rotation.set(rotation.x || 0, rotation.y || 0, rotation.z || 0);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        wallMeshes.push(mesh);
        if (options.collider) {
            colliders.push({
                x0: x - radius,
                x1: x + radius,
                z0: z - radius,
                z1: z + radius,
                top: y + height,
                bottom: y,
                minimapKind: options.minimapKind || 'obstacle',
                minimapFloor: options.minimapFloor ?? 0,
            });
        }
        return mesh;
    }

    function addLampFixture(parent, x, z, floor = 0) {
        const y = floor === 0 ? 12.9 : 13.1;
        addBox(parent, x, y, z, 1.8, 0.18, 0.55, lampMat, {
            collider: false,
            sight: false,
            castShadow: false,
        });
        addBox(parent, x, y - 0.12, z, 0.16, 0.25, 0.16, darkMetalMat, {
            collider: false,
            sight: false,
        });
    }

    registerMap('abandoned_factory', {
        name: '废弃工厂',
        hideGround: true,
        arenaHalf: HALF,
        shadowHalf: 48,
        ambience: {
            background: 0x4d5658,
            fog: 0x4d5658,
            fogNear: 48,
            fogFar: 116,
        },
        spawns: {
            p1: { x: -27, z: 0, yaw: -Math.PI / 2 },
            p2: { x: 27, z: 0, yaw: Math.PI / 2 },
        },

        build(parent) {
            // 完整室内厂房地坪：不再保留外围开放场地。
            addFloorPlane(parent, 0, 0, 76, 68, 0.012, floorMat);

            // 全封闭厂房外壳。内部原有墙体保留，作为生产区隔断。
            for (const z of [-34, 34]) {
                addBox(parent, 0, 0, z, 76, ROOF_Y, 0.72, wallMat, {
                    platform: false,
                    minimapKind: 'wall',
                });
            }
            for (const x of [-38, 38]) {
                addBox(parent, x, 0, 0, 0.72, ROOF_Y, 68, wallMat, {
                    platform: false,
                    minimapKind: 'wall',
                });
            }

            // 出生区导流墙，两个出口，避免出生即被封死。
            for (const side of [-1, 1]) {
                const x = side * 20.5;
                addBox(parent, x, 0, -7.2, 0.45, 2.2, 8.8, wallMat, {
                    minimapKind: 'wall',
                    minimapFloor: 0,
                });
                addBox(parent, x, 0, 7.2, 0.45, 2.2, 8.8, wallMat, {
                    minimapKind: 'wall',
                    minimapFloor: 0,
                });
            }

            // 中央传送线和装配机。
            addBox(parent, 0, 0, 0, 5.2, 1.12, 21, metalMat, {
                platform: true,
                minimapKind: 'obstacle',
                minimapFloor: 0,
            });
            addBox(parent, 0, 1.12, 0, 4.25, 0.22, 19.2, darkMetalMat, {
                collider: false,
                minimapHidden: true,
            });
            for (const [x, z, w, h, d] of [
                [-12, -4, 7, 2.4, 5],
                [12, 4, 7, 2.4, 5],
                [-12, 7, 5, 3.4, 4],
                [12, -7, 5, 3.4, 4],
            ]) {
                addBox(parent, x, 0, z, w, h, d, metalMat, {
                    platform: true,
                    minimapKind: h > 2 ? 'wall' : 'obstacle',
                    minimapFloor: 0,
                });
            }

            // 西北锅炉房。
            addBox(parent, -26, 0, -17, 0.45, 3.5, 10, wallMat, {
                minimapKind: 'wall',
                minimapFloor: 0,
            });
            addBox(parent, -18, 0, -22, 16, 3.5, 0.45, wallMat, {
                minimapKind: 'wall',
                minimapFloor: 0,
            });
            addBox(parent, -18, 0, -12, 16, 3.5, 0.45, wallMat, {
                minimapKind: 'wall',
                minimapFloor: 0,
            });
            addCylinder(parent, -21.1, 0, -18.1, 2.15, 3.8, metalMat, null, {
                collider: true,
                minimapKind: 'obstacle',
                minimapFloor: 0,
            });
            addCylinder(parent, -15.9, 0, -18.4, 1.4, 3.1, darkMetalMat, null, {
                collider: true,
                minimapKind: 'obstacle',
                minimapFloor: 0,
            });
            // 东南控制室，使用不可穿行玻璃窗。
            addBox(parent, 20.4, 0, 17, 0.45, 3.5, 10, wallMat, {
                minimapKind: 'wall',
                minimapFloor: 0,
            });
            addBox(parent, 12.2, 0, 21.4, 16, 3.5, 0.45, wallMat, {
                minimapKind: 'wall',
                minimapFloor: 0,
            });
            addBox(parent, 12.2, 0, 12, 16, 1.1, 0.45, wallMat, {
                minimapKind: 'lowCover',
                minimapFloor: 0,
            });
            addBox(parent, 12.2, 1.1, 12.05, 15.2, 1.75, 0.08, glassMat, {
                minimapKind: 'wall',
                minimapFloor: 0,
                castShadow: false,
            });
            addBox(parent, 13, 0, 18.4, 5.2, 1.1, 1.8, darkMetalMat, {
                minimapKind: 'obstacle',
                minimapFloor: 0,
            });

            // 一楼室内货架、货箱和侧廊掩体。
            const outsideCrates = [
                [-35, -17, 4.5, 1.5, 4.5], [-35, 17, 4.8, 2.1, 4.0],
                [35, -17, 4.8, 2.1, 4.0], [35, 17, 4.5, 1.5, 4.5],
                [-10, 26, 6.5, 1.25, 3.2], [10, -26, 6.5, 1.25, 3.2],
            ];
            for (const [x, z, w, h, d] of outsideCrates) {
                addBox(parent, x, 0, z, w, h, d, crateMat, {
                    platform: true,
                    crate: true,
                    minimapKind: h > 1.6 ? 'obstacle' : 'lowCover',
                    minimapFloor: 0,
                });
            }

            // 二楼环廊与连接桥。
            for (const [x, z, w, d] of [
                [-22, 0, 8.2, 32], [22, 0, 8.2, 32],
                [0, -14, 36, 4.2], [0, 14, 36, 4.2],
            ]) {
                addBox(parent, x, FLOOR_TOP - 0.2, z, w, 0.2, d, deckMat, {
                    platform: true,
                    minimapKind: 'walkway',
                    minimapFloor: 1,
                });
            }

            // 四条上下楼路线，保证 AI 和玩家不必争夺单一楼梯。
            const stepH = FLOOR_TOP / 9;
            addStairs(-22, 16.8, 'S', 4.2, 9, stepH, 0.72);
            addStairs(22, -16.8, 'N', 4.2, 9, stepH, 0.72);
            addStairSideRails(parent, -22, 16.8, 'S', 4.2, 9, 0, FLOOR_TOP, 0.72, 1);
            addStairSideRails(parent, 22, -16.8, 'N', 4.2, 9, 0, FLOOR_TOP, 0.72, 1);

            // 二楼环廊两侧连续护栏，只在楼梯入口留通行口。
            addRouteRail(parent, -26.05, 0, 0.1, 32.2, FLOOR_TOP, 1);
            addRouteRail(parent, 26.05, 0, 0.1, 32.2, FLOOR_TOP, 1);
            addRouteRail(parent, -3.1, -16.05, 46, 0.1, FLOOR_TOP, 1);
            addRouteRail(parent, 25.1, -16.05, 2, 0.1, FLOOR_TOP, 1);
            addRouteRail(parent, -25.1, 16.05, 2, 0.1, FLOOR_TOP, 1);
            addRouteRail(parent, 3.1, 16.05, 46, 0.1, FLOOR_TOP, 1);
            addRouteRail(parent, -17.95, 0, 0.1, 23.9, FLOOR_TOP, 1);
            addRouteRail(parent, 17.95, 0, 0.1, 23.9, FLOOR_TOP, 1);
            addRouteRail(parent, 0, -11.95, 35.9, 0.1, FLOOR_TOP, 1);
            addRouteRail(parent, 0, 11.95, 35.9, 0.1, FLOOR_TOP, 1);

            // 三楼井字形通道一直延伸到厂房四面墙。
            addBox(parent, -7.5, THIRD_FLOOR_TOP - 0.2, 0, 3.2, 0.2, 67.8, deckMat, {
                platform: true,
                minimapKind: 'walkway',
                minimapFloor: 2,
            });
            addBox(parent, 7.5, THIRD_FLOOR_TOP - 0.2, 0, 3.2, 0.2, 67.8, deckMat, {
                platform: true,
                minimapKind: 'walkway',
                minimapFloor: 2,
            });
            for (const z of [-6, 6]) {
                for (const [x, w] of [[-23.5, 28.8], [0, 11.8], [23.5, 28.8]]) {
                    addBox(parent, x, THIRD_FLOOR_TOP - 0.2, z, w, 0.2, 3.2, deckMat, {
                        platform: true,
                        minimapKind: 'walkway',
                        minimapFloor: 2,
                    });
                }
            }

            // 三楼井字通道两侧护栏。交叉口和楼梯口保留通行开口。
            for (const x of [-7.5, 7.5]) {
                for (const side of [-1, 1]) {
                    const railX = x + side * 1.55;
                    addRouteRail(parent, railX, -20.75, 0.1, 26.2, THIRD_FLOOR_TOP, 2);
                    addRouteRail(parent, railX, 0, 0.1, 8.7, THIRD_FLOOR_TOP, 2);
                    addRouteRail(parent, railX, 20.75, 0.1, 26.2, THIRD_FLOOR_TOP, 2);
                }
            }
            for (const z of [-6, 6]) {
                for (const side of [-1, 1]) {
                    const railZ = z + side * 1.55;
                    if (z === -6 && side < 0) {
                        addRouteRail(parent, -23.5, railZ, 28.7, 0.1, THIRD_FLOOR_TOP, 2);
                        addRouteRail(parent, 0, railZ, 11.7, 0.1, THIRD_FLOOR_TOP, 2);
                        addRouteRail(parent, 15.75, railZ, 13.2, 0.1, THIRD_FLOOR_TOP, 2);
                        addRouteRail(parent, 31.15, railZ, 13.4, 0.1, THIRD_FLOOR_TOP, 2);
                    } else if (z === 6 && side > 0) {
                        addRouteRail(parent, -31.15, railZ, 13.4, 0.1, THIRD_FLOOR_TOP, 2);
                        addRouteRail(parent, -15.75, railZ, 13.2, 0.1, THIRD_FLOOR_TOP, 2);
                        addRouteRail(parent, 0, railZ, 11.7, 0.1, THIRD_FLOOR_TOP, 2);
                        addRouteRail(parent, 23.5, railZ, 28.7, 0.1, THIRD_FLOOR_TOP, 2);
                    } else {
                        addRouteRail(parent, -23.5, railZ, 28.7, 0.1, THIRD_FLOOR_TOP, 2);
                        addRouteRail(parent, 0, railZ, 11.7, 0.1, THIRD_FLOOR_TOP, 2);
                        addRouteRail(parent, 23.5, railZ, 28.7, 0.1, THIRD_FLOOR_TOP, 2);
                    }
                }
            }

            // 西、东两侧窄楼梯上三楼，楼梯两侧同样带护栏。
            const thirdRise = THIRD_FLOOR_TOP - FLOOR_TOP;
            addRaisedStairs(parent, -23.4, 8.8, 'S', 1.8, 12, FLOOR_TOP, thirdRise, 0.55);
            addRaisedStairs(parent, 23.4, -8.8, 'N', 1.8, 12, FLOOR_TOP, thirdRise, 0.55);
            addStairSideRails(parent, -23.4, 8.8, 'S', 1.8, 12, FLOOR_TOP, thirdRise, 0.55, 2);
            addStairSideRails(parent, 23.4, -8.8, 'N', 1.8, 12, FLOOR_TOP, thirdRise, 0.55, 2);
            addBox(parent, -23.4, THIRD_FLOOR_TOP - 0.2, 8.2, 2.0, 0.2, 1.2, deckMat, {
                platform: true,
                minimapKind: 'walkway',
                minimapFloor: 2,
            });
            addBox(parent, 23.4, THIRD_FLOOR_TOP - 0.2, -8.2, 2.0, 0.2, 1.2, deckMat, {
                platform: true,
                minimapKind: 'walkway',
                minimapFloor: 2,
            });
            addRouteRail(parent, -24.4, 8.2, 0.1, 1.2, THIRD_FLOOR_TOP, 2);
            addRouteRail(parent, -22.4, 8.2, 0.1, 1.2, THIRD_FLOOR_TOP, 2);
            addRouteRail(parent, 24.4, -8.2, 0.1, 1.2, THIRD_FLOOR_TOP, 2);
            addRouteRail(parent, 22.4, -8.2, 0.1, 1.2, THIRD_FLOOR_TOP, 2);

            // 完整、平整的厂房屋顶。
            for (const x of [-19, 19]) {
                for (const z of [-17, 17]) {
                    addBox(parent, x, ROOF_Y, z, 37.8, 0.32, 33.8, roofMat, {
                        platform: false,
                        minimapHidden: true,
                        roofCollider: true,
                        castShadow: false,
                    });
                }
            }

            // 简洁冷白工业灯具。
            for (const [x, z, floor] of [
                [-22, -9, 1], [22, 9, 1],
                [-12, -17, 0], [12, 17, 0],
            ]) {
                addLampFixture(parent, x, z, floor);
            }
        },
    });
})();
