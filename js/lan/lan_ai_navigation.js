// ===== js/lan/lan_ai_navigation.js – 局域网 AI 导航网格 =====
(function () {
    'use strict';

    const GRAPH_CACHE = new Map();
    const MANOR_FLOOR_HEIGHT = 4.3;
    const NAV_CLEARANCE = 0.52;

    const MANOR_NODES = [
        ['b_spawn', 0, 0, 32],
        ['b_gate', 0, 0, 26.5],
        ['b_court', 0, 0, 19.5],
        ['b_hall_s', 0, 0, 12.2],
        ['b_hall_c', 0, 0, 4.8],
        ['b_hall_mid', 0, 0, 1.0],
        ['b_hall_n', 0, 0, -4.5],
        ['b_tower_door', 0, 0, -10.5],
        ['b_tower_c', 0, 0, -17],
        ['b_tower_n', 0, 0, -20],
        ['b_west_door', -9.2, 0, 0],
        ['b_kitchen', -17, 0, 1],
        ['b_kitchen_n', -18, 0, -5.4],
        ['b_kitchen_s', -18, 0, 7.5],
        ['b_chapel', -18, 0, -12],
        ['b_east_door', 9.2, 0, 0],
        ['b_solar', 17, 0, 1],
        ['b_solar_n', 17, 0, -6],
        ['b_solar_s', 17, 0, 8],
        ['b_stair_west0', -8.5, 0, 13.4],
        ['b_stair_west1', -8.5, 2.15, 8.7],
        ['b_stair_west2', -8.5, 4.3, 3.95],
        ['b_stair_center0', 4.9, 0, -0.1],
        ['b_stair_center1', 4.9, 2.15, 3.9],
        ['b_stair_center2', 4.9, 4.3, 7.7],
        ['b_stair_b0', 17.5, 0, 10.8],
        ['b_stair_b1', 17.5, 2.15, 6.1],
        ['b_stair_b2', 17.5, 4.3, 1.4],

        ['f2_gallery_w', -8.5, 4.3, 1.8],
        ['f2_gallery_s', 0, 4.3, 11.5],
        ['f2_gallery_n', 0, 4.3, -7],
        ['f2_gallery_e', 8.5, 4.3, 2],
        ['f2_west', -17, 4.3, 1],
        ['f2_west_n', -20, 4.3, -4],
        ['f2_east', 17, 4.3, 1],
        ['f2_east_n', 14, 4.3, -5],
        ['f2_east_s', 14, 4.3, 7],
        ['f2_tower', 0, 4.3, -16],
        ['f2_stair_c0', 21, 4.3, 2.8],
        ['f2_stair_c1', 21, 6.45, -1.45],
        ['f2_stair_c2', 21, 8.6, -5.7],
        ['f2_stair_d0', -18.5, 4.3, 8.8],
        ['f2_stair_d1', -18.5, 6.45, 4.55],
        ['f2_stair_d2', -18.5, 8.6, 0.3],

        ['f3_west', -17, 8.6, 1],
        ['f3_west_n', -20, 8.6, -4],
        ['f3_east', 14, 8.6, 1],
        ['f3_east_n', 14, 8.6, -5],
        ['f3_tower', 0, 8.6, -16],
        ['f3_bridge_w', -8, 8.6, -7],
        ['f3_bridge_e', 8, 8.6, -7],
        ['r_spawn', 0, 0, -26],
        ['r_gate', 0, 0, -23],
    ].map(([id, x, y, z]) => ({
        id,
        x,
        y,
        z,
        floor: y >= 6.3 ? 2 : (y >= 2.1 ? 1 : 0),
        passable: true,
        neighbors: [],
    }));

    const MANOR_EDGES = [
        ['b_spawn', 'b_gate'], ['b_gate', 'b_court'], ['b_court', 'b_hall_s'],
        ['b_hall_s', 'b_hall_c'], ['b_hall_s', 'b_stair_west0'],
        ['b_hall_c', 'b_hall_mid'], ['b_hall_mid', 'b_hall_n'],
        ['b_hall_mid', 'b_stair_center0'],
        ['b_hall_n', 'b_tower_door'],
        ['b_tower_door', 'b_tower_c'], ['b_tower_c', 'b_tower_n'],
        ['b_tower_n', 'r_gate'], ['r_gate', 'r_spawn'],
        ['b_hall_c', 'b_west_door'], ['b_west_door', 'b_kitchen'],
        ['b_kitchen', 'b_kitchen_n'], ['b_kitchen', 'b_kitchen_s'],
        ['b_kitchen_n', 'b_chapel'], ['b_hall_c', 'b_east_door'],
        ['b_east_door', 'b_solar'], ['b_solar', 'b_solar_n'],
        ['b_solar', 'b_solar_s'], ['b_solar_s', 'b_stair_b0'],
        ['b_stair_west0', 'b_stair_west1'],
        ['b_stair_west1', 'b_stair_west2'],
        ['b_stair_center0', 'b_stair_center1'],
        ['b_stair_center1', 'b_stair_center2'],
        ['b_stair_b0', 'b_stair_b1'], ['b_stair_b1', 'b_stair_b2'],

        ['b_stair_west2', 'f2_gallery_w'],
        ['b_stair_center2', 'f2_gallery_e'], ['b_stair_b2', 'f2_east'],
        ['f2_gallery_w', 'f2_gallery_s'], ['f2_gallery_w', 'f2_gallery_n'],
        ['f2_gallery_s', 'f2_gallery_e'], ['f2_gallery_e', 'f2_gallery_n'],
        ['f2_gallery_w', 'f2_west'], ['f2_west', 'f2_west_n'],
        ['f2_gallery_e', 'f2_east'], ['f2_east', 'f2_east_n'],
        ['f2_east', 'f2_east_s'], ['f2_gallery_n', 'f2_tower'],
        ['f2_east', 'f2_stair_c0'], ['f2_stair_c0', 'f2_stair_c1'],
        ['f2_stair_c1', 'f2_stair_c2'], ['f2_west', 'f2_stair_d0'],
        ['f2_stair_d0', 'f2_stair_d1'], ['f2_stair_d1', 'f2_stair_d2'],

        ['f2_stair_c2', 'f3_east_n'], ['f2_stair_d2', 'f3_west'],
        ['f3_east_n', 'f3_east'], ['f3_west', 'f3_west_n'],
        ['f3_east_n', 'f3_bridge_e'], ['f3_west_n', 'f3_bridge_w'],
        ['f3_bridge_e', 'f3_tower'], ['f3_bridge_w', 'f3_tower'],
    ];

    function buildManorGraph() {
        const indexById = new Map();
        for (let i = 0; i < MANOR_NODES.length; i++) {
            const node = MANOR_NODES[i];
            node.neighbors = [];
            indexById.set(node.id, i);
        }
        for (const [a, b] of MANOR_EDGES) {
            const ai = indexById.get(a);
            const bi = indexById.get(b);
            if (ai == null || bi == null) continue;
            MANOR_NODES[ai].neighbors.push(bi);
            MANOR_NODES[bi].neighbors.push(ai);
        }
        return {
            mapId: 'medieval_manor',
            nodes: MANOR_NODES,
            indexById,
            colliderCount: 0,
            manor: true,
        };
    }

    function _manorGraph() {
        let graph = GRAPH_CACHE.get('medieval_manor');
        if (!graph) {
            graph = buildManorGraph();
            GRAPH_CACHE.set('medieval_manor', graph);
        }
        return graph;
    }

    function _nearestManorNode(graph, x, y, z) {
        let best = -1;
        let bestD2 = Infinity;
        const py = Number(y) || 0;
        for (let i = 0; i < graph.nodes.length; i++) {
            const node = graph.nodes[i];
            const dx = node.x - x;
            const dy = (node.y - py) * 2.4;
            const dz = node.z - z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < bestD2) {
                bestD2 = d2;
                best = i;
            }
        }
        return best;
    }

    function _manorFloorAt(y) {
        const value = Number(y) || 0;
        if (value >= 6.3) return 2;
        if (value >= 2.1) return 1;
        return 0;
    }

    function _manorFloorY(floor) {
        return Math.max(0, floor) * MANOR_FLOOR_HEIGHT;
    }

    function _blockedOnManorFloor(x, z, floor, padding = NAV_CLEARANCE) {
        const feet = _manorFloorY(floor);
        for (const box of colliders) {
            if (x < box.x0 - padding || x > box.x1 + padding) continue;
            if (z < box.z0 - padding || z > box.z1 + padding) continue;
            if (box.minimapHidden) continue;
            if (Number.isFinite(box.minimapFloor) && box.minimapFloor !== floor) continue;
            const bottom = Number(box.bottom) || 0;
            const top = Number(box.top) || 0;
            if (top <= feet + 0.12 || bottom >= feet + 1.85) continue;
            return true;
        }
        return false;
    }

    function _manorLineClear(ax, az, bx, bz, floor, padding = NAV_CLEARANCE) {
        const dx = bx - ax;
        const dz = bz - az;
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.45));
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            if (_blockedOnManorFloor(ax + dx * t, az + dz * t, floor, padding)) {
                return false;
            }
        }
        return true;
    }

    function _mapId() {
        return typeof getCurrentMapId === 'function'
            ? getCurrentMapId() || 'battlefield'
            : 'battlefield';
    }

    function _bounds(mapId) {
        if (mapId === 'indoor_complex') {
            return { minX: -42, maxX: 42, minZ: -34, maxZ: 34, step: 2.5 };
        }
        if (mapId === 'medieval_manor') {
            return { minX: -46, maxX: 46, minZ: -36, maxZ: 36, step: 2 };
        }
        if (mapId === 'desert') {
            return { minX: -55, maxX: 55, minZ: -55, maxZ: 55, step: 5 };
        }
        return { minX: -24, maxX: 24, minZ: -24, maxZ: 24, step: 2.5 };
    }

    function _blocked(x, z, padding = NAV_CLEARANCE) {
        if (typeof colliders === 'undefined') return false;
        for (const box of colliders) {
            if (x < box.x0 - padding || x > box.x1 + padding) continue;
            if (z < box.z0 - padding || z > box.z1 + padding) continue;
            if ((box.bottom || 0) > 1.1 || (box.top || 0) < 0.42) continue;
            return true;
        }
        return false;
    }

    function isWalkable(x, z, padding = NAV_CLEARANCE, y = 0) {
        if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
        const mapId = _mapId();
        const def = _bounds(mapId);
        if (x < def.minX || x > def.maxX || z < def.minZ || z > def.maxZ) return false;
        if (mapId === 'medieval_manor') {
            const graph = _manorGraph();
            const nodeId = _nearestManorNode(graph, x, y, z);
            const node = nodeId >= 0 ? graph.nodes[nodeId] : null;
            if (!node) return false;
            const floor = _manorFloorAt(y);
            if (node.floor !== floor) return false;
            return Math.hypot(node.x - x, node.z - z) <= 2.8
                && !_blockedOnManorFloor(x, z, floor, padding);
        }
        return !_blocked(x, z, padding);
    }

    function _ground(x, z) {
        return typeof terrainGroundAt === 'function' ? terrainGroundAt(x, z) : 0;
    }

    function _lineClear(ax, az, bx, bz, padding = NAV_CLEARANCE) {
        const dx = bx - ax;
        const dz = bz - az;
        const length = Math.hypot(dx, dz);
        const steps = Math.max(1, Math.ceil(length / 0.45));
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            if (_blocked(ax + dx * t, az + dz * t, padding)) return false;
        }
        return true;
    }

    class MinHeap {
        constructor() {
            this.items = [];
        }

        push(node) {
            const items = this.items;
            items.push(node);
            let i = items.length - 1;
            while (i > 0) {
                const parent = (i - 1) >> 1;
                if (items[parent].f <= node.f) break;
                items[i] = items[parent];
                i = parent;
            }
            items[i] = node;
        }

        pop() {
            const items = this.items;
            if (items.length === 0) return null;
            const root = items[0];
            const tail = items.pop();
            if (items.length > 0) {
                let i = 0;
                while (true) {
                    const left = i * 2 + 1;
                    const right = left + 1;
                    if (left >= items.length) break;
                    let child = left;
                    if (right < items.length && items[right].f < items[left].f) {
                        child = right;
                    }
                    if (items[child].f >= tail.f) break;
                    items[i] = items[child];
                    i = child;
                }
                items[i] = tail;
            }
            return root;
        }

        get size() {
            return this.items.length;
        }
    }

    function _buildGraph(mapId) {
        const def = _bounds(mapId);
        const nodes = [];
        const walkable = [];
        const indexByCell = new Map();

        for (let z = def.minZ; z <= def.maxZ + 0.001; z += def.step) {
            for (let x = def.minX; x <= def.maxX + 0.001; x += def.step) {
                const key = `${x.toFixed(2)}:${z.toFixed(2)}`;
                const index = nodes.length;
                const passable = isWalkable(x, z);
                nodes.push({
                    x,
                    y: _ground(x, z),
                    z,
                    passable,
                    neighbors: [],
                });
                walkable.push(passable);
                indexByCell.set(key, index);
            }
        }

        const cols = Math.round((def.maxX - def.minX) / def.step) + 1;
        const rows = Math.round((def.maxZ - def.minZ) / def.step) + 1;
        const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < cols; col++) {
                const index = row * cols + col;
                if (!walkable[index]) continue;
                for (const [dc, dr] of directions) {
                    const nc = col + dc;
                    const nr = row + dr;
                    if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
                    const next = nr * cols + nc;
                    if (walkable[next]) nodes[index].neighbors.push(next);
                }
            }
        }

        return {
            mapId,
            def,
            nodes,
            cols,
            rows,
            colliderCount: typeof colliders !== 'undefined' ? colliders.length : 0,
        };
    }

    function _graph() {
        const mapId = _mapId();
        if (mapId === 'medieval_manor') return _manorGraph();
        const colliderCount = typeof colliders !== 'undefined' ? colliders.length : 0;
        let graph = GRAPH_CACHE.get(mapId);
        if (!graph || graph.colliderCount !== colliderCount) {
            graph = _buildGraph(mapId);
            GRAPH_CACHE.set(mapId, graph);
        }
        return graph;
    }

    function _nearestNode(graph, x, z, requirePassable = true) {
        let best = -1;
        let bestD2 = Infinity;
        for (let i = 0; i < graph.nodes.length; i++) {
            const node = graph.nodes[i];
            if (requirePassable && !node.passable) continue;
            const dx = node.x - x;
            const dz = node.z - z;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestD2) {
                bestD2 = d2;
                best = i;
            }
        }
        return best;
    }

    function findManorPath(from, to) {
        const graph = _manorGraph();
        const tx = Number(to.x);
        const ty = Number(to.y) || 0;
        const tz = Number(to.z);
        const start = _nearestManorNode(
            graph,
            Number(from.x),
            Number(from.y) || 0,
            Number(from.z)
        );
        const goal = _nearestManorNode(graph, tx, ty, tz);
        if (start < 0 || goal < 0) return [];
        const targetWalkable = isWalkable(tx, tz, NAV_CLEARANCE, ty);
        if (start === goal) {
            const node = graph.nodes[goal];
            return targetWalkable
                ? [{ x: tx, y: ty, z: tz }]
                : [{ x: node.x, y: node.y, z: node.z }];
        }

        const gScore = new Float64Array(graph.nodes.length);
        gScore.fill(Infinity);
        const cameFrom = new Int32Array(graph.nodes.length);
        cameFrom.fill(-1);
        const closed = new Uint8Array(graph.nodes.length);
        const open = new MinHeap();
        const heuristic = node => Math.hypot(node.x - tx, node.z - tz)
            + Math.abs(node.y - ty) * 1.15;
        gScore[start] = 0;
        open.push({ id: start, f: heuristic(graph.nodes[start]) });

        while (open.size > 0) {
            const current = open.pop();
            if (!current) break;
            const id = current.id;
            if (closed[id]) continue;
            if (id === goal) break;
            closed[id] = 1;
            const node = graph.nodes[id];
            for (const nextId of node.neighbors) {
                if (closed[nextId]) continue;
                const next = graph.nodes[nextId];
                const cost = Math.hypot(next.x - node.x, next.y - node.y, next.z - node.z);
                const tentative = gScore[id] + cost;
                if (tentative >= gScore[nextId]) continue;
                gScore[nextId] = tentative;
                cameFrom[nextId] = id;
                open.push({ id: nextId, f: tentative + heuristic(next) });
            }
        }

        if (cameFrom[goal] < 0) return [];
        const ids = [];
        let cursor = goal;
        ids.push(cursor);
        while (cursor !== start && cursor >= 0) {
            cursor = cameFrom[cursor];
            if (cursor >= 0) ids.push(cursor);
        }
        ids.reverse();
        const path = ids.map(id => {
            const node = graph.nodes[id];
            return { x: node.x, y: node.y, z: node.z };
        });
        if (targetWalkable) path.push({ x: tx, y: ty, z: tz });
        return path;
    }

    function findPath(from, to) {
        if (!from || !to) return [];
        if (_mapId() === 'medieval_manor') return findManorPath(from, to);
        const graph = _graph();
        const sx = Number(from.x);
        const sz = Number(from.z);
        const tx = Number(to.x);
        const tz = Number(to.z);
        if (![sx, sz, tx, tz].every(Number.isFinite)) return [];

        if (_lineClear(sx, sz, tx, tz)) {
            return [{ x: tx, y: _ground(tx, tz), z: tz }];
        }

        const start = _nearestNode(graph, sx, sz);
        const goal = _nearestNode(graph, tx, tz);
        if (start < 0 || goal < 0) return [];

        const gScore = new Float64Array(graph.nodes.length);
        gScore.fill(Infinity);
        const cameFrom = new Int32Array(graph.nodes.length);
        cameFrom.fill(-1);
        const closed = new Uint8Array(graph.nodes.length);
        const open = new MinHeap();
        const h = node => Math.hypot(node.x - tx, node.z - tz);

        gScore[start] = 0;
        open.push({ id: start, f: h(graph.nodes[start]) });

        while (open.size > 0) {
            const current = open.pop();
            if (!current) break;
            const id = current.id;
            if (closed[id]) continue;
            if (id === goal) break;
            closed[id] = 1;

            const node = graph.nodes[id];
            for (const nextId of node.neighbors) {
                if (closed[nextId]) continue;
                const next = graph.nodes[nextId];
                const tentative = gScore[id] + Math.hypot(next.x - node.x, next.z - node.z);
                if (tentative >= gScore[nextId]) continue;
                gScore[nextId] = tentative;
                cameFrom[nextId] = id;
                open.push({ id: nextId, f: tentative + h(next) });
            }
        }

        if (start !== goal && cameFrom[goal] < 0) return [];
        const ids = [];
        let cursor = goal;
        ids.push(cursor);
        while (cursor !== start && cursor >= 0) {
            cursor = cameFrom[cursor];
            if (cursor >= 0) ids.push(cursor);
        }
        ids.reverse();

        const path = [];
        for (let i = 1; i < ids.length; i++) {
            const node = graph.nodes[ids[i]];
            path.push({ x: node.x, y: node.y, z: node.z });
        }
        const targetWalkable = isWalkable(tx, tz, NAV_CLEARANCE, Number(to.y) || 0);
        if (path.length === 0) {
            const goalNode = graph.nodes[goal];
            path.push({ x: goalNode.x, y: goalNode.y, z: goalNode.z });
        }
        if (targetWalkable
            && Math.hypot(path[path.length - 1].x - tx, path[path.length - 1].z - tz) > 0.6) {
            path.push({ x: tx, y: _ground(tx, tz), z: tz });
        }
        return path;
    }

    function randomPointNear(x, z, radius, minRadius = 0, y = 0) {
        if (_mapId() === 'medieval_manor') {
            const graph = _manorGraph();
            const floor = _manorFloorAt(y);
            const candidates = graph.nodes.filter(node => (
                node.floor === floor
                && Math.hypot(node.x - x, node.z - z) >= minRadius
                && Math.hypot(node.x - x, node.z - z) <= radius
                && !_blockedOnManorFloor(node.x, node.z, floor, 0.45)
            ));
            if (!candidates.length) return null;
            const node = candidates[Math.floor(Math.random() * candidates.length)];
            return { x: node.x, y: node.y, z: node.z };
        }
        for (let attempt = 0; attempt < 24; attempt++) {
            const angle = Math.random() * Math.PI * 2;
            const distance = minRadius + Math.random() * Math.max(0.1, radius - minRadius);
            const px = x + Math.cos(angle) * distance;
            const pz = z + Math.sin(angle) * distance;
            if (isWalkable(px, pz, NAV_CLEARANCE, y)) {
                return { x: px, y: _ground(px, pz), z: pz };
            }
        }
        return null;
    }

    function randomMapPoint(x, z, options = {}) {
        if (_mapId() === 'medieval_manor') {
            const graph = _manorGraph();
            const fromY = Number(options.fromY) || 0;
            const minDistance = Math.max(0, Number(options.minDistance) || 0);
            const towardX = Number(options.towardX);
            const towardZ = Number(options.towardZ);
            const hasTarget = Number.isFinite(towardX) && Number.isFinite(towardZ);
            const candidates = graph.nodes.filter(node => (
                Math.hypot(node.x - x, node.y - fromY, node.z - z) >= minDistance
            ));
            if (!candidates.length) return null;
            let best = null;
            let bestScore = -Infinity;
            for (let attempt = 0; attempt < 90; attempt++) {
                const node = candidates[Math.floor(Math.random() * candidates.length)];
                const fromDistance = Math.hypot(node.x - x, node.z - z);
                const targetDistance = hasTarget
                    ? Math.hypot(node.x - towardX, node.z - towardZ)
                    : 24;
                const score = Math.min(45, fromDistance) * 0.8
                    + Math.max(0, 28 - targetDistance) * 0.7
                    + Math.random() * 12;
                if (score > bestScore) {
                    bestScore = score;
                    best = { x: node.x, y: node.y, z: node.z };
                }
            }
            return best;
        }
        const graph = _graph();
        const passable = graph.nodes.filter(node => node.passable);
        if (!passable.length) return null;
        const minDistance = Math.max(0, Number(options.minDistance) || 0);
        const towardX = Number(options.towardX);
        const towardZ = Number(options.towardZ);
        const hasTarget = Number.isFinite(towardX) && Number.isFinite(towardZ);
        const diagonal = Math.max(1, Math.hypot(
            graph.def.maxX - graph.def.minX,
            graph.def.maxZ - graph.def.minZ
        ));
        let best = null;
        let bestScore = -Infinity;
        for (let attempt = 0; attempt < 120; attempt++) {
            const node = passable[Math.floor(Math.random() * passable.length)];
            const fromDistance = Math.hypot(node.x - x, node.z - z);
            if (fromDistance < minDistance) continue;
            const targetDistance = hasTarget
                ? Math.hypot(node.x - towardX, node.z - towardZ)
                : diagonal * 0.5;
            const targetBias = hasTarget ? 1 - Math.min(1, targetDistance / diagonal) : 0;
            const score = Math.min(52, fromDistance) * 0.8
                + targetBias * 26
                + Math.random() * 14;
            if (score > bestScore) {
                bestScore = score;
                best = { x: node.x, y: node.y, z: node.z };
            }
        }
        return best;
    }

    function findCover(origin, threat, radius = 9) {
        if (!origin || !threat) return null;
        if (_mapId() === 'medieval_manor') {
            const graph = _manorGraph();
            const floor = _manorFloorAt(origin.y);
            let best = null;
            let bestScore = -Infinity;
            for (const node of graph.nodes) {
                if (node.floor !== floor) continue;
                const fromD = Math.hypot(node.x - origin.x, node.z - origin.z);
                if (fromD < 0.8 || fromD > radius) continue;
                const threatD = Math.hypot(node.x - threat.x, node.z - threat.z);
                if (threatD < 3) continue;
                if (_manorLineClear(node.x, node.z, threat.x, threat.z, floor, 0.25)) continue;
                const score = threatD * 0.2 - fromD + Math.random() * 1.5;
                if (score > bestScore) {
                    bestScore = score;
                    best = { x: node.x, y: node.y, z: node.z };
                }
            }
            return best;
        }
        const graph = _graph();
        let best = null;
        let bestScore = -Infinity;
        for (const node of graph.nodes) {
            if (!node.passable) continue;
            const fromD = Math.hypot(node.x - origin.x, node.z - origin.z);
            if (fromD < 0.8 || fromD > radius) continue;
            const threatD = Math.hypot(node.x - threat.x, node.z - threat.z);
            if (threatD < 3) continue;
            if (_lineClear(node.x, node.z, threat.x, threat.z, 0.25)) continue;
            const score = threatD * 0.2 - fromD + Math.random() * 1.5;
            if (score > bestScore) {
                bestScore = score;
                best = { x: node.x, y: node.y, z: node.z };
            }
        }
        return best;
    }

    window.LAN_AI_NAV = {
        clearance: NAV_CLEARANCE,
        findPath,
        findCover,
        isWalkable,
        randomPointNear,
        randomMapPoint,
        clearLine: _lineClear,
        getGraphInfo: () => {
            const graph = _graph();
            return {
                mapId: graph.mapId,
                nodes: graph.nodes.length,
                walkable: graph.nodes.filter(node => node.passable).length,
                colliders: graph.colliderCount,
            };
        },
        clearCache: () => GRAPH_CACHE.clear(),
    };
})();
