// ===== js/minimap.js – 小地图（通用，跟随当前地图的 colliders 自动绘制） =====
(function () {
    const canvas = document.getElementById('minimap');
    if (!canvas) return;

    const ctx = canvas.getContext('2d');

    // 离屏静态层：背景、网格、墙体（只在 resize / 地图切换时重绘）
    const staticCanvas = document.createElement('canvas');
    const staticCtx = staticCanvas.getContext('2d');

    let mapSize = 320;
    let dpr = 1;
    let expanded = false;
    let largeOverlay = null;
    let largeTitle = null;
    let floorTabs = null;
    let largeMapKeyHeld = false;
    let pingMapId = null;
    let renderedFloor = null;
    let selectedFloor = null;
    const teamPings = new Map();
    let localPingSequence = 0;
    const MAP_PING_TTL_MS = 5000;
    const MAP_PING_LIMIT = 10;

    // ★ 新增：视野扇形径向渐变的缓存
    let _viewFovGrad = null;
    let _viewFovGradRadius = -1;

    // ★ 新增：取得当前地图的活动半径（半宽）
    function _mapBounds() {
        const mapId = typeof getCurrentMapId === 'function'
            ? getCurrentMapId()
            : 'battlefield';
        if (mapId === 'indoor_complex') {
            return { minX: -44, maxX: 44, minZ: -36, maxZ: 36 };
        }
        if (mapId === 'medieval_manor') {
            return { minX: -48, maxX: 48, minZ: -38, maxZ: 38 };
        }
        if (mapId === 'abandoned_factory') {
            return { minX: -44, maxX: 44, minZ: -44, maxZ: 44 };
        }
        if (mapId === 'mutation_hub') {
            return { minX: -13, maxX: 13, minZ: -13, maxZ: 13 };
        }
        const half = typeof window.currentArenaHalf === 'number'
            ? window.currentArenaHalf
            : (typeof ARENA === 'number' ? ARENA : 26);
        return { minX: -half, maxX: half, minZ: -half, maxZ: half };
    }

    function _currentMinimapFloor() {
        const mapId = typeof getCurrentMapId === 'function' ? getCurrentMapId() : '';
        if ((mapId !== 'medieval_manor' && mapId !== 'abandoned_factory')
            || typeof p1 === 'undefined' || !p1) return null;
        const y = Number(p1.pos?.y) || 0;
        if (mapId === 'abandoned_factory') {
            if (y >= 6.3) return 2;
            return y >= 2.1 ? 1 : 0;
        }
        if (y >= 6.3) return 2;
        if (y >= 2.1) return 1;
        return 0;
    }

    function _floorFromY(y) {
        const value = Number(y) || 0;
        if (value >= 6.3) return 2;
        if (value >= 2.1) return 1;
        return 0;
    }

    function _activeMinimapFloor() {
        const currentFloor = _currentMinimapFloor();
        if (currentFloor == null) return null;
        return expanded && selectedFloor != null ? selectedFloor : currentFloor;
    }

    function _colliderVisibleOnFloor(collider, floor) {
        if (floor == null) return true;
        return !Number.isFinite(collider?.minimapFloor)
            || collider.minimapFloor === floor;
    }

    function _projection(size) {
        const bounds = _mapBounds();
        const padding = Math.max(8, size * 0.035);
        const width = Math.max(1, bounds.maxX - bounds.minX);
        const height = Math.max(1, bounds.maxZ - bounds.minZ);
        const scale = Math.min(
            (size - padding * 2) / width,
            (size - padding * 2) / height
        );
        return {
            bounds,
            scale,
            drawX: (size - width * scale) / 2,
            drawY: (size - height * scale) / 2,
            offsetX: (size - width * scale) / 2 - bounds.minX * scale,
            offsetY: (size - height * scale) / 2 - bounds.minZ * scale,
            drawWidth: width * scale,
            drawHeight: height * scale,
            padding,
        };
    }

    function _project(x, z, projection) {
        return {
            x: projection.offsetX + x * projection.scale,
            y: projection.offsetY + z * projection.scale,
        };
    }

    function _unprojectCanvasPoint(clientX, clientY, projection) {
        const rect = canvas.getBoundingClientRect();
        if (!(rect.width > 0) || !(rect.height > 0)) return null;
        const x = (clientX - rect.left) * (mapSize / rect.width);
        const y = (clientY - rect.top) * (mapSize / rect.height);
        if (x < projection.drawX || x > projection.drawX + projection.drawWidth
            || y < projection.drawY || y > projection.drawY + projection.drawHeight) {
            return null;
        }
        return {
            x: (x - projection.offsetX) / projection.scale,
            z: (y - projection.offsetY) / projection.scale,
        };
    }

    function _pruneTeamPings(now = Date.now()) {
        for (const [id, ping] of teamPings) {
            if (!(Number(ping.expiresAt) > now)) teamPings.delete(id);
        }
        while (teamPings.size > MAP_PING_LIMIT) {
            let oldestId = null;
            let oldestAt = Infinity;
            for (const [id, ping] of teamPings) {
                const at = Number(ping.createdAt) || 0;
                if (at < oldestAt) {
                    oldestAt = at;
                    oldestId = id;
                }
            }
            if (!oldestId) break;
            teamPings.delete(oldestId);
        }
    }

    function _applyTeamPing(data) {
        if (!data) return;
        if (Array.isArray(data.removedIds)) {
            for (const id of data.removedIds) teamPings.delete(String(id));
        }
        const source = data.ping && typeof data.ping === 'object' ? data.ping : data;
        if (!source.id) return;
        const id = String(source.id);
        if (source.clear) {
            teamPings.delete(id);
            return;
        }
        if (source.team && p1?.team && source.team !== p1.team) return;
        const x = Number(source.x);
        const z = Number(source.z);
        if (!Number.isFinite(x) || !Number.isFinite(z)) return;
        const createdAt = Number(source.createdAt) || Date.now();
        const expiresAt = Number(source.expiresAt) || (createdAt + MAP_PING_TTL_MS);
        const floor = Number.isInteger(Number(source.floor))
            ? Math.max(0, Math.min(2, Number(source.floor)))
            : null;
        teamPings.set(id, {
            id,
            x,
            z,
            team: source.team || p1?.team || 'blue',
            mapId: String(source.mapId || ''),
            floor,
            name: String(source.name || ''),
            createdAt,
            expiresAt,
        });
        _pruneTeamPings();
    }

    function _sendTeamPing(x, z, floorOverride = null) {
        const mapId = typeof getCurrentMapId === 'function'
            ? getCurrentMapId()
            : 'battlefield';
        const ownerId = gameMode === 'lan'
            ? (window.LAN?.selfId || 'self')
            : 'self';
        const pingId = `${Date.now().toString(36)}-${(++localPingSequence).toString(36)}`;
        const createdAt = Date.now();
        const floor = Number.isInteger(Number(floorOverride))
            ? Math.max(0, Math.min(2, Number(floorOverride)))
            : _currentMinimapFloor();
        const ping = {
            type: 'mapPing',
            id: `${ownerId}:${pingId}`,
            x,
            z,
            mapId,
            floor,
            team: p1?.team || 'blue',
            name: typeof window.PROFILE_GetId === 'function'
                ? window.PROFILE_GetId()
                : '',
            createdAt,
            expiresAt: createdAt + MAP_PING_TTL_MS,
        };
        _applyTeamPing(ping);
        if (gameMode === 'lan'
            && window.LAN?.active
            && window.LANNET?.connected
            && typeof window.LANNET.send === 'function') {
            window.LANNET.send({ type: 'mapPing', pingId, mapId, x, z, floor });
        }
    }

    function _drawTeamPings(projection) {
        _pruneTeamPings();
        if (!teamPings.size) return;
        const currentMapId = typeof getCurrentMapId === 'function'
            ? getCurrentMapId()
            : 'battlefield';
        const activeFloor = _activeMinimapFloor();
        const fontSize = Math.max(13, mapSize * (expanded ? 0.028 : 0.042));
        const radius = fontSize * 0.82;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `900 ${fontSize}px "Microsoft YaHei", "Segoe UI", sans-serif`;
        for (const ping of teamPings.values()) {
            if (ping.mapId !== currentMapId) continue;
            if (ping.team && p1?.team && ping.team !== p1.team) continue;
            if (activeFloor != null && ping.floor != null && ping.floor !== activeFloor) continue;
            const point = _project(ping.x, ping.z, projection);
            ctx.beginPath();
            ctx.arc(point.x, point.y, radius + 1.6, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(4, 8, 11, 0.9)';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 209, 102, 0.18)';
            ctx.fill();
            ctx.strokeStyle = '#ffd166';
            ctx.lineWidth = Math.max(1.5, fontSize * 0.11);
            ctx.stroke();
            ctx.fillStyle = '#ffd166';
            ctx.fillText('?', point.x, point.y + fontSize * 0.04);
        }
        ctx.restore();
    }

    function _targetMapSize() {
        if (!expanded) {
            return window.matchMedia('(pointer: coarse)').matches ? 210 : 320;
        }
        return Math.max(
            320,
            Math.floor(Math.min(window.innerWidth * 0.76, window.innerHeight * 0.78, 920))
        );
    }

    function resize() {
        mapSize = _targetMapSize();
        dpr = Math.min(window.devicePixelRatio || 1, 2);

        canvas.width = mapSize * dpr;
        canvas.height = mapSize * dpr;
        canvas.style.width = mapSize + 'px';
        canvas.style.height = mapSize + 'px';
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        staticCanvas.width = mapSize * dpr;
        staticCanvas.height = mapSize * dpr;
        staticCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

        // ★ 尺寸变了，缓存作废
        _viewFovGrad = null;
        _viewFovGradRadius = -1;

        drawStatic();
    }

    // ============================================================
    // 静态层绘制（背景 + 网格 + 墙体 + 边界）
    // 数据来源：全局 colliders（由 scene.js / map_xxx.js 填充）
    // ============================================================
    function _colliderKind(collider) {
        const explicit = collider?.minimapKind || collider?.kind;
        if (collider?.minimapHidden || explicit === 'overhead') return null;
        if (explicit === 'wall' || explicit === 'obstacle' || explicit === 'lowCover') {
            return explicit;
        }
        const bottom = Number(collider?.bottom) || 0;
        const top = Number(collider?.top) || 0;
        const height = Math.max(0, top - bottom);
        if (height >= 2.35) return 'wall';
        if (height >= 0.85) return 'obstacle';
        return 'lowCover';
    }

    function _drawZiplines(projection, size) {
        if (typeof ZIPLINES === 'undefined' || !Array.isArray(ZIPLINES) || !ZIPLINES.length) {
            return;
        }

        const lineWidth = Math.max(2, size * 0.0065);
        const nodeRadius = Math.max(3.2, size * 0.0085);
        const nodes = new Map();
        staticCtx.save();
        staticCtx.lineCap = 'round';
        staticCtx.setLineDash([Math.max(7, size * 0.022), Math.max(5, size * 0.016)]);
        for (const line of ZIPLINES) {
            const a = _project(line.ax, line.az, projection);
            const b = _project(line.bx, line.bz, projection);

            staticCtx.strokeStyle = 'rgba(4, 8, 10, 0.86)';
            staticCtx.lineWidth = lineWidth + 2.2;
            staticCtx.beginPath();
            staticCtx.moveTo(a.x, a.y);
            staticCtx.lineTo(b.x, b.y);
            staticCtx.stroke();

            staticCtx.strokeStyle = '#ffd166';
            staticCtx.lineWidth = lineWidth;
            staticCtx.beginPath();
            staticCtx.moveTo(a.x, a.y);
            staticCtx.lineTo(b.x, b.y);
            staticCtx.stroke();

            for (const point of [a, b]) {
                const key = `${point.x.toFixed(2)}:${point.y.toFixed(2)}`;
                if (!nodes.has(key)) nodes.set(key, point);
            }
        }

        staticCtx.setLineDash([]);
        for (const point of nodes.values()) {
            staticCtx.beginPath();
            staticCtx.arc(point.x, point.y, nodeRadius + 1.3, 0, Math.PI * 2);
            staticCtx.fillStyle = 'rgba(4, 8, 10, 0.9)';
            staticCtx.fill();
            staticCtx.beginPath();
            staticCtx.arc(point.x, point.y, nodeRadius, 0, Math.PI * 2);
            staticCtx.fillStyle = '#ffd166';
            staticCtx.fill();
            staticCtx.strokeStyle = '#fff3c4';
            staticCtx.lineWidth = 1.1;
            staticCtx.stroke();
        }
        staticCtx.restore();
    }

    function drawStatic() {
        const s = mapSize;
        const projection = _projection(s);
        const mapId = typeof getCurrentMapId === 'function'
            ? getCurrentMapId()
            : 'battlefield';
        const minimapFloor = _activeMinimapFloor();
        renderedFloor = minimapFloor;
        staticCtx.clearRect(0, 0, s, s);

        const voidBg = staticCtx.createLinearGradient(0, 0, s, s);
        voidBg.addColorStop(0, '#050d13');
        voidBg.addColorStop(1, '#02070b');
        staticCtx.fillStyle = voidBg;
        staticCtx.fillRect(0, 0, s, s);

        const roadColors = mapId === 'indoor_complex'
            ? ['#223944', '#162a34']
            : (mapId === 'desert'
                ? ['#2c3532', '#1b2828']
                : (mapId === 'medieval_manor'
                    ? ['#473b30', '#211d19']
                    : ['#193442', '#102731']));
        const roadBg = staticCtx.createLinearGradient(
            projection.drawX,
            projection.drawY,
            projection.drawX + projection.drawWidth,
            projection.drawY + projection.drawHeight
        );
        roadBg.addColorStop(0, roadColors[0]);
        roadBg.addColorStop(1, roadColors[1]);
        staticCtx.fillStyle = roadBg;
        staticCtx.fillRect(
            projection.drawX,
            projection.drawY,
            projection.drawWidth,
            projection.drawHeight
        );

        staticCtx.save();
        staticCtx.beginPath();
        staticCtx.rect(
            projection.drawX,
            projection.drawY,
            projection.drawWidth,
            projection.drawHeight
        );
        staticCtx.clip();

        if (mapId !== 'indoor_complex' && mapId !== 'medieval_manor') {
            staticCtx.strokeStyle = 'rgba(157, 197, 218, 0.075)';
            staticCtx.lineWidth = 1;
            const step = Math.max(14, projection.scale * 10);
            for (let x = projection.drawX; x <= projection.drawX + projection.drawWidth; x += step) {
                staticCtx.beginPath();
                staticCtx.moveTo(x, projection.drawY);
                staticCtx.lineTo(x, projection.drawY + projection.drawHeight);
                staticCtx.stroke();
            }
            for (let y = projection.drawY; y <= projection.drawY + projection.drawHeight; y += step) {
                staticCtx.beginPath();
                staticCtx.moveTo(projection.drawX, y);
                staticCtx.lineTo(projection.drawX + projection.drawWidth, y);
                staticCtx.stroke();
            }
        }

        if (typeof colliders === 'undefined' || !colliders) {
            staticCtx.restore();
            return;
        }

        const layers = {
            lowCover: [],
            obstacle: [],
            wall: [],
        };
        for (const collider of colliders) {
            if (!_colliderVisibleOnFloor(collider, minimapFloor)) continue;
            const width = collider.x1 - collider.x0;
            const depth = collider.z1 - collider.z0;
            if (!(width > 0) || !(depth > 0)) continue;
            const kind = _colliderKind(collider);
            if (!kind) continue;
            layers[kind].push(collider);
        }

        function drawLayer(kind) {
            const styles = kind === 'wall'
                ? { fill: 'rgba(188, 212, 225, 0.96)', stroke: '#f0f8fc', width: 1.45 }
                : kind === 'obstacle'
                    ? { fill: 'rgba(91, 113, 126, 0.96)', stroke: '#b5c9d4', width: 1.05 }
                    : { fill: 'rgba(65, 86, 98, 0.86)', stroke: '#8299a6', width: 0.9 };
            staticCtx.fillStyle = styles.fill;
            staticCtx.strokeStyle = styles.stroke;
            staticCtx.lineWidth = styles.width;
            for (const collider of layers[kind]) {
                const point = _project(collider.x0, collider.z0, projection);
                const rectW = Math.max((collider.x1 - collider.x0) * projection.scale, 1.5);
                const rectH = Math.max((collider.z1 - collider.z0) * projection.scale, 1.5);
                staticCtx.fillRect(point.x, point.y, rectW, rectH);
                staticCtx.strokeRect(
                    point.x + styles.width * 0.5,
                    point.y + styles.width * 0.5,
                    Math.max(0.5, rectW - styles.width),
                    Math.max(0.5, rectH - styles.width)
                );
            }
        }

        drawLayer('lowCover');
        drawLayer('obstacle');
        drawLayer('wall');
        if (mapId === 'desert') _drawZiplines(projection, s);
        staticCtx.restore();

        staticCtx.strokeStyle = 'rgba(224, 242, 251, 0.76)';
        staticCtx.lineWidth = 1.5;
        staticCtx.strokeRect(
            projection.drawX + 0.75,
            projection.drawY + 0.75,
            projection.drawWidth - 1.5,
            projection.drawHeight - 1.5
        );
    }

    // 复用的临时向量（避免每帧 new）
    const _eye = new THREE.Vector3();
    const _tpos = new THREE.Vector3();
    const _dir = new THREE.Vector3();
    const _camDir = new THREE.Vector3();
    const _ray = new THREE.Raycaster();

    // ============================================================
    // ★ P0-1：敌人红点光晕 sprite（离屏预渲染一次，之后每帧 drawImage）
    //
    //   背景：
    //     原代码在 draw() 里每帧调用 ctx.createRadialGradient()，
    //     每次都会分配新对象，然后被 GC 回收。
    //     60fps 下就是每秒 60 次分配 + 回收，白费 CPU。
    //
    //   做法：
    //     把"红光晕"预渲染到一张小 canvas 上，每帧用 drawImage 缩放贴图。
    //     drawImage 是 GPU 加速的，比现场建渐变便宜很多。
    // ============================================================
    const HALO_SPRITE_R = 16;
    const _enemyHaloSprites = new Map();

    function _ensureEnemyHaloSprite(rgb) {
        const key = rgb || '255,80,64';
        if (_enemyHaloSprites.has(key)) return _enemyHaloSprites.get(key);

        const size = HALO_SPRITE_R * 2;
        const c = document.createElement('canvas');
        c.width = c.height = size;

        const cx = c.getContext('2d');
        const g = cx.createRadialGradient(
            HALO_SPRITE_R, HALO_SPRITE_R, 0,
            HALO_SPRITE_R, HALO_SPRITE_R, HALO_SPRITE_R
        );
        g.addColorStop(0, `rgba(${key},0.6)`);
        g.addColorStop(1, `rgba(${key},0)`);

        cx.fillStyle = g;
        cx.fillRect(0, 0, size, size);

        _enemyHaloSprites.set(key, c);
        return c;
    }

    // ============================================================
    // ★ 可见性缓存（每个敌人独立做 10Hz 节流）
    // ============================================================
    const _enemyVisibleCache = new WeakMap();

    // ★ 优化：遮挡物列表缓存
    const _occluderCache = [];
    let _occluderCacheLen = -1;
    function _getOccluderList() {
        const totalLen = wallMeshes.length + crateMeshes.length;
        if (_occluderCacheLen !== totalLen) {
            _occluderCache.length = 0;
            for (let i = 0; i < wallMeshes.length; i++) _occluderCache.push(wallMeshes[i]);
            for (let i = 0; i < crateMeshes.length; i++) _occluderCache.push(crateMeshes[i]);
            _occluderCacheLen = totalLen;
        }
        return _occluderCache;
    }

    function getMinimapEnemies() {
        if (typeof gameMode !== 'undefined'
            && gameMode === 'lan'
            && typeof LAN !== 'undefined'
            && LAN.models) {
            const enemies = [];
            for (const [id, player] of LAN.models) {
                const state = LAN.playerStates.get(id);
                if (!player
                    || !state
                    || (!(typeof window.LAN_isFreeForAllMode === 'function'
                        ? window.LAN_isFreeForAllMode()
                        : LAN.mode === 'ffa') && state.team === p1.team)
                    || !state.alive
                    || state.downed
                    || state.connected === false
                    || !player.baseVisible) {
                    continue;
                }
                enemies.push(player);
            }
            return enemies;
        }
        return (typeof p2 !== 'undefined' && p2 && p2.baseVisible) ? [p2] : [];
    }

    function getMinimapTeammates() {
        if (typeof LAN !== 'undefined'
            && (LAN.mode === 'ffa' || LAN.mode === 'mutation')) return [];
        if (typeof gameMode !== 'undefined'
            && gameMode === 'lan'
            && typeof LAN !== 'undefined'
            && LAN.models) {
            const teammates = [];
            for (const [id, player] of LAN.models) {
                const state = LAN.playerStates.get(id);
                if (!player
                    || !state
                    || state.team !== p1.team
                    || !state.alive
                    || state.downed
                    || state.connected === false
                    || !player.baseVisible) {
                    continue;
                }
                teammates.push(player);
            }
            return teammates;
        }
        return [];
    }

    function getSharedVisionIds() {
        const localVision = typeof window.LAN_VISION !== 'undefined'
            && Array.isArray(window.LAN_VISION.currentTargets)
            ? window.LAN_VISION.currentTargets
            : [];
        if (typeof gameMode !== 'undefined'
            && gameMode === 'lan'
            && typeof LAN !== 'undefined'
            && LAN.teamVision
            && LAN.teamVision[p1.team]) {
            return new Set([...LAN.teamVision[p1.team], ...localVision]);
        }
        return localVision.length > 0 ? new Set(localVision) : null;
    }

    function _teamColors() {
        const blue = p1.team !== 'red';
        return {
            teammate: blue ? '#6db3ff' : '#ff5040',
            teammateRgb: blue ? '109,179,255' : '255,80,64',
            enemy: blue ? '#ff5040' : '#6db3ff',
            enemyRgb: blue ? '255,80,64' : '109,179,255',
        };
    }

    function _remoteVisualPosition(target) {
        if (typeof window.LAN_SHARINGAN_GetRemoteVisualPosition === 'function') {
            const position = window.LAN_SHARINGAN_GetRemoteVisualPosition(target);
            if (position) return position;
        }
        return target?.pos || null;
    }

    function _currentViewMarker(cameraMarker) {
        if (cameraMarker) {
            return { ...cameraMarker, source: 'camera', targetId: null };
        }
        if (typeof gameMode !== 'undefined'
            && gameMode === 'lan'
            && typeof window.LAN_isSpectating === 'function'
            && window.LAN_isSpectating()) {
            const targetId = LAN.spectateNetId;
            const target = targetId ? LAN.models.get(targetId) : null;
            const state = targetId ? LAN.playerStates.get(targetId) : null;
            if (target && state?.alive && state.connected !== false) {
                return {
                    x: target.pos.x,
                    y: target.pos.y,
                    z: target.pos.z,
                    yaw: target.yaw,
                    fov: p1.cam.fov,
                    source: 'spectate',
                    targetId,
                };
            }
        }
        if (p1.deadUntil === Infinity) return null;
        return {
            x: p1.pos.x,
            y: p1.pos.y,
            z: p1.pos.z,
            yaw: p1.yaw,
            fov: p1.cam.fov,
            source: 'self',
            targetId: LAN.selfId || null,
        };
    }

    // 敌人是否在我方视野内（水平视锥 + 3D 射线无遮挡）—— 带 100ms 缓存
    function enemyVisible(target) {
        const now = performance.now();
        if (typeof running !== 'undefined' && !running) return false;
        const shared = getSharedVisionIds();
        if (shared && target?.netId && shared.has(target.netId)) return true;
        const cached = _enemyVisibleCache.get(target);
        if (cached && now - cached.at < 100) return cached.visible;

        const visible = _enemyVisibleUncached(target);
        _enemyVisibleCache.set(target, { at: now, visible });
        return visible;
    }

    // 原 enemyVisible 的完整逻辑（重命名，不做节流）
    function _enemyVisibleUncached(target) {
        if (!target || !target.baseVisible) return false;
        p1.cam.getWorldPosition(_eye);
        const visualPosition = _remoteVisualPosition(target);
        if (!visualPosition) return false;
        const visualScaleY = typeof window.LAN_SHARINGAN_GetRemoteVisualScaleY === 'function'
            ? window.LAN_SHARINGAN_GetRemoteVisualScaleY(target)
            : (Number(target.height) || HEIGHT_STAND) / HEIGHT_STAND;
        _tpos.set(
            visualPosition.x,
            visualPosition.y + Math.min(1.1, HEIGHT_STAND * visualScaleY * 0.55),
            visualPosition.z
        );

        _dir.copy(_tpos).sub(_eye);
        const dist = _dir.length();
        if (dist < 0.001) return true;
        _dir.normalize();

        // ---- 水平视锥 ----
        const hLen = Math.hypot(_dir.x, _dir.z) || 1;
        const ndx = _dir.x / hLen, ndz = _dir.z / hLen;

        _camDir.set(0, 0, -1).applyQuaternion(p1.cam.quaternion);
        const cLen = Math.hypot(_camDir.x, _camDir.z) || 1;
        const ncx = _camDir.x / cLen, ncz = _camDir.z / cLen;

        const dot = ncx * ndx + ncz * ndz;
        const vFov = p1.cam.fov * Math.PI / 180;
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * (p1.cam.aspect || 1.6));
        const halfCos = Math.cos(hFov / 2);
        if (dot < halfCos) return false;

        // ---- 遮挡检测（用缓存的数组，不再 concat） ----
        _ray.set(_eye, _dir);
        _ray.near = 0;
        _ray.far = dist;
        const targets = _getOccluderList();
        const hits = _ray.intersectObjects(targets, false);
        if (hits.length > 0 && hits[0].distance < dist - 0.25) return false;

        return true;
    }

    function draw() {
        const s = mapSize;
        const currentMapId = typeof getCurrentMapId === 'function'
            ? getCurrentMapId()
            : 'battlefield';
        if (pingMapId !== currentMapId) {
            teamPings.clear();
            pingMapId = currentMapId;
        }
        const minimapFloor = _activeMinimapFloor();
        if (minimapFloor !== renderedFloor) {
            drawStatic();
            if (expanded && largeTitle && minimapFloor != null) {
                largeTitle.textContent = `${_mapDisplayName()} · ${minimapFloor + 1}F · 战术地图`;
            }
        }

        // ★ 修改：动态半宽
        const projection = _projection(s);

        // 静态层
        ctx.clearRect(0, 0, s, s);
        ctx.drawImage(staticCanvas, 0, 0, s, s);

        if (typeof p1 === 'undefined' || !p1) return;

        // ---- 玩家三角或当前摄像头标记 + 视野扇形 ----
        const colors = _teamColors();
        const cameraMarker = typeof window.SECURITY_GetMinimapCameraInfo === 'function'
            ? window.SECURITY_GetMinimapCameraInfo()
            : null;
        const marker = _currentViewMarker(cameraMarker);
        const activeFloor = _activeMinimapFloor();
        const markerOnFloor = marker?.source === 'camera'
            || activeFloor == null
            || _floorFromY(marker?.y) === activeFloor;
        if (marker && markerOnFloor) {
            const projectedMarker = _project(marker.x, marker.z, projection);
            const px = projectedMarker.x;
            const py = projectedMarker.y;
            const markerColor = marker.source === 'camera' ? '#58ff91' : colors.teammate;
            const markerRgb = marker.source === 'camera' ? '88,255,145' : colors.teammateRgb;

            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(-marker.yaw);

            // 视野扇形
            const vFov = marker.fov * Math.PI / 180;
            const hFov = 2 * Math.atan(Math.tan(vFov / 2) * (p1.cam.aspect || 1.6));
            const radius = s * 0.3;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.arc(0, 0, radius, -Math.PI / 2 - hFov / 2, -Math.PI / 2 + hFov / 2);
            ctx.closePath();

            // ★ 径向渐变按需创建、之后复用
            if (!_viewFovGrad || _viewFovGradRadius !== radius
                || _viewFovGrad._teamColor !== markerRgb) {
                _viewFovGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
                _viewFovGrad.addColorStop(0, `rgba(${markerRgb},0.35)`);
                _viewFovGrad.addColorStop(1, `rgba(${markerRgb},0)`);
                _viewFovGradRadius = radius;
                _viewFovGrad._teamColor = markerRgb;
            }
            ctx.fillStyle = _viewFovGrad;
            ctx.fill();

            if (marker.source === 'camera') {
                ctx.beginPath();
                ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
                ctx.fillStyle = markerColor;
                ctx.fill();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1.3;
                ctx.stroke();
            } else {
                ctx.beginPath();
                ctx.moveTo(0, -9);
                ctx.lineTo(6, 7);
                ctx.lineTo(0, 4);
                ctx.lineTo(-6, 7);
                ctx.closePath();
                ctx.fillStyle = markerColor;
                ctx.fill();
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1.3;
                ctx.stroke();
            }

            ctx.restore();
        }

        // ---- 摄像头操作者本人仍以普通队友点显示 ----
        if (cameraMarker && (activeFloor == null || _floorFromY(p1.pos.y) === activeFloor)) {
            const operator = _project(p1.pos.x, p1.pos.z, projection);
            const ox = operator.x;
            const oy = operator.y;
            ctx.beginPath();
            ctx.arc(ox, oy, 4.4, 0, Math.PI * 2);
            ctx.fillStyle = colors.teammate;
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.9)';
            ctx.lineWidth = 1.1;
            ctx.stroke();
        }

        // ---- 队友始终显示 ----
        const teammates = getMinimapTeammates();
        for (const teammate of teammates) {
            if (activeFloor != null && _floorFromY(teammate.pos.y) !== activeFloor) continue;
            if (marker?.source === 'spectate' && teammate.netId === marker.targetId) {
                continue;
            }
            const teammatePos = _project(teammate.pos.x, teammate.pos.z, projection);
            const tx = teammatePos.x;
            const ty = teammatePos.y;
            ctx.beginPath();
            ctx.arc(tx, ty, 4.4, 0, Math.PI * 2);
            ctx.fillStyle = colors.teammate;
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.9)';
            ctx.lineWidth = 1.1;
            ctx.stroke();
        }

        // ---- 敌人：本人或任一队友/摄像头看到后显示 ----
        const enemies = getMinimapEnemies();
        for (const enemy of enemies) {
            const visualPosition = _remoteVisualPosition(enemy);
            if (!visualPosition) continue;
            if (activeFloor != null && _floorFromY(visualPosition.y) !== activeFloor) continue;
            if (!enemyVisible(enemy)) continue;
            // ★ 修改：坐标换算用 half
            const enemyPos = _project(visualPosition.x, visualPosition.z, projection);
            const ex = enemyPos.x;
            const ey = enemyPos.y;

            // 呼吸脉冲
            const t = performance.now() / 450;
            const pulse = 1 + Math.sin(t) * 0.35;

            // ★ P0-1：光晕用预渲染 sprite + drawImage，替代每帧 createRadialGradient
            const sprite = _ensureEnemyHaloSprite(colors.enemyRgb);
            const drawR = 12 * pulse;
            ctx.drawImage(sprite, ex - drawR, ey - drawR, drawR * 2, drawR * 2);

            // 敌方颜色按本地队伍转换
            ctx.beginPath();
            ctx.arc(ex, ey, 5, 0, Math.PI * 2);
            ctx.fillStyle = colors.enemy;
            ctx.fill();
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 1.3;
            ctx.stroke();
        }
        _drawTeamPings(projection);
        _drawAmmoDropMarker(projection, activeFloor);
    }

    function _drawAmmoDropMarker(projection, activeFloor) {
        if (typeof window.getAmmoDropPosition !== 'function') return;
        const drop = window.getAmmoDropPosition();
        if (!drop) return;
        if (activeFloor != null && _floorFromY(drop.y) !== activeFloor) return;

        const pos = _project(drop.x, drop.z, projection);
        const pulse = 1 + Math.sin(performance.now() / 230) * 0.16;
        const radius = Math.max(10, mapSize * 0.045) * pulse;

        ctx.save();
        ctx.translate(pos.x, pos.y);
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,210,74,0.9)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,210,74,0.18)';
        ctx.fill();

        ctx.fillStyle = '#ffd24a';
        ctx.fillRect(-5, -5, 10, 10);
        ctx.strokeStyle = '#171006';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-5, -5, 10, 10);
        ctx.beginPath();
        ctx.moveTo(-2, 0);
        ctx.lineTo(2, 0);
        ctx.moveTo(0, -2);
        ctx.lineTo(0, 2);
        ctx.stroke();

        ctx.fillStyle = '#ffd24a';
        ctx.font = `700 ${Math.max(9, Math.round(mapSize * 0.038))}px "Microsoft YaHei", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.shadowColor = '#000';
        ctx.shadowBlur = 3;
        ctx.fillText('弹药', 0, -radius - 3);
        ctx.restore();
    }

    function _mapDisplayName() {
        try {
            const maps = typeof getAvailableMaps === 'function' ? getAvailableMaps() : [];
            return maps.find(map => map.id === getCurrentMapId())?.name
                || '战术地图';
        } catch {
            return '战术地图';
        }
    }

    function _ensureLargeOverlay() {
        if (largeOverlay) return;
        largeOverlay = document.createElement('div');
        largeOverlay.id = 'minimapLargeOverlay';
        largeOverlay.setAttribute('aria-hidden', 'true');
        largeOverlay.innerHTML = [
            '<div class="minimap-large-head">',
            '  <strong id="minimapLargeTitle">战术地图</strong>',
            '  <div class="minimap-floor-tabs" id="minimapFloorTabs">',
            '    <button type="button" data-floor="0">1F</button>',
            '    <button type="button" data-floor="1">2F</button>',
            '    <button type="button" data-floor="2">3F</button>',
            '  </div>',
            '  <span>点击地图标点 · 按 M 关闭</span>',
            '</div>',
        ].join('');
        document.body.appendChild(largeOverlay);
        largeTitle = largeOverlay.querySelector('#minimapLargeTitle');
        floorTabs = largeOverlay.querySelector('#minimapFloorTabs');
        floorTabs?.addEventListener('click', event => {
            const button = event.target.closest('button[data-floor]');
            if (!button) return;
            event.preventDefault();
            event.stopPropagation();
            setSelectedFloor(Number(button.dataset.floor));
        });
    }

    function setSelectedFloor(floor) {
        if (!Number.isInteger(floor) || floor < 0 || floor > 2) return;
        selectedFloor = floor;
        updateFloorTabs();
        drawStatic();
        draw();
    }

    function updateFloorTabs() {
        if (!floorTabs) return;
        const manor = getCurrentMapId?.() === 'medieval_manor';
        const factory = getCurrentMapId?.() === 'abandoned_factory';
        const multiFloor = manor || factory;
        floorTabs.style.display = multiFloor ? 'flex' : 'none';
        const thirdFloor = floorTabs.querySelector('button[data-floor="2"]');
        if (thirdFloor) thirdFloor.style.display = (manor || factory) ? '' : 'none';
        floorTabs.querySelectorAll('button[data-floor]').forEach(button => {
            const floor = Number(button.dataset.floor);
            button.classList.toggle('active', floor === selectedFloor);
        });
        if (largeTitle && multiFloor) {
            const floor = selectedFloor ?? _currentMinimapFloor();
            largeTitle.textContent = `${_mapDisplayName()} · ${floor + 1}F · 战术地图`;
        }
    }

    function openLargeMap() {
        if (expanded || typeof running === 'undefined' || !running || isOver()) return;
        _ensureLargeOverlay();
        expanded = true;
        selectedFloor = _currentMinimapFloor();
        if (largeTitle) {
            largeTitle.textContent = selectedFloor == null
                ? `${_mapDisplayName()} · 战术地图`
                : `${_mapDisplayName()} · ${selectedFloor + 1}F · 战术地图`;
        }
        updateFloorTabs();
        largeOverlay.appendChild(canvas);
        largeOverlay.style.display = 'flex';
        largeOverlay.setAttribute('aria-hidden', 'false');
        canvas.classList.add('minimap-expanded');
        document.body.classList.add('minimap-large-open');
        if (document.pointerLockElement) document.exitPointerLock();
        resize();
        draw();
    }

    function closeLargeMap() {
        if (!expanded) return;
        expanded = false;
        selectedFloor = null;
        document.body.classList.remove('minimap-large-open');
        canvas.classList.remove('minimap-expanded');
        if (largeOverlay) {
            largeOverlay.style.display = 'none';
            largeOverlay.setAttribute('aria-hidden', 'true');
        }
        document.body.appendChild(canvas);
        resize();
        if (typeof window.requestGamePointerLock === 'function') {
            window.requestGamePointerLock();
        }
    }

    function toggleLargeMap() {
        if (expanded) closeLargeMap();
        else openLargeMap();
    }

    document.addEventListener('keydown', event => {
        if (!window.KEYBINDS_Matches('largeMap', event)) return;
        const target = event.target;
        if (target instanceof HTMLElement
            && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
        if (typeof isChatOpen === 'function' && isChatOpen()) return;
        if (typeof running === 'undefined' || !running || isOver()) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat || largeMapKeyHeld) return;
        largeMapKeyHeld = true;
        toggleLargeMap();
    }, true);
    document.addEventListener('keyup', event => {
        if (window.KEYBINDS_Matches('largeMap', event)) largeMapKeyHeld = false;
    }, true);
    window.addEventListener('blur', () => {
        largeMapKeyHeld = false;
    });
    canvas.addEventListener('click', event => {
        if (!expanded || event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const world = _unprojectCanvasPoint(
            event.clientX,
            event.clientY,
            _projection(mapSize)
        );
        if (world) _sendTeamPing(world.x, world.z, _activeMinimapFloor());
    });

    window.MINIMAP_ToggleLarge = toggleLargeMap;
    window.MINIMAP_CloseLarge = closeLargeMap;
    window.MINIMAP_IsLarge = () => expanded;
    window.MINIMAP_GetActiveFloor = () => _activeMinimapFloor();
    window.MINIMAP_SetFloor = setSelectedFloor;
    window.MINIMAP_GetMapBounds = () => ({ ..._mapBounds() });
    window.MINIMAP_ApplyTeamPing = _applyTeamPing;
    window.MINIMAP_ClearTeamPings = () => teamPings.clear();
    window.MINIMAP_GetTeamPings = () => {
        _pruneTeamPings();
        return Array.from(teamPings.values());
    };
    window.MINIMAP_SendTeamPing = _sendTeamPing;

    resize();
    window.addEventListener('resize', resize);

    // 暴露给主循环
    window.updateMinimap = draw;
    window.MINIMAP_collectVisibleEnemies = function () {
        return getMinimapEnemies()
            .filter(enemy => enemyVisible(enemy))
            .map(enemy => enemy.netId);
    };
    window.MINIMAP_collectLocalVisibleEnemies = function () {
        return getMinimapEnemies()
            .filter(enemy => _enemyVisibleUncached(enemy))
            .map(enemy => enemy.netId);
    };
    window.MINIMAP_collectEnemies = function () {
        return getMinimapEnemies().map(enemy => enemy.netId);
    };
    window.MINIMAP_collectTeammates = function () {
        return getMinimapTeammates().map(teammate => teammate.netId);
    };
    window.MINIMAP_getTeamColors = function () {
        return _teamColors();
    };
    window.MINIMAP_getSharedVisionIds = function () {
        return Array.from(getSharedVisionIds() || []);
    };
    window.MINIMAP_getOperatorMarker = function () {
        if (typeof window.SECURITY_GetMinimapCameraInfo !== 'function'
            || !window.SECURITY_GetMinimapCameraInfo()) {
            return null;
        }
        return {
            x: p1.pos.x,
            z: p1.pos.z,
            color: _teamColors().teammate,
        };
    };
    window.MINIMAP_isEnemyVisible = function (id) {
        const enemy = (typeof LAN !== 'undefined' && LAN.models)
            ? LAN.models.get(id)
            : null;
        const shared = getSharedVisionIds();
        return enemy
            ? (shared?.has(id) || _enemyVisibleUncached(enemy))
            : false;
    };
    window.MINIMAP_getViewMarker = function () {
        const cameraMarker = typeof window.SECURITY_GetMinimapCameraInfo === 'function'
            ? window.SECURITY_GetMinimapCameraInfo()
            : null;
        const marker = _currentViewMarker(cameraMarker);
        return marker ? { ...marker } : null;
    };
    window.MINIMAP_getStructureSummary = function () {
        const bounds = _mapBounds();
        const mapId = typeof getCurrentMapId === 'function' ? getCurrentMapId() : 'battlefield';
        const summary = {
            bounds,
            wall: 0,
            obstacle: 0,
            lowCover: 0,
            grid: mapId !== 'indoor_complex'
                && mapId !== 'medieval_manor'
                && mapId !== 'abandoned_factory',
            overheadHidden: 0,
            ziplines: mapId === 'desert'
                && typeof ZIPLINES !== 'undefined'
                && Array.isArray(ZIPLINES)
                ? ZIPLINES.length
                : 0,
        };
        if (typeof colliders !== 'undefined' && Array.isArray(colliders)) {
            const floor = _currentMinimapFloor();
            for (const collider of colliders) {
                if (!_colliderVisibleOnFloor(collider, floor)) continue;
                const kind = _colliderKind(collider);
                if (kind) summary[kind]++;
                else summary.overheadHidden++;
            }
        }
        return summary;
    };

    // ★ 暴露静态层重绘（地图切换时由 scene.js 的 loadMap 调用）
    window.refreshMinimap = function () {
        try {
            requestAnimationFrame(() => {
                try { drawStatic(); } catch (e) { console.warn('minimap refresh failed', e); }
            });
        } catch (e) {
            console.warn('minimap refresh outer failed', e);
        }
    };
})();
