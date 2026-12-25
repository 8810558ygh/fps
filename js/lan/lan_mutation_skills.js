// ===== js/lan/lan_mutation_skills.js – 异变轮战技能表现与输入 =====
(function () {
    'use strict';

    const SKILL_META = Object.freeze({
        phoenix: {
            icon: '火',
            name: '再火一回',
            description: '留下火印，8 秒内抵消一次致命伤害并返回火印',
            color: 0xff6b2c,
        },
        iso: {
            icon: '决',
            name: '决斗通牒',
            description: '沿视角铺开 30 米长、10 米宽的能量地毯',
            color: 0x55c8ff,
        },
        clove: {
            icon: '蝶',
            name: '化蝶',
            description: '致命伤后选择化蝶，幽灵引导 2 秒并限时击杀',
            color: 0xff9bc8,
        },
        brimstone: {
            icon: '狱',
            name: '天基光束',
            description: '打开战术地图选点，预警后持续轰击目标区域',
            color: 0xff7a35,
        },
        omen: {
            icon: '影',
            name: '离魂',
            description: '选择目的地，在目标处形成可摧毁阴影并完成传送',
            color: 0x9f75ff,
        },
    });

    const state = {
        self: null,
        selfReceivedAt: 0,
        selfRemain: 0,
        hud: null,
        prompt: null,
        arenaBanner: null,
        phoenixOverlay: null,
        selectionPanel: null,
        omenOverlay: null,
        tacticalOverlay: null,
        tacticalCanvas: null,
        tacticalInfo: null,
        tacticalCandidates: [],
        effectRoot: null,
        markers: new Map(),
        carpets: new Map(),
        orbitalStrikes: new Map(),
        omenShadows: new Map(),
        omenPreview: null,
        lastOmenLookSentAt: 0,
        bursts: [],
        cloveAuras: new Map(),
        transitionUntil: 0,
        arena: null,
        wallClearAt: 0,
        wallsCleared: false,
        tacticalDrawnZiplines: 0,
        tacticalDrawnVisibleEnemies: 0,
    };

    function currentMapId() {
        return typeof getCurrentMapId === 'function' ? getCurrentMapId() : LAN.mapId;
    }

    function ensureUi() {
        if (!state.hud) {
            state.hud = document.createElement('div');
            state.hud.id = 'lanMutationSkillHud';
            state.hud.className = 'mutation-skill-hud';
            state.hud.innerHTML = `
                <div class="mutation-skill-icon" id="lanMutationSkillIcon">?</div>
                <div class="mutation-skill-copy">
                    <strong id="lanMutationSkillName">随机技能</strong>
                    <span id="lanMutationSkillDescription"></span>
                </div>
                <div class="mutation-skill-status" id="lanMutationSkillStatus">等待分配</div>
            `;
            document.body.appendChild(state.hud);
        }
        if (!state.prompt) {
            state.prompt = document.createElement('div');
            state.prompt.id = 'lanMutationSkillPrompt';
            state.prompt.className = 'mutation-skill-prompt';
            document.body.appendChild(state.prompt);
        }
        if (!state.arenaBanner) {
            state.arenaBanner = document.createElement('div');
            state.arenaBanner.id = 'lanMutationArenaBanner';
            state.arenaBanner.className = 'mutation-arena-banner';
            document.body.appendChild(state.arenaBanner);
        }
        if (!state.phoenixOverlay) {
            state.phoenixOverlay = document.createElement('div');
            state.phoenixOverlay.id = 'lanMutationPhoenixOverlay';
            state.phoenixOverlay.className = 'mutation-phoenix-overlay';
            document.body.appendChild(state.phoenixOverlay);
        }
        if (!state.selectionPanel) {
            state.selectionPanel = document.createElement('div');
            state.selectionPanel.id = 'lanMutationSkillSelection';
            state.selectionPanel.className = 'mutation-skill-selection';
            document.body.appendChild(state.selectionPanel);
            state.selectionPanel.addEventListener('click', event => {
                const card = event.target.closest('[data-skill-id]');
                if (!card) return;
                event.preventDefault();
                event.stopPropagation();
                chooseSkill(card.dataset.skillId);
            });
        }
        if (!state.omenOverlay) {
            state.omenOverlay = document.createElement('div');
            state.omenOverlay.id = 'lanMutationOmenOverlay';
            state.omenOverlay.className = 'mutation-omen-overlay';
            document.body.appendChild(state.omenOverlay);
        }
        if (!state.tacticalOverlay) {
            state.tacticalOverlay = document.createElement('div');
            state.tacticalOverlay.id = 'lanMutationTacticalOverlay';
            state.tacticalOverlay.className = 'mutation-tactical-overlay';
            state.tacticalOverlay.innerHTML = `
                <div class="mutation-tactical-head">
                    <strong id="lanMutationTacticalTitle">战术地图选点</strong>
                    <div class="mutation-tactical-floors" id="lanMutationTacticalFloors">
                        <button type="button" data-floor="0">1F</button>
                        <button type="button" data-floor="1">2F</button>
                        <button type="button" data-floor="2">3F</button>
                    </div>
                    <span>左键确认 · ${keyLabel()} / 右键取消</span>
                </div>
                <canvas id="lanMutationTacticalCanvas" width="560" height="560"></canvas>
                <div class="mutation-tactical-info" id="lanMutationTacticalInfo">选择一个目标位置</div>
            `;
            document.body.appendChild(state.tacticalOverlay);
            state.tacticalCanvas = state.tacticalOverlay.querySelector('#lanMutationTacticalCanvas');
            state.tacticalInfo = state.tacticalOverlay.querySelector('#lanMutationTacticalInfo');
            state.tacticalInfo.addEventListener('click', event => {
                const button = event.target.closest('button[data-candidate-index]');
                if (!button) return;
                event.preventDefault();
                event.stopPropagation();
                const index = Number(button.dataset.candidateIndex);
                if (!Number.isInteger(index) || !state.tacticalCandidates[index]) return;
                state.tacticalTarget = state.tacticalCandidates[index];
                renderTacticalTargetInfo();
                drawTacticalMap();
            });
            state.tacticalOverlay.querySelector('#lanMutationTacticalFloors')
                .addEventListener('click', event => {
                    const button = event.target.closest('button[data-floor]');
                    if (!button) return;
                    const floor = Number(button.dataset.floor);
                    state.tacticalFloor = Math.max(0, Math.min(2, floor));
                    drawTacticalMap();
                });
            state.tacticalCanvas.addEventListener('contextmenu', event => event.preventDefault());
            state.tacticalCanvas.addEventListener('mousemove', event => {
                _setTacticalPointFromEvent(event);
            });
            state.tacticalCanvas.addEventListener('mouseleave', () => {
                state.tacticalTarget = null;
                state.tacticalCandidates = [];
                renderTacticalTargetInfo();
                drawTacticalMap();
            });
            state.tacticalCanvas.addEventListener('mousedown', event => {
                if (!state.tacticalOpen) return;
                event.preventDefault();
                event.stopPropagation();
                if (event.button === 2) {
                    cancelSkillTargeting();
                    return;
                }
                if (event.button !== 0) return;
                _setTacticalPointFromEvent(event);
                if (!state.tacticalTarget) return;
                LANNET.send({
                    type: 'mutationSkillTarget',
                    target: { ...state.tacticalTarget },
                });
            });
        }
    }

    function ensureEffectRoot() {
        if (!state.effectRoot || !state.effectRoot.parent) {
            state.effectRoot = new THREE.Group();
            state.effectRoot.name = 'mutationSkillEffects';
            scene.add(state.effectRoot);
        }
        return state.effectRoot;
    }

    function disposeObject(object) {
        if (!object) return;
        if (object.parent) object.parent.remove(object);
        object.traverse(child => {
            if (child.geometry && !child.geometry._shared) child.geometry.dispose();
            if (Array.isArray(child.material)) {
                for (const material of child.material) material?.dispose?.();
            } else {
                child.material?.dispose?.();
            }
        });
    }

    function chooseSkill(skillId) {
        const self = state.self;
        if (!self?.selectionOpen || !self.offeredSkillIds?.includes(skillId)) return false;
        LANNET.send({ type: 'mutationSkillSelect', skillId });
        return true;
    }

    function chooseSkillByIndex(index) {
        const offered = state.self?.offeredSkillIds;
        const skillId = Array.isArray(offered) ? offered[Number(index)] : null;
        return skillId ? chooseSkill(skillId) : false;
    }

    function cancelSkillTargeting() {
        if (!state.tacticalOpen) return false;
        LANNET.send({ type: 'mutationSkillCancel' });
        return true;
    }

    function _tacticalBounds() {
        if (typeof window.MINIMAP_GetMapBounds === 'function') {
            return window.MINIMAP_GetMapBounds();
        }
        const mapId = currentMapId();
        if (mapId === 'indoor_complex') return { minX: -44, maxX: 44, minZ: -36, maxZ: 36 };
        if (mapId === 'medieval_manor') return { minX: -48, maxX: 48, minZ: -38, maxZ: 38 };
        if (mapId === 'abandoned_factory') return { minX: -44, maxX: 44, minZ: -44, maxZ: 44 };
        const half = Number(window.currentArenaHalf) || 26;
        return { minX: -half, maxX: half, minZ: -half, maxZ: half };
    }

    function _tacticalMultiFloor() {
        return currentMapId() === 'medieval_manor'
            || currentMapId() === 'abandoned_factory';
    }

    function _tacticalProjection(size = 560) {
        const bounds = _tacticalBounds();
        const padding = 28;
        const width = Math.max(1, bounds.maxX - bounds.minX);
        const depth = Math.max(1, bounds.maxZ - bounds.minZ);
        const scale = Math.min((size - padding * 2) / width, (size - padding * 2) / depth);
        return {
            bounds,
            scale,
            offsetX: (size - width * scale) / 2 - bounds.minX * scale,
            offsetY: (size - depth * scale) / 2 - bounds.minZ * scale,
            drawX: (size - width * scale) / 2,
            drawY: (size - depth * scale) / 2,
            drawWidth: width * scale,
            drawHeight: depth * scale,
        };
    }

    function _tacticalProject(x, z, projection) {
        return {
            x: projection.offsetX + x * projection.scale,
            y: projection.offsetY + z * projection.scale,
        };
    }

    function _tacticalOmenCandidates(worldX, worldZ, floor, baseY) {
        const mapData = window.MUTATION_LANDING_SURFACES?.maps?.[currentMapId()];
        const candidates = [];
        if (!mapData) return candidates;
        const multiFloor = _tacticalMultiFloor();
        for (const surface of mapData.surfaces || []) {
            const x0 = Number(surface.x0);
            const x1 = Number(surface.x1);
            const z0 = Number(surface.z0);
            const z1 = Number(surface.z1);
            const top = Number(surface.top);
            if (![x0, x1, z0, z1, top].every(Number.isFinite)) continue;
            if (worldX < x0 + 0.08 || worldX > x1 - 0.08
                || worldZ < z0 + 0.08 || worldZ > z1 - 0.08) continue;
            if (multiFloor && Number.isFinite(surface.floor)
                && surface.floor !== floor) continue;
            if (top <= baseY + 0.2 || top > 22) continue;
            if (multiFloor && top > baseY + 3.65) continue;
            let blocked = false;
            const playerTop = top + 1.84;
            for (const blocker of mapData.blockers || []) {
                if (worldX + 0.42 <= blocker.x0 || worldX - 0.42 >= blocker.x1
                    || worldZ + 0.42 <= blocker.z0 || worldZ - 0.42 >= blocker.z1) continue;
                if (blocker.top > top + 0.05 && blocker.bottom < playerTop - 0.05) {
                    blocked = true;
                    break;
                }
            }
            if (blocked) continue;
            candidates.push({
                x: worldX,
                y: top,
                z: worldZ,
                floor,
                surface: 'obstacle',
                surfaceHeight: top - baseY,
                surfaceId: surface.id,
            });
        }
        candidates.sort((a, b) => b.y - a.y);
        return candidates;
    }

    function _tacticalUnproject(clientX, clientY) {
        const canvas = state.tacticalCanvas;
        if (!canvas) return null;
        const rect = canvas.getBoundingClientRect();
        if (!(rect.width > 0) || !(rect.height > 0)) return null;
        const size = 560;
        const x = (clientX - rect.left) * (size / rect.width);
        const y = (clientY - rect.top) * (size / rect.height);
        const projection = _tacticalProjection(size);
        if (x < projection.drawX || x > projection.drawX + projection.drawWidth
            || y < projection.drawY || y > projection.drawY + projection.drawHeight) {
            return null;
        }
        const worldX = (x - projection.offsetX) / projection.scale;
        const worldZ = (y - projection.offsetY) / projection.scale;
        if (worldX < projection.bounds.minX + 0.6
            || worldX > projection.bounds.maxX - 0.6
            || worldZ < projection.bounds.minZ + 0.6
            || worldZ > projection.bounds.maxZ - 0.6) return null;
        const floor = _tacticalMultiFloor() ? state.tacticalFloor : 0;
        const baseY = _tacticalMultiFloor()
            ? floor * 4.3
            : (typeof terrainGroundAt === 'function'
                ? terrainGroundAt(worldX, worldZ)
                : 0);
        const baseTarget = {
            x: worldX,
            y: baseY,
            z: worldZ,
            floor,
            surface: 'ground',
            surfaceHeight: 0,
            surfaceId: `ground:${floor}`,
        };
        if (state.self?.skillId !== 'omen') {
            return { ...baseTarget, candidates: [baseTarget] };
        }
        const candidates = _tacticalOmenCandidates(worldX, worldZ, floor, baseY);
        candidates.push(baseTarget);
        return { ...candidates[0], candidates };
    }

    function _tacticalTargetAllowed(target, skillId) {
        if (!target) return false;
        if (skillId !== 'omen') return true;
        if (typeof canFit !== 'function') return true;
        return canFit({
            pos: new THREE.Vector3(target.x, target.y + 0.06, target.z),
        }, 1.84);
    }

    function renderTacticalTargetInfo() {
        if (!state.tacticalInfo) return;
        const target = state.tacticalTarget;
        if (!target) {
            state.tacticalInfo.textContent = state.tacticalCandidates.length > 0
                ? '请选择合法落点'
                : '请在地图范围内选择目标位置';
            return;
        }
        const summary = `目标：X ${target.x.toFixed(1)} · Z ${target.z.toFixed(1)}`
            + ` · ${target.floor + 1}F`
            + (target.surface === 'obstacle'
                ? ` · 障碍顶部 +${Number(target.surfaceHeight).toFixed(1)}m`
                : ' · 地面');
        if (state.tacticalCandidates.length <= 1) {
            state.tacticalInfo.textContent = summary;
            return;
        }
        state.tacticalInfo.innerHTML = `
            <div class="mutation-tactical-summary">${summary}</div>
            <div class="mutation-tactical-candidates">
                ${state.tacticalCandidates.map((candidate, index) => `
                    <button type="button" data-candidate-index="${index}"
                        class="${candidate === target ? 'selected' : ''}">
                        ${candidate.surface === 'obstacle'
                            ? `顶部 +${Number(candidate.surfaceHeight).toFixed(1)}m`
                            : '地面'}
                    </button>
                `).join('')}
            </div>
        `;
    }

    function _setTacticalPointFromEvent(event) {
        if (!state.tacticalOpen) return;
        const target = _tacticalUnproject(event.clientX, event.clientY);
        const rawCandidates = Array.isArray(target?.candidates)
            ? target.candidates
            : (target ? [target] : []);
        state.tacticalCandidates = rawCandidates.filter(candidate => (
            _tacticalTargetAllowed(candidate, state.self?.skillId)
        ));
        state.tacticalTarget = state.tacticalCandidates[0] || null;
        renderTacticalTargetInfo();
        drawTacticalMap();
    }

    function tacticalVisibleEnemyIds() {
        if (typeof window.MINIMAP_collectLocalVisibleEnemies !== 'function') return [];
        try {
            const ids = window.MINIMAP_collectLocalVisibleEnemies();
            return Array.isArray(ids) ? Array.from(new Set(ids)) : [];
        } catch {
            return [];
        }
    }

    function drawTacticalMap() {
        const canvas = state.tacticalCanvas;
        if (!canvas || !state.tacticalOpen) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const size = 560;
        const projection = _tacticalProjection(size);
        const visibleEnemyIds = tacticalVisibleEnemyIds();
        const ziplines = currentMapId() === 'desert'
            && Array.isArray(window.ZIPLINES)
            ? window.ZIPLINES
            : [];
        state.tacticalDrawnVisibleEnemies = 0;
        state.tacticalDrawnZiplines = 0;
        ctx.clearRect(0, 0, size, size);
        ctx.fillStyle = 'rgba(7, 14, 22, 0.96)';
        ctx.fillRect(projection.drawX, projection.drawY, projection.drawWidth, projection.drawHeight);
        ctx.strokeStyle = 'rgba(150, 205, 235, 0.26)';
        ctx.lineWidth = 1;
        const grid = 8;
        for (let i = 1; i < grid; i++) {
            const gx = projection.drawX + projection.drawWidth * i / grid;
            const gy = projection.drawY + projection.drawHeight * i / grid;
            ctx.beginPath();
            ctx.moveTo(gx, projection.drawY);
            ctx.lineTo(gx, projection.drawY + projection.drawHeight);
            ctx.moveTo(projection.drawX, gy);
            ctx.lineTo(projection.drawX + projection.drawWidth, gy);
            ctx.stroke();
        }
        if (typeof colliders !== 'undefined' && Array.isArray(colliders)) {
            for (const collider of colliders) {
                if (!collider) continue;
                if (Number.isFinite(collider.minimapFloor)
                    && _tacticalMultiFloor()
                    && collider.minimapFloor !== state.tacticalFloor) continue;
                const width = Number(collider.x1) - Number(collider.x0);
                const depth = Number(collider.z1) - Number(collider.z0);
                if (!(width > 0) || !(depth > 0)) continue;
                const point = _tacticalProject(collider.x0, collider.z0, projection);
                ctx.fillStyle = 'rgba(115, 145, 164, 0.72)';
                ctx.strokeStyle = 'rgba(205, 230, 244, 0.72)';
                ctx.fillRect(
                    point.x,
                    point.y,
                    Math.max(1.5, width * projection.scale),
                    Math.max(1.5, depth * projection.scale)
                );
                ctx.strokeRect(
                    point.x,
                    point.y,
                    Math.max(1.5, width * projection.scale),
                    Math.max(1.5, depth * projection.scale)
                );
            }
        }
        if (ziplines.length > 0) {
            ctx.save();
            ctx.lineCap = 'round';
            ctx.setLineDash([10, 5]);
            ctx.lineWidth = 6;
            ctx.strokeStyle = 'rgba(8, 15, 20, 0.9)';
            for (const line of ziplines) {
                const a = _tacticalProject(Number(line.ax) || 0, Number(line.az) || 0, projection);
                const b = _tacticalProject(Number(line.bx) || 0, Number(line.bz) || 0, projection);
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
                state.tacticalDrawnZiplines++;
            }
            ctx.lineWidth = 3;
            ctx.strokeStyle = '#ffd15c';
            ctx.fillStyle = '#fff1b8';
            for (const line of ziplines) {
                const a = _tacticalProject(Number(line.ax) || 0, Number(line.az) || 0, projection);
                const b = _tacticalProject(Number(line.bx) || 0, Number(line.bz) || 0, projection);
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(a.x, a.y, 4, 0, Math.PI * 2);
                ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }
        if (typeof p1 !== 'undefined' && p1?.pos) {
            const own = _tacticalProject(p1.pos.x, p1.pos.z, projection);
            ctx.fillStyle = '#73d8ff';
            ctx.beginPath();
            ctx.arc(own.x, own.y, 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2;
            ctx.stroke();
        }
        for (const enemyId of visibleEnemyIds) {
            const model = LAN.models?.get(enemyId) || null;
            const remoteState = LAN.playerStates?.get(enemyId) || null;
            const x = Number(model?.pos?.x ?? remoteState?.x);
            const z = Number(model?.pos?.z ?? remoteState?.z);
            if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
            if (x < projection.bounds.minX || x > projection.bounds.maxX
                || z < projection.bounds.minZ || z > projection.bounds.maxZ) continue;
            const enemy = _tacticalProject(x, z, projection);
            ctx.save();
            ctx.translate(enemy.x, enemy.y);
            ctx.fillStyle = '#ff3f4f';
            ctx.strokeStyle = '#fff3f3';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, -8);
            ctx.lineTo(8, 0);
            ctx.lineTo(0, 8);
            ctx.lineTo(-8, 0);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#ffe8e8';
            ctx.font = '700 10px "Microsoft YaHei", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillText('可见敌人', 0, -10);
            ctx.restore();
            state.tacticalDrawnVisibleEnemies++;
        }
        if (state.tacticalTarget) {
            const target = _tacticalProject(
                state.tacticalTarget.x,
                state.tacticalTarget.z,
                projection
            );
            if (state.self?.skillId === 'brimstone') {
                ctx.strokeStyle = 'rgba(255, 107, 48, 0.9)';
                ctx.fillStyle = 'rgba(255, 107, 48, 0.16)';
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.arc(target.x, target.y, 6 * projection.scale, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
            }
            ctx.strokeStyle = state.tacticalTarget && _tacticalTargetAllowed(
                state.tacticalTarget,
                state.self?.skillId
            ) ? '#ffd07a' : '#ff4f58';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(target.x - 10, target.y);
            ctx.lineTo(target.x + 10, target.y);
            ctx.moveTo(target.x, target.y - 10);
            ctx.lineTo(target.x, target.y + 10);
            ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(224, 242, 251, 0.84)';
        ctx.lineWidth = 2;
        ctx.strokeRect(
            projection.drawX,
            projection.drawY,
            projection.drawWidth,
            projection.drawHeight
        );
    }

    function syncTacticalMap() {
        const self = state.self;
        const active = LAN.active && LAN.mode === 'mutation'
            && !LAN.mutationSpectating
            && ['brimstoneAim', 'omenAim'].includes(self?.state);
        if (!active) {
            if (state.tacticalOpen) {
                state.tacticalOpen = false;
                state.tacticalTarget = null;
                if (state.tacticalOverlay) state.tacticalOverlay.style.display = 'none';
                document.body.classList.remove('mutation-tactical-open');
                window.requestGamePointerLock?.();
            }
            return;
        }
        if (!state.tacticalOpen) {
            state.tacticalOpen = true;
            state.tacticalTarget = null;
            state.tacticalFloor = _tacticalMultiFloor()
                ? Math.round((Number(p1?.pos?.y) || 0) / 4.3)
                : 0;
            state.tacticalOverlay.style.display = 'flex';
            document.body.classList.add('mutation-tactical-open');
            if (document.pointerLockElement) document.exitPointerLock();
        }
        const title = document.getElementById('lanMutationTacticalTitle');
        if (title) {
            title.textContent = self.skillId === 'brimstone'
                ? '天基光束 · 战术地图'
                : '离魂 · 战术地图';
        }
        const floors = document.getElementById('lanMutationTacticalFloors');
        if (floors) {
            floors.style.display = _tacticalMultiFloor() ? 'flex' : 'none';
            floors.querySelectorAll('button[data-floor]').forEach(button => {
                button.classList.toggle(
                    'active',
                    Number(button.dataset.floor) === Number(state.tacticalFloor)
                );
            });
        }
        drawTacticalMap();
    }

    function clearWorldEffects() {
        for (const marker of state.markers.values()) disposeObject(marker.mesh);
        state.markers.clear();
        for (const carpet of state.carpets.values()) disposeObject(carpet.mesh);
        state.carpets.clear();
        for (const strike of state.orbitalStrikes.values()) disposeObject(strike.mesh);
        state.orbitalStrikes.clear();
        for (const shadow of state.omenShadows.values()) disposeObject(shadow.mesh);
        state.omenShadows.clear();
        for (const aura of state.cloveAuras.values()) disposeObject(aura.mesh);
        state.cloveAuras.clear();
        for (const burst of state.bursts) disposeObject(burst.mesh);
        state.bursts = [];
        state.wallClearAt = 0;
        state.wallsCleared = false;
        state.tacticalOpen = false;
        state.omenPreview = null;
        state.lastOmenLookSentAt = 0;
        if (state.tacticalOverlay) state.tacticalOverlay.style.display = 'none';
        document.body.classList.remove('mutation-tactical-open');
    }

    function onSceneChange(mapId) {
        clearWorldEffects();
        if (mapId !== 'mutation_skill_arena') {
            window.MUTATION_SKILL_ARENA_resetWalls?.();
            state.arena = null;
            state.transitionUntil = 0;
        }
        updateUi(performance.now());
    }

    function worldPlayerPosition(id) {
        if (id === LAN.selfId) {
            return { x: p1.pos.x, y: p1.pos.y, z: p1.pos.z };
        }
        const remote = LAN.models.get(id);
        if (remote) return { x: remote.pos.x, y: remote.pos.y, z: remote.pos.z };
        const snapshot = LAN.playerStates.get(id);
        if (snapshot) return { x: Number(snapshot.x) || 0, y: Number(snapshot.y) || 0, z: Number(snapshot.z) || 0 };
        return null;
    }

    function addMarker(playerId, x, y, z, durationMs) {
        removeMarker(playerId);
        const color = SKILL_META.phoenix.color;
        const group = new THREE.Group();
        group.position.set(Number(x) || 0, Number(y) || 0, Number(z) || 0);
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(1.05, 0.055, 10, 36),
            new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 })
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.08;
        group.add(ring);
        const column = new THREE.Mesh(
            new THREE.CylinderGeometry(0.55, 1.05, 2.4, 24, 1, true),
            new THREE.MeshBasicMaterial({
                color,
                transparent: true,
                opacity: 0.2,
                side: THREE.DoubleSide,
                depthWrite: false,
            })
        );
        column.position.y = 1.2;
        group.add(column);
        ensureEffectRoot().add(group);
        state.markers.set(playerId, {
            mesh: group,
            ring,
            column,
            color,
            createdAt: performance.now(),
            expiresAt: performance.now() + Math.max(0, Number(durationMs) || 0),
        });
    }

    function removeMarker(playerId) {
        const marker = state.markers.get(playerId);
        if (!marker) return;
        disposeObject(marker.mesh);
        state.markers.delete(playerId);
    }

    function _makeCarpetStrip(width, x, material, zOffset = -0.5) {
        const geometry = new THREE.PlaneGeometry(width, 1);
        geometry.rotateX(-Math.PI / 2);
        geometry.translate(x, 0.022, zOffset);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.renderOrder = 12;
        mesh.frustumCulled = false;
        return mesh;
    }

    function addCarpet(payload) {
        const carpetId = payload.carpetId || payload.playerId || 'iso';
        removeCarpet(carpetId);
        const width = Math.max(1, Number(payload.width) || 10);
        const length = Math.max(1, Number(payload.range) || 30);
        const durationMs = Math.max(80, Number(payload.durationMs)
            || length / 15 * 1000);
        const root = new THREE.Group();
        root.position.set(
            Number(payload.x) || 0,
            (Number(payload.y) || 0) + 0.03,
            Number(payload.z) || 0
        );
        root.rotation.y = Number(payload.yaw) || 0;

        const surface = new THREE.Group();
        const fillMat = new THREE.MeshBasicMaterial({
            color: SKILL_META.iso.color,
            transparent: true,
            opacity: 0.24,
            side: THREE.DoubleSide,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
        });
        const laneMat = new THREE.MeshBasicMaterial({
            color: 0xa9e8ff,
            transparent: true,
            opacity: 0.86,
            side: THREE.DoubleSide,
            depthWrite: false,
        });
        surface.add(_makeCarpetStrip(width, 0, fillMat));
        const edge = 0.14;
        surface.add(_makeCarpetStrip(edge, -width / 2 + edge / 2, laneMat));
        surface.add(_makeCarpetStrip(edge, width / 2 - edge / 2, laneMat));
        for (const ratio of [-0.33, 0, 0.33]) {
            const lane = _makeCarpetStrip(0.08, width * ratio, laneMat);
            lane.material = laneMat;
            surface.add(lane);
        }

        const leading = _makeCarpetStrip(width, 0, laneMat, 0);
        leading.scale.y = 1;
        leading.geometry.dispose();
        leading.geometry = new THREE.PlaneGeometry(width, 0.22);
        leading.geometry.rotateX(-Math.PI / 2);
        leading.position.z = 0;
        root.add(surface, leading);
        ensureEffectRoot().add(root);

        state.carpets.set(carpetId, {
            mesh: root,
            surface,
            leading,
            length,
            durationMs,
            createdAt: performance.now(),
            reachesAt: performance.now() + durationMs,
        });
    }

    function removeCarpet(carpetId) {
        const carpet = state.carpets.get(carpetId);
        if (!carpet) return;
        disposeObject(carpet.mesh);
        state.carpets.delete(carpetId);
    }

    function addOrbitalStrike(payload) {
        const strikeId = payload.strikeId || payload.playerId || 'orbital';
        removeOrbitalStrike(strikeId);
        const target = payload.target || {};
        const x = Number(target.x) || 0;
        const y = Number(target.y) || 0;
        const z = Number(target.z) || 0;
        const radius = Math.max(1, Number(payload.radius) || 6);
        const alertMs = Math.max(0, Number(payload.alertMs) || 0);
        const durationMs = Math.max(100, Number(payload.durationMs) || 4000);
        const now = performance.now();
        const group = new THREE.Group();
        group.position.set(x, y + 0.05, z);

        const warningMat = new THREE.MeshBasicMaterial({
            color: 0xff6b32,
            transparent: true,
            opacity: 0.72,
            side: THREE.DoubleSide,
            depthWrite: false,
        });
        const ring = new THREE.Mesh(
            new THREE.RingGeometry(radius * 0.78, radius, 64),
            warningMat
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.03;
        ring.renderOrder = 18;
        group.add(ring);
        const fillMat = new THREE.MeshBasicMaterial({
            color: 0xff4f24,
            transparent: true,
            opacity: 0.12,
            side: THREE.DoubleSide,
            depthWrite: false,
        });
        const fill = new THREE.Mesh(
            new THREE.CircleGeometry(radius, 48),
            fillMat
        );
        fill.rotation.x = -Math.PI / 2;
        fill.position.y = 0.015;
        fill.renderOrder = 17;
        group.add(fill);

        const beamMat = new THREE.MeshBasicMaterial({
            color: 0xff8a42,
            transparent: true,
            opacity: 0.36,
            side: THREE.DoubleSide,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
        });
        const beam = new THREE.Mesh(
            new THREE.CylinderGeometry(radius * 0.48, radius * 0.8, 38, 28, 1, true),
            beamMat
        );
        beam.position.y = 19;
        beam.visible = false;
        beam.renderOrder = 16;
        group.add(beam);
        ensureEffectRoot().add(group);
        state.orbitalStrikes.set(strikeId, {
            playerId: payload.playerId || null,
            mesh: group,
            ring,
            fill,
            beam,
            radius,
            createdAt: now,
            alertEndsAt: now + alertMs,
            strikeEndsAt: now + alertMs + durationMs,
        });
    }

    function syncWorldEffectsFromSnapshots() {
        if (!LAN.active || LAN.mode !== 'mutation' || !LAN.playerStates) return;
        for (const [playerId, playerState] of LAN.playerStates) {
            const activeStrike = playerState?.mutationSkillState === 'brimstoneStrike'
                && playerState.mutationSkillTarget;
            const hasStrike = Array.from(state.orbitalStrikes.values())
                .some(strike => strike.playerId === playerId);
            if (activeStrike && !hasStrike) {
                addOrbitalStrike({
                    strikeId: `snapshot-${playerId}`,
                    playerId,
                    target: playerState.mutationSkillTarget,
                    alertMs: 0,
                    durationMs: Math.max(100, Number(playerState.mutationSkillRemain) || 100),
                    radius: 6,
                });
            }

            const activeShadow = playerState?.mutationSkillState === 'omenShift'
                && playerState.mutationSkillTarget;
            if (activeShadow && !state.omenShadows.has(playerId)) {
                addOmenShadow({
                    playerId,
                    target: playerState.mutationSkillTarget,
                    remainMs: Math.max(100, Number(playerState.mutationSkillRemain) || 100),
                    shadowHp: playerState.mutationShadowHp,
                    shadowMaxHp: playerState.mutationShadowMaxHp,
                });
            } else if (activeShadow) {
                const shadow = state.omenShadows.get(playerId);
                shadow.shadowHp = Math.max(0, Number(playerState.mutationShadowHp) || 0);
                shadow.shadowMaxHp = Math.max(1, Number(playerState.mutationShadowMaxHp) || shadow.shadowMaxHp);
            }
        }
    }

    function removeOrbitalStrike(strikeId) {
        const strike = state.orbitalStrikes.get(strikeId);
        if (!strike) return;
        disposeObject(strike.mesh);
        state.orbitalStrikes.delete(strikeId);
    }

    function addOmenShadow(payload) {
        const playerId = payload.playerId;
        if (!playerId) return;
        removeOmenShadow(playerId);
        const target = payload.target || {};
        const group = new THREE.Group();
        const spectating = LAN.mutationSpectating
            || (p1?.deadUntil === Infinity && LAN.spectateNetId);
        const viewedId = spectating ? LAN.spectateNetId : LAN.selfId;
        group.visible = playerId !== viewedId;
        group.position.set(
            Number(target.x) || 0,
            Number(target.y) || 0,
            Number(target.z) || 0
        );
        const dark = new THREE.MeshBasicMaterial({
            color: 0x201338,
            transparent: true,
            opacity: 0.88,
            depthWrite: false,
        });
        const violet = new THREE.MeshBasicMaterial({
            color: 0x7a48d8,
            transparent: true,
            opacity: 0.8,
            depthWrite: false,
        });
        const pale = new THREE.MeshBasicMaterial({
            color: 0xcab5ff,
            transparent: true,
            opacity: 0.66,
            depthWrite: false,
        });
        const hitMeshes = [];
        const cubes = [
            [0, 1.68, 0, .32, .32, .32, dark],
            [0, 1.30, 0, .44, .44, .28, dark],
            [0, .98, 0, .34, .18, .24, violet],
            [-.14, .67, 0, .15, .40, .18, violet],
            [ .14, .67, 0, .15, .40, .18, dark],
            [-.37, 1.30, 0, .13, .34, .16, dark],
            [ .37, 1.30, 0, .13, .34, .16, violet],
            [-.39, 1.02, 0, .12, .28, .15, pale],
            [ .39, 1.02, 0, .12, .28, .15, pale],
        ];
        for (const [x, y, z, w, h, d, material] of cubes) {
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
            mesh.position.set(x, y, z);
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            mesh.renderOrder = 22;
            mesh.userData.part = 'body';
            mesh.userData.mutationOmenShadow = true;
            mesh.userData.omenShadowOwnerId = playerId;
            group.add(mesh);
            hitMeshes.push(mesh);
        }
        const healthRing = new THREE.Mesh(
            new THREE.TorusGeometry(0.64, 0.045, 8, 32),
            new THREE.MeshBasicMaterial({
                color: 0xa77bff,
                transparent: true,
                opacity: 0.9,
                depthWrite: false,
            })
        );
        healthRing.rotation.x = Math.PI / 2;
        healthRing.position.y = 0.08;
        healthRing.renderOrder = 21;
        group.add(healthRing);
        ensureEffectRoot().add(group);
        state.omenShadows.set(playerId, {
            mesh: group,
            hitMeshes,
            healthRing,
            shadowHp: Math.max(0, Number(payload.shadowHp) || 0),
            shadowMaxHp: Math.max(1, Number(payload.shadowMaxHp) || 1),
            createdAt: performance.now(),
            expiresAt: performance.now() + Math.max(100, Number(payload.remainMs) || 4000),
        });
    }

    function removeOmenShadow(playerId) {
        const shadow = state.omenShadows.get(playerId);
        if (!shadow) return;
        disposeObject(shadow.mesh);
        state.omenShadows.delete(playerId);
    }

    function mutationOmenShadowMeshes(playerId) {
        return state.omenShadows.get(playerId)?.hitMeshes || [];
    }

    function addBurst(x, y, z, color, size = 1.2, durationMs = 520) {
        const mesh = new THREE.Mesh(
            new THREE.SphereGeometry(0.45, 18, 12),
            new THREE.MeshBasicMaterial({
                color,
                transparent: true,
                opacity: 0.72,
                depthWrite: false,
            })
        );
        mesh.position.set(Number(x) || 0, (Number(y) || 0) + 1, Number(z) || 0);
        ensureEffectRoot().add(mesh);
        state.bursts.push({
            mesh,
            size,
            createdAt: performance.now(),
            expiresAt: performance.now() + durationMs,
        });
    }

    function addCloveAura(playerId, durationMs) {
        removeCloveAura(playerId);
        const mesh = new THREE.Group();
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(0.78, 0.045, 8, 28),
            new THREE.MeshBasicMaterial({
                color: SKILL_META.clove.color,
                transparent: true,
                opacity: 0.86,
                depthWrite: false,
            })
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.85;
        mesh.add(ring);
        ensureEffectRoot().add(mesh);
        state.cloveAuras.set(playerId, {
            mesh,
            ring,
            expiresAt: performance.now() + Math.max(0, Number(durationMs) || 0),
        });
    }

    function removeCloveAura(playerId) {
        const aura = state.cloveAuras.get(playerId);
        if (!aura) return;
        disposeObject(aura.mesh);
        state.cloveAuras.delete(playerId);
    }

    function applyPlayerSkillVisual(playerId, stateName = 'idle') {
        const mode = stateName === 'cloveWait'
            || stateName === 'omenShift'
            ? 'hidden'
            : (stateName === 'cloveRevive' ? 'ghost' : 'normal');
        const isSelf = playerId === LAN.selfId;
        const player = isSelf ? p1 : LAN.models.get(playerId);
        if (!player) return;
        window.PLAYER_SetMutationVisualMode?.(player, mode);
        if (isSelf && ['cloveWait', 'cloveRevive'].includes(stateName)
            && typeof mouse !== 'undefined') {
            mouse.leftDown = false;
            mouse.rightDown = false;
            mouse.aim = false;
            player.reloadEnd = 0;
            player.boltEnd = 0;
            player.meleeEnd = 0;
            player.meleeCombo = 0;
            player.throwFuseActive = false;
            player.throwFuseType = null;
            player.throwFuseInHand = false;
            window.cancelThrowFuse?.(player);
        }
        if (mode === 'hidden') {
            player.baseVisible = false;
            if (stateName === 'cloveWait') player.hp = 0;
            player.aiming = false;
            player.aimStage = 0;
        } else if (mode === 'ghost') {
            player.baseVisible = true;
            player.deadUntil = 0;
            player.hp = 0;
            player.aiming = false;
            player.aimStage = 0;
            if (!isSelf && player.mesh) player.mesh.visible = true;
        } else if (!isSelf) {
            player.baseVisible = true;
            if (player.mesh) player.mesh.visible = true;
        }
        if (player.gunHolder) {
            player.gunHolder.visible = mode === 'normal' && player.baseVisible;
        }
    }

    function resetAllSkillVisuals() {
        applyPlayerSkillVisual(LAN.selfId, 'idle');
        for (const playerId of LAN.models.keys()) {
            applyPlayerSkillVisual(playerId, 'idle');
        }
    }

    function handleEffect(msg) {
        const payload = msg || {};
        if (LAN.mutationSpectating
            && (payload.pairingId || null) !== (LAN.mutationSpectatePairingId || null)) {
            return;
        }
        if (payload.kind === 'phoenixMark') {
            addMarker(payload.playerId, payload.x, payload.y, payload.z, payload.durationMs);
            return;
        }
        if (payload.kind === 'phoenixReturn') {
            removeMarker(payload.playerId);
            addBurst(payload.x, payload.y, payload.z, SKILL_META.phoenix.color, 2.2);
            if (payload.playerId === LAN.selfId && typeof p1 !== 'undefined') {
                p1.pos.set(Number(payload.x) || 0, Number(payload.y) || 0, Number(payload.z) || 0);
                p1.prevY = p1.pos.y;
                p1.vy = 0;
                p1.onGround = true;
                p1.hp = Number(payload.hp) || p1.maxHp || 100;
                p1.armor = Math.max(0, Number(payload.armor) || 0);
                p1.cam.position.set(p1.pos.x, p1.pos.y + p1.eyeH, p1.pos.z);
            }
            return;
        }
        if (payload.kind === 'isoCarpetStart') {
            addCarpet(payload);
            return;
        }
        if (payload.kind === 'isoCarpetEnd') {
            removeCarpet(payload.carpetId || payload.playerId || 'iso');
            return;
        }
        if (payload.kind === 'isoHit') {
            for (const markerPlayerId of Array.from(state.markers.keys())) removeMarker(markerPlayerId);
            for (const carpetId of Array.from(state.carpets.keys())) removeCarpet(carpetId);
            state.transitionUntil = performance.now() + Math.max(0, Number(payload.remainMs) || 600);
            return;
        }
        if (payload.kind === 'isoArenaStart') {
            state.transitionUntil = 0;
            if (currentMapId() === 'mutation_skill_arena') {
                state.wallClearAt = performance.now() + Math.max(0, Number(payload.wallsMs) || 3000);
                state.wallsCleared = false;
            }
            return;
        }
        if (payload.kind === 'isoWallsClear') {
            clearArenaWalls();
            return;
        }
        if (payload.kind === 'isoArenaExit') {
            clearArenaWalls();
            state.arena = null;
            state.transitionUntil = 0;
            return;
        }
        if (payload.kind === 'brimstoneTarget') {
            addOrbitalStrike(payload);
            return;
        }
        if (payload.kind === 'brimstoneEnd') {
            removeOrbitalStrike(payload.strikeId || payload.playerId || 'orbital');
            return;
        }
        if (payload.kind === 'omenShiftStart') {
            addOmenShadow(payload);
            applyPlayerSkillVisual(payload.playerId, 'omenShift');
            setOmenPreviewFromPayload(payload.playerId, payload.target, payload.origin);
            return;
        }
        if (payload.kind === 'omenShadowHit') {
            const shadow = state.omenShadows.get(payload.playerId);
            if (shadow) {
                shadow.shadowHp = Math.max(0, Number(payload.shadowHp) || 0);
                shadow.shadowMaxHp = Math.max(1, Number(payload.shadowMaxHp) || shadow.shadowMaxHp);
            }
            addBurst(payload.x, payload.y + 1.1, payload.z, 0x9d6cff, 1.2, 360);
            return;
        }
        if (payload.kind === 'omenShiftComplete') {
            removeOmenShadow(payload.playerId);
            clearOmenPreview(payload.playerId);
            applyPlayerSkillVisual(payload.playerId, 'idle');
            const target = payload.target || {};
            if (payload.playerId === LAN.selfId && typeof p1 !== 'undefined') {
                p1.baseVisible = true;
                p1.deadUntil = 0;
                p1.pos.set(
                    Number(target.x) || 0,
                    Number(target.y) || 0,
                    Number(target.z) || 0
                );
                p1.prevY = p1.pos.y;
                p1.vy = 0;
                p1.onGround = true;
                p1.cam.position.set(p1.pos.x, p1.pos.y + p1.eyeH, p1.pos.z);
                p1.cam.rotation.set(p1.pitch, p1.yaw, 0);
                lanNotify('离魂完成', 1200);
            }
            addBurst(
                Number(target.x) || 0,
                Number(target.y) || 0,
                Number(target.z) || 0,
                SKILL_META.omen.color,
                2.4,
                620
            );
            return;
        }
        if (payload.kind === 'omenShiftCancel') {
            removeOmenShadow(payload.playerId);
            clearOmenPreview(payload.playerId);
            applyPlayerSkillVisual(payload.playerId, 'idle');
            const origin = payload.origin || {};
            if (payload.playerId === LAN.selfId && typeof p1 !== 'undefined') {
                p1.baseVisible = true;
                p1.deadUntil = 0;
                p1.pos.set(
                    Number(origin.x) || p1.pos.x,
                    Number(origin.y) || 0,
                    Number(origin.z) || p1.pos.z
                );
                p1.prevY = p1.pos.y;
                p1.vy = 0;
                p1.onGround = true;
                if (Number.isFinite(Number(origin.yaw))) p1.yaw = Number(origin.yaw);
                if (Number.isFinite(Number(origin.pitch))) p1.pitch = Number(origin.pitch);
                p1.cam.position.set(p1.pos.x, p1.pos.y + p1.eyeH, p1.pos.z);
                p1.cam.rotation.set(p1.pitch, p1.yaw, 0);
                lanNotify(payload.reason === 'destroyed'
                    ? '阴影被摧毁 · 离魂取消'
                    : '离魂已取消', 1500);
            }
            return;
        }
        if (payload.kind === 'cloveWait') {
            removeMarker(payload.playerId);
            removeCloveAura(payload.playerId);
            applyPlayerSkillVisual(payload.playerId, 'cloveWait');
            if (payload.playerId === LAN.selfId && typeof p1 !== 'undefined') {
                window.DEATH_TRANSITION_start?.();
                lanNotify(`按 ${keyLabel()} 选择化蝶`, 2200);
            }
            return;
        }
        if (payload.kind === 'cloveReviveStart') {
            removeCloveAura(payload.playerId);
            applyPlayerSkillVisual(payload.playerId, 'cloveRevive');
            if (payload.playerId === LAN.selfId && typeof p1 !== 'undefined') {
                window.DEATH_TRANSITION_reset?.();
                p1.deadUntil = 0;
                p1.baseVisible = true;
                p1.hp = 0;
                p1.input.fire = false;
                p1.input.aim = false;
                p1.input.triggerPressed = false;
            }
            return;
        }
        if (payload.kind === 'cloveReviveComplete') {
            removeCloveAura(payload.playerId);
            applyPlayerSkillVisual(payload.playerId, 'idle');
            addBurst(payload.x, payload.y, payload.z, SKILL_META.clove.color, 1.8);
            if (payload.playerId === LAN.selfId && typeof p1 !== 'undefined') {
                p1.hp = HP_MAX;
                p1.armor = 0;
                p1.deadUntil = 0;
                p1.baseVisible = true;
                window.DEATH_TRANSITION_reset?.();
            }
            return;
        }
    }

    function clearArenaWalls() {
        if (state.wallsCleared) return;
        state.wallsCleared = true;
        window.MUTATION_SKILL_ARENA_clearWalls?.();
        if (currentMapId() === 'mutation_skill_arena') {
            addBurst(0, 0, 11, 0xa8d8ff, 3.4, 650);
            addBurst(0, 0, -11, 0xa8d8ff, 3.4, 650);
        }
    }

    function handleArenaEnter(msg) {
        if (!msg || typeof _lanMutationSetScene !== 'function') return;
        _lanMutationSetScene(msg.mapId, msg.spawn, true, { preserveCombat: true });
        LAN.mutationSelf = {
            ...(LAN.mutationSelf || {}),
            pairingId: msg.pairingId,
            opponentId: msg.opponentId,
            opponentName: msg.opponentName,
            mapId: msg.mapId,
            hub: false,
            waitingOnHub: false,
            active: true,
        };
        LAN.mapId = msg.mapId;
        LAN.phase = 'mutation_duel';
        gameState = 'combat';
        state.arena = {
            pairingId: msg.pairingId,
            opponentId: msg.opponentId,
            opponentName: msg.opponentName,
            isActor: !!msg.isActor,
            wallsRemainAt: msg.wallsRemain,
            duelRemainAt: msg.duelRemain,
            receivedAt: performance.now(),
        };
        state.transitionUntil = 0;
        state.wallClearAt = performance.now() + Math.max(0, Number(msg.wallsRemain) || 0);
        state.wallsCleared = false;
        lanNotify('决斗通牒 · 3 秒后墙体消失', 1500);
    }

    function handleArenaExit(msg) {
        if (!msg || typeof _lanMutationSetScene !== 'function') return;
        clearArenaWalls();
        _lanMutationSetScene(msg.mapId, msg.spawn, true, { preserveCombat: true });
        LAN.mapId = msg.mapId;
        LAN.phase = 'mutation_duel';
        gameState = 'combat';
        LAN.mutationSelf = {
            ...(LAN.mutationSelf || {}),
            mapId: msg.mapId,
            hub: false,
            active: true,
        };
        state.arena = null;
        state.transitionUntil = 0;
        lanNotify('决斗时限结束 · 已返回原地图', 1600);
    }

    function viewedMutationPlayerId() {
        if (!LAN.active || LAN.mode !== 'mutation') return null;
        const spectating = LAN.mutationSpectating
            || (p1?.deadUntil === Infinity && LAN.spectateNetId);
        return spectating ? LAN.spectateNetId : LAN.selfId;
    }

    function viewedMutationPlayerState() {
        if (!LAN.active || LAN.mode !== 'mutation') return null;
        const spectating = LAN.mutationSpectating
            || (p1?.deadUntil === Infinity && LAN.spectateNetId);
        const playerId = spectating ? LAN.spectateNetId : LAN.selfId;
        if (!playerId) return null;
        if (!spectating && state.self) {
            return {
                mutationSkillState: state.self.state,
                mutationSkillRemain: remainingSelf(performance.now()),
                mutationSkillTarget: state.self.target || null,
            };
        }
        return LAN.playerStates?.get(playerId) || null;
    }

    function setOmenPreviewFromPayload(playerId, target, origin = null) {
        if (playerId !== viewedMutationPlayerId() || !target) return;
        state.omenPreview = {
            x: Number(target.x) || 0,
            y: Number(target.y) || 0,
            z: Number(target.z) || 0,
            origin: origin ? { ...origin } : null,
        };
    }

    function clearOmenPreview(playerId = null) {
        if (playerId && playerId !== viewedMutationPlayerId()) return;
        state.omenPreview = null;
        state.lastOmenLookSentAt = 0;
    }

    function syncOmenPreviewFromSnapshots() {
        const viewedId = viewedMutationPlayerId();
        for (const [shadowId, shadow] of state.omenShadows) {
            shadow.mesh.visible = shadowId !== viewedId;
        }
        const viewed = viewedId ? LAN.playerStates?.get(viewedId) : null;
        if (viewed?.mutationSkillState === 'omenShift' && viewed.mutationSkillTarget) {
            setOmenPreviewFromPayload(viewedId, viewed.mutationSkillTarget);
        } else if (state.omenPreview && LAN.mutationSpectating) {
            state.omenPreview = null;
        }
    }

    function applyOmenCameraOverride(player, securityActive = false) {
        if (!state.omenPreview || !player?.cam || securityActive) return false;
        const viewed = viewedMutationPlayerState();
        const active = viewed?.mutationSkillState === 'omenShift'
            || (!LAN.mutationSpectating && state.self?.state === 'omenShift');
        if (!active) return false;
        player.cam.position.set(
            state.omenPreview.x,
            state.omenPreview.y + (Number(player.eyeH) || 1.6),
            state.omenPreview.z
        );
        if (!LAN.mutationSpectating) {
            player.cam.rotation.set(
                Number(player.pitch) || 0,
                Number(player.yaw) || 0,
                0,
                'YXZ'
            );
        }
        player.cam.updateMatrixWorld(true);
        return true;
    }

    function isFirstPersonGhost() {
        const viewed = viewedMutationPlayerState();
        return viewed?.mutationSkillState === 'cloveRevive';
    }

    function isFirstPersonHidden() {
        const viewed = viewedMutationPlayerState();
        return viewed?.mutationSkillState === 'cloveWait'
            || viewed?.mutationSkillState === 'omenShift';
    }

    function updatePhoenixOverlay(now) {
        ensureUi();
        const viewed = viewedMutationPlayerState();
        const active = viewed?.mutationSkillState === 'phoenixMark';
        state.phoenixOverlay.style.display = active ? 'block' : 'none';
        if (active) {
            const pulse = 0.72 + 0.28 * Math.sin(now * 0.008);
            state.phoenixOverlay.style.opacity = String(0.58 + pulse * 0.22);
        }
    }

    function applyStateMessage(msg) {
        state.self = msg;
        state.selfReceivedAt = performance.now();
        state.selfRemain = Math.max(0, Number(msg.remainMs) || 0);
        if (!['cloveWait', 'cloveRevive', 'cloveAlive'].includes(msg.state)) {
            removeCloveAura(LAN.selfId);
        }
        if (msg.state === 'cloveWait') {
            applyPlayerSkillVisual(LAN.selfId, 'cloveWait');
            if (p1?.mutationSkillVisualMode === 'hidden') {
                window.DEATH_TRANSITION_start?.();
            }
        } else if (msg.state === 'cloveRevive') {
            applyPlayerSkillVisual(LAN.selfId, 'cloveRevive');
            window.DEATH_TRANSITION_reset?.();
        } else if (msg.state === 'cloveAlive') {
            applyPlayerSkillVisual(LAN.selfId, 'idle');
            window.DEATH_TRANSITION_reset?.();
        } else if (msg.state === 'omenShift') {
            applyPlayerSkillVisual(LAN.selfId, 'omenShift');
            setOmenPreviewFromPayload(LAN.selfId, msg.target, msg.origin);
        } else if (msg.skillId === 'omen' && msg.state === 'idle') {
            clearOmenPreview(LAN.selfId);
            applyPlayerSkillVisual(LAN.selfId, 'idle');
        }
        updateUi(performance.now());
    }

    function handleMessage(msg) {
        if (!msg) return false;
        if (msg.type === 'mutationSkillState') {
            applyStateMessage(msg);
            return true;
        }
        if (msg.type === 'mutationSkillEffect') {
            handleEffect(msg);
            return true;
        }
        if (msg.type === 'mutationSkillArenaEnter') {
            handleArenaEnter(msg);
            return true;
        }
        if (msg.type === 'mutationSkillArenaExit') {
            handleArenaExit(msg);
            return true;
        }
        return false;
    }

    function keyLabel() {
        return window.KEYBINDS?.label?.('skill') || 'X';
    }

    function remainingSelf(now) {
        if (!state.self) return 0;
        return Math.max(0, state.selfRemain - Math.max(0, now - state.selfReceivedAt));
    }

    function currentCastYaw() {
        if (typeof p1 === 'undefined' || !p1?.cam) return 0;
        const direction = new THREE.Vector3(0, 0, -1)
            .applyQuaternion(p1.cam.quaternion);
        const horizontal = Math.hypot(direction.x, direction.z);
        if (horizontal < 0.001) return Number(p1.yaw) || 0;
        return Math.atan2(-direction.x, -direction.z);
    }

    function isSelfStatus(...statuses) {
        return !!state.self && statuses.includes(state.self.state);
    }

    function blocksMovement() {
        if (LAN.mode !== 'mutation' || !LAN.active) return false;
        if (performance.now() < state.transitionUntil) return true;
        if (state.self?.actionPolicy) return !state.self.actionPolicy.canMove;
        return isSelfStatus(
            'cloveWait', 'phoenixReturnLock',
            'brimstoneAim', 'omenAim', 'omenShift'
        );
    }

    function blocksCombat() {
        if (LAN.mode !== 'mutation' || !LAN.active) return false;
        if (performance.now() < state.transitionUntil) return true;
        if (state.self?.actionPolicy) return !state.self.actionPolicy.canUseWeapons;
        return isSelfStatus(
            'cloveWait', 'cloveRevive', 'phoenixReturnLock',
            'brimstoneAim', 'omenAim', 'omenShift'
        );
    }

    function blocksThrowables() {
        if (LAN.mode !== 'mutation' || !LAN.active) return false;
        if (performance.now() < state.transitionUntil) return true;
        if (state.self?.actionPolicy) return !state.self.actionPolicy.canUseThrowables;
        return isSelfStatus(
            'cloveWait', 'cloveRevive', 'phoenixReturnLock',
            'brimstoneAim', 'omenAim', 'omenShift'
        );
    }

    function _choiceKeyLabel(index) {
        return window.KEYBINDS?.label?.(`skillChoice${index + 1}`) || String(index + 7);
    }

    function updateSelectionUi() {
        const self = state.self;
        const open = LAN.active && LAN.mode === 'mutation'
            && !LAN.mutationSpectating
            && self?.selectionOpen
            && Array.isArray(self.offeredSkillIds)
            && self.offeredSkillIds.length === 3;
        if (!state.selectionPanel) return;
        state.selectionPanel.style.display = open ? 'flex' : 'none';
        if (open && !state.selectionPointerReleased) {
            state.selectionPointerReleased = true;
            if (document.pointerLockElement) document.exitPointerLock();
        } else if (!open && state.selectionPointerReleased) {
            state.selectionPointerReleased = false;
            window.requestGamePointerLock?.();
        }
        if (!open) return;
        const signature = `${self.offeredSkillIds.join(',')}|${self.skillId || ''}`;
        if (state.selectionSignature === signature) return;
        state.selectionSignature = signature;
        state.selectionPanel.innerHTML = `
            <div class="mutation-skill-selection-head">
                <strong>选择本场异变技能</strong>
                <span>首轮进入战斗地图前未选择将自动随机</span>
            </div>
            <div class="mutation-skill-selection-cards">
                ${self.offeredSkillIds.map((skillId, index) => {
                    const meta = SKILL_META[skillId] || {
                        icon: '?', name: skillId, description: '', color: 0xffffff,
                    };
                    const selected = self.skillId === skillId;
                    const color = `#${meta.color.toString(16).padStart(6, '0')}`;
                    return `
                        <button type="button" class="mutation-skill-choice${selected ? ' selected' : ''}"
                            data-skill-id="${skillId}" style="--choice-color:${color}">
                            <span class="mutation-choice-key">${_choiceKeyLabel(index)}</span>
                            <span class="mutation-choice-icon">${meta.icon}</span>
                            <strong>${meta.name}</strong>
                            <small>${meta.description}</small>
                        </button>
                    `;
                }).join('')}
            </div>
        `;
    }

    function updateOmenOverlay(now) {
        if (!state.omenOverlay) return;
        const spectating = LAN.active && LAN.mode === 'mutation' && LAN.mutationSpectating;
        const viewed = spectating ? viewedMutationPlayerState() : state.self;
        const active = LAN.active && LAN.mode === 'mutation'
            && viewed?.state === 'omenShift'
            || (spectating && viewed?.mutationSkillState === 'omenShift');
        state.omenOverlay.style.display = active ? 'flex' : 'none';
        if (active) {
            const remainMs = spectating
                ? Math.max(0, Number(viewed?.mutationSkillRemain) || 0)
                : remainingSelf(now);
            const remain = (remainMs / 1000).toFixed(1);
            state.omenOverlay.innerHTML = `
                <strong>离魂传送中</strong>
                <span>剩余 ${remain}s${spectating ? '' : ` · 再次按 ${keyLabel()} 取消`}</span>
            `;
        }
    }

    function updateUi(now) {
        ensureUi();
        updatePhoenixOverlay(now);
        updateOmenOverlay(now);
        updateSelectionUi();
        syncTacticalMap();
        const activeMutation = LAN.active && LAN.mode === 'mutation' && !LAN.mutationSpectating;
        const spectatingMutation = LAN.active && LAN.mode === 'mutation' && LAN.mutationSpectating;
        const viewedState = spectatingMutation ? viewedMutationPlayerState() : null;
        const self = spectatingMutation && viewedState?.mutationSkillId
            ? {
                __spectating: true,
                skillId: viewedState.mutationSkillId,
                name: '',
                used: !!viewedState.mutationSkillUsed,
                state: viewedState.mutationSkillState || 'idle',
                remainMs: Math.max(0, Number(viewedState.mutationSkillRemain) || 0),
                selectionOpen: false,
                blockedByArena: false,
            }
            : state.self;
        const hudVisible = (activeMutation && self)
            || (spectatingMutation && !!self?.skillId);
        state.hud.style.display = hudVisible ? 'flex' : 'none';
        state.arenaBanner.style.display = state.arena && currentMapId() === 'mutation_skill_arena'
            ? 'block'
            : 'none';
        if (!hudVisible || !self) {
            state.prompt.style.display = 'none';
            return;
        }
        const meta = SKILL_META[self.skillId] || {
            icon: '?',
            name: self.name || '技能',
            description: '',
            color: 0xffffff,
        };
        const iconEl = document.getElementById('lanMutationSkillIcon');
        const nameEl = document.getElementById('lanMutationSkillName');
        const descriptionEl = document.getElementById('lanMutationSkillDescription');
        const statusEl = document.getElementById('lanMutationSkillStatus');
        if (iconEl) {
            iconEl.textContent = meta.icon;
            iconEl.style.setProperty('--skill-color', `#${meta.color.toString(16).padStart(6, '0')}`);
        }
        if (nameEl) nameEl.textContent = meta.name;
        if (descriptionEl) descriptionEl.textContent = meta.description;
        const remainMs = self.__spectating
            ? self.remainMs
            : remainingSelf(now);
        const remainSec = (remainMs / 1000).toFixed(1);
        let status = self.__spectating ? '观战中 · 可用' : `${keyLabel()} 可用`;
        if (self.__spectating) {
            if (self.state === 'brimstoneAim') status = `观战中 · 战术地图选点 ${remainSec}s`;
            else if (self.state === 'omenAim') status = `观战中 · 离魂选点 ${remainSec}s`;
            else if (self.state === 'brimstoneStrike') status = `观战中 · 天基光束 ${remainSec}s`;
            else if (self.state === 'omenShift') status = `观战中 · 离魂传送 ${remainSec}s`;
            else if (self.state === 'phoenixMark') status = `观战中 · 火印 ${remainSec}s`;
            else if (self.state === 'cloveWait') status = `观战中 · 等待化蝶 ${remainSec}s`;
            else if (self.state === 'cloveRevive') status = `观战中 · 化蝶幽灵 ${remainSec}s`;
            else if (self.state === 'cloveAlive') status = `观战中 · 复活击杀窗口 ${remainSec}s`;
            else if (self.state === 'isoCarpet') status = '观战中 · 决斗通牒展开';
            else if (self.state === 'isoTransition') status = '观战中 · 决斗转场';
            else if (self.used) status = '观战中 · 本回合已使用';
        } else if (self.selectionOpen) {
            status = '请从三个技能中选择一个';
        } else if (self.state === 'brimstoneAim') {
            status = `战术地图选点 ${remainSec}s · ${keyLabel()} 取消`;
        } else if (self.state === 'omenAim') {
            status = `离魂选点 ${remainSec}s · ${keyLabel()} 取消`;
        } else if (self.state === 'brimstoneStrike') {
            status = `天基光束剩余 ${remainSec}s`;
        } else if (self.state === 'omenShift') {
            status = `离魂传送 ${remainSec}s · ${keyLabel()} 取消`;
        } else if (LAN.mode === 'mutation' && ['mutation_hub', 'mutation_prep'].includes(LAN.phase)) {
            status = '进入正式对决后可用';
        } else if (self.blockedByArena || currentMapId() === 'mutation_skill_arena') {
            status = '决斗场内无法使用技能';
        } else if (self.state === 'phoenixMark') {
            status = `火印剩余 ${remainSec}s · 再按${keyLabel()}无效`;
        } else if (self.state === 'cloveWait') {
            status = `${remainSec}s 内按 ${keyLabel()} 选择化蝶`;
        } else if (self.state === 'cloveRevive') {
            status = `幽灵引导 ${remainSec}s · 再按 ${keyLabel()} 立即复活`;
        } else if (self.state === 'cloveAlive') {
            status = `复活后必须击杀 ${remainSec}s`;
        } else if (self.state === 'isoCarpet') {
            status = '能量地毯展开中';
        } else if (self.state === 'isoTransition' || performance.now() < state.transitionUntil) {
            status = '决斗转场中';
        } else if (self.used) {
            status = '本回合已使用';
        } else if (self.skillId === 'clove') {
            status = '致命伤后按 ' + keyLabel() + ' 复活';
        }
        if (statusEl) statusEl.textContent = status;

        if (self.__spectating) {
            state.prompt.style.display = 'none';
        } else if (self.state === 'cloveWait') {
            state.prompt.textContent = `按 ${keyLabel()} 选择化蝶 · ${remainSec}s`;
            state.prompt.style.display = 'block';
        } else if (self.state === 'cloveRevive') {
            state.prompt.textContent = `化蝶引导中 · 再按 ${keyLabel()} 立即复活`;
            state.prompt.style.display = 'block';
        } else {
            state.prompt.style.display = 'none';
        }

        if (state.arena) {
            const elapsed = (now - state.arena.receivedAt) / 1000;
            const duelRemain = Math.max(0, state.arena.duelRemainAt / 1000 - elapsed);
            const wallRemain = Math.max(0, state.wallClearAt - now) / 1000;
            state.arenaBanner.textContent = wallRemain > 0
                ? `决斗通牒 · 墙体 ${wallRemain.toFixed(1)}s`
                : `决斗通牒 · 剩余 ${duelRemain.toFixed(1)}s · 场内禁用技能`;
        }
    }

    function tick(now = performance.now()) {
        syncWorldEffectsFromSnapshots();
        syncOmenPreviewFromSnapshots();
        if (!LAN.mutationSpectating && state.self?.state === 'omenShift'
            && now - state.lastOmenLookSentAt >= 33) {
            state.lastOmenLookSentAt = now;
            LANNET.send({
                type: 'mutationSkillLook',
                yaw: Number(p1?.yaw) || 0,
                pitch: Number(p1?.pitch) || 0,
            });
        }
        if (LAN.active && LAN.mode === 'mutation'
            && state.wallClearAt > 0 && now >= state.wallClearAt) {
            clearArenaWalls();
        }
        if (LAN.mutationSpectating && currentMapId() === 'mutation_skill_arena'
            && !state.wallsCleared) {
            const pairingId = LAN.mutationSpectatePairingId;
            const pairing = LAN.mutation?.pairings?.find(item => item.id === pairingId);
            if (pairing && Number(pairing.skillArenaWallsRemain) <= 0
                && LAN.phase === 'mutation_duel') {
                clearArenaWalls();
            }
        }
        if (state.self && state.self.state === 'cloveWait' && remainingSelf(now) <= 0) {
            // 等待服务端结算死亡，不在客户端自行判负。
        }
        for (const [id, marker] of state.markers) {
            if (now >= marker.expiresAt) {
                removeMarker(id);
                continue;
            }
            const pulse = 0.72 + Math.sin(now * 0.008) * 0.16;
            marker.ring.scale.setScalar(pulse);
            marker.column.material.opacity = 0.12 + pulse * 0.1;
        }
        for (const [id, carpet] of state.carpets) {
            if (now >= carpet.reachesAt) {
                removeCarpet(id);
                continue;
            }
            const progress = Math.max(0, Math.min(1,
                (now - carpet.createdAt) / Math.max(1, carpet.durationMs)));
            const reach = Math.max(0.05, carpet.length * progress);
            carpet.surface.scale.z = reach;
            carpet.leading.position.z = -reach;
            const pulse = 0.88 + 0.12 * Math.sin(now * 0.016);
            carpet.leading.scale.x = pulse;
        }
        for (const [id, strike] of state.orbitalStrikes) {
            if (now >= strike.strikeEndsAt) {
                removeOrbitalStrike(id);
                continue;
            }
            const warning = now < strike.alertEndsAt;
            const alertRemain = Math.max(0, strike.alertEndsAt - now);
            const alertProgress = strike.alertEndsAt > strike.createdAt
                ? 1 - alertRemain / Math.max(1, strike.alertEndsAt - strike.createdAt)
                : 1;
            strike.ring.visible = warning;
            strike.ring.scale.setScalar(1.08 - alertProgress * 0.34);
            strike.ring.rotation.z += 0.012;
            strike.fill.material.opacity = warning
                ? 0.10 + alertProgress * 0.14
                : 0.24 + 0.06 * Math.sin(now * 0.02);
            strike.beam.visible = !warning;
            strike.beam.material.opacity = warning
                ? 0
                : 0.28 + 0.12 * Math.sin(now * 0.035);
        }
        for (const [id, shadow] of state.omenShadows) {
            if (now >= shadow.expiresAt) {
                removeOmenShadow(id);
                continue;
            }
            const ratio = Math.max(0, Math.min(1,
                shadow.shadowHp / Math.max(1, shadow.shadowMaxHp)));
            shadow.healthRing.scale.setScalar(Math.max(0.35, ratio));
            shadow.healthRing.rotation.z += 0.018;
            shadow.healthRing.material.opacity = 0.62 + 0.28 * Math.sin(now * 0.012);
            shadow.mesh.position.y += Math.sin(now * 0.009 + id.length) * 0.0007;
        }
        for (const [id, aura] of state.cloveAuras) {
            if (now >= aura.expiresAt) {
                removeCloveAura(id);
                continue;
            }
            const position = worldPlayerPosition(id);
            if (position) aura.mesh.position.set(position.x, position.y, position.z);
            aura.ring.rotation.z += 0.025;
        }
        for (let index = state.bursts.length - 1; index >= 0; index--) {
            const burst = state.bursts[index];
            if (now >= burst.expiresAt) {
                disposeObject(burst.mesh);
                state.bursts.splice(index, 1);
                continue;
            }
            const progress = (now - burst.createdAt) / Math.max(1, burst.expiresAt - burst.createdAt);
            const scale = 0.6 + progress * burst.size;
            burst.mesh.scale.setScalar(scale);
            burst.mesh.material.opacity = Math.max(0, 0.72 * (1 - progress));
        }
        updateUi(now);
    }

    function tryUse() {
        if (!LAN.active || LAN.mode !== 'mutation') return false;
        if (LAN.mutationSpectating || p1?.deadUntil === Infinity) return true;
        const self = state.self;
        if (!self) return true;
        if (['brimstoneAim', 'omenAim', 'omenShift'].includes(self.state)) {
            LANNET.send({ type: 'mutationSkillCancel' });
            return true;
        }
        if (self.state === 'cloveWait' || self.state === 'cloveRevive') {
            LANNET.send({ type: 'mutationSkillUse' });
            return true;
        }
        if (LAN.phase !== 'mutation_duel') {
            if (self.selectionOpen) {
                lanNotify('请先选择本场异变技能', 1400);
                return true;
            }
            lanNotify('进入正式对决后才能使用技能', 1400);
            return true;
        }
        if (performance.now() < state.transitionUntil
            || self.blockedByArena || currentMapId() === 'mutation_skill_arena') {
            lanNotify('决斗场内无法使用技能', 1200);
            return true;
        }
        if (self.used || self.state !== 'idle') {
            if (self.state === 'isoCarpet') lanNotify('决斗通牒正在展开', 900);
            else if (self.state === 'phoenixMark') lanNotify('再火一回仍在生效', 900);
            return true;
        }
        if (self.skillId === 'clove') {
            lanNotify('化蝶只能在受到致命伤后按 ' + keyLabel(), 1400);
            return true;
        }
        LANNET.send({
            type: 'mutationSkillUse',
            yaw: currentCastYaw(),
        });
        return true;
    }

    function reset() {
        clearWorldEffects();
        resetAllSkillVisuals();
        state.self = null;
        state.selfReceivedAt = 0;
        state.selfRemain = 0;
        state.transitionUntil = 0;
        state.arena = null;
        state.wallClearAt = 0;
        state.wallsCleared = false;
        ensureUi();
        state.hud.style.display = 'none';
        state.prompt.style.display = 'none';
        state.arenaBanner.style.display = 'none';
        if (state.phoenixOverlay) state.phoenixOverlay.style.display = 'none';
        if (state.selectionPanel) state.selectionPanel.style.display = 'none';
        if (state.omenOverlay) state.omenOverlay.style.display = 'none';
        state.selectionPointerReleased = false;
    }

    function onPairingReturn() {
        clearWorldEffects();
        resetAllSkillVisuals();
        state.transitionUntil = 0;
        state.arena = null;
        if (state.self) {
            state.self = {
                ...state.self,
                state: 'idle',
                used: true,
                remainMs: 0,
                blockedByArena: false,
                arenaLocked: false,
                arenaWallsRemain: 0,
                arenaRemain: 0,
            };
            state.selfReceivedAt = performance.now();
            state.selfRemain = 0;
        }
        updateUi(performance.now());
    }

    window.LAN_MUTATION_SKILLS_use = tryUse;
    window.LAN_MUTATION_SKILLS_choose = chooseSkill;
    window.LAN_MUTATION_SKILLS_chooseIndex = chooseSkillByIndex;
    window.LAN_MUTATION_SKILLS_getOmenShadowMeshes = mutationOmenShadowMeshes;
    window.LAN_MUTATION_SKILLS_getOmenShadowHp = playerId => (
        state.omenShadows.get(playerId)?.shadowHp ?? null
    );
    window.LAN_MUTATION_SKILLS_handleMessage = handleMessage;
    window.LAN_MUTATION_SKILLS_tick = tick;
    window.LAN_MUTATION_SKILLS_blocksMovement = blocksMovement;
    window.LAN_MUTATION_SKILLS_blocksCombat = blocksCombat;
    window.LAN_MUTATION_SKILLS_blocksThrowables = blocksThrowables;
    window.LAN_MUTATION_SKILLS_isFirstPersonGhost = isFirstPersonGhost;
    window.LAN_MUTATION_SKILLS_isFirstPersonHidden = isFirstPersonHidden;
    window.LAN_MUTATION_SKILLS_applyCamera = applyOmenCameraOverride;
    window.LAN_MUTATION_SKILLS_onSceneChange = onSceneChange;
    window.LAN_MUTATION_SKILLS_onPairingReturn = onPairingReturn;
    window.LAN_MUTATION_SKILLS_reset = reset;
    window.LAN_MUTATION_SKILLS = Object.freeze({
        handleMessage,
        tick,
        use: tryUse,
        blocksMovement,
        blocksCombat,
        blocksThrowables,
        isFirstPersonGhost,
        isFirstPersonHidden,
        reset,
        onPairingReturn,
        get state() { return state.self; },
        get arena() { return state.arena; },
        get markerCount() { return state.markers.size; },
        get carpetCount() { return state.carpets.size; },
        get orbitalStrikeCount() { return state.orbitalStrikes.size; },
        get omenShadowCount() { return state.omenShadows.size; },
        get tacticalOpen() { return !!state.tacticalOpen; },
        get tacticalTarget() {
            return state.tacticalTarget ? { ...state.tacticalTarget } : null;
        },
        get tacticalMapData() {
            return {
                ziplines: state.tacticalDrawnZiplines,
                visibleEnemies: state.tacticalDrawnVisibleEnemies,
            };
        },
    });
})();
