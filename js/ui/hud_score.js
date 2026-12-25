// ===== js/ui/hud_score.js – TAB 战绩面板 + AI 开关 + TAB 键绑定 =====

// ============================================================
// TAB 战绩面板
// ============================================================
const _scorePanelEl = document.getElementById('scorePanel');
const _spBlueNameEl = document.getElementById('spBlueName');
const _spRedNameEl = document.getElementById('spRedName');
const _spBlueScoreEl = document.getElementById('spBlueScore');
const _spRedScoreEl = document.getElementById('spRedScore');
const _spPlayerRowsEl = document.getElementById('spPlayerRows');
const _spTitleEl = document.getElementById('spTitle');
const _spScoreLineEl = document.getElementById('spScoreLine');
const _spColumnPlayerEl = document.getElementById('spColumnPlayer');
const _spColumnStat1El = document.getElementById('spColumnStat1');
const _spColumnStat2El = document.getElementById('spColumnStat2');
const _spColumnStat3El = document.getElementById('spColumnStat3');

let _scorePanelVisible = false;

function _syncScoreboardKeyHint() {
    const hint = document.querySelector('#scorePanel .sp-hint');
    if (hint) {
        const key = window.KEYBINDS_Label?.('scoreboard') || 'Tab';
        hint.textContent = `按住 ${key} 显示 · 松开关闭`;
    }
}
_syncScoreboardKeyHint();
window.addEventListener('keybinds-changed', _syncScoreboardKeyHint);

const _spCache = {
    blueScore: -1,
    redScore: -1,
    blueLeading: null,
    redLeading: null,
    rowsKey: '',
};

function _isLanSurvivalScoreboard() {
    return typeof gameMode !== 'undefined'
        && gameMode === 'lan'
        && typeof LAN !== 'undefined'
        && LAN.mode === 'survival';
}

function _isLanFfaScoreboard() {
    if (typeof gameMode === 'undefined'
        || gameMode !== 'lan'
        || typeof LAN === 'undefined') {
        return false;
    }
    if (LAN.mode === 'ffa'
        || LAN.room?.mode === 'ffa'
        || LAN.phase === 'ffa') {
        return true;
    }
    const states = LAN.playerStates?.size > 0
        ? Array.from(LAN.playerStates.values())
        : (Array.isArray(LAN.room?.players) ? LAN.room.players : []);
    return states.length > 0 && states.every(state => state.team === 'ffa');
}

function _isLanMutationScoreboard() {
    return typeof gameMode !== 'undefined'
        && gameMode === 'lan'
        && typeof LAN !== 'undefined'
        && (LAN.mode === 'mutation' || LAN.room?.mode === 'mutation');
}

function showScorePanel() {
    if (_scorePanelVisible || !_scorePanelEl) return;
    if (typeof running === 'undefined' || !running) return;
    if (typeof isOver === 'function' && isOver()) return;

    _scorePanelVisible = true;
    _scorePanelEl.classList.add('visible');
    _updateScorePanelContent();
}

function hideScorePanel() {
    if (!_scorePanelVisible) return;
    _scorePanelVisible = false;
    if (_scorePanelEl) _scorePanelEl.classList.remove('visible');
}

function _finishScoreboardData(blueScore, redScore, rows) {
    rows.sort((a, b) => (
        (b.kills - a.kills)
        || (a.deaths - b.deaths)
        || (b.assists - a.assists)
        || a.name.localeCompare(b.name, 'zh-CN')
    ));
    return {
        blueScore: Number(blueScore) || 0,
        redScore: Number(redScore) || 0,
        blueName: '蓝队',
        redName: '红队',
        rows,
    };
}

function _getScoreboardData() {
    if (_isLanSurvivalScoreboard()) {
        const rows = Array.from(LAN.playerStates.values()).map(state => {
            const maxHp = Math.max(1, Math.round(Number(state.maxHp) || 100));
            return {
                id: state.id,
                name: state.name || '玩家',
                team: state.team === 'red' ? 'red' : 'blue',
                hp: Math.max(0, Math.round(Number(state.hp) || 0)),
                maxHp,
                armor: Math.max(0, Math.round(Number(state.armor) || 0)),
                coins: Math.max(0, Math.round(
                    Number(state.survivalCoins ?? state.coins) || 0
                )),
                spawnSlot: Number(state.spawnSlot) || 0,
                alive: state.alive !== false && state.connected !== false,
                downed: !!state.downed,
                disconnected: state.connected === false,
                self: state.id === LAN.selfId,
            };
        }).sort((a, b) => (
            (a.spawnSlot - b.spawnSlot)
            || a.name.localeCompare(b.name, 'zh-CN')
        ));

        return {
            survival: true,
            blueScore: 0,
            redScore: 0,
            blueName: '生存小队',
            redName: '生存小队',
            rows,
        };
    }

    if (_isLanMutationScoreboard()) {
        const mutation = LAN.mutation || {};
        const energy = mutation.energy || {};
        const records = mutation.records || {};
        const eliminated = new Set(Array.isArray(mutation.eliminated) ? mutation.eliminated : []);
        const pairings = Array.isArray(mutation.pairings) ? mutation.pairings : [];
        const statusFor = id => {
            if (eliminated.has(id)) return '已淘汰';
            if (mutation.byeId === id) return '本轮轮空';
            const pairing = pairings.find(item => item.playerIds?.includes(id));
            if (pairing?.resolved) {
                if (mutation.phase === 'result' || mutation.phase === 'matchEnd') return '本轮结束';
                return '等待其他分组';
            }
            if (mutation.phase === 'hub') return '集结平台';
            if (mutation.phase === 'loading') return '地图载入';
            if (mutation.phase === 'prep') return '准备阶段';
            if (mutation.phase === 'duel') return '对战中';
            if (mutation.phase === 'result') return '本轮结束';
            return '等待中';
        };
        const sources = Array.isArray(LAN.room?.players) && LAN.room.players.length
            ? LAN.room.players
            : Array.from(LAN.playerStates.values());
        const rows = sources.map(state => {
            const stateEnergy = Math.max(0, Number(
                energy[state.id] ?? state.mutationEnergy
            ) || 0);
            const record = records[state.id] || state;
            return {
                id: state.id,
                name: state.name || '玩家',
                team: 'mutation',
                kills: Number(record.mutationWins ?? record.wins) || 0,
                deaths: Number(record.mutationLosses ?? record.losses) || 0,
                assists: 0,
                energy: stateEnergy,
                status: statusFor(state.id),
                eliminated: eliminated.has(state.id),
                alive: state.connected !== false && !eliminated.has(state.id),
                disconnected: state.connected === false,
                self: state.id === LAN.selfId,
            };
        }).sort((a, b) => (
            (b.energy - a.energy)
            || (b.kills - a.kills)
            || (a.deaths - b.deaths)
            || a.name.localeCompare(b.name, 'zh-CN')
        ));
        return {
            mutation: true,
            blueScore: 0,
            redScore: 0,
            blueName: '',
            redName: '',
            rows,
        };
    }

    if (_isLanFfaScoreboard()) {
        const sources = LAN.playerStates.size > 0
            ? Array.from(LAN.playerStates.values())
            : (LAN.room?.players || []);
        const rows = sources.map(state => ({
            id: state.id,
            name: state.name || '玩家',
            team: 'ffa',
            kills: Number(state.kills) || 0,
            deaths: Number(state.deaths) || 0,
            assists: 0,
            alive: state.alive !== false && state.connected !== false,
            disconnected: state.connected === false,
            respawnRemain: Math.max(0, Number(state.respawnRemain) || 0),
            self: state.id === LAN.selfId,
        })).sort((a, b) => (
            (b.kills - a.kills)
            || (a.deaths - b.deaths)
            || a.name.localeCompare(b.name, 'zh-CN')
        ));
        return {
            ffa: true,
            blueScore: 0,
            redScore: 0,
            blueName: '',
            redName: '',
            rows,
        };
    }

    if (typeof gameMode !== 'undefined' && gameMode === 'lan') {
        const blueScore = Number(LAN.blueScore) || 0;
        const redScore = Number(LAN.redScore) || 0;
        let rows = Array.from(LAN.playerStates.values()).map(state => ({
            id: state.id,
            name: state.name || '玩家',
            team: state.team === 'red' ? 'red' : 'blue',
            kills: Number(state.kills) || 0,
            deaths: Number(state.deaths) || 0,
            assists: Number(state.assists) || 0,
            alive: state.alive !== false && state.connected !== false,
            disconnected: state.connected === false,
            self: state.id === LAN.selfId,
        }));

        if (rows.length === 0 && LAN.room && Array.isArray(LAN.room.players)) {
            rows = LAN.room.players.map(player => ({
                id: player.id,
                name: player.name || '玩家',
                team: player.team === 'red' ? 'red' : 'blue',
                kills: 0,
                deaths: 0,
                assists: 0,
                alive: player.connected !== false,
                disconnected: player.connected === false,
                self: player.id === LAN.selfId,
            }));
        }
        return _finishScoreboardData(blueScore, redScore, rows);
    }

    const isOnline = (typeof gameMode !== 'undefined' && gameMode === 'online'
        && typeof NET !== 'undefined' && NET.roomId);

    if (isOnline) {
        const p1IsBlue = NET.role === 'spectator'
            ? NET.spectatorTarget === 'blue'
            : NET.mySeat !== 'red';
        const blueScore = p1IsBlue ? (p1.score || 0) : (p2.score || 0);
        const redScore = p1IsBlue ? (p2.score || 0) : (p1.score || 0);
        const blueId = NET.seats?.blue;
        const redId = NET.seats?.red;
        const blueMember = NET.members?.get(blueId);
        const redMember = NET.members?.get(redId);

        return _finishScoreboardData(blueScore, redScore, [
            {
                id: blueId || 'blue',
                name: blueMember?.name || '蓝方玩家',
                team: 'blue',
                kills: blueScore,
                deaths: redScore,
                assists: 0,
                alive: true,
                self: NET.role !== 'spectator' && NET.mySeat === 'blue',
            },
            {
                id: redId || 'red',
                name: redMember?.name || '红方玩家',
                team: 'red',
                kills: redScore,
                deaths: blueScore,
                assists: 0,
                alive: true,
                self: NET.role !== 'spectator' && NET.mySeat === 'red',
            },
        ]);
    }

    const blueScore = p1.score || 0;
    const redScore = p2.score || 0;
    const selfName = typeof window.PROFILE_GetId === 'function'
        ? window.PROFILE_GetId()
        : '你';
    const opponentName = (typeof gameMode !== 'undefined' && gameMode === 'ai')
        ? ((typeof aiEnabled !== 'undefined' && !aiEnabled) ? '靶子' : 'AI')
        : '红方玩家';

    return _finishScoreboardData(blueScore, redScore, [
        {
            id: 'p1',
            name: selfName,
            team: 'blue',
            kills: blueScore,
            deaths: redScore,
            assists: 0,
            alive: p1.deadUntil !== Infinity,
            self: true,
        },
        {
            id: 'p2',
            name: opponentName,
            team: 'red',
            kills: redScore,
            deaths: blueScore,
            assists: 0,
            alive: p2.deadUntil !== Infinity,
            self: false,
        },
    ]);
}

function _updateScorePanelContent() {
    if (!_scorePanelEl) return;
    const data = _getScoreboardData();
    const survivalBoard = data.survival === true;
    const ffaBoard = data.ffa === true;
    const mutationBoard = data.mutation === true;

    _scorePanelEl.classList.toggle('survival-board', survivalBoard);
    _scorePanelEl.classList.toggle('ffa-board', ffaBoard);
    _scorePanelEl.classList.toggle('mutation-board', mutationBoard);
    if (_spTitleEl) {
        _spTitleEl.textContent = survivalBoard
            ? '生存小队'
            : (ffaBoard
                ? '乱 斗 战 绩'
                : (mutationBoard ? '异 变 轮 战' : '战 绩'));
    }
    if (_spScoreLineEl) {
        _spScoreLineEl.style.display = survivalBoard || ffaBoard || mutationBoard ? 'none' : '';
    }
    if (_spColumnPlayerEl) _spColumnPlayerEl.textContent = '玩家';
    if (_spColumnStat1El) {
        _spColumnStat1El.textContent = survivalBoard ? '血量' : (mutationBoard ? '能量' : '击杀');
    }
    if (_spColumnStat2El) {
        _spColumnStat2El.textContent = survivalBoard ? '护甲' : (mutationBoard ? '胜场' : '死亡');
    }
    if (_spColumnStat3El) {
        _spColumnStat3El.textContent = survivalBoard
            ? '金币'
            : (ffaBoard || mutationBoard ? '状态' : '助攻');
    }

    if (_spBlueNameEl) _spBlueNameEl.textContent = data.blueName;
    if (_spRedNameEl) _spRedNameEl.textContent = data.redName;

    if (_spCache.blueScore !== data.blueScore) {
        if (_spBlueScoreEl) _spBlueScoreEl.textContent = data.blueScore;
        _spCache.blueScore = data.blueScore;
    }
    if (_spCache.redScore !== data.redScore) {
        if (_spRedScoreEl) _spRedScoreEl.textContent = data.redScore;
        _spCache.redScore = data.redScore;
    }

    const blueLead = data.blueScore > data.redScore;
    const redLead = data.redScore > data.blueScore;
    if (_spCache.blueLeading !== blueLead) {
        if (_spBlueScoreEl) _spBlueScoreEl.classList.toggle('leading', blueLead);
        _spCache.blueLeading = blueLead;
    }
    if (_spCache.redLeading !== redLead) {
        if (_spRedScoreEl) _spRedScoreEl.classList.toggle('leading', redLead);
        _spCache.redLeading = redLead;
    }

    const rowsKey = data.rows.map(row => (
        `${row.id}|${row.name}|${row.team}|${row.kills}|${row.deaths}|${row.assists}`
        + `|${row.hp}|${row.maxHp}|${row.armor}|${row.coins}`
        + `|${row.alive}|${row.downed}|${row.self}|${row.respawnRemain}`
        + `|${row.energy}|${row.status}|${row.eliminated}`
    )).join(';');
    if (rowsKey === _spCache.rowsKey || !_spPlayerRowsEl) return;
    _spCache.rowsKey = rowsKey;
    _spPlayerRowsEl.replaceChildren();

    for (const player of data.rows) {
        const row = document.createElement('div');
        row.className = 'sp-player-row'
            + (player.self ? ' self' : '')
                + (player.alive ? '' : ' dead')
                + (player.disconnected ? ' disconnected' : '');

        const name = document.createElement('span');
        name.className = 'sp-player-name';
        const nameText = document.createElement('span');
        nameText.textContent = player.name;
        if (!ffaBoard && !mutationBoard) {
            const team = document.createElement('i');
            team.className = `sp-team-mark ${player.team}`;
            team.textContent = survivalBoard ? '队' : (player.team === 'red' ? '红' : '蓝');
            name.append(team);
        }
        name.append(nameText);

        if (survivalBoard) {
            const hp = document.createElement('strong');
            hp.className = 'sp-hp';
            hp.textContent = `${player.hp} / ${player.maxHp}`;

            const armor = document.createElement('strong');
            armor.className = 'sp-armor';
            armor.textContent = player.armor;

            const coins = document.createElement('strong');
            coins.className = 'sp-coins';
            coins.textContent = player.coins;

            row.append(name, hp, armor, coins);
        } else if (ffaBoard) {
            const kills = document.createElement('strong');
            kills.className = 'sp-kills';
            kills.textContent = player.kills;

            const deaths = document.createElement('strong');
            deaths.className = 'sp-deaths';
            deaths.textContent = player.deaths;

            const status = document.createElement('strong');
            status.className = 'sp-status';
            const respawnSec = Math.ceil(player.respawnRemain / 1000);
            status.textContent = player.alive
                ? '存活'
                : (player.disconnected ? '离线' : (respawnSec > 0 ? `${respawnSec}s后复活` : '阵亡'));

            row.append(name, kills, deaths, status);
        } else if (mutationBoard) {
            const energy = document.createElement('strong');
            energy.className = 'sp-kills';
            energy.textContent = player.energy;

            const wins = document.createElement('strong');
            wins.className = 'sp-deaths';
            wins.textContent = player.kills;

            const status = document.createElement('strong');
            status.className = 'sp-status';
            status.textContent = player.disconnected ? '离线' : player.status;

            row.append(name, energy, wins, status);
        } else {
            const kills = document.createElement('strong');
            kills.className = 'sp-kills';
            kills.textContent = player.kills;

            const deaths = document.createElement('strong');
            deaths.className = 'sp-deaths';
            deaths.textContent = player.deaths;

            const assists = document.createElement('strong');
            assists.className = 'sp-assists';
            assists.textContent = player.assists;

            row.append(name, kills, deaths, assists);
        }
        _spPlayerRowsEl.appendChild(row);
    }
}

function _tickScorePanel() {
    if (!_scorePanelVisible || !_scorePanelEl) return;
    if (typeof running === 'undefined' || !running) {
        hideScorePanel();
        return;
    }
    if (typeof isOver === 'function' && isOver()) {
        hideScorePanel();
        return;
    }
    _updateScorePanelContent();
}

window.showScorePanel = showScorePanel;
window.hideScorePanel = hideScorePanel;

// ============================================================
// AI 操纵开关（人机对战）
// ============================================================
const _aiToggleEl = document.getElementById('aiToggle');
const _aiToggleStateEl = document.getElementById('aiToggleState');

function toggleAiEnabled() {
    if (typeof gameMode === 'undefined' || gameMode !== 'ai') return;
    if (typeof running === 'undefined' || !running) return;
    if (typeof isOver === 'function' && isOver()) return;

    aiEnabled = !aiEnabled;

    if (!aiEnabled && typeof p2 !== 'undefined' && p2 && p2.input) {
        p2.input.forward = 0;
        p2.input.right = 0;
        p2.input.jump = false;
        p2.input.crouch = false;
        p2.input.fire = false;
        p2.input.aim = false;
    }

    if (typeof audio === 'function') audio();
    if (aiEnabled) {
        if (typeof sPickup === 'function') sPickup(1);
    } else if (typeof sEmpty === 'function') {
        sEmpty(1);
    }

    _updateAiToggleUI();
    _updateScorePanelContent();
}
window.toggleAiEnabled = toggleAiEnabled;

function _updateAiToggleUI() {
    if (!_aiToggleEl) return;

    const shouldShow = (typeof gameMode !== 'undefined' && gameMode === 'ai')
        && typeof running !== 'undefined' && running
        && !(typeof isOver === 'function' && isOver());

    if (!shouldShow) {
        if (_aiToggleEl.style.display !== 'none') _aiToggleEl.style.display = 'none';
        return;
    }

    if (_aiToggleEl.style.display !== 'flex') _aiToggleEl.style.display = 'flex';

    if (aiEnabled) {
        _aiToggleEl.classList.add('on');
        _aiToggleEl.classList.remove('off');
        if (_aiToggleStateEl) _aiToggleStateEl.textContent = '开';
    } else {
        _aiToggleEl.classList.add('off');
        _aiToggleEl.classList.remove('on');
        if (_aiToggleStateEl) _aiToggleStateEl.textContent = '关（靶子）';
    }
}

if (_aiToggleEl) {
    const handler = (event) => {
        event.stopPropagation();
        event.preventDefault();
        toggleAiEnabled();
    };
    _aiToggleEl.addEventListener('click', handler);
    _aiToggleEl.addEventListener('touchstart', handler, { passive: false });
}

// ============================================================
// TAB 键绑定
// ============================================================
window.addEventListener('keydown', (event) => {
    if (!window.KEYBINDS_Matches('scoreboard', event)) return;
    if (typeof isChatOpen === 'function' && isChatOpen()) return;
    event.preventDefault();
    showScorePanel();
}, false);

window.addEventListener('keyup', (event) => {
    if (!window.KEYBINDS_Matches('scoreboard', event)) return;
    event.preventDefault();
    hideScorePanel();
}, false);

window.addEventListener('blur', hideScorePanel, false);
