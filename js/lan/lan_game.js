// ===== js/lan/lan_game.js – 局域网团队战客户端 =====

const LAN = {
    active: false,
    selfId: null,
    selfName: '',
    room: null,
    mode: 'team',
    phase: 'lobby',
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
    remoteDomain: '',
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
};

window.LAN = LAN;

const LAN_TEAM_COLORS = {
    blue: 0x3a7bd5,
    red: 0xd54a3a,
};

const LAN_MATCH_OUTCOME_MS = 2200;
const LAN_REMOTE_DOMAIN_STORAGE_KEY = 'heroes-duel-remote-domain-v1';

const LAN_MAP_NAMES = Object.freeze({
    battlefield: '战场',
    desert: '沙漠',
    indoor_complex: '设备间',
    medieval_manor: '庄园',
});

const LAN_ROOM_MODE_NAMES = Object.freeze({
    team: '团队作战',
    survival: '生存模式',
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

function _lanTeamColor(team) {
    return LAN_TEAM_COLORS[team] || 0xffffff;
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

function _lanRemoteDomainHint(text, isError = false) {
    const hint = _lanEl('lanRemoteDomainHint');
    if (!hint) return;
    hint.textContent = text || '';
    hint.classList.toggle('error', !!isError);
}

function _lanStoredRemoteDomain() {
    const value = String(
        localStorage.getItem(LAN_REMOTE_DOMAIN_STORAGE_KEY) || ''
    ).trim().toLowerCase();
    if (!value) return '';
    try {
        return window.LAN_DOMAIN_NormalizeInput(value).host;
    } catch {
        return '';
    }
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
    const remoteInput = _lanEl('lanRemoteDomainInput');
    const remoteValue = _lanEl('lanRemoteDomain');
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

    LAN.remoteDomain = _lanStoredRemoteDomain();
    if (remoteInput) remoteInput.value = LAN.remoteDomain;
    if (remoteValue) remoteValue.value = LAN.remoteDomain;
    const remoteCopy = _lanEl('lanCopyRemoteDomainBtn');
    if (remoteCopy) remoteCopy.disabled = !LAN.remoteDomain;
    let localPort = '';
    try {
        if (window.electronAPI
            && typeof window.electronAPI.getLocalInfo === 'function') {
            if (!LAN.localInfo) LAN.localInfo = await window.electronAPI.getLocalInfo();
            localPort = new URL(LAN.localInfo.httpUrl).port;
        }
    } catch {}
    _lanRemoteDomainHint(
        LAN.remoteDomain
            ? `远程地址已保存。Sakura 本地端口：${localPort || '8090'}；请使用 TCP 隧道或开启自动 HTTPS。`
            : `Sakura 建议使用 TCP 隧道并映射到 ${localPort || '8090'}；HTTP 隧道需开启自动 HTTPS。`
    );
}

async function _lanCopyDomain(value, emptyMessage, successMessage) {
    if (!value) {
        lanNotify(emptyMessage);
        return;
    }
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(value);
        } else {
            const helper = document.createElement('textarea');
            helper.value = value;
            helper.style.position = 'fixed';
            helper.style.opacity = '0';
            document.body.appendChild(helper);
            helper.select();
            document.execCommand('copy');
            helper.remove();
        }
        lanNotify(successMessage);
    } catch {
        lanNotify('复制失败，请手动选择域名');
    }
}

async function _lanCopyInviteCode() {
    await _lanCopyDomain(
        LAN.inviteCode,
        '当前没有可复制的局域网联机码',
        '局域网联机码已复制'
    );
}

function _lanSaveRemoteDomain() {
    const input = _lanEl('lanRemoteDomainInput');
    const raw = input ? input.value.trim() : '';
    if (!raw) {
        localStorage.removeItem(LAN_REMOTE_DOMAIN_STORAGE_KEY);
        LAN.remoteDomain = '';
        const value = _lanEl('lanRemoteDomain');
        if (value) value.value = '';
        const copy = _lanEl('lanCopyRemoteDomainBtn');
        if (copy) copy.disabled = true;
        _lanRemoteDomainHint('远程联机域名已清除');
        return;
    }
    try {
        const normalized = window.LAN_DOMAIN_NormalizeInput(raw);
        const explicitScheme = /^[a-z]+:\/\//i.test(raw);
        LAN.remoteDomain = explicitScheme
            ? `${normalized.protocol}//${normalized.host}`
            : normalized.host;
        localStorage.setItem(
            LAN_REMOTE_DOMAIN_STORAGE_KEY,
            LAN.remoteDomain
        );
        if (input) input.value = LAN.remoteDomain;
        const value = _lanEl('lanRemoteDomain');
        if (value) value.value = LAN.remoteDomain;
        const copy = _lanEl('lanCopyRemoteDomainBtn');
        if (copy) copy.disabled = false;
        _lanRemoteDomainHint(
            '远程地址已保存；带非 443 端口的 Sakura TCP 地址会自动使用 HTTP。'
        );
    } catch (error) {
        _lanRemoteDomainHint(error.message || '远程联机域名格式不正确', true);
        input?.focus();
    }
}

async function _lanCopyRemoteDomain() {
    await _lanCopyDomain(
        LAN.remoteDomain,
        '尚未填写远程联机域名',
        '远程联机域名已复制'
    );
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
    const canEdit = isOwner && room.phase === 'lobby' && !survival;
    const mapId = survival ? 'battlefield' : room.mapId;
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
    const lobbyActive = room.phase === 'lobby';
    if (_lanEl('lanLobbySubtitle')) {
        _lanEl('lanLobbySubtitle').textContent = survival
            ? '单队合作 · 最多 10 人 · 波次生存'
            : '蓝队 vs 红队 · 每队最多 5 人';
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
    if (teamsPanel) teamsPanel.classList.toggle('survival', survival);
    if (redPanel) redPanel.style.display = survival ? 'none' : '';
    if (versus) versus.style.display = survival ? 'none' : '';
    const blueTitle = document.querySelector('.lan-team.blue .lan-team-title span:first-child');
    if (blueTitle) blueTitle.textContent = survival ? '生 存 小 队' : '蓝 队';
    if (_lanEl('lanSwitchBlue')) _lanEl('lanSwitchBlue').style.display = survival ? 'none' : '';
    if (_lanEl('lanSwitchRed')) _lanEl('lanSwitchRed').style.display = survival ? 'none' : '';
    if (_lanEl('lanSwitchBlue')) _lanEl('lanSwitchBlue').disabled = !lobbyActive;
    if (_lanEl('lanSwitchRed')) _lanEl('lanSwitchRed').disabled = !lobbyActive;

    for (const team of (survival ? ['blue'] : ['blue', 'red'])) {
        const list = _lanEl(team === 'blue' ? 'lanBlueList' : 'lanRedList');
        const count = _lanEl(team === 'blue' ? 'lanBlueCount' : 'lanRedCount');
        const players = survival ? room.players : room.players.filter(p => p.team === team);
        const maxSlots = survival ? 10 : 5;
        if (count) count.textContent = `${players.length} / ${maxSlots}`;
        if (!list) continue;
        list.innerHTML = '';
        list.classList.toggle('survival', survival);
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
                        <span>${survival ? '等待队友加入' : '等待玩家或电脑加入'}</span>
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
        const blueCount = survival ? room.players.length : room.players.filter(p => p.team === 'blue').length;
        const redCount = survival ? 1 : room.players.filter(p => p.team === 'red').length;
        const allReady = room.players.length >= 2 && room.players.every(p => p.ready);
        const enoughPlayers = survival ? room.players.length >= 1 : room.players.length >= 2;
        const readyForMode = survival ? room.players.every(p => p.ready) : allReady;
        _lanEl('lanStartBtn').style.display = isOwner ? '' : 'none';
        _lanEl('lanStartBtn').disabled = !lobbyActive
            || !(blueCount > 0 && redCount > 0 && enoughPlayers && readyForMode);
        _lanEl('lanStartBtn').title = '';
    }
    window.LAN_VOICE_syncRoom?.(room);
}

function _lanPreloadKey(room) {
    if (!room) return '';
    const mode = room.mode === 'survival' ? 'survival' : 'team';
    const mapId = mode === 'survival'
        ? 'battlefield'
        : (room.mapId || 'battlefield');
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
    const mapId = survival ? 'battlefield' : (room.mapId || 'battlefield');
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
    on('lanSaveRemoteDomainBtn', _lanSaveRemoteDomain);
    on('lanCopyRemoteDomainBtn', _lanCopyRemoteDomain);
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
    const z = Number(state?.spawnZ);
    const yaw = Number(state?.spawnYaw);
    if (Number.isFinite(x) && Number.isFinite(z)) {
        return {
            x,
            z,
            yaw: Number.isFinite(yaw) ? yaw : 0,
        };
    }
    return _lanGetSpawn(state?.team || 'blue', state?.spawnSlot || 0);
}

function _lanDisposeRemote(player) {
    if (!player) return;
    if (window.PHYSICS && player) {
        try { window.PHYSICS.removePlayerBody(player); } catch {}
    }
    if (player.mesh) {
        player.mesh.traverse(object => {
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

function LAN_RefreshRemoteWeaponDetail() {
    const detail = _lanRemoteWeaponDetail();
    for (const player of LAN.models.values()) {
        const state = LAN.playerStates.get(player.netId);
        const weaponKey = state?.weapon || player.weaponKey || 'rifle';
        _lanInstallSimpleWeapon(player, weaponKey);
        if (player.gunHolder) {
            player.gunHolder.visible = player.baseVisible
                && state?.alive !== false
                && !player.rescuingTargetId;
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
    return player;
}

function _lanApplyRoundSpawn(players) {
    const roundKey = `${LAN.round}:${LAN.phase}`;
    if (LAN.lastRoundKey === roundKey) return;
    LAN.lastRoundKey = roundKey;
    if (LAN.phase !== 'prep') return;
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
            p1.netId = LAN.selfId;
            p1.team = state.team;
            p1.mat.color.setHex(_lanTeamColor(state.team));
            _lanPrepareHitMeshes(p1);
            LAN.spectateNetId = null;
            _lanClearSpectatorViewModel();
            setWeapon(p1, p1.primaryWeaponKey || 'rifle');
        } else {
            const remote = _lanEnsureRemote(state);
            remote.pos.set(spawn.x, terrainGroundAt(spawn.x, spawn.z), spawn.z);
            remote.yaw = spawn.yaw;
            remote.pitch = 0;
            remote._netTargetPos.copy(remote.pos);
            remote._netTargetYaw = spawn.yaw;
            remote._netTargetPitch = 0;
            remote.deadUntil = 0;
            remote.baseVisible = true;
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
    p1.netId = LAN.selfId;
    p1.team = state.team;
    p1.maxHp = LAN.mode === 'survival' && Number(state.maxHp)
        ? Number(state.maxHp)
        : HP_MAX;
    p1.hp = state.hp;
    p1.armor = state.armor;
    if (state.vulnerableRemain > 0) {
        p1.vulnerableUntil = performance.now() + state.vulnerableRemain;
    }
    if (state.stunRemain > 0) {
        p1.stunUntil = performance.now() + state.stunRemain;
    }
    p1.downed = !!state.downed;
    p1.mat.color.setHex(_lanTeamColor(state.team));
    _lanPrepareHitMeshes(p1);

    if (state.downed) {
        p1.hp = 0;
        p1.deadUntil = 0;
        p1.baseVisible = false;
        p1.aiming = false;
        p1.aimStage = 0;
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
}

function _lanSyncRemote(state) {
    LAN.playerStates.set(state.id, state);
    const player = _lanEnsureRemote(state);
    player.team = state.team;
    player.name = state.name;
    player.hp = state.hp;
    player.armor = state.armor;
    player.vulnerableUntil = state.vulnerableRemain > 0
        ? performance.now() + state.vulnerableRemain
        : 0;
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
    player.baseVisible = (!!state.alive || !!state.downed) && connected;
    player.deadUntil = state.alive ? 0 : Infinity;
    player.mesh.visible = player.baseVisible;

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
            && !player.rescuingTargetId;
    }
}

function _lanUpdateHUD(msg) {
    LAN.phase = msg.phase;
    LAN.round = msg.round;
    LAN.blueScore = msg.blueScore;
    LAN.redScore = msg.redScore;
    LAN.mapId = msg.mapId || LAN.mapId;

    if (_lanEl('lanBlueScore')) _lanEl('lanBlueScore').textContent = msg.blueScore;
    if (_lanEl('lanRedScore')) _lanEl('lanRedScore').textContent = msg.redScore;
    if (_lanEl('lanRoundNumber')) _lanEl('lanRoundNumber').textContent = `第 ${msg.round} 回合`;

    const players = msg.players || [];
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
        timer.textContent = msg.phase === 'prep' ? `准备 ${countdown}`
            : msg.phase === 'round' ? `战斗 ${countdown}`
            : msg.phase === 'roundEnd' ? '回合结束'
            : '比赛结束';
    }
}

function _lanHandleSnapshot(msg) {
    if (!LAN.active) return;

    const previousPhase = LAN.phase;
    const players = Array.isArray(msg.players) ? msg.players : [];
    if (msg.phase === 'prep'
        && (LAN.round !== msg.round || LAN.phase !== 'prep')) {
        LAN.spawnReady = false;
    }
    for (const state of players) {
        if (state.id === LAN.selfId) _lanSyncSelf(state, players);
        else _lanSyncRemote(state);
    }

    const liveIds = new Set(players.map(p => p.id));
    for (const [id, player] of LAN.models) {
        if (!liveIds.has(id)) {
            _lanDisposeRemote(player);
            LAN.models.delete(id);
            LAN.playerStates.delete(id);
        }
    }
    if (p1.deadUntil === Infinity
        && !(typeof window.DEATH_TRANSITION_isCameraLocked === 'function'
            && window.DEATH_TRANSITION_isCameraLocked())) {
        _lanEnsureSpectateTarget();
    }

    LAN.phase = msg.phase;
    LAN.round = msg.round;
    if (msg.vision) LAN.teamVision = msg.vision;
    LAN.lastSnapshotAt = performance.now();
    if (previousPhase === 'prep'
        && msg.phase !== 'prep'
        && typeof window.closeWeaponPanel === 'function') {
        window.closeWeaponPanel(true);
    }
    gameState = msg.phase === 'round' ? 'combat'
        : (msg.phase === 'prep' ? 'prep'
        : (msg.phase === 'roundEnd' ? 'roundEnd' : gameState));
    stateEndTime = performance.now() + Math.max(0, msg.phaseRemain || 0);
    roundNumber = msg.round || roundNumber;
    _lanApplyRoundSpawn(players);
    _lanUpdateHUD(msg);
}

function lanStartMatch(mapId, mode = 'team') {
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
    LAN.mapId = mapId || LAN.mapId;
    _lanClearRemotes();
    LAN.lastRoundKey = null;
    LAN.teamVision = { blue: [], red: [] };
    LAN.nextRemoteNumericId = 100;
    LAN.spectateNetId = null;
    LAN.lastSavedMatchId = null;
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
    lanNotify(mode === 'survival' ? '生存小队集结 · 准备迎战' : '比赛开始 · 双方准备', 1600);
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
    const result = !msg.winnerTeam ? 'draw'
        : (msg.winnerTeam === self.team ? 'win' : 'loss');
    const record = {
        matchId: msg.matchId,
        playedAt: msg.playedAt,
        playerId: typeof window.PROFILE_GetId === 'function' ? window.PROFILE_GetId() : LAN.selfName,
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
        durationSeconds: Math.max(0, Math.round((msg.durationMs || 0) / 1000)),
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
    return source
        .map(player => ({
            id: player.id,
            name: player.name || _lanPlayerName(player.id),
            team: player.team === 'red' ? 'red' : 'blue',
            kills: Math.max(0, Number(player.kills) || 0),
            deaths: Math.max(0, Number(player.deaths) || 0),
            assists: Math.max(0, Number(player.assists) || 0),
        }))
        .sort((a, b) => (b.kills - a.kills)
            || (a.deaths - b.deaths)
            || (b.assists - a.assists));
}

function _lanRenderMatchSummary(msg, viewerId = LAN.selfId) {
    const list = _lanEl('lanSummaryList');
    if (!list) return;
    const players = _lanMatchSummaryPlayers(msg);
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

    const players = _lanMatchSummaryPlayers(msg);
    const self = players.find(player => player.id === LAN.selfId) || null;
    const draw = !msg.winnerTeam;
    const won = !draw && self?.team === msg.winnerTeam;
    const outcome = draw ? 'draw' : won ? 'victory' : 'defeat';
    const teamName = msg.winnerTeam === 'red' ? '红队' : '蓝队';

    overlay.classList.remove('victory', 'defeat', 'draw', 'winner-blue', 'winner-red');
    overlay.classList.add(outcome);
    if (msg.winnerTeam === 'blue' || msg.winnerTeam === 'red') {
        overlay.classList.add(`winner-${msg.winnerTeam}`);
    }
    const title = overlay.querySelector('.lan-outcome-title');
    const subtitle = overlay.querySelector('.lan-outcome-subtitle');
    const emblem = overlay.querySelector('.lan-outcome-emblem');
    if (emblem) emblem.textContent = draw ? '◆' : won ? 'V' : '×';
    if (title) title.textContent = draw ? '平 局' : won ? '胜 利' : '失 败';
    if (subtitle) {
        subtitle.textContent = draw
            ? `双方战平 · ${msg.blueScore} : ${msg.redScore}`
            : `${teamName}获胜 · ${msg.blueScore} : ${msg.redScore}`;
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
    LAN.lastMatchEndId = msg.matchId || null;
    _lanSaveMatchResult(msg);
    _lanHideRoundReport(true);
    window.SECURITY_SetSpectateController?.(null);
    if (typeof window.SECURITY_Exit === 'function') {
        window.SECURITY_Exit('比赛已结束');
    }
    LAN.returnedToRoom = false;
    LAN.teamVision = { blue: [], red: [] };
    window.MINIMAP_ClearTeamPings?.();
    running = false;
    gameState = 'idle';
    if (typeof SETTINGS_ApplyGraphics === 'function') SETTINGS_ApplyGraphics(true);
    if (document.pointerLockElement) document.exitPointerLock();
    if (typeof setOver === 'function') setOver(true);
    if (_lanEl('lanMatchHud')) _lanEl('lanMatchHud').style.display = 'none';
    if (_lanEl('timer')) _lanEl('timer').style.display = '';

    const title = _lanEl('lanEndTitle');
    if (title) {
        title.textContent = msg.winnerTeam === 'blue' ? '蓝队获胜'
            : msg.winnerTeam === 'red' ? '红队获胜' : '平局';
        title.style.color = msg.winnerTeam === 'blue' ? '#6db3ff'
            : msg.winnerTeam === 'red' ? '#ff7568' : '#ffd24a';
    }
    if (_lanEl('lanEndScore')) _lanEl('lanEndScore').textContent = `${msg.blueScore} : ${msg.redScore}`;
    if (_lanEl('lanEndOverlay')) {
        _lanEl('lanEndOverlay').classList.remove('winner-blue', 'winner-red', 'draw');
        _lanEl('lanEndOverlay').classList.add(
            msg.winnerTeam === 'blue' ? 'winner-blue'
                : msg.winnerTeam === 'red' ? 'winner-red' : 'draw'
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
    window.SECURITY_SetSpectateController?.(null);
    clearTimeout(LAN.matchEndSummaryTimer);
    LAN.matchEndSummaryTimer = 0;
    running = false;
    gameState = 'idle';
    LAN.active = false;
    if (typeof LAN_AI_reset === 'function') LAN_AI_reset();
    LAN.returnedToRoom = true;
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
                p.fuseMs, performance.now(), p.id, p.team, true
            );
        } else if (msg.kind === 'flash' && typeof spawnFlashProjectile === 'function') {
            spawnFlashProjectile(
                new THREE.Vector3(p.px, p.py, p.pz),
                new THREE.Vector3(p.vx, p.vy, p.vz),
                p.fuseMs, performance.now(), p.id, true
            );
        } else if (msg.kind === 'smokePop'
            && typeof handleRemoteSmokePop === 'function') {
            handleRemoteSmokePop(p);
        } else if (msg.kind === 'flashDetonate'
            && typeof handleLANFlashDetonate === 'function') {
            handleLANFlashDetonate(p);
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

window.LAN_handleMessage = function (msg) {
    if (typeof window.SECURITY_HandleLANMessage === 'function'
        && window.SECURITY_HandleLANMessage(msg)) {
        return;
    }
    if (typeof window.LAN_VOICE_handleMessage === 'function'
        && window.LAN_VOICE_handleMessage(msg)) {
        return;
    }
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
    if (!p1.downed
        && !(typeof window.DEATH_TRANSITION_isCameraLocked === 'function'
            && window.DEATH_TRANSITION_isCameraLocked())) {
        LAN_updateSpectatorCamera(dt, now);
    }

    if (p1.deadUntil !== Infinity && !p1.downed && typeof LAN_foreachRemote === 'function') {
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

function LAN_getEnemies(player) {
    if (LAN.mode === 'survival') return [];
    const result = [];
    const myTeam = player === p1 ? p1.team : player.team;
    LAN_foreachRemote(remote => {
        if (remote.team !== myTeam && remote.baseVisible) result.push(remote);
    });
    return result;
}

function LAN_getAliveTeammates() {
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
    const teammates = LAN_getAliveTeammates();
    if (teammates.length === 0) {
        LAN.spectateNetId = null;
        p1.vm.visible = false;
        window.SECURITY_SetSpectateController?.(null);
        return null;
    }
    let target = teammates.find(player => player.netId === LAN.spectateNetId);
    if (!target) {
        target = _lanChooseRandomSpectateTarget();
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
    const next = _lanChooseRandomSpectateTarget(LAN.spectateNetId);
    if (!next) {
        lanNotify('没有仍存活的队友');
        return;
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
