// ===== js/lan/lan_game.js – 局域网团队战客户端 =====

const LAN = {
    active: false,
    selfId: null,
    selfName: '',
    room: null,
    mode: 'team',
    phase: 'lobby',
    freeObserver: { active: false, pending: false },
    round: 0,
    blueScore: 0,
    redScore: 0,
    mapId: 'battlefield',
    models: new Map(),
    playerStates: new Map(),
    nextRemoteNumericId: 100,
    lastStateSentAt: 0,
    lastRoundKey: null,
    spectateNetId: null,
    spectateWeaponKey: null,
    spectateSkinId: null,
    spectateViewWeapon: null,
    lastDeathNoticeAt: 0,
    lastSavedMatchId: null,
    roundReportCache: null,
    roundReportVisible: false,
    localInfo: null,
    localDirectAddress: '',
    inviteCode: '',
    codeGeneratePromise: null,
    codeRoomCode: '',
    reconnectPending: false,
    hostExitHandled: false,
    returnedToRoom: false,
    preloadPromise: null,
    preloadReadyKey: '',
    preloadTaskCount: 0,
    preloadWeaponProfile: '',
    lastPreloadMs: 0,
    loadingActive: false,
    loadingReportTimer: 0,
    connectionLostTimer: 0,
    spawnReady: false,
    matchEndSummaryTimer: 0,
    lastMatchEndId: null,
    teamVision: { blue: [], red: [] },
    mutation: null,
    mutationSelf: null,
    mutationDriverForAI: [],
    mutationSpectating: false,
    mutationSpectatePairingId: null,
    flashViewStates: new Map(),
};

window.LAN = LAN;

const LAN_TEAM_COLORS = {
    blue: 0x3a7bd5,
    red: 0xd54a3a,
};
const LAN_TEAM_NUMBER_TEXTURES = new Map();

const LAN_MATCH_OUTCOME_MS = 2200;

const LAN_MAP_NAMES = Object.freeze({
    battlefield: '战场',
    desert: '沙漠',
    indoor_complex: '设备间',
    medieval_manor: '庄园',
    abandoned_factory: '废弃工厂',
    mutation_hub: '异变集结平台',
    mutation_skill_arena: '决斗通牒竞技场',
});

const LAN_ROOM_MODE_NAMES = Object.freeze({
    team: '团队作战',
    survival: '生存模式',
    ffa: '乱斗模式',
    mutation: '异变轮战',
});

const LAN_SPAWN_OFFSETS = [
    [0, 0],
    [-2.0, 1.7],
    [2.0, 1.7],
    [-2.2, -1.7],
    [2.2, -1.7],
    [-4.0, 0],
    [4.0, 0],
    [-1.6, 3.4],
    [1.6, 3.4],
    [0, -3.6],
];

function _lanEl(id) {
    return document.getElementById(id);
}

function _lanNameHtml(name) {
    return String(name || '玩家')
        .replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;',
            '"': '&quot;', "'": '&#39;',
        }[c]));
}

function lanNotify(text, duration = 1800) {
    const el = _lanEl('lanNotice');
    if (!el) return;
    el.textContent = text;
    el.style.display = 'block';
    clearTimeout(el._timer);
    el._timer = setTimeout(() => { el.style.display = 'none'; }, duration);
}

function _lanPlayerName(id) {
    const player = LAN.room && LAN.room.players
        ? LAN.room.players.find(p => p.id === id)
        : null;
    return player ? player.name : (id === LAN.selfId ? LAN.selfName : '玩家');
}

function _lanPlayerByIdFromSnapshot(id) {
    return LAN.playerStates.get(id) || null;
}

function _lanResetSharingan(reason = '') {
    if (typeof window.LAN_SHARINGAN_reset === 'function') {
        window.LAN_SHARINGAN_reset(reason);
    }
}

function _lanFinishSharingan(reason = '') {
    if (typeof window.LAN_SHARINGAN_finish === 'function') {
        window.LAN_SHARINGAN_finish(reason);
    } else {
        _lanResetSharingan(reason);
    }
}

window.LAN_recordFlashViewState = function (id, state) {
    if (id == null || !state) return;
    LAN.flashViewStates.set(String(id), {
        flashUntil: Math.max(0, Number(state.flashUntil) || 0),
        effectSkin: state.effectSkin === 'sharingan' ? 'sharingan' : 'default',
    });
};

window.LAN_getFlashViewSubject = function (now = performance.now()) {
    const freeObserver = typeof window.LAN_OBSERVER_isActive === 'function'
        && window.LAN_OBSERVER_isActive();
    if (freeObserver) {
        return {
            spectating: false,
            id: null,
            state: null,
            model: null,
            team: null,
            flashUntil: 0,
            effectSkin: 'default',
            valid: false,
        };
    }

    const targetId = LAN.spectateNetId
        && p1?.deadUntil === Infinity
        && LAN.active
        && LAN.mode !== 'survival'
        ? LAN.spectateNetId
        : null;
    if (targetId != null) {
        const state = LAN.playerStates.get(targetId) || null;
        const model = LAN.models.get(targetId) || null;
        const stored = LAN.flashViewStates.get(String(targetId)) || null;
        const flashUntil = stored
            ? Number(stored.flashUntil) || 0
            : Number(model?.flashUntil) || 0;
        const effectSkin = stored?.effectSkin
            || model?.flashEffectSkin
            || 'default';
        const valid = !!state
            && state.alive
            && !state.downed
            && state.connected !== false;
        return {
            spectating: true,
            id: targetId,
            state,
            model,
            team: state?.team ?? model?.team ?? null,
            flashUntil: valid && flashUntil > now ? flashUntil : 0,
            effectSkin,
            valid,
        };
    }

    const selfState = LAN.playerStates.get(LAN.selfId) || null;
    const alive = !!p1 && p1.deadUntil !== Infinity && !p1.downed;
    return {
        spectating: false,
        id: LAN.selfId,
        state: selfState,
        model: p1 || null,
        team: selfState?.team ?? p1?.team ?? null,
        flashUntil: alive ? Math.max(0, Number(p1?.flashUntil) || 0) : 0,
        effectSkin: p1?.flashEffectSkin === 'sharingan' ? 'sharingan' : 'default',
        valid: alive,
    };
};

window.LAN_SharinganResyncRemotes = function (ids) {
    if (!LAN.active || !Array.isArray(ids)) return;
    for (const id of ids) {
        const player = LAN.models.get(id);
        const state = LAN.playerStates.get(id);
        if (!player || !state || state.observer) {
            if (player?.mesh) player.mesh.visible = false;
            continue;
        }
        _lanSyncRemote(state, true);
    }
};

function _lanTeamColor(team) {
    return LAN_TEAM_COLORS[team] || 0xffffff;
}

function _lanStatePlayerColor(state) {
    if (LAN.mode === 'ffa' || LAN.mode === 'mutation') return 0xd54a3a;
    if (LAN.mode === 'team') return _lanTeamColor(state?.team);
    if (LAN.mode === 'survival' && Number.isFinite(Number(state?.personalColor))) {
        return Number(state.personalColor);
    }
    return _lanTeamColor(state?.team);
}

function _lanTeamNumberTexture(team, number) {
    const textureGroup = team === 'red'
        ? 'red'
        : (team === 'ffa'
            ? 'ffa'
            : (team === 'mutation' ? 'mutation' : 'blue'));
    const key = `${textureGroup}:${number}`;
    const cached = LAN_TEAM_NUMBER_TEXTURES.get(key);
    if (cached) return cached;

    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '900 94px "Arial Black", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 11;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.82)';
    ctx.strokeText(String(number), 64, 66);
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.strokeText(String(number), 64, 66);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(number), 64, 66);

    const texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    if ('colorSpace' in texture && THREE.SRGBColorSpace) {
        texture.colorSpace = THREE.SRGBColorSpace;
    }
    LAN_TEAM_NUMBER_TEXTURES.set(key, texture);
    return texture;
}

function _lanDisposeTeamNumberLabel(player) {
    const label = player?._lanTeamNumberBadge;
    if (!label) return;
    if (label.parent) label.parent.remove(label);
    label.userData.geometry?.dispose();
    label.userData.material?.dispose();
    player._lanTeamNumberBadge = null;
    player._lanTeamNumberKey = '';
}

function _lanEnsureTeamNumberLabel(player, state) {
    const rawTeamNumber = state?.teamNumber;
    const teamNumber = rawTeamNumber == null || !Number.isFinite(Number(rawTeamNumber))
        ? -1
        : Math.max(0, Math.floor(Number(rawTeamNumber)));
    const teamSize = Math.max(0, Math.floor(Number(state?.teamSize) || 0));
    if ((LAN.mode !== 'team' && LAN.mode !== 'ffa' && LAN.mode !== 'mutation')
        || teamNumber < 0
        || teamSize <= 1
        || typeof scene === 'undefined'
        || !scene) {
        _lanDisposeTeamNumberLabel(player);
        return null;
    }

    const team = LAN.mode === 'ffa'
        ? 'ffa'
        : (LAN.mode === 'mutation'
            ? 'mutation'
            : (state.team === 'red' ? 'red' : 'blue'));
    const key = `${team}:${teamNumber}`;
    if (player._lanTeamNumberBadge && player._lanTeamNumberKey === key) {
        return player._lanTeamNumberBadge;
    }
    _lanDisposeTeamNumberLabel(player);

    const texture = _lanTeamNumberTexture(team, teamNumber);
    if (!texture) return null;
    const geometry = new THREE.PlaneGeometry(0.24, 0.24);
    const material = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        alphaTest: 0.04,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        toneMapped: false,
    });
    const badge = new THREE.Group();
    badge.name = `lan-team-number-${team}-${teamNumber}`;
    badge.position.set(0, 1.27, 0);
    badge.userData.geometry = geometry;
    badge.userData.material = material;
    badge.userData.lanTeamNumber = teamNumber;
    badge.userData.lanTeam = team;

    const front = new THREE.Mesh(geometry, material);
    front.position.z = -0.163;
    front.rotation.y = Math.PI;
    const back = new THREE.Mesh(geometry, material);
    back.position.z = 0.163;
    badge.add(front, back);
    badge.traverse(object => {
        if (!object.isMesh) return;
        object.castShadow = false;
        object.receiveShadow = false;
    });

    player.mesh.add(badge);
    player._lanTeamNumberBadge = badge;
    player._lanTeamNumberKey = key;
    return badge;
}

function _lanPrepareHitMeshes(player) {
    if (!player || typeof getPlayerHitMeshes !== 'function') return;
    const meshes = getPlayerHitMeshes(player);
    for (const mesh of meshes) {
        if (mesh) mesh.userData.lanPlayerRef = player;
    }
    player.netId = player.netId || (player === p1 ? LAN.selfId : player.netId);
    player.team = player === p1 ? LAN.playerStates.get(LAN.selfId)?.team : player.team;
}

function _lanSetCodeHint(text, isError = false) {
    const hint = _lanEl('lanAlternateUrls');
    if (!hint) return;
    hint.textContent = text || '';
    hint.classList.toggle('error', !!isError);
}

function _lanGenerateHostCode(room) {
    if (!window.electronAPI
        || typeof window.electronAPI.getLocalInfo !== 'function'
        || typeof window.LAN_DOMAIN_EncodeAddress !== 'function') {
        LAN.inviteCode = '';
        _lanSetCodeHint('房主联机码仅支持 Electron 安装版', true);
        return Promise.resolve(false);
    }
    if (LAN.inviteCode && LAN.codeRoomCode === room.code) return Promise.resolve(true);
    LAN.codeRoomCode = room.code;
    LAN.codeGeneratePromise = window.electronAPI.getLocalInfo()
        .then(local => {
            LAN.localInfo = local;
            const endpoint = (local?.httpUrls || []).find(item => (
                /^http:\/\/(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(item.url)
            ));
            if (!endpoint?.url) {
                throw new Error('未检测到可用的局域网 IPv4 地址');
            }
            LAN.localDirectAddress = endpoint.url
                .replace(/^http:\/\//i, '')
                .replace(/\/+$/, '');
            return window.LAN_DOMAIN_EncodeAddress(endpoint.url);
        })
        .then(domain => {
            LAN.inviteCode = String(domain || '').toLowerCase();
            _lanSetCodeHint(
                `网页玩家可输入此联机码，或直接输入 IP：${LAN.localDirectAddress}`
            );
            return true;
        })
        .catch(error => {
            LAN.inviteCode = '';
            _lanSetCodeHint(
                error.message || '房主联机码生成失败',
                true
            );
            return false;
        })
        .finally(() => {
            LAN.codeGeneratePromise = null;
            const input = _lanEl('lanInviteDomain');
            if (input) input.value = LAN.inviteCode || '';
        });
    return LAN.codeGeneratePromise;
}

async function _lanStopPublishingDomain() {
    LAN.inviteCode = '';
    LAN.localDirectAddress = '';
    LAN.codeRoomCode = '';
    LAN.codeGeneratePromise = null;
}

async function _lanUpdateRoomInvite(room, isOwner) {
    const panel = _lanEl('lanShareInvite');
    const input = _lanEl('lanInviteDomain');
    const copyButton = _lanEl('lanCopyInviteBtn');
    if (!panel || !input) return;

    if (!isOwner) {
        LAN.inviteCode = '';
        panel.style.display = 'none';
        await _lanStopPublishingDomain();
        return;
    }

    panel.style.display = 'block';
    input.value = LAN.inviteCode || '';
    if (copyButton) copyButton.disabled = !LAN.inviteCode;
    if (!LAN.inviteCode) {
        _lanSetCodeHint('正在把房主地址编译为短联机码…');
    }
    await _lanGenerateHostCode(room);
    input.value = LAN.inviteCode || '';
    if (copyButton) copyButton.disabled = !LAN.inviteCode;
}

async function _lanCopyDomain(value, emptyMessage, successMessage) {
    if (!value) {
        lanNotify(emptyMessage);
        return false;
    }
    let copied = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        try {
            await navigator.clipboard.writeText(value);
            copied = true;
        } catch {}
    }
    if (!copied && window.electronAPI && typeof window.electronAPI.copyText === 'function') {
        try {
            const result = await window.electronAPI.copyText(value);
            copied = !result || result.ok !== false;
        } catch {}
    }
    if (!copied) {
        let helper = null;
        try {
            helper = document.createElement('textarea');
            helper.value = value;
            helper.style.position = 'fixed';
            helper.style.left = '-9999px';
            helper.style.opacity = '0';
            helper.style.pointerEvents = 'none';
            helper.setAttribute('readonly', '');
            document.body.appendChild(helper);
            helper.focus({ preventScroll: true });
            helper.select();
            helper.setSelectionRange(0, value.length);
            copied = document.execCommand('copy');
        } catch {} finally {
            if (helper) helper.remove();
        }
    }
    if (!copied) {
        lanNotify('复制失败，请手动选择联机码');
        return false;
    }
    try {
        lanNotify(successMessage);
        return true;
    } catch {
        lanNotify('复制失败，请手动选择联机码');
        return false;
    }
}

async function _lanCopyInviteCode() {
    const button = _lanEl('lanCopyInviteBtn');
    const hadCode = !!LAN.inviteCode;
    const copied = await _lanCopyDomain(
        LAN.inviteCode,
        '当前没有可复制的局域网联机码',
        '局域网联机码已复制'
    );
    if (!button) return;
    const defaultLabel = button.dataset.defaultLabel || button.textContent.trim();
    button.dataset.defaultLabel = defaultLabel;
    clearTimeout(button._copyFeedbackTimer);
    button.classList.toggle('is-copied', copied);
    button.classList.toggle('is-copy-error', !copied);
    button.textContent = copied ? '已复制' : (hadCode ? '复制失败' : '暂无联机码');
    button._copyFeedbackTimer = setTimeout(() => {
        button.textContent = defaultLabel;
        button.classList.remove('is-copied', 'is-copy-error');
    }, 1600);
}

function _lanReturnToMainAfterHostExit(message) {
    if (LAN.hostExitHandled) return;
    LAN.hostExitHandled = true;
    void _lanStopPublishingDomain();
    window.LAN_VOICE_stop?.();
    clearTimeout(LAN.connectionLostTimer);
    LAN.connectionLostTimer = 0;
    LAN.reconnectPending = false;
    LAN.active = false;
    window.LAN_HUB_reset?.('disconnect');
    _lanResetSharingan('host-exit');
    LAN.flashViewStates.clear();
    window.LAN_OBSERVER_reset?.();
    if (LAN.mode === 'survival' && typeof LAN_SURVIVAL_stop === 'function') {
        LAN_SURVIVAL_stop();
    }
    LAN.room = null;
    running = false;
    gameState = 'idle';
    if (document.pointerLockElement) document.exitPointerLock();
    if (typeof LANNET.disconnect === 'function') LANNET.disconnect();
    LANNET.currentUrl = null;
    if (typeof window.closeCombatReport === 'function') window.closeCombatReport();
    if (typeof SETTINGS_CancelPerformanceMode === 'function') SETTINGS_CancelPerformanceMode();

    if (_lanEl('lanLobbyOverlay')) _lanEl('lanLobbyOverlay').style.display = 'none';
    if (_lanEl('lanMatchHud')) _lanEl('lanMatchHud').style.display = 'none';
    if (_lanEl('lanEndOverlay')) _lanEl('lanEndOverlay').style.display = 'none';
    if (_lanEl('lanScoreboard')) _lanEl('lanScoreboard').style.display = 'none';
    if (_lanEl('lobbyOverlay')) _lanEl('lobbyOverlay').style.display = 'flex';
    document.body.classList.remove('in-game');
    history.replaceState(null, '', location.pathname + location.hash);

    if (typeof window.toast === 'function') {
        window.toast(message || '房主已退出游戏，房间已关闭');
    } else {
        lanNotify(message || '房主已退出游戏，房间已关闭', 4000);
    }
}

function _lanHandleConnectionLost() {
    if (!LAN.room || LAN.hostExitHandled) return;
    LAN.active = false;
    window.LAN_HUB_reset?.('disconnect');
    _lanResetSharingan('connection-lost');
    LAN.flashViewStates.clear();
    LAN.reconnectPending = true;
    lanNotify('与房主连接中断，正在尝试重连…', 4000);
    if (LAN.connectionLostTimer) return;
    LAN.connectionLostTimer = setTimeout(() => {
        LAN.connectionLostTimer = 0;
        if (!LANNET.connected && LAN.reconnectPending) {
            _lanReturnToMainAfterHostExit('无法重新连接房主，已退出房间');
        }
    }, 6000);
}

function _lanHandleReconnected(msg) {
    clearTimeout(LAN.connectionLostTimer);
    LAN.connectionLostTimer = 0;
    LAN.reconnectPending = false;
    LAN.hostExitHandled = false;
    LAN.returnedToRoom = false;
    LAN.active = true;
    LAN.selfId = msg.id || LAN.selfId;
    if (msg.room) {
        LAN.room = msg.room;
        LAN.mode = msg.room.mode || LAN.mode;
        LAN.phase = msg.room.phase || LAN.phase;
        window.LAN_VOICE_syncRoom?.(msg.room);
    }
    if (LAN.mode === 'survival' && msg.room?.survival && !running) {
        lanStartMatch(msg.room.survival.mapId || msg.room.mapId, 'survival');
    }
    if (_lanEl('lanLobbyOverlay')) _lanEl('lanLobbyOverlay').style.display = 'none';
    lanNotify('已重新连接本局游戏', 1800);
}

function _lanSyncRoomMap(room, isOwner) {
    const picker = _lanEl('lanRoomMap');
    const select = _lanEl('lanRoomMapSelect');
    if (!picker || !select) return;

    const survival = room.mode === 'survival';
    const mutation = room.mode === 'mutation';
    const canEdit = isOwner && room.phase === 'lobby' && !survival && !mutation;
    const mapId = survival ? 'battlefield' : (mutation ? 'mutation_hub' : room.mapId);
    picker.classList.toggle('readonly', !canEdit);
    picker.setAttribute('aria-label', `当前地图：${LAN_MAP_NAMES[mapId] || mapId}`);
    select.value = mapId;
    select.disabled = !canEdit;
    select.title = survival
        ? '生存模式固定从战场开始'
        : (canEdit ? '选择地图，所有成员会实时同步' : '地图由房主设置');
}

function _lanSyncRoomMode(room, isOwner) {
    const picker = _lanEl('lanRoomMode');
    const select = _lanEl('lanRoomModeSelect');
    if (!picker || !select) return;

    const canEdit = isOwner && room.phase === 'lobby';
    const mode = room.mode || 'team';
    picker.classList.toggle('readonly', !canEdit);
    picker.setAttribute('aria-label', `当前模式：${LAN_ROOM_MODE_NAMES[mode] || mode}`);
    select.value = mode;
    select.disabled = !canEdit;
    select.title = canEdit ? '选择房间模式，所有成员会实时同步' : '模式由房主设置';
}

function _lanRenderLobby(room) {
    LAN.room = room;
    if (!room) return;

    const me = room.players.find(p => p.id === LAN.selfId);
    const isOwner = room.ownerId === LAN.selfId;
    const survival = (room.mode || 'team') === 'survival';
    const ffa = (room.mode || 'team') === 'ffa';
    const mutation = (room.mode || 'team') === 'mutation';
    const singleRoster = survival || ffa || mutation;
    const lobbyActive = room.phase === 'lobby';
    if (_lanEl('lanLobbySubtitle')) {
        _lanEl('lanLobbySubtitle').textContent = survival
            ? '单队合作 · 最多 10 人 · 波次生存'
            : (ffa
                ? '个人乱斗 · 最多 10 人 · 30 击杀获胜'
                : (mutation
                    ? '异变轮战 · 初始 50 能量 · 失败扣除 10'
                    : '蓝队 vs 红队 · 每队最多 5 人'));
    }
    const codeEl = _lanEl('lanRoomCode');
    if (codeEl) codeEl.textContent = room.code;

    _lanSyncRoomMap(room, isOwner);
    _lanSyncRoomMode(room, isOwner);
    const pingEl = _lanEl('lanRoomPing');
    if (pingEl) pingEl.textContent = `延迟：${LANNET.latency || '-'}ms`;
    _lanUpdateRoomInvite(room, isOwner);

    const redPanel = document.querySelector('.lan-team.red');
    const teamsPanel = document.querySelector('.lan-teams');
    const versus = _lanEl('lanVersus');
    if (teamsPanel) teamsPanel.classList.toggle('survival', singleRoster);
    if (redPanel) redPanel.style.display = singleRoster ? 'none' : '';
    if (versus) versus.style.display = singleRoster ? 'none' : '';
    const blueTitle = document.querySelector('.lan-team.blue .lan-team-title span:first-child');
    if (blueTitle) blueTitle.textContent = survival
        ? '生 存 小 队'
        : (ffa ? '乱 斗 玩 家' : (mutation ? '参 赛 玩 家' : '蓝 队'));
    if (_lanEl('lanSwitchBlue')) _lanEl('lanSwitchBlue').style.display = singleRoster ? 'none' : '';
    if (_lanEl('lanSwitchRed')) _lanEl('lanSwitchRed').style.display = singleRoster ? 'none' : '';
    if (_lanEl('lanSwitchBlue')) _lanEl('lanSwitchBlue').disabled = !lobbyActive;
    if (_lanEl('lanSwitchRed')) _lanEl('lanSwitchRed').disabled = !lobbyActive;

    for (const team of (singleRoster ? ['blue'] : ['blue', 'red'])) {
        const list = _lanEl(team === 'blue' ? 'lanBlueList' : 'lanRedList');
        const count = _lanEl(team === 'blue' ? 'lanBlueCount' : 'lanRedCount');
        const players = singleRoster ? room.players : room.players.filter(p => p.team === team);
        const maxSlots = singleRoster ? 10 : 5;
        if (count) count.textContent = `${players.length} / ${maxSlots}`;
        if (!list) continue;
        list.innerHTML = '';
        list.classList.toggle('survival', singleRoster);
        for (let i = 0; i < maxSlots; i++) {
            const player = players[i];
            if (!player) {
                const empty = document.createElement('div');
                empty.className = 'lan-empty-slot';
                if (isOwner && lobbyActive) {
                    empty.innerHTML = `
                        <span class="lan-seat-number">${i + 1}</span>
                        <span class="lan-empty-icon">+</span>
                        <button class="lan-add-ai-btn" data-team="${team}" type="button">添加 AI</button>
                    `;
                } else {
                    empty.innerHTML = `
                        <span class="lan-seat-number">${i + 1}</span>
                        <span class="lan-empty-icon">+</span>
                        <span>${singleRoster ? '等待玩家加入' : '等待玩家或电脑加入'}</span>
                    `;
                }
                list.appendChild(empty);
                continue;
            }
            const row = document.createElement('div');
            row.dataset.playerId = player.id;
            row.className = 'lan-player-row'
                + (player.id === LAN.selfId ? ' me' : '')
                + (player.isAI ? ' is-ai' : '')
                + (player.ready ? ' is-ready' : ' is-waiting');
            const avatar = Array.from(player.name || '玩')[0] || '玩';
            const playerMeta = player.id === LAN.selfId
                ? '本机玩家'
                : (player.isAI ? '电脑玩家' : '联机玩家');
            row.innerHTML = `
                <span class="lan-seat-number">${i + 1}</span>
                <span class="lan-player-avatar">${_lanNameHtml(avatar)}</span>
                <span class="lan-player-main">
                    <strong>${_lanNameHtml(player.name)}</strong>
                    <small>${playerMeta}</small>
                </span>
                <span class="lan-player-tags">
                    ${player.isAI ? '' : '<span class="lan-voice-seat">语音关闭</span>'}
                    ${player.owner ? '<span class="owner-tag">房主</span>' : ''}
                    ${player.isAI ? '<span class="ai-tag">AI</span>' : ''}
                    ${isOwner && lobbyActive && player.isAI
                        ? `<button class="lan-ai-remove-btn" data-ai-id="${_lanNameHtml(player.id)}" type="button">移除</button>`
                        : `<span class="${player.ready ? 'ready-tag' : 'waiting-tag'}">${player.ready ? '已准备' : '未准备'}</span>`}
                </span>
            `;
            list.appendChild(row);
        }
    }
    window.LAN_VOICE_refreshRoster?.();

    if (_lanEl('lanReadyBtn')) {
        _lanEl('lanReadyBtn').textContent = me && me.ready ? '取消准备' : '准 备';
        _lanEl('lanReadyBtn').disabled = !lobbyActive;
    }
    if (_lanEl('lanStartBtn')) {
        const blueCount = singleRoster ? room.players.length : room.players.filter(p => p.team === 'blue').length;
        const redCount = singleRoster ? 1 : room.players.filter(p => p.team === 'red').length;
        const allReady = room.players.length >= 2 && room.players.every(p => p.ready);
        const enoughPlayers = mutation ? room.players.length >= 2
            : (singleRoster ? room.players.length >= 1 : room.players.length >= 2);
        const readyForMode = singleRoster ? room.players.every(p => p.ready) : allReady;
        _lanEl('lanStartBtn').style.display = isOwner ? '' : 'none';
        _lanEl('lanStartBtn').disabled = !lobbyActive
            || !(blueCount > 0 && redCount > 0 && enoughPlayers && readyForMode);
        _lanEl('lanStartBtn').title = '';
    }
    window.LAN_VOICE_syncRoom?.(room);
}

function _lanPreloadKey(room) {
    if (!room) return '';
    const mode = room.mode || 'team';
    const mapId = mode === 'survival'
        ? 'battlefield'
        : (mode === 'mutation' ? 'mutation_hub' : (room.mapId || 'battlefield'));
    return `${mode}:${mapId}:${_lanRemoteWeaponDetail()}`;
}

function _lanTaskMode(mode) {
    return mode === 'survival' ? 'lan-survival' : 'lan';
}

async function _lanRunFullPreload(room, key) {
    const manager = window.LoadingManager;
    const buildTasks = window.buildGameLoadTasks;
    if (!manager || typeof buildTasks !== 'function') {
        console.warn('[lan-preload] 加载模块不可用，跳过完整预加载');
        return true;
    }

    const survival = room.mode === 'survival';
    const mapId = survival
        ? 'battlefield'
        : (room.mode === 'mutation' ? 'mutation_hub' : (room.mapId || 'battlefield'));
    const taskMode = _lanTaskMode(room.mode);
    const tasks = buildTasks(mapId, taskMode);
    if (!Array.isArray(tasks) || tasks.length === 0) {
        console.warn('[lan-preload] 没有可执行的预加载任务');
        return false;
    }

    manager.show(survival ? '正在载入局域网生存模式' : '正在载入局域网团队战');
    const startedAt = performance.now();
    LAN.preloadTaskCount = tasks.length;
    LAN.preloadWeaponProfile = `lan-${_lanRemoteWeaponDetail()}-world`;
    try {
        manager.setProgress(0);
        manager.setStatus('准备局域网资源');
        await manager.runTasks(tasks);
        await new Promise(resolve => requestAnimationFrame(resolve));
        await new Promise(resolve => requestAnimationFrame(resolve));
        LAN.preloadReadyKey = key;
        LAN.lastPreloadMs = Math.round(performance.now() - startedAt);
        console.log('[lan-preload] 局域网完整预加载完成:', key);
        return true;
    } catch (error) {
        console.warn('[lan-preload] 局域网预加载失败:', error);
        return false;
    } finally {
        manager.hide();
    }
}

async function _lanPreloadRoom(room) {
    if (!room) return false;
    const key = _lanPreloadKey(room);
    if (!key) return false;
    if (LAN.preloadReadyKey === key) return true;

    while (LAN.preloadPromise) {
        try { await LAN.preloadPromise; } catch {}
        if (LAN.preloadReadyKey === key) return true;
    }

    const promise = _lanRunFullPreload(room, key).finally(() => {
        if (LAN.preloadPromise === promise) LAN.preloadPromise = null;
    });
    LAN.preloadPromise = promise;
    return promise;
}

window.LAN_PreloadRoom = _lanPreloadRoom;

async function _lanBeginSyncedLoading(msg) {
    if (LAN.loadingActive) return;
    const manager = window.LoadingManager;
    const players = Array.isArray(msg.players) ? msg.players : [];
    const survival = msg.mode === 'survival';
    const mapId = survival ? 'battlefield' : (msg.mapId || 'battlefield');
    const taskMode = _lanTaskMode(msg.mode);
    const tasks = (typeof window.buildGameLoadTasks === 'function')
        ? window.buildGameLoadTasks(mapId, taskMode)
        : [];

    LAN.loadingActive = true;
    LAN.preloadTaskCount = Array.isArray(tasks) ? tasks.length : 0;
    LAN.preloadWeaponProfile = `lan-${_lanRemoteWeaponDetail()}-world`;
    const startedAt = performance.now();

    if (!manager || !Array.isArray(tasks) || tasks.length === 0) {
        LANNET.send({ type: 'lanLoadingComplete' });
        return;
    }

    manager.show(survival ? '正在载入局域网生存模式' : '正在载入局域网团队战');
    manager.setupPlayers(players.map(player => ({
        ...player,
        isSelf: player.id === LAN.selfId,
    })));
    manager.setProgress(0);
    manager.setStatus('准备局域网资源');

    const report = () => {
        if (!LAN.loadingActive) return;
        const progress = manager.getProgress();
        manager.setPlayerProgress(LAN.selfId, progress);
        LANNET.send({ type: 'lanLoadingProgress', progress });
    };
    clearInterval(LAN.loadingReportTimer);
    LAN.loadingReportTimer = setInterval(report, 200);
    report();

    try {
        await manager.runTasks(tasks);
        manager.setPlayerProgress(LAN.selfId, 1);
        LANNET.send({ type: 'lanLoadingComplete' });
        manager.setProgress(1);
        manager.setStatus('等待其他玩家...');
        LAN.lastPreloadMs = Math.round(performance.now() - startedAt);
        LAN.preloadReadyKey = _lanPreloadKey({
            mode: msg.mode,
            mapId,
        });
        console.log('[lan-preload] 全员同步加载完成:', LAN.preloadReadyKey);
    } catch (error) {
        console.warn('[lan-preload] 同步加载失败:', error);
        manager.setStatus('加载失败，等待重试');
    } finally {
        clearInterval(LAN.loadingReportTimer);
        LAN.loadingReportTimer = 0;
    }
}

function _lanHideSyncedLoading() {
    clearInterval(LAN.loadingReportTimer);
    LAN.loadingReportTimer = 0;
    LAN.loadingActive = false;
    if (window.LoadingManager) window.LoadingManager.hide();
}

window.LAN_BeginSyncedLoading = _lanBeginSyncedLoading;
window.LAN_HideSyncedLoading = _lanHideSyncedLoading;

function lanShowLobby() {
    if (!LAN.room) LAN.hostExitHandled = false;
    if (!LANNET.connected) LANNET.connect();
    if (typeof SETTINGS_PrepareLanMatch === 'function') SETTINGS_PrepareLanMatch();
    const serverHint = _lanEl('lanServerHint');
    if (serverHint) {
        serverHint.textContent = window.electronAPI
            ? '房主创建房间后会获得短联机码；其他玩家从网页版输入联机码或 IP 进入大厅，再输入房间码加入。'
            : '这是房主的游戏大厅。输入 5 位房间码即可加入当前服务器。';
    }
    if (_lanEl('lobbyOverlay')) _lanEl('lobbyOverlay').style.display = 'none';
    if (_lanEl('lanLobbyOverlay')) _lanEl('lanLobbyOverlay').style.display = 'flex';
    if (_lanEl('lanEntrySection')) _lanEl('lanEntrySection').style.display = LAN.room ? 'none' : 'flex';
    if (_lanEl('lanRoomSection')) _lanEl('lanRoomSection').style.display = LAN.room ? 'block' : 'none';
    if (LAN.room) {
        _lanRenderLobby(LAN.room);
    }
}

function _lanHideLobby() {
    if (_lanEl('lanLobbyOverlay')) _lanEl('lanLobbyOverlay').style.display = 'none';
}

function _lanShowRoom() {
    if (_lanEl('lanEntrySection')) _lanEl('lanEntrySection').style.display = 'none';
    if (_lanEl('lanRoomSection')) _lanEl('lanRoomSection').style.display = 'block';
    if (_lanEl('lanLobbyOverlay')) _lanEl('lanLobbyOverlay').style.display = 'flex';
}

function _lanSetRoomMessage(text) {
    const el = _lanEl('lanRoomMessage');
    if (el) el.textContent = text || '';
}

function _lanShowRoundReport(report) {
    if (!report || typeof window.showLANRoundReport !== 'function') return;
    LAN.roundReportCache = report;
    LAN.roundReportVisible = true;
    window.showLANRoundReport(report);
}

function _lanHideRoundReport(clearCache = false) {
    LAN.roundReportVisible = false;
    if (clearCache) LAN.roundReportCache = null;
    if (typeof window.closeCombatReport === 'function') window.closeCombatReport();
}

function _lanCreateRoom() {
    const mapId = typeof getCurrentMapId === 'function' ? getCurrentMapId() : 'battlefield';
    if (!LANNET.send({ type: 'createRoom', mapId })) {
        _lanSetRoomMessage('尚未连接局域网服务器');
    }
}

function _lanSetRoomMap(mapId) {
    const room = LAN.room;
    if (!room || room.ownerId !== LAN.selfId || room.phase !== 'lobby') return;
    if (room.mode === 'survival') return;
    if (!LAN_MAP_NAMES[mapId] || room.mapId === mapId) return;
    if (!LANNET.send({ type: 'setMap', mapId })) {
        _lanSetRoomMessage('地图修改失败：尚未连接局域网服务器');
        _lanSyncRoomMap(room, true);
    }
}

function _lanSetRoomMode(mode) {
    const room = LAN.room;
    if (!room || room.ownerId !== LAN.selfId || room.phase !== 'lobby') return;
    if (!LAN_ROOM_MODE_NAMES[mode] || (room.mode || 'team') === mode) return;
    if (!LANNET.send({ type: 'setMode', mode })) {
        _lanSetRoomMessage('模式修改失败：尚未连接局域网服务器');
        _lanSyncRoomMode(room, true);
    }
}

function _lanAddAI(team) {
    const room = LAN.room;
    if (!room || room.ownerId !== LAN.selfId || room.phase !== 'lobby') return;
    if (room.mode === 'survival') team = 'blue';
    if (!['blue', 'red'].includes(team)) return;
    LANNET.send({ type: 'addAI', team });
}

function _lanRemoveAI(id) {
    const room = LAN.room;
    if (!room || room.ownerId !== LAN.selfId || room.phase !== 'lobby' || !id) return;
    LANNET.send({ type: 'removeAI', id });
}

async function _lanJoinRoom() {
    const input = _lanEl('lanRoomCodeInput');
    const code = input ? input.value.trim().toUpperCase() : '';
    if (!code) {
        _lanSetRoomMessage('请输入房间码');
        return;
    }
    if (window.electronAPI) {
        _lanSetRoomMessage('正在局域网中搜索房间…');
        const resolved = await LANNET.connectToRoom(code);
        if (!resolved) {
            _lanSetRoomMessage('没有找到该房间，请确认房主已创建房间且双方在同一局域网');
            return;
        }
    }
    if (!LANNET.send({ type: 'joinRoom', code })) {
        _lanSetRoomMessage('尚未连接局域网服务器');
    } else {
        _lanSetRoomMessage('');
    }
}

function _lanSelfLobbyPlayer() {
    return LAN.room && LAN.room.players
        ? LAN.room.players.find(p => p.id === LAN.selfId)
        : null;
}

function _lanBindUI() {
    const on = (id, fn) => {
        const el = _lanEl(id);
        if (el) el.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            if (typeof audio === 'function') audio();
            fn();
        });
    };

    on('lanBackBtn', () => {
        if (typeof SETTINGS_CancelLanPreload === 'function') SETTINGS_CancelLanPreload();
        void _lanStopPublishingDomain();
        _lanHideLobby();
        if (_lanEl('lobbyOverlay')) _lanEl('lobbyOverlay').style.display = 'flex';
    });
    on('lanCreateBtn', _lanCreateRoom);
    on('lanJoinBtn', _lanJoinRoom);
    on('lanCopyInviteBtn', _lanCopyInviteCode);
    on('lanSwitchBlue', () => LANNET.send({ type: 'switchTeam', team: 'blue' }));
    on('lanSwitchRed', () => LANNET.send({ type: 'switchTeam', team: 'red' }));
    on('lanReadyBtn', () => {
        const me = _lanSelfLobbyPlayer();
        if (me) LANNET.send({ type: 'ready', ready: !me.ready });
    });
    on('lanStartBtn', () => LANNET.send({ type: 'startMatch' }));
    on('lanLeaveRoomBtn', () => {
        void _lanStopPublishingDomain().finally(() => location.reload());
    });
    on('lanReturnRoomBtn', () => {
        if (_historySummaryOpen) {
            _historySummaryOpen = false;
            const overlay = _lanEl('lanEndOverlay');
            const button = _lanEl('lanReturnRoomBtn');
            if (overlay) {
                overlay.style.display = 'none';
                overlay.style.zIndex = '';
            }
            if (button) {
                button.textContent = '返回房间';
                button.dataset.historyView = '';
            }
            const kicker = overlay?.querySelector('.lan-summary-kicker');
            if (kicker) kicker.textContent = '对局总结';
            return;
        }
        clearTimeout(LAN.matchEndSummaryTimer);
        LAN.matchEndSummaryTimer = 0;
        if (_lanEl('lanOutcomeOverlay')) {
            _lanEl('lanOutcomeOverlay').style.display = 'none';
            _lanEl('lanOutcomeOverlay').setAttribute('aria-hidden', 'true');
        }
        LANNET.send({ type: 'returnLobby' });
        _lanEl('lanEndOverlay').style.display = 'none';
        lanShowLobby();
    });

    for (const listId of ['lanBlueList', 'lanRedList']) {
        const list = _lanEl(listId);
        list?.addEventListener('click', event => {
            const addButton = event.target.closest?.('.lan-add-ai-btn');
            if (addButton) {
                event.preventDefault();
                event.stopPropagation();
                if (typeof audio === 'function') audio();
                _lanAddAI(addButton.dataset.team);
                return;
            }
            const removeButton = event.target.closest?.('.lan-ai-remove-btn');
            if (removeButton) {
                event.preventDefault();
                event.stopPropagation();
                if (typeof audio === 'function') audio();
                _lanRemoveAI(removeButton.dataset.aiId);
            }
        });
    }

    const mapSelect = _lanEl('lanRoomMapSelect');
    mapSelect?.addEventListener('change', () => {
        if (typeof audio === 'function') audio();
        _lanSetRoomMap(mapSelect.value);
    });

    const modeSelect = _lanEl('lanRoomModeSelect');
    modeSelect?.addEventListener('change', () => {
        if (typeof audio === 'function') audio();
        _lanSetRoomMode(modeSelect.value);
        _lanSetRoomMessage('');
    });

    const codeInput = _lanEl('lanRoomCodeInput');
    if (codeInput) {
        codeInput.addEventListener('keydown', e => {
            if (e.code === 'Enter') _lanJoinRoom();
        });
    }
}

function _lanGetSpawn(team, slot) {
    const spawns = window.currentMapSpawns || {
        p1: { x: -21, z: -21, yaw: -3 * Math.PI / 4 },
        p2: { x: 21, z: 21, yaw: Math.PI / 4 },
    };
    const base = team === 'blue' ? spawns.p1 : spawns.p2;
    const offset = LAN_SPAWN_OFFSETS[slot % LAN_SPAWN_OFFSETS.length];
    const half = typeof window.currentArenaHalf === 'number' ? window.currentArenaHalf : ARENA;
    const x = Math.max(-half + 1.5, Math.min(half - 1.5, base.x + offset[0]));
    const z = Math.max(-half + 1.5, Math.min(half - 1.5, base.z + offset[1]));
    return { x, z, yaw: base.yaw };
}

function _lanGetStateSpawn(state) {
    const x = Number(state?.spawnX);
    const y = Number(state?.spawnY);
    const z = Number(state?.spawnZ);
    const yaw = Number(state?.spawnYaw);
    if (Number.isFinite(x) && Number.isFinite(z)) {
        return {
            x,
            y: Number.isFinite(y) ? y : null,
            z,
            yaw: Number.isFinite(yaw) ? yaw : 0,
        };
    }
    return _lanGetSpawn(state?.team || 'blue', state?.spawnSlot || 0);
}

function _lanDisposeRemote(player) {
    if (!player) return;
    _lanDisposeTeamNumberLabel(player);
    if (window.PHYSICS && player) {
        try { window.PHYSICS.removePlayerBody(player); } catch {}
    }
    for (const visualRoot of [player.mesh, player.mutationGhostVm]) {
        if (!visualRoot) continue;
        visualRoot.traverse(object => {
            if (!object.isMesh) return;
            if (object.geometry) object.geometry.dispose();
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            for (const material of materials) {
                if (material
                    && material !== player.mat
                    && material !== (typeof DARK_MAT !== 'undefined' ? DARK_MAT : null)) {
                    material.dispose();
                }
            }
        });
    }
    if (player.mesh && player.mesh.parent) player.mesh.parent.remove(player.mesh);
    if (player.cam && player.cam.parent) player.cam.parent.remove(player.cam);
    if (player.mat) player.mat.dispose();
}

function _lanClearRemotes() {
    for (const player of LAN.models.values()) _lanDisposeRemote(player);
    LAN.models.clear();
    LAN.playerStates.clear();
    LAN.flashViewStates.clear();
}

function _lanMutationSpectatorCandidates() {
    const result = [];
    const seen = new Set();
    const add = id => {
        if (id == null || seen.has(id) || id === LAN.selfId) return;
        seen.add(id);
        const state = LAN.playerStates.get(id);
        if (!state
            || !state.alive
            || state.downed
            || state.observer
            || state.connected === false
            || state.mutationEliminated) {
            return;
        }
        result.push(state);
    };
    for (const player of LAN.room?.players || []) add(player.id);
    for (const state of LAN.playerStates.values()) add(state.id);
    return result;
}

function _lanChooseMutationSpectateState(excludeId = null) {
    const candidates = _lanMutationSpectatorCandidates();
    if (candidates.length === 0) return null;
    const excluded = excludeId ?? LAN.spectateNetId;
    const index = candidates.findIndex(state => state.id === excluded);
    if (index < 0) return candidates[0];
    for (let offset = 1; offset <= candidates.length; offset++) {
        const candidate = candidates[(index + offset) % candidates.length];
        if (candidate.id !== excludeId) return candidate;
    }
    return candidates[0];
}

function _lanMutationSpectatorPrepareScene(mapId) {
    if (!mapId) return false;
    const safeMapId = mapId === 'mutation_hub' ? 'mutation_hub' : mapId;
    const changed = typeof getCurrentMapId === 'function'
        ? getCurrentMapId() !== safeMapId
        : LAN.mapId !== safeMapId;
    if (!changed) {
        LAN.mapId = safeMapId;
        return false;
    }
    _lanResetSharingan('mutation-spectate-scene');
    window.SECURITY_SetSpectateController?.(null);
    if (typeof loadMap === 'function') {
        loadMap(safeMapId);
    }
    for (const player of LAN.models.values()) _lanDisposeRemote(player);
    LAN.models.clear();
    clearAllSmokes?.();
    clearAllFlashes?.();
    clearAllBulletHoles?.();
    resetBarrels?.();
    LAN.mapId = safeMapId;
    LAN.phase = safeMapId === 'mutation_hub' ? 'mutation_hub' : 'mutation_duel';
    p1.baseVisible = false;
    p1.mesh.visible = false;
    p1.vm.visible = false;
    p1.deadUntil = Infinity;
    LAN.spawnReady = false;
    running = true;
    gameState = 'combat';
    return changed;
}

function _lanMutationSpectatorRefreshModels(targetState = null) {
    const target = targetState || _lanEnsureMutationSpectateTarget(true);
    if (!target) {
        for (const player of LAN.models.values()) _lanDisposeRemote(player);
        LAN.models.clear();
        LAN.mutationSpectatePairingId = null;
        return null;
    }

    const targetMapId = target.mapId || 'mutation_hub';
    _lanMutationSpectatorPrepareScene(targetMapId);
    LAN.mutationSpectatePairingId = target.pairingId || null;
    const watchedIds = new Set();
    for (const state of LAN.playerStates.values()) {
        if (state.id === LAN.selfId || state.observer) continue;
        if ((state.mapId || 'mutation_hub') !== targetMapId) continue;
        const watched = state.id === target.id
            || (!!target.pairingId && state.pairingId === target.pairingId);
        if (!watched) continue;
        _lanSyncRemote(state, !LAN.models.has(state.id));
        const player = LAN.models.get(state.id);
        const flashView = LAN.flashViewStates.get(String(state.id));
        if (player && flashView) {
            player.flashUntil = Number(flashView.flashUntil) || 0;
            player.flashEffectSkin = flashView.effectSkin || 'default';
        }
        watchedIds.add(state.id);
    }
    for (const [id, player] of LAN.models) {
        if (watchedIds.has(id)) continue;
        _lanDisposeRemote(player);
        LAN.models.delete(id);
    }
    return LAN.models.get(target.id) || null;
}

function _lanEnsureMutationSpectateTarget(notify = true) {
    if (!LAN.mutationSpectating) return null;
    const previousTargetId = LAN.spectateNetId;
    let target = LAN.playerStates.get(LAN.spectateNetId) || null;
    const valid = state => !!state
        && state.id !== LAN.selfId
        && state.alive
        && !state.downed
        && !state.observer
        && state.connected !== false
        && !state.mutationEliminated;
    if (!valid(target)) {
        target = _lanChooseMutationSpectateState();
        if (previousTargetId !== (target?.id ?? null)) {
            _lanFinishSharingan('spectate-target');
        }
        LAN.spectateNetId = target ? target.id : null;
        LAN.mutationSpectatePairingId = target?.pairingId || null;
        LAN.spectateWeaponKey = null;
        LAN.spectateSkinId = null;
        if (target && notify) {
            lanNotify(`正在观战：${_lanMutationName(target.id)} · 左键切换`, 1800);
        }
    }
    if (!target) {
        p1.vm.visible = false;
        window.SECURITY_SetSpectateController?.(null);
        return null;
    }
    const targetMapId = target.mapId || 'mutation_hub';
    if (LAN.mapId !== targetMapId
        || (typeof getCurrentMapId === 'function' && getCurrentMapId() !== targetMapId)) {
        _lanMutationSpectatorPrepareScene(targetMapId);
    }
    return target;
}

function _lanMutationSetScene(mapId, spawn, active = true, options = {}) {
    if (!mapId || typeof loadMap !== 'function') return;
    const preserveCombat = !!options.preserveCombat;
    const combatSnapshot = preserveCombat ? {
        hp: p1.hp,
        armor: p1.armor,
        maxHp: p1.maxHp,
        weaponKey: p1.weaponKey,
        ammo: p1.ammo,
        reserve: p1.reserve,
        weaponAmmo: p1.weaponAmmo
            ? Object.fromEntries(Object.entries(p1.weaponAmmo).map(([key, value]) => [
                key,
                { ammo: value.ammo, reserve: value.reserve },
            ]))
            : null,
        medkits: p1.medkits,
        smokeCharges: p1.smokeCharges,
        flashCharges: p1.flashCharges,
    } : null;
    window.LAN_HUB_reset?.('mutation-scene');
    _lanResetSharingan('mutation-scene');
    LAN.mutationSpectating = false;
    LAN.mutationSpectatePairingId = null;
    window.LAN_OBSERVER_reset?.();
    if (typeof LAN_AI_reset === 'function') LAN_AI_reset();
    window.SECURITY_SetSpectateController?.(null);
    if (getCurrentMapId() !== mapId || spawn?.forceReload) loadMap(mapId);
    for (const player of LAN.models.values()) _lanDisposeRemote(player);
    LAN.models.clear();
    LAN.playerStates.clear();
    LAN.flashViewStates.clear();
    LAN.mapId = mapId;
    const safeSpawn = spawn || window.currentMapSpawns?.p1 || { x: 0, y: 0, z: 0, yaw: 0 };
    p1.spawn.x = Number(safeSpawn.x) || 0;
    p1.spawn.z = Number(safeSpawn.z) || 0;
    p1.spawn.yaw = Number(safeSpawn.yaw) || 0;
    resetPlayer(p1, performance.now());
    if (combatSnapshot) {
        const weaponKey = combatSnapshot.weaponKey || p1.primaryWeaponKey || 'rifle';
        setWeapon(p1, weaponKey);
        p1.weaponAmmo = combatSnapshot.weaponAmmo || p1.weaponAmmo;
        p1.ammo = Math.max(0, Number(combatSnapshot.ammo) || 0);
        p1.reserve = Math.max(0, Number(combatSnapshot.reserve) || 0);
        p1.hp = Math.max(1, Number(combatSnapshot.hp) || HP_MAX);
        p1.maxHp = Math.max(100, Number(combatSnapshot.maxHp) || HP_MAX);
        p1.armor = Math.max(0, Number(combatSnapshot.armor) || 0);
        p1.medkits = Math.max(0, Number(combatSnapshot.medkits) || 0);
        p1.smokeCharges = Math.max(0, Number(combatSnapshot.smokeCharges) || 0);
        p1.flashCharges = Math.max(0, Number(combatSnapshot.flashCharges) || 0);
    }
    const y = mapId === 'desert'
        ? terrainGroundAt(p1.spawn.x, p1.spawn.z)
        : (Number(safeSpawn.y) || 0);
    p1.pos.set(p1.spawn.x, y, p1.spawn.z);
    p1.prevY = y;
    p1.vy = 0;
    p1.onGround = true;
    p1.mesh.position.copy(p1.pos);
    p1.cam.position.set(p1.spawn.x, y + p1.eyeH, p1.spawn.z);
    p1.cam.rotation.set(0, p1.spawn.yaw, 0);
    p1.team = 'mutation';
    p1.mat.color.setHex(0xd54a3a);
    p1.baseVisible = active;
    p1.mesh.visible = active;
    p1.vm.visible = active;
    p1.deadUntil = 0;
    if (typeof window.DEATH_TRANSITION_reset === 'function') {
        window.DEATH_TRANSITION_reset();
    }
    p1.invulnUntil = 0;
    LAN.active = true;
    LAN.mode = 'mutation';
    LAN.spawnReady = active;
    LAN.spectateNetId = null;
    LAN.lastStateSentAt = 0;
    running = true;
    if (window.PHYSICS?.isReady?.()) {
        try { window.PHYSICS.teleportPlayerBody(p1); } catch {}
    }
    clearAllSmokes?.();
    clearAllFlashes?.();
    clearAllBulletHoles?.();
    resetBarrels?.();
    window.LAN_MUTATION_SKILLS_onSceneChange?.(mapId, options);
}

function _lanMutationHubAssign(msg) {
    if (!msg || LAN.mode !== 'mutation') return;
    _lanHideRoundReport(true);
    LAN.mutationSelf = {
        ...msg,
        mapId: 'mutation_hub',
        hub: true,
        waitingOnHub: false,
    };
    if (msg.active !== false) {
        LAN.mutationSpectating = false;
        LAN.mutationSpectatePairingId = null;
    }
    LAN.mutationDriverForAI = [];
    const remainingSmoke = Math.max(0, Math.floor(Number(p1.smokeCharges) || 0));
    const remainingFlash = Math.max(0, Math.floor(Number(p1.flashCharges) || 0));
    const preservePosition = !!msg.preservePosition
        && typeof getCurrentMapId === 'function'
        && getCurrentMapId() === 'mutation_hub';
    if (!preservePosition) {
        _lanMutationSetScene('mutation_hub', msg.spawn, msg.active !== false);
    } else {
        LAN.mapId = 'mutation_hub';
        LAN.active = true;
        LAN.spectateNetId = null;
        if (msg.active !== false) {
            p1.baseVisible = true;
            p1.mesh.visible = true;
            p1.vm.visible = true;
            p1.deadUntil = 0;
            LAN.spawnReady = true;
        }
    }
    p1.smokeCharges = remainingSmoke;
    p1.flashCharges = remainingFlash;
    LAN.phase = 'mutation_hub';
    gameState = msg.active === false ? 'roundEnd' : 'combat';
    if (msg.active === false) {
        LAN.mutationSpectating = true;
        LAN.mutationSpectatePairingId = null;
        p1.baseVisible = false;
        p1.mesh.visible = false;
        p1.vm.visible = false;
        p1.deadUntil = Infinity;
        LAN.spawnReady = false;
        _clearInputs?.();
    } else {
        if (msg.bye) lanNotify('本轮轮空 · 可在集结平台活动', 1800);
    }
}

function _lanMutationDuelAssign(msg) {
    if (!msg || LAN.mode !== 'mutation') return;
    LAN.mutationSpectating = false;
    LAN.mutationSpectatePairingId = null;
    LAN.mutationSelf = {
        ...msg,
        hub: false,
        waitingOnHub: false,
        active: true,
        bye: false,
    };
    LAN.mutationDriverForAI = msg.aiDriverId === LAN.selfId && msg.opponentIsAI
        ? [msg.opponentId]
        : [];
    _lanMutationSetScene(msg.mapId, msg.spawn, true);
    LAN.phase = 'mutation_loading';
    gameState = 'prep';
    document.body.classList.add('in-game');
    lanNotify(`第 ${msg.round} 轮 · 对手：${msg.opponentName}`, 1800);
    LANNET.send({ type: 'mutationMapReady', pairingId: msg.pairingId });
}

function _lanMutationPairingReturn(msg) {
    if (!msg || LAN.mode !== 'mutation') return;
    _lanHideRoundReport(true);
    window.LAN_MUTATION_SKILLS_onPairingReturn?.();
    const active = msg.active !== false;
    LAN.mutationSelf = {
        ...msg,
        mapId: 'mutation_hub',
        hub: true,
        waitingOnHub: true,
        bye: false,
    };
    LAN.mutationDriverForAI = [];
    const remainingSmoke = Math.max(0, Math.floor(Number(p1.smokeCharges) || 0));
    const remainingFlash = Math.max(0, Math.floor(Number(p1.flashCharges) || 0));
    _lanMutationSetScene('mutation_hub', msg.spawn, active);
    p1.smokeCharges = remainingSmoke;
    p1.flashCharges = remainingFlash;
    LAN.phase = 'mutation_hub';
    gameState = active ? 'combat' : 'roundEnd';
    stateEndTime = 0;
    if (!active) {
        LAN.mutationSpectating = true;
        LAN.mutationSpectatePairingId = null;
        p1.baseVisible = false;
        p1.mesh.visible = false;
        p1.vm.visible = false;
        p1.deadUntil = Infinity;
        LAN.spawnReady = false;
        _clearInputs?.();
        _lanEnsureMutationSpectateTarget();
        return;
    }
    if (msg.reason === 'timeout') {
        lanNotify('超时 · 双方各扣除 10 点能量', 2200);
    } else if (msg.winnerId === LAN.selfId) {
        lanNotify('本轮胜利 · 已返回集结平台', 1800);
    } else if (Array.isArray(msg.loserIds) && msg.loserIds.includes(LAN.selfId)) {
        lanNotify('本轮落败 · 已返回集结平台', 1800);
    }
}

function _lanMutationPrepStart(msg) {
    if (!msg || LAN.mode !== 'mutation') return;
    if (LAN.mutationSelf?.hub || LAN.mutationSelf?.bye) return;
    LAN.phase = 'mutation_prep';
    gameState = 'prep';
    stateEndTime = performance.now() + Math.max(0, Number(msg.phaseRemain) || 0);
}

function _clearInputs() {
    if (typeof keys !== 'undefined' && keys) {
        for (const code in keys) keys[code] = false;
    }
    if (typeof mouse !== 'undefined' && mouse) {
        mouse.leftDown = false;
        mouse.rightDown = false;
        mouse.aim = false;
    }
}

function _lanDisposeWeaponModel(root, player) {
    if (!root) return;
    // HD templates share geometry/material instances with cached clones.
    if (root.userData?.weaponSkinId) return;
    root.traverse(object => {
        if (!object.isMesh) return;
        if (object.geometry) object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
            if (material
                && material !== player.mat
                && material !== (typeof DARK_MAT !== 'undefined' ? DARK_MAT : null)) {
                material.dispose();
            }
        }
    });
}

function _lanRemoteWeaponDetail() {
    return window.SETTINGS?.graphics?.lanRemoteWeaponDetail === 'detailed'
        ? 'detailed'
        : 'simple';
}

function _lanInstallSimpleWeapon(player, weaponKey = 'rifle') {
    if (!player || !player.gunHolder) return;
    while (player.gunHolder.children.length) {
        const child = player.gunHolder.children[0];
        player.gunHolder.remove(child);
        _lanDisposeWeaponModel(child, player);
    }
    if (player.vm) {
        while (player.vm.children.length) {
            const child = player.vm.children[0];
            player.vm.remove(child);
            _lanDisposeWeaponModel(child, player);
        }
    }

    const skinId = typeof window.WEAPON_SKIN_GetPlayerSkinId === 'function'
        ? window.WEAPON_SKIN_GetPlayerSkinId(player, weaponKey)
        : 'default';
    const detail = _lanRemoteWeaponDetail();
    const weapon = makeWeaponModel(weaponKey, player.mat, {
        useHd: detail === 'detailed',
        skinId,
    });
    if (!weapon) return;
    weapon.traverse(object => {
        if (!object.isMesh) return;
        object.castShadow = false;
        object.receiveShadow = false;
    });
    player.gunHolder.add(weapon);
    player._lanSimpleWeapon = weapon;
    player._lanSimpleWeaponKey = weaponKey;
    player._lanSimpleWeaponSkin = skinId;
    player._lanRemoteWeaponDetail = detail;
    player.gunHolder.visible = true;
    if (player._lanRemote && player.muzzle) player.muzzle.visible = false;
}
window.LAN_installSimpleWeapon = _lanInstallSimpleWeapon;

function _lanMutationSkillVisualMode(state) {
    if (LAN.mode !== 'mutation') return 'normal';
    if (state?.mutationSkillState === 'cloveWait'
        || state?.mutationSkillState === 'omenShift') return 'hidden';
    if (state?.mutationSkillState === 'cloveRevive') return 'ghost';
    return 'normal';
}

function _lanSyncMutationPhoenixStatus(player, state, now = performance.now()) {
    if (!player) return;
    const active = state?.mutationSkillState === 'phoenixMark'
        && Number(state.mutationSkillRemain) > 0;
    if (!active) {
        player.phoenixUltUntil = 0;
        player._mutationPhoenixActive = false;
        return;
    }
    const remain = Math.max(1, Number(state.mutationSkillRemain) || 0);
    if (!player._mutationPhoenixActive) {
        player.phoenixUltDuration = remain;
    }
    player._mutationPhoenixActive = true;
    player.phoenixUltUntil = now + remain;
}

function _lanApplyMutationSkillVisual(player, state, isSelf = false) {
    if (!player) return 'normal';
    if (LAN.mode !== 'mutation') {
        player.mutationTargetable = true;
        return 'normal';
    }
    const mode = _lanMutationSkillVisualMode(state);
    const previous = player.mutationSkillVisualMode || 'normal';
    player.mutationSkillVisualMode = mode;
    player.mutationTargetable = mode === 'normal';
    window.PLAYER_SetMutationVisualMode?.(player, mode);

    if (!isSelf) return mode;

    if (mode === 'hidden') {
        const cloveHidden = state?.mutationSkillState === 'cloveWait';
        player.baseVisible = false;
        if (cloveHidden) player.hp = 0;
        player.aiming = false;
        player.aimStage = 0;
        if (player.input) {
            player.input.forward = 0;
            player.input.right = 0;
            player.input.jump = false;
            player.input.crouch = false;
            player.input.fire = false;
            player.input.aim = false;
            player.input.triggerPressed = false;
        }
        if (typeof mouse !== 'undefined') {
            mouse.leftDown = false;
            mouse.aim = false;
        }
        if (cloveHidden
            && previous !== 'hidden'
            && typeof window.DEATH_TRANSITION_start === 'function') {
            window.DEATH_TRANSITION_start();
        }
    } else if (mode === 'ghost') {
        player.baseVisible = true;
        player.deadUntil = 0;
        player.hp = 0;
        player.aiming = false;
        player.aimStage = 0;
        if (player.input) {
            player.input.fire = false;
            player.input.aim = false;
            player.input.triggerPressed = false;
        }
        if (previous !== 'ghost') {
            window.DEATH_TRANSITION_reset?.();
        }
    } else if ((previous === 'ghost' || previous === 'hidden') && state?.alive) {
        player.deadUntil = 0;
        player.baseVisible = true;
        if (previous === 'ghost') window.DEATH_TRANSITION_reset?.();
    }
    return mode;
}

function LAN_RefreshRemoteWeaponDetail() {
    const detail = _lanRemoteWeaponDetail();
    for (const player of LAN.models.values()) {
        if (typeof window.LAN_SHARINGAN_isRemoteFrozen === 'function'
            && window.LAN_SHARINGAN_isRemoteFrozen(player.netId)) {
            continue;
        }
        const state = LAN.playerStates.get(player.netId);
        const weaponKey = state?.weapon || player.weaponKey || 'rifle';
        _lanInstallSimpleWeapon(player, weaponKey);
        if (player.gunHolder) {
            player.gunHolder.visible = player.baseVisible
                && state?.alive !== false
                && !player.rescuingTargetId
                && player.mutationSkillVisualMode !== 'ghost'
                && player.mutationSkillVisualMode !== 'hidden';
        }
    }
    LAN.preloadReadyKey = '';
    LAN.preloadWeaponProfile = `lan-${detail}-world`;
}
window.LAN_RefreshRemoteWeaponDetail = LAN_RefreshRemoteWeaponDetail;

function _lanEnsureRemote(state) {
    let player = LAN.models.get(state.id);
    if (player) return player;
    const spawn = _lanGetStateSpawn(state);
    player = makePlayer(
        LAN.nextRemoteNumericId++,
        _lanTeamColor(state.team),
        spawn,
        state.weapon || 'rifle',
        true
    );
    player.netId = state.id;
    player.team = state.team;
    player.name = state.name;
    player.teamNumber = state.teamNumber ?? null;
    if (LAN.mode === 'ffa' || LAN.mode === 'mutation' || LAN.mode === 'survival') {
        player.mat.color.setHex(_lanStatePlayerColor(state));
    }
    player.skinIds = state.skins && typeof state.skins === 'object' ? state.skins : {};
    player._lanRemote = true;
    player._shadowDisabled = true;
    _lanInstallSimpleWeapon(player, state.weapon || 'rifle');
    player.mesh.traverse(o => { if (o.isMesh) o.castShadow = false; });
    player._netTargetPos = player.pos.clone();
    player._netTargetYaw = player.yaw;
    player._netTargetPitch = player.pitch;
    player._netTargetHeight = HEIGHT_STAND;
    _lanPrepareHitMeshes(player);
    LAN.models.set(state.id, player);
    _lanEnsureTeamNumberLabel(player, state);
    return player;
}

function _lanApplyRoundSpawn(players) {
    const roundKey = `${LAN.round}:${LAN.phase}`;
    if (LAN.lastRoundKey === roundKey) return;
    LAN.lastRoundKey = roundKey;
    if (LAN.phase !== 'prep') return;
    _lanResetSharingan('round-prep');
    LAN.flashViewStates.clear();
    window.SECURITY_SetSpectateController?.(null);

    clearAllSmokes();
    clearAllFlashes();
    clearAllBulletHoles();
    if (typeof clearDamageNumbers === 'function') clearDamageNumbers();
    if (typeof resetBarrels === 'function') resetBarrels();
    if (typeof window.DEATH_TRANSITION_reset === 'function') window.DEATH_TRANSITION_reset();
    if (window.LAN_KILL_FEED) window.LAN_KILL_FEED.reset();

    const now = performance.now();
    for (const state of players) {
        const spawn = _lanGetStateSpawn(state);
        if (state.id === LAN.selfId) {
            p1.spawn.x = spawn.x;
            p1.spawn.z = spawn.z;
            p1.spawn.yaw = spawn.yaw;
            if (typeof window.DEATH_TRANSITION_reset === 'function') {
                window.DEATH_TRANSITION_reset();
            }
            resetPlayer(p1, now);
            if (LAN.mode === 'ffa' && spawn.y !== null) {
                const groundY = LAN.mapId === 'desert'
                    ? terrainGroundAt(spawn.x, spawn.z)
                    : spawn.y;
                p1.pos.set(spawn.x, groundY, spawn.z);
                p1.prevY = groundY;
                p1.vy = 0;
                p1.onGround = true;
                p1.mesh.position.copy(p1.pos);
                p1.cam.position.set(spawn.x, groundY + p1.eyeH, spawn.z);
                if (window.PHYSICS?.isReady?.()) {
                    try { window.PHYSICS.teleportPlayerBody(p1); } catch {}
                }
            }
            p1.netId = LAN.selfId;
            p1.mutationSkillVisualMode = 'normal';
            window.PLAYER_SetMutationVisualMode?.(p1, 'normal');
            p1.team = state.team;
            p1.mat.color.setHex(_lanStatePlayerColor(state));
            _lanPrepareHitMeshes(p1);
            LAN.spectateNetId = null;
            _lanClearSpectatorViewModel();
            setWeapon(p1, p1.primaryWeaponKey || 'rifle');
        } else {
            const remote = _lanEnsureRemote(state);
            remote.pos.set(
                spawn.x,
                LAN.mode === 'ffa' && spawn.y !== null && LAN.mapId !== 'desert'
                    ? spawn.y
                    : terrainGroundAt(spawn.x, spawn.z),
                spawn.z
            );
            remote.yaw = spawn.yaw;
            remote.pitch = 0;
            remote._netTargetPos.copy(remote.pos);
            remote._netTargetYaw = spawn.yaw;
            remote._netTargetPitch = 0;
            remote.deadUntil = 0;
            remote.baseVisible = true;
            remote.mutationSkillVisualMode = 'normal';
            window.PLAYER_SetMutationVisualMode?.(remote, 'normal');
            remote.mesh.position.copy(remote.pos);
            remote.mesh.rotation.y = remote.yaw;
        }
    }

    LAN.spawnReady = true;
    gameState = 'prep';
    lanNotify('回合准备');
}

function _lanSyncSelf(state, players) {
    LAN.playerStates.set(state.id, state);
    if ((state.downed || state.alive === false) && LAN.spectateNetId == null) {
        _lanResetSharingan('local-dead');
    }
    window.LAN_OBSERVER_syncState?.(state);
    const wasDead = p1.deadUntil === Infinity;
    p1.netId = LAN.selfId;
    p1.team = state.team;
    p1.maxHp = LAN.mode === 'survival' && Number(state.maxHp)
        ? Number(state.maxHp)
        : HP_MAX;
    p1.hp = state.hp;
    p1.armor = state.armor;
    if (LAN.mode === 'ffa') {
        p1.invulnUntil = performance.now() + Math.max(0, Number(state.invulnRemain) || 0);
    }
    if (LAN.mode === 'ffa' && state.alive && wasDead) {
        const y = LAN.mapId === 'desert'
            ? terrainGroundAt(state.x, state.z)
            : (Number(state.y) || 0);
        if (typeof window.DEATH_TRANSITION_reset === 'function') {
            window.DEATH_TRANSITION_reset();
        }
        p1.pos.set(state.x, y, state.z);
        p1.prevY = y;
        p1.vy = 0;
        p1.onGround = true;
        p1.deadUntil = 0;
        p1.baseVisible = true;
        p1.mesh.position.copy(p1.pos);
        p1.cam.position.set(state.x, y + p1.eyeH, state.z);
        p1.cam.rotation.set(0, Number(state.yaw) || 0, 0);
        LAN.spectateNetId = null;
    }
    if (state.vulnerableRemain > 0) {
        p1.vulnerableUntil = performance.now() + state.vulnerableRemain;
    }
    if (state.stunRemain > 0) {
        p1.stunUntil = performance.now() + state.stunRemain;
    }
    p1.downed = !!state.downed;
    _lanSyncMutationPhoenixStatus(p1, state);
    p1.mat.color.setHex(_lanStatePlayerColor(state));
    _lanPrepareHitMeshes(p1);
    _lanEnsureTeamNumberLabel(p1, state);

    if (state.downed) {
        p1.hp = 0;
        p1.deadUntil = 0;
        p1.baseVisible = false;
        p1.aiming = false;
        p1.aimStage = 0;
        p1.reloadEnd = 0;
        p1.boltEnd = 0;
        p1.equipEnd = 0;
        if (p1.weapon && p1.weapon.mag > 0) {
            p1.ammo = p1.weapon.mag;
            p1.reserve = p1.weapon.startReserve;
        }
        p1.smokeCharges = SMOKE.maxPerRound;
        p1.flashCharges = FLASH.maxPerRound;
        if (p1.input) {
            p1.input.fire = false;
            p1.input.aim = false;
            p1.input.forward = 0;
            p1.input.right = 0;
        }
        return;
    }

    if (state.alive) {
        if (p1.deadUntil === Infinity) {
            p1.deadUntil = 0;
            p1.baseVisible = true;
            p1.hp = state.hp;
        }
    } else {
        if (p1.deadUntil !== Infinity && performance.now() - LAN.lastDeathNoticeAt > 500) {
            LAN.lastDeathNoticeAt = performance.now();
            if (typeof window.DEATH_TRANSITION_start === 'function') {
                window.DEATH_TRANSITION_start();
            }
            lanNotify('你已阵亡', 1800);
        }
        p1.hp = 0;
        p1.deadUntil = Infinity;
        p1.baseVisible = false;
        p1.aiming = false;
        p1.aimStage = 0;
        if (p1.input) {
            p1.input.fire = false;
            p1.input.aim = false;
            p1.input.forward = 0;
            p1.input.right = 0;
        }
        if (typeof mouse !== 'undefined') {
            mouse.leftDown = false;
            mouse.aim = false;
        }
    }
    _lanApplyMutationSkillVisual(p1, state, true);
}

function _lanSyncRemote(state, immediate = false) {
    LAN.playerStates.set(state.id, state);
    const player = _lanEnsureRemote(state);
    player.team = state.team;
    player.name = state.name;
    player.mat.color.setHex(_lanStatePlayerColor(state));
    player.hp = state.hp;
    player.armor = state.armor;
    if (LAN.mode === 'ffa') {
        player.invulnUntil = performance.now() + Math.max(0, Number(state.invulnRemain) || 0);
    }
    player.vulnerableUntil = state.vulnerableRemain > 0
        ? performance.now() + state.vulnerableRemain
        : 0;
    _lanSyncMutationPhoenixStatus(player, state);
    player.stunUntil = state.stunRemain > 0
        ? performance.now() + state.stunRemain
        : 0;
    const now = performance.now();
    if (state.positionReady !== false) {
        if (player._netLastPacketAt && !player._netVelocity) {
            player._netVelocity = new THREE.Vector3();
        }
        if (player._netLastPacketAt && player._netVelocity) {
            const elapsed = Math.max(0.016, Math.min(0.2, (now - player._netLastPacketAt) / 1000));
            player._netVelocity.set(
                (state.x - player._netTargetPos.x) / elapsed,
                (state.y - player._netTargetPos.y) / elapsed,
                (state.z - player._netTargetPos.z) / elapsed
            );
        }
        player._netLastPacketAt = now;
        player._netTargetPos.set(state.x, state.y, state.z);
        player._netTargetYaw = state.yaw;
        player._netTargetPitch = Number(state.pitch) || 0;
    } else {
        player._netLastPacketAt = 0;
        player._netTargetPos.copy(player.pos);
        player._netTargetYaw = player.yaw;
        player._netTargetPitch = 0;
    }
    player._netTargetHeight = state.height;
    player.rescuingTargetId = state.rescuingTargetId || null;
    player.aiming = !player.rescuingTargetId && state.weapon !== 'knife';
    const connected = state.connected !== false;
    player.downed = !!state.downed;
    const mutationVisualMode = _lanMutationSkillVisualMode(state);
    player.baseVisible = (!!state.alive || !!state.downed)
        && connected
        && mutationVisualMode !== 'hidden';
    player.deadUntil = state.alive ? 0 : Infinity;
    player.mesh.visible = player.baseVisible;
    player.teamNumber = state.teamNumber ?? null;
    _lanEnsureTeamNumberLabel(player, state);

    const weaponKey = state.weapon || player.weaponKey || 'rifle';
    const skinId = typeof window.WEAPON_SKIN_GetPlayerSkinId === 'function'
        ? window.WEAPON_SKIN_GetPlayerSkinId(player, weaponKey)
        : 'default';
    const remoteWeaponDetail = _lanRemoteWeaponDetail();
    if (player._lanSimpleWeaponKey !== weaponKey
        || player._lanSimpleWeaponSkin !== skinId
        || player._lanRemoteWeaponDetail !== remoteWeaponDetail) {
        _lanInstallSimpleWeapon(player, weaponKey);
    }
    player.weaponKey = weaponKey;
    player.isMelee = state.weapon === 'knife';
    player.isSmoke = state.weapon === 'smoke';
    player.isFlash = state.weapon === 'flash';
    player.isMedkit = state.weapon === 'medkit';
    if (player.gunHolder) {
        player.gunHolder.visible = player.baseVisible
            && !!state.alive
            && !player.rescuingTargetId
            && mutationVisualMode === 'normal';
    }
    _lanApplyMutationSkillVisual(player, state, false);

    if (immediate && state.positionReady !== false) {
        const height = Math.max(0.5, Number(state.height) || HEIGHT_STAND);
        const yaw = Number(state.yaw) || 0;
        const pitch = Number(state.pitch) || 0;
        player.pos.set(Number(state.x) || 0, Number(state.y) || 0, Number(state.z) || 0);
        player.prevY = player.pos.y;
        player.vy = 0;
        player.yaw = yaw;
        player.pitch = pitch;
        player.height = height;
        player.eyeH = stanceEye(height);
        player._netLastPacketAt = 0;
        if (player._netVelocity) player._netVelocity.set(0, 0, 0);
        player._netTargetPos.copy(player.pos);
        player._netTargetYaw = yaw;
        player._netTargetPitch = pitch;
        player._netTargetHeight = height;
        player.mesh.position.copy(player.pos);
        player.mesh.rotation.set(0, yaw, 0);
        player.mesh.scale.y = height / HEIGHT_STAND;
        player.mesh.updateMatrixWorld(true);
    }
}

function _lanMutationName(id) {
    const roomPlayer = LAN.room?.players?.find(player => player.id === id);
    if (roomPlayer?.name) return roomPlayer.name;
    const state = LAN.playerStates.get(id);
    if (state?.name) return state.name;
    return id === LAN.selfId ? (LAN.selfName || '玩家') : '玩家';
}

function _lanMutationCurrentPairing(mutation) {
    const pairings = Array.isArray(mutation?.pairings) ? mutation.pairings : [];
    const pairingId = mutation?.selfPairingId || LAN.mutationSelf?.pairingId;
    if (pairingId) {
        const matched = pairings.find(pairing => pairing.id === pairingId);
        if (matched) return matched;
    }
    return pairings.find(pairing => pairing.playerIds?.includes(LAN.selfId)) || null;
}

function _lanUpdateMutationHUD(msg) {
    const opponentEl = _lanEl('lanMutationOpponent');
    if (!opponentEl) return;
    const mutation = msg?.mutation
        || (msg?.type === 'mutationState' ? msg : LAN.mutation)
        || LAN.mutation;
    if (LAN.mode !== 'mutation' || !mutation) {
        opponentEl.style.display = 'none';
        opponentEl.textContent = '';
        return;
    }
    opponentEl.style.display = 'block';
    const energy = mutation.energy || {};
    const eliminated = Array.isArray(mutation.eliminated)
        && mutation.eliminated.includes(LAN.selfId);
    const pairing = _lanMutationCurrentPairing(mutation);
    const selfBye = !!(mutation.selfBye || mutation.byeId === LAN.selfId
        || LAN.mutationSelf?.bye);
    if (eliminated) {
        opponentEl.textContent = '能量耗尽 · 已淘汰';
    } else if (selfBye) {
        opponentEl.textContent = '本轮轮空';
    } else if (pairing) {
        const opponentId = pairing.playerIds.find(id => id !== LAN.selfId);
        const opponentEnergy = Math.max(0, Number(energy[opponentId]) || 0);
        let result = '';
        if (pairing.resolved) {
            result = pairing.reason === 'timeout'
                ? ' · 本轮超时'
                : (pairing.winnerId === LAN.selfId ? ' · 本轮胜利' : ' · 本轮落败');
        }
        opponentEl.textContent = `对手：${_lanMutationName(opponentId)} · 能量 ${opponentEnergy}${result}`;
    } else {
        opponentEl.textContent = '等待本轮配对';
    }
}

function _lanResetMatchHud(mode = 'team') {
    const hud = _lanEl('lanMatchHud');
    const ffa = mode === 'ffa';
    const mutation = mode === 'mutation';
    if (hud) {
        hud.classList.toggle('ffa', ffa);
        hud.classList.toggle('mutation', mutation);
        hud.classList.remove('respawn-wait');
    }
    for (const side of document.querySelectorAll('#lanMatchHud .lan-score-side')) {
        side.style.display = ffa || mutation ? 'none' : '';
    }
    const opponentEl = _lanEl('lanMutationOpponent');
    if (opponentEl) {
        opponentEl.style.display = 'none';
        opponentEl.textContent = '';
    }
    if (_lanEl('lanRoundTimer')) {
        _lanEl('lanRoundTimer').textContent = '准备 00:00';
    }
    if (_lanEl('lanRoundNumber')) {
        _lanEl('lanRoundNumber').textContent = ffa
            ? '乱斗模式 · 准备'
            : (mutation ? '异变轮战 · 准备' : '第 1 回合');
    }
}

function _lanUpdateHUD(msg, phaseOverride = null) {
    const displayPhase = phaseOverride || msg.phase;
    LAN.phase = displayPhase;
    LAN.round = msg.round;
    LAN.blueScore = msg.blueScore;
    LAN.redScore = msg.redScore;
    if (!LAN.mutationSpectating) {
        LAN.mapId = msg.mapId || LAN.mapId;
    }
    const mode = msg.mode || LAN.mode;
    LAN.mode = mode;
    const ffa = mode === 'ffa';
    const mutation = mode === 'mutation';
    const players = msg.players || [];
    const self = players.find(player => player.id === LAN.selfId);
    const selfRespawning = ffa
        && !self?.alive
        && Math.max(0, Number(self?.respawnRemain) || 0) > 0;

    _lanEl('lanMatchHud')?.classList.toggle('ffa', ffa);
    _lanEl('lanMatchHud')?.classList.toggle('mutation', mutation);
    _lanEl('lanMatchHud')?.classList.toggle('respawn-wait', selfRespawning);
    for (const side of document.querySelectorAll('#lanMatchHud .lan-score-side')) {
        side.style.display = ffa || mutation ? 'none' : '';
    }

    if (_lanEl('lanBlueScore')) _lanEl('lanBlueScore').textContent = msg.blueScore;
    if (_lanEl('lanRedScore')) _lanEl('lanRedScore').textContent = msg.redScore;
    if (_lanEl('lanRoundNumber')) {
        if (ffa) {
            const kills = Math.max(0, Number(self?.kills) || 0);
            const deaths = Math.max(0, Number(self?.deaths) || 0);
            const respawnSec = Math.ceil((Number(self?.respawnRemain) || 0) / 1000);
            const invulnSec = Math.max(0, Number(self?.invulnRemain) || 0) / 1000;
            _lanEl('lanRoundNumber').textContent = !self?.alive && respawnSec > 0
                ? `${respawnSec} 秒后随机复活`
                : (invulnSec > 0
                    ? `无敌 ${invulnSec.toFixed(1)}s`
                    : `击杀 ${kills} / ${msg.killTarget || 30} · 死亡 ${deaths}`);
        } else if (mutation) {
            const mutationData = msg.mutation || LAN.mutation || {};
            const eliminatedCount = Array.isArray(mutationData.eliminated)
                ? mutationData.eliminated.length
                : 0;
            const alive = Math.max(0, Object.keys(mutationData.energy || {}).length - eliminatedCount);
            _lanEl('lanRoundNumber').textContent = `异变轮战 · 第 ${msg.round} 轮 · 存活 ${alive}`;
        } else {
            _lanEl('lanRoundNumber').textContent = `第 ${msg.round} 回合`;
        }
    }
    const blueAlive = players.filter(p => p.team === 'blue' && p.alive).length;
    const redAlive = players.filter(p => p.team === 'red' && p.alive).length;
    if (_lanEl('lanBlueAlive')) _lanEl('lanBlueAlive').textContent = `存活 ${blueAlive}`;
    if (_lanEl('lanRedAlive')) _lanEl('lanRedAlive').textContent = `存活 ${redAlive}`;

    const timer = _lanEl('lanRoundTimer');
    if (timer) {
        const totalSeconds = Math.max(0, Math.ceil((msg.phaseRemain || 0) / 1000));
        const minutes = Math.floor(totalSeconds / 60);
        const seconds = totalSeconds % 60;
        const countdown = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
        timer.textContent = displayPhase === 'prep' ? `准备 ${countdown}`
            : displayPhase === 'ffa' ? `乱斗 ${countdown}`
            : displayPhase === 'mutation_hub'
                ? (LAN.mutationSelf?.waitingOnHub ? '等待其他分组' : `集结 ${countdown}`)
            : displayPhase === 'mutation_loading' ? '地图载入'
            : displayPhase === 'mutation_prep' ? `准备 ${countdown}`
            : displayPhase === 'mutation_duel' ? `对决 ${countdown}`
            : displayPhase === 'mutation_result' ? '本轮结算'
            : displayPhase === 'round' ? `战斗 ${countdown}`
            : displayPhase === 'roundEnd' ? '回合结束'
            : '比赛结束';
    }
    _lanUpdateMutationHUD(mutation ? msg : null);
}

function _lanApplyFfaRespawn(msg) {
    if (!msg || LAN.mode !== 'ffa') return;
    const x = Number(msg.x);
    const serverY = Number(msg.y);
    const z = Number(msg.z);
    if (![x, z].every(Number.isFinite)) return;
    const y = LAN.mapId === 'desert' ? terrainGroundAt(x, z) : (Number(serverY) || 0);
    const invulnUntil = performance.now() + Math.max(0, Number(msg.invulnMs) || 0);
    if (msg.playerId === LAN.selfId) {
        _lanHideRoundReport(true);
        const weaponKeys = ['rifle', 'revolver', 'sniper', 'shotgun', 'odin'];
        p1.weaponAmmo = p1.weaponAmmo || {};
        for (const key of weaponKeys) {
            const config = window.getWeaponConfig?.(key);
            if (!config) continue;
            const reserve = Number.isFinite(Number(config.reserveMax))
                ? Number(config.reserveMax)
                : Number(config.startReserve) || 0;
            p1.weaponAmmo[key] = { ammo: config.mag, reserve };
        }
        const heldAmmo = p1.weaponAmmo[p1.weaponKey];
        if (heldAmmo) {
            p1.ammo = heldAmmo.ammo;
            p1.reserve = heldAmmo.reserve;
        }
        if (typeof window.closeWeaponPanel === 'function') {
            window.closeWeaponPanel(false);
        }
        if (typeof window.DEATH_TRANSITION_reset === 'function') {
            window.DEATH_TRANSITION_reset();
        }
        p1.pos.set(x, y, z);
        p1.prevY = y;
        p1.vy = 0;
        p1.onGround = true;
        p1.yaw = Number(msg.yaw) || 0;
        p1.pitch = 0;
        p1.maxHp = HP_MAX;
        p1.hp = HP_MAX;
        p1.armor = ARMOR_MAX;
        p1.deadUntil = 0;
        p1.invulnUntil = invulnUntil;
        p1.baseVisible = true;
        p1.downed = false;
        p1.aiming = false;
        p1.aimStage = 0;
        p1.reloadEnd = 0;
        p1.boltEnd = 0;
        p1.equipEnd = 0;
        p1.smokeCharges = SMOKE.maxPerRound;
        p1.flashCharges = FLASH.maxPerRound;
        p1.mesh.position.copy(p1.pos);
        p1.mesh.rotation.y = p1.yaw;
        p1.cam.position.set(x, y + p1.eyeH, z);
        p1.cam.rotation.set(0, p1.yaw, 0);
        if (window.PHYSICS?.isReady?.()) {
            try { window.PHYSICS.teleportPlayerBody(p1); } catch {}
        }
        if (p1.input) {
            p1.input.forward = 0;
            p1.input.right = 0;
            p1.input.jump = false;
            p1.input.crouch = false;
            p1.input.fire = false;
            p1.input.aim = false;
        }
        if (typeof mouse !== 'undefined') {
            mouse.leftDown = false;
            mouse.aim = false;
        }
        LAN.spectateNetId = null;
        LAN.active = true;
        gameState = LAN.phase === 'prep' ? 'prep' : 'combat';
        lanNotify(`已随机复活 · 无敌 ${Math.max(0, Number(msg.invulnMs) || 0) / 1000}s`, 1600);
    } else {
        const remote = LAN.models.get(msg.playerId);
        const frozenByIllusion = typeof window.LAN_SHARINGAN_isRemoteFrozen === 'function'
            && window.LAN_SHARINGAN_isRemoteFrozen(msg.playerId);
        if (remote && !frozenByIllusion) {
            remote.pos.set(x, y, z);
            remote.yaw = Number(msg.yaw) || 0;
            remote.pitch = 0;
            remote.hp = Number(msg.hp) || HP_MAX;
            remote.armor = Number(msg.armor) || ARMOR_MAX;
            remote.deadUntil = 0;
            remote.invulnUntil = invulnUntil;
            remote.baseVisible = true;
            remote.downed = false;
            remote._netTargetPos.copy(remote.pos);
            remote._netTargetYaw = remote.yaw;
            remote._netTargetPitch = 0;
            remote.mesh.position.copy(remote.pos);
            remote.mesh.rotation.y = remote.yaw;
        }
        if (typeof window.LAN_AI_onFfaRespawn === 'function') {
            window.LAN_AI_onFfaRespawn(msg.playerId, { x, y, z, yaw: Number(msg.yaw) || 0 });
        }
    }
}

function _lanHandleSnapshot(msg) {
    if (!LAN.active) return;

    if (msg.mode) LAN.mode = msg.mode;
    const previousPhase = LAN.phase;
    const players = Array.isArray(msg.players) ? msg.players : [];
    const selfState = players.find(player => player.id === LAN.selfId) || null;
    const selfEliminated = msg.mode === 'mutation' && (
        selfState?.mutationEliminated === true
        || (Array.isArray(msg.mutation?.eliminated)
            && msg.mutation.eliminated.includes(LAN.selfId))
    );
    const mutationSpectating = selfEliminated && msg.phase !== 'matchEnd';
    if (msg.mode === 'mutation') {
        LAN.mutationSpectating = mutationSpectating;
        if (!mutationSpectating) LAN.mutationSpectatePairingId = null;
    }
    const mutationHubScene = msg.mode === 'mutation' && selfState?.mapId === 'mutation_hub';
    const mutationWaitingOnHub = msg.mode === 'mutation'
        && selfState?.mapId === 'mutation_hub'
        && ['mutation_loading', 'mutation_prep', 'mutation_duel'].includes(msg.phase);
    if (mutationWaitingOnHub) {
        LAN.mutationSelf = {
            ...(LAN.mutationSelf || {}),
            round: msg.round || LAN.round,
            mapId: 'mutation_hub',
            hub: true,
            waitingOnHub: true,
        };
    }
    const effectivePhase = mutationWaitingOnHub ? 'mutation_hub' : msg.phase;
    const visibleInMutation = state => {
        if (msg.mode !== 'mutation') return true;
        if (!selfState) return false;
        if (mutationHubScene) return state.mapId === 'mutation_hub';
        return state.mapId === selfState.mapId
            && !!state.pairingId
            && state.pairingId === selfState.pairingId;
    };
    if (msg.phase === 'prep'
        && (LAN.round !== msg.round || LAN.phase !== 'prep')) {
        LAN.spawnReady = false;
    }
    for (const state of players) LAN.playerStates.set(state.id, state);
    if (selfState) _lanSyncSelf(selfState, players);

    if (mutationSpectating) {
        _lanMutationSpectatorRefreshModels();
    } else {
        for (const state of players) {
            if (state.id === LAN.selfId) continue;
            if (!state.observer
                && visibleInMutation(state)
                && !(typeof window.LAN_SHARINGAN_isRemoteFrozen === 'function'
                    && window.LAN_SHARINGAN_isRemoteFrozen(state.id))) {
                _lanSyncRemote(state);
            }
        }

        const liveIds = new Set(players
            .filter(player => player.id === LAN.selfId
                || (!player.observer && visibleInMutation(player)))
            .map(player => player.id));
        for (const [id, player] of LAN.models) {
            const frozenByIllusion = typeof window.LAN_SHARINGAN_isRemoteFrozen === 'function'
                && window.LAN_SHARINGAN_isRemoteFrozen(id);
            if (!liveIds.has(id) && !frozenByIllusion) {
                _lanDisposeRemote(player);
                LAN.models.delete(id);
                LAN.playerStates.delete(id);
                LAN.flashViewStates.delete(String(id));
            }
        }
        if (p1.deadUntil === Infinity
            && !(typeof window.DEATH_TRANSITION_isCameraLocked === 'function'
                && window.DEATH_TRANSITION_isCameraLocked())) {
            _lanEnsureSpectateTarget();
        }
    }

    LAN.phase = mutationSpectating
        ? (LAN.mapId === 'mutation_hub' ? 'mutation_hub' : 'mutation_duel')
        : effectivePhase;
    LAN.round = msg.round;
    if (msg.mode === 'mutation') LAN.mutation = msg.mutation || LAN.mutation;
    if (msg.vision) LAN.teamVision = msg.vision;
    LAN.lastSnapshotAt = performance.now();
    if (previousPhase === 'prep'
        && effectivePhase !== 'prep'
        && typeof window.closeWeaponPanel === 'function') {
        window.closeWeaponPanel(true);
    }
    gameState = (effectivePhase === 'round'
            || effectivePhase === 'ffa'
            || effectivePhase === 'mutation_duel'
            || effectivePhase === 'mutation_hub')
        ? 'combat'
        : ((effectivePhase === 'prep'
                || effectivePhase === 'mutation_prep'
                || effectivePhase === 'mutation_loading')
            ? 'prep'
            : ((effectivePhase === 'roundEnd' || effectivePhase === 'mutation_result')
                ? 'roundEnd'
                : gameState));
    stateEndTime = mutationSpectating
        ? performance.now() + Math.max(0, msg.mutation?.duelRemain || 0)
        : (mutationWaitingOnHub
            ? 0
            : performance.now() + Math.max(0, msg.phaseRemain || 0));
    roundNumber = msg.round || roundNumber;
    _lanApplyRoundSpawn(players);
    _lanUpdateHUD(
        msg,
        mutationSpectating
            ? (LAN.mapId === 'mutation_hub' ? 'mutation_hub' : 'mutation_duel')
            : effectivePhase
    );
}

function lanStartMatch(mapId, mode = 'team') {
    window.LAN_HUB_reset?.('match-start');
    _lanResetSharingan('match-start');
    LAN.mutationSpectating = false;
    LAN.mutationSpectatePairingId = null;
    window.LAN_OBSERVER_reset?.();
    window.SECURITY_SetSpectateController?.(null);
    window.MINIMAP_ClearTeamPings?.();
    clearTimeout(LAN.matchEndSummaryTimer);
    LAN.matchEndSummaryTimer = 0;
    LAN.lastMatchEndId = null;
    if (typeof window.SECURITY_Exit === 'function') {
        window.SECURITY_Exit('正在开始新比赛');
    }
    if (typeof LAN_AI_reset === 'function') LAN_AI_reset();
    if (typeof resetPlayerForNewMatch === 'function') {
        resetPlayerForNewMatch(p1);
    }
    LAN.active = true;
    LAN.spawnReady = false;
    LAN.mode = mode;
    _lanResetMatchHud(mode);
    LAN.mapId = mapId || LAN.mapId;
    _lanClearRemotes();
    LAN.lastRoundKey = null;
    LAN.teamVision = { blue: [], red: [] };
    LAN.nextRemoteNumericId = 100;
    LAN.spectateNetId = null;
    LAN.lastSavedMatchId = null;
    LAN.mutation = null;
    LAN.mutationSelf = null;
    LAN.mutationDriverForAI = [];
    LAN.reconnectPending = false;
    LAN.hostExitHandled = false;
    LAN.returnedToRoom = false;
    _lanHideRoundReport(true);

    _lanHideLobby();
    if (_lanEl('lanEndOverlay')) _lanEl('lanEndOverlay').style.display = 'none';
    if (_lanEl('lanOutcomeOverlay')) {
        _lanEl('lanOutcomeOverlay').style.display = 'none';
        _lanEl('lanOutcomeOverlay').setAttribute('aria-hidden', 'true');
    }
    if (_lanEl('lanMatchHud')) _lanEl('lanMatchHud').style.display = mode === 'survival' ? 'none' : 'grid';
    if (_lanEl('timer')) _lanEl('timer').style.display = mode === 'survival' ? 'block' : 'none';
    if (_lanEl('exitBtn')) _lanEl('exitBtn').style.display = 'none';
    if (_lanEl('endOverlay')) _lanEl('endOverlay').style.display = 'none';

    p2.baseVisible = false;
    p2.mesh.visible = false;
    p2.vm.visible = false;
    if (p2.muzzle) p2.muzzle.visible = false;
    if (typeof GAME_setMode === 'function') GAME_setMode('lan');

    if (getCurrentMapId() !== LAN.mapId && typeof loadMap === 'function') {
        loadMap(LAN.mapId);
    }
    if (typeof resetPlayer === 'function') {
        resetPlayer(p1, performance.now());
    }
    if (typeof PERF_ReapplyMapQuality === 'function') PERF_ReapplyMapQuality();
    if (typeof clearAllSmokes === 'function') clearAllSmokes();
    if (typeof clearAllFlashes === 'function') clearAllFlashes();
    if (typeof clearAllBulletHoles === 'function') clearAllBulletHoles();
    if (typeof resetBarrels === 'function') resetBarrels();

    p1.score = 0;
    roundNumber = 1;
    gameState = 'prep';
    running = true;
    matchStart = performance.now();
    if (window.LAN_KILL_FEED) window.LAN_KILL_FEED.reset();
    if (typeof SETTINGS_ApplyGraphics === 'function') SETTINGS_ApplyGraphics(true);
    document.body.classList.add('in-game');
    if (typeof setOver === 'function') setOver(false);
    if (typeof enterFullscreenAndLock === 'function') enterFullscreenAndLock();
    lanNotify(mode === 'survival'
        ? '生存小队集结 · 准备迎战'
        : (mode === 'mutation' ? '异变轮战开始' : '比赛开始 · 双方准备'), 1600);
    if (mode === 'survival' && typeof LAN_SURVIVAL_begin === 'function') {
        LAN_SURVIVAL_begin(mapId);
    }
}

function _lanSaveMatchResult(msg) {
    if (!msg.matchId || LAN.lastSavedMatchId === msg.matchId) return;
    LAN.lastSavedMatchId = msg.matchId;

    const players = Array.isArray(msg.players) ? msg.players : [];
    const self = players.find(player => player.id === LAN.selfId)
        || LAN.playerStates.get(LAN.selfId);
    if (!self) return;

    const summaryPlayers = _lanMatchSummaryPlayers(msg);
    const ffa = msg.mode === 'ffa';
    const mutation = msg.mode === 'mutation';
    const result = ffa
        ? (msg.winnerId === LAN.selfId ? 'win' : 'loss')
        : mutation
            ? (msg.winnerId === LAN.selfId
                ? 'win'
                : (msg.winnerId ? 'loss' : 'draw'))
        : (!msg.winnerTeam ? 'draw'
            : (msg.winnerTeam === self.team ? 'win' : 'loss'));
    const durationSeconds = Math.max(0, Math.round((msg.durationMs || 0) / 1000));
    const record = ffa ? {
        matchId: msg.matchId,
        mode: 'ffa',
        playedAt: msg.playedAt,
        playerId: typeof window.PROFILE_GetId === 'function' ? window.PROFILE_GetId() : LAN.selfName,
        selfId: LAN.selfId,
        mapId: msg.mapId || LAN.mapId,
        team: null,
        result,
        finishReason: msg.finishReason || 'timeout',
        winnerId: msg.winnerId || null,
        blueScore: null,
        redScore: null,
        winnerTeam: null,
        players: summaryPlayers,
        ranking: summaryPlayers,
        rounds: 0,
        kills: self.kills || 0,
        deaths: self.deaths || 0,
        assists: 0,
        damage: self.damage || 0,
        durationSeconds,
    } : mutation ? {
        matchId: msg.matchId,
        mode: 'mutation',
        playedAt: msg.playedAt,
        playerId: typeof window.PROFILE_GetId === 'function' ? window.PROFILE_GetId() : LAN.selfName,
        selfId: LAN.selfId,
        mapId: 'mixed',
        team: null,
        result,
        finishReason: msg.finishReason || 'lastAlive',
        winnerId: msg.winnerId || null,
        blueScore: null,
        redScore: null,
        winnerTeam: null,
        players: summaryPlayers,
        ranking: summaryPlayers,
        rounds: Math.max(0, Number(msg.rounds) || summaryPlayers.length * 5),
        kills: self.kills || 0,
        deaths: self.deaths || 0,
        assists: 0,
        damage: 0,
        energy: Math.max(0, Number(self.energy) || 0),
        wins: Math.max(0, Number(self.wins) || 0),
        losses: Math.max(0, Number(self.losses) || 0),
        byes: Math.max(0, Number(self.byes) || 0),
        eliminatedRound: self.eliminatedRound || null,
        eliminated: !!self.eliminated,
        durationSeconds,
    } : {
        matchId: msg.matchId,
        mode: msg.mode || 'team',
        playedAt: msg.playedAt,
        playerId: typeof window.PROFILE_GetId === 'function' ? window.PROFILE_GetId() : LAN.selfName,
        selfId: LAN.selfId,
        mapId: msg.mapId || LAN.mapId,
        team: self.team,
        result,
        blueScore: msg.blueScore,
        redScore: msg.redScore,
        winnerTeam: msg.winnerTeam === 'red' ? 'red'
            : (msg.winnerTeam === 'blue' ? 'blue' : null),
        players: summaryPlayers,
        rounds: msg.rounds,
        kills: self.kills || 0,
        deaths: self.deaths || 0,
        assists: self.assists || 0,
        damage: self.damage || 0,
        durationSeconds,
    };

    if (typeof window.PROFILE_AddMatch === 'function') {
        window.PROFILE_AddMatch(record).then(result => {
            if (!result || !result.ok) console.warn('[profile] 战绩保存失败', result && result.message);
        });
    }
}

function _lanMatchSummaryPlayers(msg) {
    const fromMessage = Array.isArray(msg.players) ? msg.players : [];
    const source = fromMessage.length
        ? fromMessage
        : Array.from(LAN.playerStates.values());
    const mutation = msg.mode === 'mutation';
    return source
        .map(player => ({
            id: player.id,
            name: player.name || _lanPlayerName(player.id),
            team: msg.mode === 'ffa' || mutation
                ? null
                : (player.team === 'red' ? 'red' : 'blue'),
            kills: Math.max(0, Number(player.kills) || 0),
            deaths: Math.max(0, Number(player.deaths) || 0),
            assists: msg.mode === 'ffa' || mutation
                ? 0
                : Math.max(0, Number(player.assists) || 0),
            energy: mutation ? Math.max(0, Number(player.energy) || 0) : undefined,
            wins: mutation ? Math.max(0, Number(player.wins) || 0) : undefined,
            losses: mutation ? Math.max(0, Number(player.losses) || 0) : undefined,
            byes: mutation ? Math.max(0, Number(player.byes) || 0) : undefined,
            eliminated: mutation ? !!player.eliminated : undefined,
            eliminatedRound: mutation ? (player.eliminatedRound || null) : undefined,
            rank: mutation ? Math.max(1, Number(player.rank) || 0) : undefined,
        }))
        .sort((a, b) => mutation
            ? ((a.rank || 999) - (b.rank || 999))
            || (b.energy - a.energy)
            || (b.wins - a.wins)
            || (a.losses - b.losses)
            : (b.kills - a.kills)
            || (a.deaths - b.deaths)
            || (msg.mode === 'ffa' ? 0 : (b.assists - a.assists)));
}

function _lanRenderMatchSummary(msg, viewerId = LAN.selfId) {
    const list = _lanEl('lanSummaryList');
    if (!list) return;
    const players = _lanMatchSummaryPlayers(msg);
    if (msg.mode === 'ffa') {
        list.innerHTML = players.map((player, index) => `
            <div class="lan-summary-row ffa${player.id === viewerId ? ' self' : ''}"
                 data-player-id="${_lanNameHtml(player.id)}">
                <span class="lan-summary-rank">#${index + 1}</span>
                <span class="lan-summary-name">${_lanNameHtml(player.name)}</span>
                <span class="lan-summary-stat"><b>${player.kills}</b><small>击杀</small></span>
                <span class="lan-summary-stat"><b>${player.deaths}</b><small>死亡</small></span>
            </div>
        `).join('');
        return;
    }
    if (msg.mode === 'mutation') {
        list.innerHTML = players.map((player, index) => `
            <div class="lan-summary-row mutation${player.id === viewerId ? ' self' : ''}"
                 data-player-id="${_lanNameHtml(player.id)}">
                <span class="lan-summary-rank">#${player.rank || index + 1}</span>
                <span class="lan-summary-name">${_lanNameHtml(player.name)}</span>
                <span class="lan-summary-stat"><b>${player.energy}</b><small>能量</small></span>
                <span class="lan-summary-stat"><b>${player.wins} / ${player.losses}</b><small>胜 / 负</small></span>
                <span class="lan-summary-stat"><b>${player.byes}</b><small>${player.eliminated ? `轮空 · 第${player.eliminatedRound || '?'}轮淘汰` : '轮空'}</small></span>
            </div>
        `).join('');
        return;
    }
    list.innerHTML = players.map((player, index) => {
        const teamLabel = player.team === 'red' ? '红队' : '蓝队';
        const selfClass = player.id === viewerId ? ' self' : '';
        return `
            <div class="lan-summary-row ${player.team}${selfClass}" data-player-id="${_lanNameHtml(player.id)}">
                <span class="lan-summary-rank">#${index + 1}</span>
                <span class="lan-summary-team">${teamLabel}</span>
                <span class="lan-summary-name">${_lanNameHtml(player.name)}</span>
                <span class="lan-summary-stat"><b>${player.kills}</b><small>击杀</small></span>
                <span class="lan-summary-stat"><b>${player.deaths}</b><small>死亡</small></span>
                <span class="lan-summary-stat"><b>${player.assists}</b><small>助攻</small></span>
            </div>
        `;
    }).join('');
}

let _historySummaryOpen = false;

function LAN_ShowHistorySummary(match) {
    const overlay = _lanEl('lanEndOverlay');
    const list = _lanEl('lanSummaryList');
    const title = _lanEl('lanEndTitle');
    const score = _lanEl('lanEndScore');
    const button = _lanEl('lanReturnRoomBtn');
    if (!overlay || !list || !title || !score || !button || !match) return false;

    const savedPlayers = Array.isArray(match.players) ? match.players : [];
    const players = savedPlayers.length
        ? savedPlayers
        : [{
            id: match.playerId || 'history-self',
            name: match.playerId || '玩家',
            team: match.team === 'red' ? 'red' : 'blue',
            kills: match.kills,
            deaths: match.deaths,
            assists: match.assists,
        }];
    if (match.mode === 'ffa') {
        const ranking = (Array.isArray(match.ranking) && match.ranking.length
            ? match.ranking
            : players)
            .map(player => ({
                id: player.id,
                name: player.name || '玩家',
                kills: Math.max(0, Number(player.kills) || 0),
                deaths: Math.max(0, Number(player.deaths) || 0),
                assists: 0,
            }))
            .sort((a, b) => (b.kills - a.kills) || (a.deaths - b.deaths));
        const winner = ranking.find(player => player.id === match.winnerId);
        _lanRenderMatchSummary(
            { mode: 'ffa', players: ranking },
            match.selfId || match.playerId
        );
        title.textContent = match.finishReason === 'timeout'
            ? '时间到 · 全员失败'
            : `${winner?.name || '玩家'}获得胜利`;
        score.textContent = match.finishReason === 'timeout'
            ? '10:00 · 无人达到 30 击杀'
            : `${winner?.kills || 0} 击杀`;
        overlay.classList.remove('winner-blue', 'winner-red', 'draw');
        overlay.classList.add(match.winnerId ? 'winner-blue' : 'draw');
        const kicker = overlay.querySelector('.lan-summary-kicker');
        if (kicker) {
            const mapNames = {
                battlefield: '战场',
                desert: '沙漠',
                indoor_complex: '设备间',
                medieval_manor: '庄园',
                abandoned_factory: '废弃工厂',
            };
            const date = new Date(match.playedAt);
            const dateText = Number.isNaN(date.getTime())
                ? ''
                : date.toLocaleString('zh-CN', {
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                });
            kicker.textContent = `${mapNames[match.mapId] || match.mapId || '对局'}${dateText ? ` · ${dateText}` : ''} · 乱斗战绩`;
        }
        button.textContent = '返回战绩';
        button.dataset.historyView = '1';
        button.disabled = false;
        overlay.style.zIndex = '72';
        overlay.style.display = 'flex';
        _historySummaryOpen = true;
        return true;
    }
    if (match.mode === 'mutation') {
        const ranking = (Array.isArray(match.ranking) && match.ranking.length
            ? match.ranking
            : players)
            .map((player, index) => ({
                id: player.id,
                name: player.name || '玩家',
                energy: Math.max(0, Number(player.energy) || 0),
                wins: Math.max(0, Number(player.wins) || 0),
                losses: Math.max(0, Number(player.losses) || 0),
                byes: Math.max(0, Number(player.byes) || 0),
                eliminated: !!player.eliminated,
                eliminatedRound: player.eliminatedRound || null,
                rank: Math.max(1, Number(player.rank) || index + 1),
            }))
            .sort((a, b) => a.rank - b.rank);
        const winner = ranking.find(player => player.id === match.winnerId);
        _lanRenderMatchSummary(
            { mode: 'mutation', players: ranking },
            match.selfId || match.playerId
        );
        title.textContent = winner
            ? `${winner.name}获得胜利`
            : '全员淘汰 · 无胜者';
        score.textContent = winner
            ? `剩余能量 ${winner.energy} · ${match.rounds || 0} 轮`
            : `${match.rounds || 0} 轮 · 无人存活`;
        overlay.classList.remove('winner-blue', 'winner-red', 'draw');
        overlay.classList.add(match.winnerId ? 'winner-blue' : 'draw');
        const kicker = overlay.querySelector('.lan-summary-kicker');
        if (kicker) {
            const date = new Date(match.playedAt);
            const dateText = Number.isNaN(date.getTime())
                ? ''
                : date.toLocaleString('zh-CN', {
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                });
            kicker.textContent = `异变轮战 · 五地图随机对决${dateText ? ` · ${dateText}` : ''}`;
        }
        button.textContent = '返回战绩';
        button.dataset.historyView = '1';
        button.disabled = false;
        overlay.style.zIndex = '72';
        overlay.style.display = 'flex';
        _historySummaryOpen = true;
        return true;
    }
    const winnerTeam = match.winnerTeam === 'red' || match.winnerTeam === 'blue'
        ? match.winnerTeam
        : (Number(match.blueScore) > Number(match.redScore) ? 'blue'
            : (Number(match.redScore) > Number(match.blueScore) ? 'red'
                : (match.result === 'win' ? match.team
                    : (match.result === 'loss'
                        ? (match.team === 'red' ? 'blue' : 'red')
                        : null))));
    const draw = !winnerTeam;

    _lanRenderMatchSummary({ players }, match.playerId);
    title.textContent = draw ? '平局'
        : `${winnerTeam === 'red' ? '红队' : '蓝队'}获胜`;
    score.textContent = `${Number(match.blueScore) || 0} : ${Number(match.redScore) || 0}`;
    overlay.classList.remove('winner-blue', 'winner-red', 'draw');
    overlay.classList.add(draw ? 'draw' : `winner-${winnerTeam}`);
    const kicker = overlay.querySelector('.lan-summary-kicker');
    if (kicker) {
        const mapNames = {
            battlefield: '战场',
            desert: '沙漠',
            indoor_complex: '设备间',
            medieval_manor: '庄园',
            abandoned_factory: '废弃工厂',
        };
        const date = new Date(match.playedAt);
        const dateText = Number.isNaN(date.getTime())
            ? ''
            : date.toLocaleString('zh-CN', {
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
            });
        kicker.textContent = `${mapNames[match.mapId] || match.mapId || '对局'}${dateText ? ` · ${dateText}` : ''} · 对局总结`;
    }
    button.textContent = '返回战绩';
    button.dataset.historyView = '1';
    button.disabled = false;
    overlay.style.zIndex = '72';
    overlay.style.display = 'flex';
    _historySummaryOpen = true;
    return true;
}
window.LAN_ShowHistorySummary = LAN_ShowHistorySummary;

function _lanShowMatchOutcome(msg) {
    const overlay = _lanEl('lanOutcomeOverlay');
    const summary = _lanEl('lanEndOverlay');
    const returnButton = _lanEl('lanReturnRoomBtn');
    if (!overlay || !summary) return;

    const ffa = msg.mode === 'ffa';
    const mutation = msg.mode === 'mutation';
    const players = _lanMatchSummaryPlayers(msg);
    const self = players.find(player => player.id === LAN.selfId) || null;
    const personalMode = ffa || mutation;
    const draw = mutation ? !msg.winnerId : (!ffa && !msg.winnerTeam);
    const won = personalMode
        ? !!msg.winnerId && msg.winnerId === LAN.selfId
        : (!draw && self?.team === msg.winnerTeam);
    const outcome = draw ? 'draw' : won ? 'victory' : 'defeat';
    const teamName = personalMode
        ? (players.find(player => player.id === msg.winnerId)?.name || '玩家')
        : (msg.winnerTeam === 'red' ? '红队' : '蓝队');

    overlay.classList.remove('victory', 'defeat', 'draw', 'winner-blue', 'winner-red');
    overlay.classList.add(outcome);
    if (won) {
        overlay.classList.add('winner-blue');
    } else if (!personalMode && (msg.winnerTeam === 'blue' || msg.winnerTeam === 'red')) {
        overlay.classList.add(`winner-${msg.winnerTeam}`);
    }
    const title = overlay.querySelector('.lan-outcome-title');
    const subtitle = overlay.querySelector('.lan-outcome-subtitle');
    const emblem = overlay.querySelector('.lan-outcome-emblem');
    if (emblem) emblem.textContent = draw ? '◆' : won ? 'V' : '×';
    if (title) title.textContent = draw ? '平 局' : won ? '胜 利' : '失 败';
    if (subtitle) {
        subtitle.textContent = mutation
            ? (draw
                ? '全员能量耗尽 · 没有胜者'
                : `${teamName}存活到最后 · ${msg.rounds || 0} 轮异变轮战`)
            : (ffa
            ? (msg.finishReason === 'timeout'
                ? '10 分钟结束 · 全员失败'
                : `${teamName}达到 ${msg.killTarget || 30} 击杀`)
            : (draw
            ? `双方战平 · ${msg.blueScore} : ${msg.redScore}`
            : `${teamName}获胜 · ${msg.blueScore} : ${msg.redScore}`));
    }

    summary.style.display = 'none';
    overlay.style.display = 'flex';
    overlay.setAttribute('aria-hidden', 'false');
    if (returnButton) returnButton.disabled = true;

    clearTimeout(LAN.matchEndSummaryTimer);
    LAN.matchEndSummaryTimer = setTimeout(() => {
        LAN.matchEndSummaryTimer = 0;
        if (LAN.returnedToRoom) return;
        overlay.style.display = 'none';
        overlay.setAttribute('aria-hidden', 'true');
        summary.style.display = 'flex';
        if (returnButton) returnButton.disabled = false;
    }, LAN_MATCH_OUTCOME_MS);

    if (draw) {
        if (typeof sPickup === 'function') sPickup(1);
    } else if (won) {
        if (typeof sWin === 'function') sWin();
    } else if (typeof sDeath === 'function') {
        sDeath();
    }
}

function _lanMatchEnd(msg) {
    if (msg.matchId && LAN.lastMatchEndId === msg.matchId) return;
    window.LAN_MUTATION_SKILLS_reset?.();
    LAN.lastMatchEndId = msg.matchId || null;
    _lanResetSharingan('match-end');
    LAN.flashViewStates.clear();
    LAN.mutationSpectating = false;
    LAN.mutationSpectatePairingId = null;
    _lanSaveMatchResult(msg);
    _lanHideRoundReport(true);
    window.SECURITY_SetSpectateController?.(null);
    if (typeof window.SECURITY_Exit === 'function') {
        window.SECURITY_Exit('比赛已结束');
    }
    LAN.returnedToRoom = false;
    window.LAN_OBSERVER_reset?.();
    LAN.teamVision = { blue: [], red: [] };
    window.MINIMAP_ClearTeamPings?.();
    running = false;
    gameState = 'idle';
    if (typeof SETTINGS_ApplyGraphics === 'function') SETTINGS_ApplyGraphics(true);
    if (document.pointerLockElement) document.exitPointerLock();
    if (typeof setOver === 'function') setOver(true);
    if (_lanEl('lanMatchHud')) _lanEl('lanMatchHud').style.display = 'none';
    if (_lanEl('timer')) _lanEl('timer').style.display = '';

    const ffa = msg.mode === 'ffa';
    const mutation = msg.mode === 'mutation';
    const personalPlayers = ffa || mutation ? _lanMatchSummaryPlayers(msg) : [];
    const personalWinner = personalPlayers.find(player => player.id === msg.winnerId);
    const title = _lanEl('lanEndTitle');
    if (title) {
        title.textContent = mutation
            ? (personalWinner
                ? `${personalWinner.name}获得胜利`
                : '全员淘汰 · 无胜者')
            : ffa
            ? (msg.finishReason === 'timeout'
                ? '时间到 · 全员失败'
                : `${personalWinner?.name || '玩家'}获得胜利`)
            : (msg.winnerTeam === 'blue' ? '蓝队获胜'
                : msg.winnerTeam === 'red' ? '红队获胜' : '平局');
        title.style.color = ffa || mutation
            ? (msg.winnerId ? '#ffd24a' : '#ff7568')
            : (msg.winnerTeam === 'blue' ? '#6db3ff'
                : msg.winnerTeam === 'red' ? '#ff7568' : '#ffd24a');
    }
    if (_lanEl('lanEndScore')) {
        _lanEl('lanEndScore').textContent = mutation
            ? (personalWinner
                ? `剩余能量 ${personalWinner.energy} · ${msg.rounds || 0} 轮`
                : `${msg.rounds || 0} 轮 · 无人存活`)
            : ffa
            ? (msg.finishReason === 'timeout'
                ? '10:00 · 无人达到 30 击杀'
                : `${personalWinner?.kills || 0} 击杀`)
            : `${msg.blueScore} : ${msg.redScore}`;
    }
    if (_lanEl('lanEndOverlay')) {
        _lanEl('lanEndOverlay').classList.remove('winner-blue', 'winner-red', 'draw');
        _lanEl('lanEndOverlay').classList.add(
            ffa || mutation
                ? (msg.winnerId ? 'winner-blue' : 'draw')
                : (msg.winnerTeam === 'blue' ? 'winner-blue'
                    : msg.winnerTeam === 'red' ? 'winner-red' : 'draw')
        );
    }
    _lanRenderMatchSummary(msg);
    if (_lanEl('lanReturnRoomBtn')) {
        _lanEl('lanReturnRoomBtn').disabled = true;
        _lanEl('lanReturnRoomBtn').textContent = '返回房间';
    }
    if (_lanEl('lanEndOverlay')) _lanEl('lanEndOverlay').style.display = 'none';
    _lanShowMatchOutcome(msg);
    document.body.classList.remove('in-game');
}

function _lanHandleReturnedToLobby(msg) {
    window.LAN_MUTATION_SKILLS_reset?.();
    _lanResetSharingan('returned-to-lobby');
    LAN.flashViewStates.clear();
    LAN.mutationSpectating = false;
    LAN.mutationSpectatePairingId = null;
    window.LAN_OBSERVER_reset?.();
    window.SECURITY_SetSpectateController?.(null);
    clearTimeout(LAN.matchEndSummaryTimer);
    LAN.matchEndSummaryTimer = 0;
    running = false;
    gameState = 'idle';
    LAN.active = false;
    if (typeof LAN_AI_reset === 'function') LAN_AI_reset();
    LAN.returnedToRoom = true;
    LAN.mutation = null;
    LAN.mutationSelf = null;
    LAN.mutationDriverForAI = [];
    LAN.teamVision = { blue: [], red: [] };
    if (msg.room) LAN.room = msg.room;
    if (document.pointerLockElement) document.exitPointerLock();
    if (_lanEl('lanEndOverlay')) _lanEl('lanEndOverlay').style.display = 'none';
    if (_lanEl('lanOutcomeOverlay')) {
        _lanEl('lanOutcomeOverlay').style.display = 'none';
        _lanEl('lanOutcomeOverlay').setAttribute('aria-hidden', 'true');
    }
    if (_lanEl('lanMatchHud')) _lanEl('lanMatchHud').style.display = 'none';
    if (_lanEl('lanScoreboard')) _lanEl('lanScoreboard').style.display = 'none';
    if (_lanEl('timer')) _lanEl('timer').style.display = '';
    if (_lanEl('lobbyOverlay')) _lanEl('lobbyOverlay').style.display = 'none';
    if (window.LAN_KILL_FEED) window.LAN_KILL_FEED.reset();
    if (typeof window.DEATH_TRANSITION_reset === 'function') window.DEATH_TRANSITION_reset();
    document.body.classList.remove('in-game');
    _lanShowRoom();
    if (LAN.room) _lanRenderLobby(LAN.room);
    _lanSetRoomMessage('');
}

function _lanHandleEvent(msg) {
    if (typeof window.LAN_SHARINGAN_ShouldSuppressEvent === 'function'
        && window.LAN_SHARINGAN_ShouldSuppressEvent(msg)) {
        return;
    }

    if (msg.type === 'damage') {
        if (msg.targetId === LAN.selfId) {
            p1.hp = msg.hp;
            p1.armor = msg.armor;
            if (typeof dmgFlash === 'function') dmgFlash(p1);
            if (typeof sHit === 'function') sHit(1);
        }
        if (msg.attackerId === LAN.selfId && msg.targetId !== LAN.selfId) {
            if (typeof hitmark === 'function') hitmark(p1);
            if (typeof sHit === 'function') sHit(1);
        }
        return;
    }

    if (msg.type === 'kill') {
        const attacker = _lanPlayerName(msg.attackerId);
        const target = _lanPlayerName(msg.targetId);
        if (window.LAN_KILL_FEED) {
            window.LAN_KILL_FEED.handleKill({
                attackerId: msg.attackerId,
                targetId: msg.targetId,
                attackerName: msg.attackerName || attacker,
                targetName: msg.targetName || target,
                attackerTeam: msg.attackerTeam,
                targetTeam: msg.targetTeam,
                weapon: msg.weapon,
                headshot: !!msg.headshot,
                ffa: !!msg.ffa,
            });
        } else if (typeof feed === 'function') {
            feed(p1, `<b>${_lanNameHtml(attacker)}</b> 击杀了 <b>${_lanNameHtml(target)}</b>`);
        }
        return;
    }

    if (msg.type === 'barrel') {
        const x = Number(msg.x), y = Number(msg.y), z = Number(msg.z);
        if (typeof hideBarrelAt === 'function') hideBarrelAt(x, y, z);
        if (typeof spawnExplosionVisual === 'function') spawnExplosionVisual(x, y, z);
        if (typeof emitWorldSound === 'function') emitWorldSound('explosion', x, y, z, false);
        return;
    }

    if (msg.type === 'vulnerability') {
        const target = msg.playerId === LAN.selfId
            ? p1
            : LAN.models.get(msg.playerId);
        if (target) {
            const now = performance.now();
            target.stunUntil = Number(msg.stunMs) > 0
                ? now + Number(msg.stunMs)
                : 0;
            target.vulnerableUntil = Number(msg.vulnMs) > 0
                ? now + Number(msg.vulnMs)
                : 0;
        }
        return;
    }

    if (msg.type === 'fx') {
        const p = msg.payload || {};
        if (msg.kind === 'smoke' && typeof spawnSmokeProjectile === 'function') {
            spawnSmokeProjectile(
                new THREE.Vector3(p.px, p.py, p.pz),
                new THREE.Vector3(p.vx, p.vy, p.vz),
                p.fuseMs, performance.now(), p.id, p.team, true, msg.fromId
            );
        } else if (msg.kind === 'flash' && typeof spawnFlashProjectile === 'function') {
            spawnFlashProjectile(
                new THREE.Vector3(p.px, p.py, p.pz),
                new THREE.Vector3(p.vx, p.vy, p.vz),
                p.fuseMs, performance.now(), p.id, true, msg.fromId, p.skinId
            );
        } else if (msg.kind === 'smokePop'
            && typeof handleRemoteSmokePop === 'function') {
            handleRemoteSmokePop(p);
        } else if (msg.kind === 'flashDetonate'
            && typeof handleLANFlashDetonate === 'function') {
            const spectatorContextMatches = !LAN.mutationSpectating
                || (LAN.mapId === 'mutation_hub'
                    ? !msg.pairingId
                    : msg.pairingId === LAN.mutationSpectatePairingId);
            const suppressDetonationVisual = !spectatorContextMatches
                || (typeof window.LAN_SHARINGAN_ShouldSuppressActor === 'function'
                    && window.LAN_SHARINGAN_ShouldSuppressActor(msg.fromId));
            handleLANFlashDetonate(p, {
                playEffects: !suppressDetonationVisual,
            });
        }
        return;
    }

    if (msg.type === 'shotVisual') {
        const p = msg.payload || {};
        const sound = msg.weapon === 'revolver' ? 'revolver'
            : msg.weapon === 'sniper' ? 'sniper'
            : msg.weapon === 'shotgun' ? 'shotgun'
            : msg.weapon === 'odin' ? 'odin' : 'rifle';
        if (typeof emitWorldSound === 'function') {
            emitWorldSound(sound, p.sx, p.sy, p.sz, false);
        }
        if (Number.isFinite(p.sx) && Number.isFinite(p.ex)
            && typeof spawnTracer === 'function') {
            spawnTracer(
                new THREE.Vector3(p.sx, p.sy, p.sz),
                new THREE.Vector3(p.ex, p.ey, p.ez)
            );
        }
    }

    if (msg.type === 'shotImpacts') {
        const impacts = Array.isArray(msg.impacts) ? msg.impacts.slice(0, 24) : [];
        for (const impact of impacts) {
            if (![impact.x, impact.y, impact.z, impact.nx, impact.ny, impact.nz]
                .every(Number.isFinite)) {
                continue;
            }
            const point = new THREE.Vector3(impact.x, impact.y, impact.z);
            const normal = new THREE.Vector3(impact.nx, impact.ny, impact.nz);
            if (typeof spawnBulletHole === 'function') {
                spawnBulletHole(point, normal);
            }
            if (typeof spawnSparks === 'function') {
                spawnSparks(point, 0xffd28a);
            }
        }
        return;
    }

    if (msg.type === 'slashMark'
        && [msg.x, msg.y, msg.z, msg.nx, msg.ny, msg.nz].every(Number.isFinite)
        && typeof spawnSlashMark === 'function') {
        const point = new THREE.Vector3(msg.x, msg.y, msg.z);
        spawnSlashMark(
            point,
            new THREE.Vector3(msg.nx, msg.ny, msg.nz),
            Number(msg.yaw) || 0,
            !!msg.isVertical
        );
        if (typeof spawnSparks === 'function') spawnSparks(point, 0xffd28a);
        return;
    }
}

function _lanMutationSpectatorIgnoreEvent(msg) {
    if (!LAN.mutationSpectating || !msg) return false;
    if (msg.type === 'fx' && msg.kind === 'flashDetonate') return false;
    if (!['barrel', 'vulnerability', 'fx', 'shotVisual', 'shotImpacts', 'slashMark']
        .includes(msg.type)) {
        return false;
    }
    const pairingId = msg.pairingId || null;
    if (LAN.mapId === 'mutation_hub') {
        return !!pairingId;
    }
    return !pairingId || pairingId !== LAN.mutationSpectatePairingId;
}

window.LAN_handleMessage = function (msg) {
    if (typeof window.SECURITY_HandleLANMessage === 'function'
        && window.SECURITY_HandleLANMessage(msg)) {
        return;
    }
    if (typeof window.LAN_VOICE_handleMessage === 'function'
        && window.LAN_VOICE_handleMessage(msg)) {
        return;
    }
    if (window.LAN_HUB_handleMessage?.(msg)) return;
    if (window.LAN_MUTATION_SKILLS_handleMessage?.(msg)) return;
    if (_lanMutationSpectatorIgnoreEvent(msg)) return;
    if (msg.type === 'welcome') {
        LAN.selfId = msg.id;
        return;
    }
    if (msg.type === 'hello') {
        LAN.selfId = msg.id || LAN.selfId;
        LAN.selfName = msg.name || LAN.selfName;
        if (LAN.reconnectPending && LAN.room?.code) {
            LANNET.send({ type: 'joinRoom', code: LAN.room.code });
        }
        return;
    }
    if (msg.type === 'freeObserverState') {
        window.LAN_OBSERVER_applyServerState?.(msg);
        return;
    }
    if (msg.type === 'ffaState') {
        if (msg.phase) LAN.phase = msg.phase;
        return;
    }
    if (msg.type === 'ffaRespawn') {
        _lanApplyFfaRespawn(msg);
        return;
    }
    if (msg.type === 'hostLeft') {
        _lanReturnToMainAfterHostExit(msg.message);
        return;
    }
    if (msg.type === 'reconnected') {
        _lanHandleReconnected(msg);
        return;
    }
    if (msg.type === 'returnedToLobby') {
        _lanHandleReturnedToLobby(msg);
        return;
    }
    if (msg.type === 'lanLoadingStart') {
        void _lanBeginSyncedLoading(msg);
        return;
    }
    if (msg.type === 'lanLoadingStatus') {
        if (window.LoadingManager && msg.progress) {
            for (const id in msg.progress) {
                window.LoadingManager.setPlayerProgress(id, msg.progress[id]);
            }
        }
        return;
    }
    if (msg.type === 'lanLoadingAllComplete') {
        if (window.LoadingManager) {
            window.LoadingManager.setProgress(1);
            window.LoadingManager.setStatus('全员就绪');
        }
        return;
    }
    if (msg.type === 'error') {
        _lanSetRoomMessage(msg.message || '操作失败');
        return;
    }
    if (msg.type === 'lobby') {
        clearTimeout(LAN.connectionLostTimer);
        LAN.connectionLostTimer = 0;
        LAN.reconnectPending = false;
        LAN.hostExitHandled = false;
        LAN.room = msg.room;
        if (msg.room?.security) window.SECURITY_ApplyState?.(msg.room.security);
        if (msg.room && msg.room.phase === 'lobby') {
            const stillOnMatchEnd = _lanEl('lanEndOverlay')
                && _lanEl('lanEndOverlay').style.display === 'flex'
                && !LAN.returnedToRoom;
            if (stillOnMatchEnd) return;
            LAN.active = false;
            if (LAN.mode === 'survival' && typeof LAN_SURVIVAL_stop === 'function') {
                LAN_SURVIVAL_stop();
            }
            if (running) return;
            if (_lanEl('lanMatchHud')) _lanEl('lanMatchHud').style.display = 'none';
            if (_lanEl('timer')) _lanEl('timer').style.display = '';
            if (_lanEl('lanEndOverlay')) _lanEl('lanEndOverlay').style.display = 'none';
            if (_lanEl('lanOutcomeOverlay')) {
                _lanEl('lanOutcomeOverlay').style.display = 'none';
                _lanEl('lanOutcomeOverlay').setAttribute('aria-hidden', 'true');
            }
            _lanSetRoomMessage('');
            _lanShowRoom();
            _lanRenderLobby(msg.room);
        }
        return;
    }
    if (msg.type === 'matchStart') {
        _lanHideSyncedLoading();
        LAN.mode = msg.mode || 'team';
        window.MINIMAP_ClearTeamPings?.();
        lanStartMatch(msg.mapId, LAN.mode);
        return;
    }
    if (msg.type === 'mutationRoundPrepared') {
        LAN.round = msg.round || LAN.round;
        LAN.phase = 'mutation_hub';
        LAN.mutationSelf = {
            round: LAN.round,
            hub: true,
            active: true,
            bye: false,
            waitingOnHub: false,
        };
        stateEndTime = performance.now() + Math.max(0, Number(msg.phaseRemain) || 0);
        return;
    }
    if (msg.type === 'mutationHubAssign') {
        _lanMutationHubAssign(msg);
        stateEndTime = performance.now() + Math.max(0, Number(msg.phaseRemain) || 0);
        return;
    }
    if (msg.type === 'mutationDuelAssign') {
        _lanMutationDuelAssign(msg);
        return;
    }
    if (msg.type === 'mutationPrepStart') {
        _lanMutationPrepStart(msg);
        return;
    }
    if (msg.type === 'mutationPairingReturn') {
        _lanMutationPairingReturn(msg);
        return;
    }
    if (msg.type === 'mutationByeWait') {
        LAN.mutationSelf = {
            ...(LAN.mutationSelf || {}),
            hub: true,
            waitingOnHub: true,
            active: true,
            bye: true,
            round: msg.round,
        };
        LAN.phase = 'mutation_hub';
        gameState = 'combat';
        stateEndTime = 0;
        lanNotify('本轮轮空 · 可在集结平台活动', 2200);
        return;
    }
    if (msg.type === 'mutationDuelStart') {
        const bye = !!LAN.mutationSelf?.bye;
        if (bye) {
            LAN.phase = 'mutation_hub';
            gameState = 'combat';
            stateEndTime = 0;
            return;
        }
        LAN.phase = 'mutation_duel';
        gameState = 'combat';
        stateEndTime = performance.now() + Math.max(0, Number(msg.phaseRemain) || 0);
        lanNotify('对决开始 · 限时 3 分钟', 1800);
        return;
    }
    if (msg.type === 'mutationState') {
        LAN.mutation = msg;
        _lanUpdateMutationHUD(msg);
        return;
    }
    if (msg.type === 'mutationRoundResolved') {
        const selfResult = (msg.results || []).find(result => (
            result.loserIds?.includes(LAN.selfId) || result.winnerId === LAN.selfId
        ));
        if (selfResult?.reason === 'timeout') {
            lanNotify('时间到 · 双方各扣除 10 点能量', 2600);
        } else if (selfResult?.loserIds?.includes(LAN.selfId)) {
            lanNotify('本轮失败 · 扣除 10 点能量', 2200);
        } else if (selfResult?.winnerId === LAN.selfId) {
            lanNotify('本轮胜利', 1800);
        }
        return;
    }
    if (msg.type === 'snapshot') {
        if (msg.security && typeof window.SECURITY_ApplyState === 'function') {
            window.SECURITY_ApplyState(msg.security);
        }
        if (msg.mode === 'survival' && typeof LAN_SURVIVAL_handleSnapshot === 'function') {
            LAN_SURVIVAL_handleSnapshot(msg);
            return;
        }
        _lanHandleSnapshot(msg);
        return;
    }
    if (msg.type && msg.type.startsWith('survival')
        && typeof LAN_SURVIVAL_handleMessage === 'function') {
        LAN_SURVIVAL_handleMessage(msg);
        return;
    }
    if (msg.type === 'damage' || msg.type === 'kill' || msg.type === 'barrel'
        || msg.type === 'vulnerability'
        || msg.type === 'fx' || msg.type === 'shotVisual'
        || msg.type === 'shotImpacts' || msg.type === 'slashMark') {
        _lanHandleEvent(msg);
        return;
    }
    if (msg.type === 'chat') {
        if (typeof addChatMessage === 'function') {
            addChatMessage(2, `${msg.fromName || '玩家'}：${msg.text || ''}`);
        }
        return;
    }
    if (msg.type === 'mapPing') {
        window.MINIMAP_ApplyTeamPing?.(msg);
        return;
    }
    if (msg.type === 'round') {
        if (msg.phase === 'prep' || msg.phase === 'roundEnd') {
            _lanResetSharingan(`round-${msg.phase}`);
        }
        LAN.phase = msg.phase;
        LAN.round = msg.round;
        LAN.blueScore = msg.blueScore ?? LAN.blueScore;
        LAN.redScore = msg.redScore ?? LAN.redScore;
        if (msg.phase === 'prep') {
            window.MINIMAP_ClearTeamPings?.();
            lanNotify('新回合准备', 1200);
            if (LAN.roundReportCache) _lanShowRoundReport(LAN.roundReportCache);
        }
        if (msg.phase === 'round') {
            if (typeof window.closeWeaponPanel === 'function') {
                window.closeWeaponPanel(true);
            }
            lanNotify('开始交战', 900);
            _lanHideRoundReport(true);
        }
        return;
    }
    if (msg.type === 'roundReport') {
        LAN.roundReportCache = msg.report;
        if (msg.trigger === 'death'
            || LAN.roundReportVisible
            || LAN.phase === 'prep') {
            _lanShowRoundReport(msg.report);
        }
        return;
    }
    if (msg.type === 'roundEnd') {
        _lanResetSharingan('round-end');
        LAN.phase = 'roundEnd';
        LAN.blueScore = msg.blueScore;
        LAN.redScore = msg.redScore;
        lanNotify(msg.winnerTeam === 'blue' ? '蓝队获得回合分'
            : msg.winnerTeam === 'red' ? '红队获得回合分' : '双方全灭 · 平局', 2300);
        return;
    }
    if (msg.type === 'matchEnd') {
        _lanMatchEnd(msg);
    }
};

function LAN_mainTick(dt, now) {
    if (!LAN.active || !running) return;
    window.LAN_MUTATION_SKILLS_tick?.(now);
    window.LAN_HUB_tick?.(dt, now);
    const freeObserver = typeof window.LAN_OBSERVER_isActive === 'function'
        && window.LAN_OBSERVER_isActive();
    if (LAN.spawnReady && now - LAN.lastStateSentAt >= 33) {
        LAN.lastStateSentAt = now;
        LANNET.send({
            type: 'state',
            x: p1.pos.x,
            y: p1.pos.y,
            z: p1.pos.z,
            yaw: p1.yaw,
            pitch: p1.pitch,
            height: p1.height,
            maxHp: p1.maxHp || HP_MAX,
            weapon: p1.isMelee ? 'knife'
                : (p1.isSmoke ? 'smoke'
                : (p1.isFlash ? 'flash'
                : (p1.isMedkit ? 'medkit' : p1.weaponKey))),
            aiming: !!p1.aiming,
            ammo: Math.max(0, Number(p1.ammo) || 0),
            reserve: Math.max(0, Number(p1.reserve) || 0),
            medkits: Math.max(0, Number(p1.medkits) || 0),
            smokeCharges: Math.max(0, Number(p1.smokeCharges) || 0),
            flashCharges: Math.max(0, Number(p1.flashCharges) || 0),
            reloadRemain: Math.max(0, p1.reloadEnd - now),
            boltRemain: Math.max(0, p1.boltEnd - now),
            aimStage: Math.max(0, Math.min(2, Number(p1.aimStage) || 0)),
            meleeRemain: Math.max(0, p1.meleeEnd - now),
            meleeHeavy: !!p1.meleeIsHeavy,
            crouching: p1.height < HEIGHT_STAND - 0.1,
            spawnReady: LAN.spawnReady,
        });
    }
    if (!freeObserver
        && !p1.downed
        && !(typeof window.DEATH_TRANSITION_isCameraLocked === 'function'
            && window.DEATH_TRANSITION_isCameraLocked())) {
        LAN_updateSpectatorCamera(dt, now);
    }

    if (!freeObserver
        && p1.deadUntil !== Infinity
        && !p1.downed
        && typeof LAN_foreachRemote === 'function') {
        LAN_foreachRemote(remote => {
            if (!remote.baseVisible) return;
            const dx = p1.pos.x - remote.pos.x;
            const dz = p1.pos.z - remote.pos.z;
            const d2 = dx * dx + dz * dz;
            if (d2 < 0.64 && d2 > 1e-6) {
                const d = Math.sqrt(d2);
                const push = (0.8 - d) * 0.5;
                p1.pos.x += dx / d * push;
                p1.pos.z += dz / d * push;
            }
        });
    }
    if (typeof LAN_AI_tick === 'function') LAN_AI_tick(dt, now);
}

function LAN_foreachRemote(callback) {
    for (const [id, player] of LAN.models) {
        const state = LAN.playerStates.get(id);
        if (!player || !state) continue;
        callback(player, state, id);
    }
}

function LAN_isFreeForAllMode() {
    return LAN.mode === 'ffa' || LAN.mode === 'mutation';
}
window.LAN_isFreeForAllMode = LAN_isFreeForAllMode;

function LAN_isMutationPlatformMode() {
    return !!(LAN.active && LAN.mode === 'mutation' && LAN.phase === 'mutation_hub');
}
window.LAN_isMutationPlatformMode = LAN_isMutationPlatformMode;

function LAN_getEnemies(player) {
    if (LAN.mode === 'survival') return [];
    if (LAN_isMutationPlatformMode()) return [];
    const freeForAll = LAN.mode === 'ffa' || LAN.mode === 'mutation';
    const result = [];
    const myTeam = player === p1 ? p1.team : player.team;
    LAN_foreachRemote(remote => {
        const state = LAN.playerStates.get(remote.netId);
        if (state?.mutationSkillState === 'cloveRevive') return;
        if (LAN.mode === 'ffa' && (Number(state?.invulnRemain) || 0) > 0) return;
        if (LAN.mode === 'mutation' && state?.mutationSkillState === 'omenShift') {
            remote._lanMutationShadowTarget = true;
            result.push(remote);
            return;
        }
        remote._lanMutationShadowTarget = false;
        if ((freeForAll || remote.team !== myTeam) && remote.baseVisible) {
            result.push(remote);
        }
    });
    return result;
}

function LAN_getAliveTeammates() {
    if (LAN.mode === 'ffa' || LAN.mode === 'mutation') return [];
    const myTeam = p1.team;
    const result = [];
    LAN_foreachRemote(remote => {
        const state = LAN.playerStates.get(remote.netId);
        if (remote.team === myTeam
            && state?.alive
            && state.connected !== false
            && remote.baseVisible
            && remote.hp > 0) {
            result.push(remote);
        }
    });
    return result;
}

function LAN_isSpectating() {
    const targetId = LAN.spectateNetId;
    if (!LAN.active || p1.deadUntil !== Infinity || !targetId) return false;
    if (typeof window.DEATH_TRANSITION_isCameraLocked === 'function'
        && window.DEATH_TRANSITION_isCameraLocked()) return false;
    const state = LAN.playerStates.get(targetId);
    return !!state && state.alive && state.connected !== false;
}

function _lanBuildSpectatorViewModel(weaponKey, skinId = 'default') {
    if (!p1.vm || typeof makeViewmodel !== 'function') return;
    if (LAN.spectateWeaponKey === weaponKey
        && LAN.spectateSkinId === skinId
        && LAN.spectateViewWeapon) return;
    while (p1.vm.children.length) {
        const child = p1.vm.children[0];
        p1.vm.remove(child);
    }
    const weapon = makeViewmodel(weaponKey, p1.mat, { skinId });
    if (!weapon) return;
    p1.vm.add(weapon);
    LAN.spectateViewWeapon = weapon;
    LAN.spectateWeaponKey = weaponKey;
    LAN.spectateSkinId = skinId;
}

function _lanClearSpectatorViewModel() {
    if (p1.vm) {
        while (p1.vm.children.length) {
            const child = p1.vm.children[0];
            p1.vm.remove(child);
        }
    }
    LAN.spectateViewWeapon = null;
    LAN.spectateWeaponKey = null;
    LAN.spectateSkinId = null;
}

function _lanChooseRandomSpectateTarget(excludeId = null) {
    const teammates = LAN_getAliveTeammates();
    if (teammates.length === 0) return null;
    const alternatives = teammates.filter(player => player.netId !== excludeId);
    const pool = alternatives.length > 0 ? alternatives : teammates;
    return pool[Math.floor(Math.random() * pool.length)] || pool[0];
}

function _lanEnsureSpectateTarget(notify = true) {
    if (!LAN.active || p1.deadUntil !== Infinity) return null;
    if (LAN.mutationSpectating) {
        const state = _lanEnsureMutationSpectateTarget(notify);
        return state ? (LAN.models.get(state.id) || null) : null;
    }
    const teammates = LAN_getAliveTeammates();
    if (teammates.length === 0) {
        if (LAN.spectateNetId != null) {
            _lanFinishSharingan('spectate-target-lost');
        }
        LAN.spectateNetId = null;
        p1.vm.visible = false;
        window.SECURITY_SetSpectateController?.(null);
        return null;
    }
    let target = teammates.find(player => player.netId === LAN.spectateNetId);
    if (!target) {
        const previousTargetId = LAN.spectateNetId;
        target = _lanChooseRandomSpectateTarget();
        if (previousTargetId !== (target?.netId ?? null)) {
            _lanFinishSharingan('spectate-target');
        }
        LAN.spectateNetId = target ? target.netId : null;
        LAN.spectateWeaponKey = null;
        LAN.spectateSkinId = null;
        if (target && notify) {
            lanNotify(`正在观战：${target.name || '队友'} · 左键切换`, 1800);
        }
    }
    return target;
}

function LAN_cycleSpectateTarget() {
    if (!LAN.active || p1.deadUntil !== Infinity) return;
    if (LAN.mutationSpectating) {
        const next = _lanChooseMutationSpectateState(LAN.spectateNetId);
        if (!next) {
            LAN.spectateNetId = null;
            LAN.mutationSpectatePairingId = null;
            lanNotify('没有仍存活的玩家');
            return;
        }
        if (next.id !== LAN.spectateNetId) {
            _lanFinishSharingan('spectate-target');
        }
        LAN.spectateNetId = next.id;
        LAN.mutationSpectatePairingId = next.pairingId || null;
        LAN.spectateWeaponKey = null;
        LAN.spectateSkinId = null;
        _lanMutationSpectatorRefreshModels(next);
        window.SECURITY_SetSpectateController?.(next.id);
        lanNotify(`观战目标：${_lanMutationName(next.id)} · 左键切换`, 1300);
        return;
    }
    const next = _lanChooseRandomSpectateTarget(LAN.spectateNetId);
    if (!next) {
        lanNotify('没有仍存活的队友');
        return;
    }
    if (next.netId !== LAN.spectateNetId) {
        _lanFinishSharingan('spectate-target');
    }
    LAN.spectateNetId = next.netId;
    window.SECURITY_SetSpectateController?.(next.netId);
    LAN.spectateWeaponKey = null;
    LAN.spectateSkinId = null;
    lanNotify(`观战目标：${next.name || '队友'}`, 1300);
}

function LAN_updateSpectatorCamera(dt, now) {
    if (!LAN.active || p1.deadUntil !== Infinity) {
        window.SECURITY_SetSpectateController?.(null);
        return;
    }
    if (typeof window.DEATH_TRANSITION_isCameraLocked === 'function'
        && window.DEATH_TRANSITION_isCameraLocked()) return;
    const target = _lanEnsureSpectateTarget();
    if (!target) return;
    const state = LAN.playerStates.get(target.netId);
    if (!state) return;
    window.SECURITY_SetSpectateController?.(target.netId);

    const eyeY = target.pos.y + target.eyeH;
    p1.hp = Math.max(0, Number(state.hp) || 0);
    p1.armor = Math.max(0, Number(state.armor) || 0);
    p1.maxHp = Number(state.maxHp) || HP_MAX;
    p1.cam.position.set(target.pos.x, eyeY, target.pos.z);
    p1.cam.rotation.y = target.yaw;
    p1.cam.rotation.x = target.pitch;
    p1.cam.rotation.z = 0;

    const weaponKey = state.weapon || 'rifle';
    const skinId = typeof window.WEAPON_SKIN_GetPlayerSkinId === 'function'
        ? window.WEAPON_SKIN_GetPlayerSkinId(target, weaponKey)
        : 'default';
    _lanBuildSpectatorViewModel(weaponKey, skinId);
    p1.weaponKey = weaponKey;
    p1.weapon = weaponKey === 'knife' ? MELEE
        : weaponKey === 'smoke' ? SMOKE
        : weaponKey === 'flash' ? FLASH
        : weaponKey === 'medkit' ? MEDKIT
        : (getWeaponConfig(weaponKey) || getWeaponConfig('rifle'));
    p1.isMelee = weaponKey === 'knife';
    p1.isSmoke = weaponKey === 'smoke';
    p1.isFlash = weaponKey === 'flash';
    p1.isMedkit = weaponKey === 'medkit';
    p1.ammo = Math.max(0, Number(state.ammo) || 0);
    p1.reserve = Math.max(0, Number(state.reserve) || 0);
    p1.medkits = Math.max(0, Number(state.medkits) || 0);
    p1.smokeCharges = Math.max(0, Number(state.smokeCharges) || 0);
    p1.flashCharges = Math.max(0, Number(state.flashCharges) || 0);
    p1.aiming = !!state.aiming && !p1.isMelee && !p1.isSmoke && !p1.isFlash;
    p1.aimStage = Math.max(0, Math.min(2, Number(state.aimStage) || 0));
    p1.reloadEnd = now + (state.reloadRemain || 0);
    p1.boltEnd = now + (state.boltRemain || 0);
    p1.meleeEnd = now + (state.meleeRemain || 0);
    p1.meleeIsHeavy = !!state.meleeHeavy;

    const targetFov = p1.aiming
        ? (weaponKey === 'sniper' && p1.aimStage === 2 && p1.weapon.zoomFov2
            ? p1.weapon.zoomFov2
            : p1.weapon.zoomFov)
        : BASE_FOV;
    if (Number.isFinite(targetFov) && Math.abs(p1.cam.fov - targetFov) > 0.05) {
        p1.cam.fov += (targetFov - p1.cam.fov) * Math.min(1, dt * 11);
        p1.cam.updateProjectionMatrix();
    }

    if (p1.vm) p1.vm.visible = true;
    if (typeof updateSniperViewmodel === 'function') {
        updateSniperViewmodel(p1, dt, now);
    }
    if (typeof window.DEATH_TRANSITION_onSpectateReady === 'function') {
        window.DEATH_TRANSITION_onSpectateReady();
    }
}

window.LAN_cycleSpectateTarget = LAN_cycleSpectateTarget;
window.LAN_isSpectating = LAN_isSpectating;

function LAN_onLocalShot(hits, weaponKey, visual, impacts) {
    if (!LAN.active) return;
    LANNET.send({
        type: 'shot',
        weapon: weaponKey,
        hits: Array.isArray(hits) ? hits.slice(0, 16) : [],
        visual,
        impacts: Array.isArray(impacts) ? impacts.slice(0, 24) : [],
    });
}

function LAN_onLocalMelee(targetsOrTarget, damage, impact = null) {
    const targets = Array.isArray(targetsOrTarget)
        ? targetsOrTarget
        : (targetsOrTarget && targetsOrTarget.netId
            ? [{ targetId: targetsOrTarget.netId, damage }]
            : []);
    if (!LAN.active || (targets.length === 0 && !impact)) return;
    LANNET.send({
        type: 'melee',
        targets: targets.slice(0, 5),
        impact,
    });
}

function LAN_broadcastFx(kind, payload) {
    if (!LAN.active) return;
    LANNET.send({ type: 'fx', kind, payload });
}

function LAN_broadcastBarrel(x, y, z) {
    if (!LAN.active) return;
    LANNET.send({ type: 'barrel', x, y, z });
}

function LAN_renderScoreboard() {
    const board = _lanEl('lanScoreboard');
    const ffaList = _lanEl('lanFfaBoardList');
    const ffa = LAN.mode === 'ffa' || LAN.room?.mode === 'ffa';
    board?.classList.toggle('ffa', ffa);
    if (ffa && ffaList) {
        const players = [...LAN.playerStates.values()]
            .sort((a, b) => (Number(b.kills) || 0) - (Number(a.kills) || 0)
                || (Number(a.deaths) || 0) - (Number(b.deaths) || 0));
        ffaList.innerHTML = `
            <div class="lan-ffa-board-head">乱 斗 排 行</div>
            ${players.map((state, index) => {
                const respawnSec = Math.max(0, Math.ceil((state.respawnRemain || 0) / 1000));
                const status = state.alive && state.connected !== false
                    ? '存活'
                    : (respawnSec > 0 ? `${respawnSec}s后复活` : '离线');
                return `
                    <div class="lan-board-row${state.id === LAN.selfId ? ' self' : ''}${state.alive ? '' : ' dead'}">
                        <span>#${index + 1}</span>
                        <span>${_lanNameHtml(state.name || '玩家')}</span>
                        <span>击杀 ${Number(state.kills) || 0}</span>
                        <span>死亡 ${Number(state.deaths) || 0}</span>
                        <span>${status}</span>
                    </div>
                `;
            }).join('')}
        `;
        return;
    }
    if (_lanEl('lanBoardBlueScore')) _lanEl('lanBoardBlueScore').textContent = LAN.blueScore;
    if (_lanEl('lanBoardRedScore')) _lanEl('lanBoardRedScore').textContent = LAN.redScore;

    for (const team of ['blue', 'red']) {
        const list = _lanEl(team === 'blue' ? 'lanBoardBlueList' : 'lanBoardRedList');
        if (!list) continue;
        list.innerHTML = '';
        const players = [...LAN.playerStates.values()]
            .filter(p => p.team === team)
            .sort((a, b) => Number(b.alive) - Number(a.alive));
        for (const state of players) {
            const row = document.createElement('div');
            row.className = 'lan-board-row'
                + (state.alive && state.connected !== false ? '' : ' dead')
                + (state.id === LAN.selfId ? ' self' : '');
            row.innerHTML = `
                <span>${_lanNameHtml(state.name)}</span>
                <span>${state.alive ? `HP ${state.hp}` : '阵亡'} · ${state.kills || 0}/${state.deaths || 0}</span>
            `;
            list.appendChild(row);
        }
    }
}

function LAN_showScoreboard() {
    if (gameMode !== 'lan' || !running) return;
    LAN_renderScoreboard();
    if (_lanEl('lanScoreboard')) _lanEl('lanScoreboard').style.display = 'block';
}

function LAN_hideScoreboard() {
    if (_lanEl('lanScoreboard')) _lanEl('lanScoreboard').style.display = 'none';
}

window.LAN_showScoreboard = LAN_showScoreboard;
window.LAN_hideScoreboard = LAN_hideScoreboard;

function LAN_prepareLocalHitRefs() {
    if (LAN.selfId) {
        p1.netId = LAN.selfId;
        p1.team = LAN.playerStates.get(LAN.selfId)?.team || p1.team;
        _lanPrepareHitMeshes(p1);
    }
}

function _lanRemoveInviteQuery() {
    const url = new URL(location.href);
    url.searchParams.delete('lanRoom');
    history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}

function _lanPromptInviteIdentity(code) {
    const overlay = _lanEl('lanIdentityOverlay');
    const form = _lanEl('lanIdentityForm');
    const input = _lanEl('lanIdentityInput');
    const error = _lanEl('lanIdentityError');
    const submit = _lanEl('lanIdentitySubmitBtn');
    const cancel = _lanEl('lanIdentityCancelBtn');
    const codeEl = _lanEl('lanIdentityRoomCode');
    if (!overlay || !form || !input || !submit || !cancel) return Promise.resolve(false);

    if (codeEl) codeEl.textContent = code;
    input.value = '';
    if (error) error.textContent = '';
    submit.disabled = false;
    submit.textContent = '使用此 ID 并加入';

    return new Promise(resolve => {
        let settled = false;
        const finish = accepted => {
            if (settled) return;
            settled = true;
            form.removeEventListener('submit', onSubmit);
            cancel.removeEventListener('click', onCancel);
            overlay.style.display = 'none';
            resolve(accepted);
        };
        const onCancel = () => {
            _lanRemoveInviteQuery();
            finish(false);
        };
        const onSubmit = async event => {
            event.preventDefault();
            const value = input.value.trim();
            if (!value) {
                if (error) error.textContent = '请输入游戏 ID';
                input.focus();
                return;
            }
            if (Array.from(value).length > 20) {
                if (error) error.textContent = '游戏 ID 不能超过 20 个字符';
                input.focus();
                return;
            }

            submit.disabled = true;
            submit.textContent = '正在保存…';
            if (error) error.textContent = '';
            const result = await window.PROFILE_SetId(value);
            if (!result || !result.ok) {
                submit.disabled = false;
                submit.textContent = '使用此 ID 并加入';
                if (error) error.textContent = result?.message || '游戏 ID 保存失败';
                input.focus();
                return;
            }
            finish(true);
        };

        form.addEventListener('submit', onSubmit);
        cancel.addEventListener('click', onCancel);
        overlay.style.display = 'flex';
        setTimeout(() => input.focus(), 30);
    });
}

async function _lanHandleInviteQuery() {
    const params = new URLSearchParams(location.search);
    const code = String(params.get('lanRoom') || '').trim().toUpperCase();
    if (!code) return;

    const input = _lanEl('lanRoomCodeInput');
    if (input) input.value = code;
    if (window.PROFILE?.readyPromise) await window.PROFILE.readyPromise;
    if (!window.electronAPI && !window.PROFILE?.info?.idConfirmed) {
        const confirmed = await _lanPromptInviteIdentity(code);
        if (!confirmed) return;
    }
    const connected = await LANNET.connect();
    lanShowLobby();
    if (!connected) {
        _lanSetRoomMessage('无法连接房主服务器，请确认双方在同一局域网');
        return;
    }
    await _lanJoinRoom();
}

function _lanScheduleInviteQuery() {
    if (!new URLSearchParams(location.search).get('lanRoom')) return;
    setTimeout(() => {
        _lanHandleInviteQuery().catch(error => {
            console.warn('[lan] 邀请网址自动加入失败', error);
            _lanSetRoomMessage('邀请网址自动加入失败，请手动输入房间码');
        });
    }, 100);
}

window.addEventListener('lan-connection-lost', _lanHandleConnectionLost);

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        _lanBindUI();
        _lanScheduleInviteQuery();
    });
} else {
    _lanBindUI();
    _lanScheduleInviteQuery();
}
