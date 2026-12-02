// ===== js/lan/lan_ai_navigation.js – 局域网 AI 导航网格 =====
(function () {
    'use strict';

    const GRAPH_CACHE = new Map();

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

    function _blocked(x, z, padding = 0.32) {
        if (typeof colliders === 'undefined') return false;
        for (const box of colliders) {
            if (x < box.x0 - padding || x > box.x1 + padding) continue;
            if (z < box.z0 - padding || z > box.z1 + padding) continue;
            if ((box.bottom || 0) > 1.1 || (box.top || 0) < 0.42) continue;
            return true;
        }
        return false;
    }

    function isWalkable(x, z, padding = 0.32) {
        if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
        const def = _bounds(_mapId());
        if (x < def.minX || x > def.maxX || z < def.minZ || z > def.maxZ) return false;
        return !_blocked(x, z, padding);
    }

    function _ground(x, z) {
        return typeof terrainGroundAt === 'function' ? terrainGroundAt(x, z) : 0;
    }

    function _lineClear(ax, az, bx, bz, padding = 0.32) {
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

    function findPath(from, to) {
        if (!from || !to) return [];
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
        if (path.length === 0 || Math.hypot(path[path.length - 1].x - tx, path[path.length - 1].z - tz) > 0.6) {
            path.push({ x: tx, y: _ground(tx, tz), z: tz });
        }
        return path;
    }

    function randomPointNear(x, z, radius, minRadius = 0) {
        for (let attempt = 0; attempt < 24; attempt++) {
            const angle = Math.random() * Math.PI * 2;
            const distance = minRadius + Math.random() * Math.max(0.1, radius - minRadius);
            const px = x + Math.cos(angle) * distance;
            const pz = z + Math.sin(angle) * distance;
            if (isWalkable(px, pz, 0.45)) {
                return { x: px, y: _ground(px, pz), z: pz };
            }
        }
        return null;
    }

    function randomMapPoint(x, z, options = {}) {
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
