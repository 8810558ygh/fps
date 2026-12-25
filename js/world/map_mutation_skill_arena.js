// ===== js/world/map_mutation_skill_arena.js – 决斗通牒隐藏场地 =====
(function () {
    'use strict';

    const floorMat = _getColorMat(0x48535d);
    const floorInnerMat = _getColorMat(0x596773);
    const lineMat = _getColorMat(0x9fb4c3);
    const wallMat = _getColorMat(0x6f8596);

    const WALL_WIDTH = 5;
    const WALL_HEIGHT = 5;
    const WALL_DEPTH = 5;
    const PLAYER_GAP = 0.92;
    const WALL_FORWARD_Z = 11;

    let temporaryWalls = [];

    function addFlatBox(parent, x, y, z, w, h, d, material) {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        mesh.position.set(x, y + h / 2, z);
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    }

    function addTemporaryWall(parent, x, z, label) {
        const group = new THREE.Group();
        group.position.set(x, 0, z);
        group.userData.noBatch = true;
        parent.add(group);

        const body = new THREE.Mesh(
            new THREE.BoxGeometry(WALL_WIDTH, WALL_HEIGHT, WALL_DEPTH),
            wallMat
        );
        body.position.y = WALL_HEIGHT / 2;
        body.castShadow = true;
        body.receiveShadow = true;
        body.userData.noBatch = true;
        body.userData.mutationSkillArenaWall = true;
        group.add(body);

        const collider = {
            x0: x - WALL_WIDTH / 2,
            x1: x + WALL_WIDTH / 2,
            z0: z - WALL_DEPTH / 2,
            z1: z + WALL_DEPTH / 2,
            top: WALL_HEIGHT,
            bottom: 0,
            mutationSkillArenaWall: true,
        };
        colliders.push(collider);
        wallMeshes.push(body);
        temporaryWalls.push({ group, body, collider, label });
    }

    function clearTemporaryWalls() {
        let removedAny = false;
        for (const entry of temporaryWalls) {
            entry.group.visible = false;
            const bodyIndex = wallMeshes.indexOf(entry.body);
            if (bodyIndex >= 0) {
                wallMeshes.splice(bodyIndex, 1);
                removedAny = true;
            }
            const colliderIndex = colliders.indexOf(entry.collider);
            if (colliderIndex >= 0) {
                colliders.splice(colliderIndex, 1);
                removedAny = true;
            }
        }
        temporaryWalls = [];
        if (removedAny) {
            window.markShotTargetsDirty?.();
            window.refreshMinimap?.();
            if (window.PHYSICS?.isReady?.()) {
                try { window.PHYSICS.rebuildStaticBodies(); } catch {}
            }
        }
        return removedAny;
    }

    window.MUTATION_SKILL_ARENA_clearWalls = clearTemporaryWalls;
    window.MUTATION_SKILL_ARENA_wallCount = () => temporaryWalls.length;
    window.MUTATION_SKILL_ARENA_resetWalls = () => {
        temporaryWalls = [];
    };

    registerMap('mutation_skill_arena', {
        name: '决斗通牒竞技场',
        hidden: true,
        hideGround: true,
        arenaHalf: 25,
        shadowHalf: 45,
        ambience: {
            background: 0x18222b,
            fog: 0x18222b,
            fogNear: 42,
            fogFar: 118,
        },
        spawns: {
            p1: { x: 0, z: 18, yaw: 0 },
            p2: { x: 0, z: -18, yaw: Math.PI },
        },
        build(parent) {
            temporaryWalls = [];
            addFlatBox(parent, 0, -0.24, 0, 50, 0.24, 50, floorMat);
            addFlatBox(parent, 0, -0.02, 0, 49.2, 0.02, 49.2, floorInnerMat);

            // 中央轴线上的细线只用于确认双方与墙的对称关系，不参与碰撞。
            addFlatBox(parent, 0, 0.006, 0, 0.035, 0.012, 42, lineMat).receiveShadow = false;
            addFlatBox(parent, 0, 0.006, WALL_FORWARD_Z, 10.92, 0.012, 0.035, lineMat).receiveShadow = false;
            addFlatBox(parent, 0, 0.006, -WALL_FORWARD_Z, 5, 0.012, 0.035, lineMat).receiveShadow = false;

            const offset = (WALL_WIDTH + PLAYER_GAP) / 2;
            addTemporaryWall(parent, -offset, WALL_FORWARD_Z, 'actor-left');
            addTemporaryWall(parent, offset, WALL_FORWARD_Z, 'actor-right');
            addTemporaryWall(parent, 0, -WALL_FORWARD_Z, 'target-front');
        },
    });
})();
