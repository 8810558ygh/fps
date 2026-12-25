// ===== js/survival/zombies/zombie_special_models.js – 特殊僵尸独立模型 =====
(function () {
    'use strict';
    if (typeof THREE === 'undefined') return;

    const PIXEL_SCALE = 1.8 / 32;
    const geometryCache = new Map();
    const materials = {
        leaperSkin: new THREE.MeshLambertMaterial({ color: 0xb89e44 }),
        leaperCloth: new THREE.MeshLambertMaterial({ color: 0x5d562d }),
        leaperBone: new THREE.MeshLambertMaterial({ color: 0xe0d17c }),
        armorSteel: new THREE.MeshLambertMaterial({ color: 0x8298a8 }),
        armorDark: new THREE.MeshLambertMaterial({ color: 0x3a444d }),
        armorGlow: new THREE.MeshLambertMaterial({
            color: 0x8edbff,
            emissive: 0x226a96,
            emissiveIntensity: 0.8,
        }),
        splitterSkin: new THREE.MeshLambertMaterial({ color: 0x728d45 }),
        splitterSac: new THREE.MeshLambertMaterial({
            color: 0x7fd85f,
            emissive: 0x1d6824,
            emissiveIntensity: 0.75,
        }),
        splitterCore: new THREE.MeshLambertMaterial({
            color: 0xd2ff7a,
            emissive: 0x609f28,
            emissiveIntensity: 0.95,
        }),
        summonerSkin: new THREE.MeshLambertMaterial({ color: 0x866a4a }),
        summonerRobe: new THREE.MeshLambertMaterial({ color: 0x6f3829 }),
        summonerTrim: new THREE.MeshLambertMaterial({ color: 0xd1854d }),
        summonerBone: new THREE.MeshLambertMaterial({ color: 0xded0ae }),
        summonerEmber: new THREE.MeshLambertMaterial({
            color: 0xffb45a,
            emissive: 0xd95e18,
            emissiveIntensity: 1.0,
        }),
    };

    function geometry(key, factory) {
        if (!geometryCache.has(key)) geometryCache.set(key, factory());
        return geometryCache.get(key);
    }

    function boxGeo(w, h, d) {
        return geometry(`box:${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d));
    }

    function sphereGeo(radius, width = 10, height = 8) {
        return geometry(
            `sphere:${radius}:${width}:${height}`,
            () => new THREE.SphereGeometry(radius, width, height)
        );
    }

    function coneGeo(radius, height, sides = 5) {
        return geometry(
            `cone:${radius}:${height}:${sides}`,
            () => new THREE.ConeGeometry(radius, height, sides)
        );
    }

    function cylinderGeo(rt, rb, height, sides = 7) {
        return geometry(
            `cyl:${rt}:${rb}:${height}:${sides}`,
            () => new THREE.CylinderGeometry(rt, rb, height, sides)
        );
    }

    function mesh(geo, material, x, y, z, rx = 0, ry = 0, rz = 0) {
        const object = new THREE.Mesh(geo, material);
        object.position.set(x, y, z);
        object.rotation.set(rx, ry, rz);
        object.castShadow = false;
        object.receiveShadow = true;
        return object;
    }

    function group(parent, x = 0, y = 0, z = 0) {
        const object = new THREE.Group();
        object.position.set(x, y, z);
        parent.add(object);
        return object;
    }

    function createModel(options) {
        const wrapper = new THREE.Group();
        const inner = new THREE.Group();
        inner.scale.setScalar(PIXEL_SCALE);
        inner.rotation.y = Math.PI;
        wrapper.add(inner);

        const headPivot = group(inner, 0, options.headY, 0);
        const head = mesh(
            boxGeo(options.head[0], options.head[1], options.head[2]),
            options.headMaterial,
            0, 0, 0
        );
        head.userData.part = 'zombie_head';
        headPivot.add(head);

        const body = mesh(
            boxGeo(options.body[0], options.body[1], options.body[2]),
            options.bodyMaterial,
            0, options.bodyY, 0
        );
        body.userData.part = 'zombie_body';
        inner.add(body);

        const armRPivot = group(inner, -options.shoulderX, options.shoulderY, 0);
        const armR = mesh(
            boxGeo(options.arm[0], options.arm[1], options.arm[2]),
            options.armMaterial,
            0, -options.arm[1] * 0.5, 0
        );
        armR.userData.part = 'zombie_body';
        armRPivot.add(armR);

        const armLPivot = group(inner, options.shoulderX, options.shoulderY, 0);
        const armL = mesh(
            boxGeo(options.arm[0], options.arm[1], options.arm[2]),
            options.armMaterial,
            0, -options.arm[1] * 0.5, 0
        );
        armL.userData.part = 'zombie_body';
        armLPivot.add(armL);

        const legRPivot = group(inner, -options.legGap, options.legY, 0);
        const legR = mesh(
            boxGeo(options.leg[0], options.leg[1], options.leg[2]),
            options.legMaterial,
            0, -options.leg[1] * 0.5, 0
        );
        legR.userData.part = 'zombie_leg';
        legRPivot.add(legR);

        const legLPivot = group(inner, options.legGap, options.legY, 0);
        const legL = mesh(
            boxGeo(options.leg[0], options.leg[1], options.leg[2]),
            options.legMaterial,
            0, -options.leg[1] * 0.5, 0
        );
        legL.userData.part = 'zombie_leg';
        legLPivot.add(legL);

        const api = {
            inner,
            headPivot,
            armRPivot,
            armLPivot,
            add(parent, geo, material, x, y, z, rx, ry, rz) {
                const object = mesh(geo, material, x, y, z, rx, ry, rz);
                parent.add(object);
                return object;
            },
        };
        options.decorate?.(api);

        return {
            group: wrapper,
            inner,
            body,
            head,
            armL,
            armR,
            legL,
            legR,
            pivots: {
                head: headPivot,
                armL: armLPivot,
                armR: armRPivot,
                legL: legLPivot,
                legR: legRPivot,
            },
        };
    }

    function buildLeaper() {
        return createModel({
            head: [5.8, 6.4, 6.0],
            headY: 24.0,
            body: [6.2, 11.0, 3.4],
            bodyY: 18.4,
            arm: [2.8, 17.0, 2.8],
            leg: [3.3, 12.0, 3.6],
            shoulderX: 4.55,
            shoulderY: 22.0,
            legGap: 1.8,
            legY: 12.0,
            headMaterial: materials.leaperSkin,
            bodyMaterial: materials.leaperCloth,
            armMaterial: materials.leaperSkin,
            legMaterial: materials.leaperCloth,
            decorate({ inner, armRPivot, armLPivot, add }) {
                add(inner, boxGeo(6.8, 2.0, 2.2), materials.leaperCloth, 0, 21.0, -1.25);
                for (const [x, y, z, scale] of [
                    [0, 21.7, -2.9, 1.0],
                    [-2.0, 18.4, -2.65, 0.82],
                    [2.0, 18.4, -2.65, 0.82],
                    [0, 15.0, -2.5, 0.72],
                ]) {
                    const spike = add(
                        inner, coneGeo(1.25, 4.8), materials.leaperBone,
                        x, y, z, -Math.PI / 2, 0, 0
                    );
                    spike.scale.setScalar(scale);
                }
                for (const [pivot, side] of [[armRPivot, -1], [armLPivot, 1]]) {
                    add(pivot, boxGeo(1.65, 6.2, 1.65), materials.leaperBone, side * 0.2, -15.3, 0.75);
                    add(pivot, coneGeo(0.95, 4.0), materials.leaperBone, side * 0.2, -19.2, 1.3, 0.16, 0, 0);
                }
            },
        });
    }

    function buildArmored() {
        return createModel({
            head: [7.2, 6.9, 7.0],
            headY: 24.0,
            body: [9.0, 12.0, 5.0],
            bodyY: 18.0,
            arm: [4.5, 11.0, 4.5],
            leg: [4.8, 11.0, 5.0],
            shoulderX: 6.25,
            shoulderY: 22.0,
            legGap: 2.35,
            legY: 11.0,
            headMaterial: materials.armorSteel,
            bodyMaterial: materials.armorSteel,
            armMaterial: materials.armorSteel,
            legMaterial: materials.armorDark,
            decorate({ inner, headPivot, armRPivot, armLPivot, add }) {
                add(inner, boxGeo(7.8, 7.3, 1.1), materials.armorDark, 0, 18.0, 2.9);
                add(inner, boxGeo(0.9, 8.2, 0.8), materials.armorSteel, 0, 18.0, 3.55);
                add(inner, boxGeo(8.1, 2.0, 1.1), materials.armorSteel, 0, 12.1, 2.7);
                for (const pivot of [armRPivot, armLPivot]) {
                    add(pivot, boxGeo(5.5, 2.35, 5.25), materials.armorSteel, 0, -1.15, 0);
                    add(pivot, boxGeo(5.85, 0.65, 5.55), materials.armorDark, 0, -2.35, 0);
                }
                add(headPivot, boxGeo(7.35, 2.1, 7.15), materials.armorDark, 0, 2.2, 0);
                add(headPivot, boxGeo(5.75, 1.15, 0.65), materials.armorGlow, 0, 0.8, 3.42);
                add(headPivot, boxGeo(6.0, 3.5, 0.75), materials.armorSteel, 0, -1.45, 3.15);
                add(headPivot, boxGeo(0.85, 3.45, 0.9), materials.armorDark, 0, -1.45, 3.55);
                add(armLPivot, boxGeo(6.1, 11.4, 1.0), materials.armorSteel, 1.35, -6.4, 2.9, 0, -0.05, 0);
                add(armLPivot, boxGeo(0.95, 10.7, 1.15), materials.armorDark, 1.35, -6.4, 3.3, 0, -0.05, 0);
                for (const y of [-2.7, -6.4, -10.1]) {
                    add(armLPivot, boxGeo(4.9, 0.65, 1.25), materials.armorDark, 1.35, y, 3.32, 0, -0.05, 0);
                }
            },
        });
    }

    function buildSplitter() {
        return createModel({
            head: [6.2, 5.8, 6.2],
            headY: 24.0,
            body: [10.4, 13.2, 7.0],
            bodyY: 17.8,
            arm: [4.5, 11.2, 4.6],
            leg: [5.2, 10.4, 5.6],
            shoulderX: 7.15,
            shoulderY: 21.4,
            legGap: 2.75,
            legY: 10.4,
            headMaterial: materials.splitterSkin,
            bodyMaterial: materials.splitterSkin,
            armMaterial: materials.splitterSkin,
            legMaterial: materials.splitterSkin,
            decorate({ inner, add }) {
                add(inner, sphereGeo(2.9, 12, 9), materials.splitterSac, 0, 21.0, -3.4);
                add(inner, sphereGeo(2.45, 10, 8), materials.splitterSac, -3.15, 18.4, -3.0);
                add(inner, sphereGeo(2.45, 10, 8), materials.splitterSac, 3.15, 18.4, -3.0);
                add(inner, sphereGeo(2.7, 12, 9), materials.splitterSac, 0, 14.3, 3.5);
                add(inner, sphereGeo(1.1, 9, 7), materials.splitterCore, 0, 21.35, -5.2);
                add(inner, sphereGeo(1.0, 9, 7), materials.splitterCore, -3.55, 18.65, -4.65);
                add(inner, sphereGeo(1.0, 9, 7), materials.splitterCore, 3.55, 18.65, -4.65);
                add(inner, sphereGeo(1.05, 9, 7), materials.splitterCore, 0, 14.15, 5.25);
                add(inner, boxGeo(0.85, 6.2, 0.8), materials.splitterCore, 0, 17.0, 3.75);
            },
        });
    }

    function buildSummoner() {
        return createModel({
            head: [6.4, 7.0, 6.4],
            headY: 24.0,
            body: [6.8, 13.0, 4.2],
            bodyY: 17.8,
            arm: [3.3, 12.0, 3.4],
            leg: [3.4, 12.0, 3.6],
            shoulderX: 5.15,
            shoulderY: 22.1,
            legGap: 1.9,
            legY: 12.0,
            headMaterial: materials.summonerSkin,
            bodyMaterial: materials.summonerRobe,
            armMaterial: materials.summonerSkin,
            legMaterial: materials.summonerRobe,
            decorate({ inner, headPivot, armRPivot, add }) {
                add(inner, boxGeo(8.8, 2.0, 4.8), materials.summonerTrim, 0, 23.0, -0.4);
                add(inner, boxGeo(8.2, 12.5, 1.0), materials.summonerRobe, 0, 16.0, -2.65);
                add(inner, boxGeo(1.8, 10.0, 1.15), materials.summonerTrim, -3.7, 15.5, -2.35);
                add(inner, boxGeo(1.8, 10.0, 1.15), materials.summonerTrim, 3.7, 15.5, -2.35);
                add(inner, boxGeo(1.0, 9.0, 1.0), materials.summonerTrim, 0, 10.3, -2.55);
                add(headPivot, coneGeo(1.25, 5.0), materials.summonerBone, -3.1, 5.6, 0.3, 0.1, 0, 0.34);
                add(headPivot, coneGeo(1.25, 5.0), materials.summonerBone, 3.1, 5.6, 0.3, 0.1, 0, -0.34);
                add(headPivot, boxGeo(5.7, 1.05, 0.65), materials.summonerTrim, 0, 3.9, 3.35);
                add(armRPivot, cylinderGeo(0.68, 0.82, 17.0), materials.summonerBone, -2.6, -6.5, 2.2, 0, 0, 0.08);
                add(armRPivot, boxGeo(2.1, 0.7, 2.1), materials.summonerTrim, -2.6, -11.3, 2.2, 0, 0, 0.08);
                add(armRPivot, sphereGeo(1.4, 10, 8), materials.summonerEmber, -2.6, -14.4, 2.2);
                add(headPivot, boxGeo(1.1, 1.0, 0.8), materials.summonerEmber, -1.5, 1.5, 3.45);
                add(headPivot, boxGeo(1.1, 1.0, 0.8), materials.summonerEmber, 1.5, 1.5, 3.45);
            },
        });
    }

    const builders = {
        leaper: buildLeaper,
        armored: buildArmored,
        splitter: buildSplitter,
        summoner: buildSummoner,
    };

    function build(type) {
        return builders[type]?.() || null;
    }

    function preload() {
        if (typeof scene === 'undefined' || !scene
            || typeof renderer === 'undefined' || !renderer
            || typeof p1 === 'undefined' || !p1?.cam) return false;
        const groups = [];
        let index = 0;
        for (const type of Object.keys(builders)) {
            const parts = build(type);
            if (!parts?.group) continue;
            parts.group.position.set((index - 1.5) * 2.1, 54.5, 0);
            parts.group.visible = true;
            scene.add(parts.group);
            groups.push(parts.group);
            index++;
        }
        scene.updateMatrixWorld(true);
        try { renderer.compile?.(scene, p1.cam); } catch {}
        try { renderer.render(scene, p1.cam); } catch {}
        for (const object of groups) scene.remove(object);
        return true;
    }

    window.ZOMBIE_MODEL_SPECIAL = { build, preload };
})();
