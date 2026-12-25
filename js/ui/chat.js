// ===== js/chat.js – 聊天系统（含透视特殊代码 + 强化嘲讽 + 联机同步 + 烟雾遮挡透视） =====

const chat = {
    open: false,
    messages: [],
    maxVisible: 6,
    maxAge: 10000,
    maxLength: 60,
};

// ============================================================
// AI 嘲讽池
// ============================================================
const CHAT_AI_TAUNTS_NORMAL = [
    '菜', '真菜啊', '菜鸡', '菜得抠脚', '就这？', '就这水平？',
    'cb', 'easy', 'EZ Clap', 'GGEZ', 'ez peasy', '太弱了',
    '一般般', '继续啊', '再来', '慢了啊', '你这也叫枪法？',
    '这准星是装饰品吗', '看到人了吗就开枪', '靶子都比你准',
];

const CHAT_AI_TAUNTS_STREAK = [
    '连输两局了哦', '手残吧', '小学生吧', '建议删号重开',
    '打人机都输？', '要不换个游戏？', '你妈生你的时候没给你装手',
    '我闭着眼都能赢', '毫无挑战', '能不能认真点',
    '陪你练枪这么难吗', '辣眼睛', '笑死我了',
    '你键盘是坏的？', '鼠标没电了吧',
];

const CHAT_AI_TAUNTS_DOMINANT = [
    '你还要玩吗？', '这局送分太舒服了', '回去练个十年再来',
    '实在不行就投了吧', '下次别选人机了', '太菜了，我都困了',
    '你确定你在操作？', '要不要我放水？', '这是教学局吗',
    '对面是不是挂机了', '差距有点大啊', '快结束了呢',
];

const CHAT_AI_REPLIES = ['？', '哦', '呵', '。。。', '是吗', '继续', '就这？', '等着', '闭嘴'];

// ============================================================
// 特殊代码
// ============================================================
const XRAY_ON_CMDS = [
    'xray on',
];
const XRAY_OFF_CMDS = [
    'xray off',
];
const AIM_LOCK_ON_CMDS = [
    'lock on',
];
const AIM_LOCK_OFF_CMDS = [
    'lock off',
];

let aiStreak = 0;
let xrayEnabled = false;

// ============================================================
// DOM 缓存
// ============================================================
let chatMessagesEl = null;
let chatInputEl = null;
let chatBoxEl = null;

// ============================================================
// 初始化
// ============================================================
function initChat() {
    chatMessagesEl = document.getElementById('chatMessages');
    chatInputEl = document.getElementById('chatInput');
    chatBoxEl = document.getElementById('chatBox');
    if (!chatInputEl || !chatMessagesEl) return;

    chatInputEl.addEventListener('keydown', (e) => {
        e.stopPropagation();

        if (e.key === 'Enter') {
            e.preventDefault();
            const raw = chatInputEl.value;
            const text = raw.trim().slice(0, chat.maxLength);

            if (text) {
                if (handleSpecialCommand(text)) {
                    // 特殊代码已处理
                } else {
                    addChatMessage(1, text);

                    if (typeof gameMode !== 'undefined' && gameMode === 'online'
                        && typeof NET_sendChat === 'function') {
                        NET_sendChat(text);
                    }
                    if (typeof gameMode !== 'undefined' && gameMode === 'lan'
                        && typeof LANNET !== 'undefined') {
                        LANNET.send({ type: 'chat', text });
                    }

                    // ★ AI 关闭（靶子模式）时不回复
                    if (typeof gameMode !== 'undefined' && gameMode === 'ai' && running && aiEnabled) {
                        if (Math.random() < 0.4) {
                            setTimeout(() => {
                                if (!running) return;
                                const reply = CHAT_AI_REPLIES[Math.floor(Math.random() * CHAT_AI_REPLIES.length)];
                                addChatMessage(2, reply);
                            }, 700 + Math.random() * 900);
                        }
                    }
                }
            }
            closeChat();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeChat();
        }
    });

    chatInputEl.addEventListener('keyup', (e) => e.stopPropagation());
    chatInputEl.addEventListener('keypress', (e) => e.stopPropagation());
    chatInputEl.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
}

// ============================================================
// 特殊代码处理
// ============================================================
function handleSpecialCommand(text) {
    const t = text.toLowerCase().replace(/\s+/g, ' ').trim();

    if (XRAY_ON_CMDS.some(c => c.toLowerCase() === t)) {
        xrayEnabled = true;
        addLocalSystemMessage('★ 透视已开启');
        sPickup(1);
        return true;
    }
    if (AIM_LOCK_ON_CMDS.some(c => c.toLowerCase() === t)) {
        const active = typeof window.AIM_LOCK_SetEnabled === 'function'
            && window.AIM_LOCK_SetEnabled(true);
        addLocalSystemMessage(active ? '强锁已开启' : '强锁仅限人机或联机对战');
        if (typeof sPickup === 'function') sPickup(1);
        return true;
    }
    if (AIM_LOCK_OFF_CMDS.some(c => c.toLowerCase() === t)) {
        if (typeof window.AIM_LOCK_SetEnabled === 'function') {
            window.AIM_LOCK_SetEnabled(false);
        }
        addLocalSystemMessage('强锁已关闭');
        if (typeof sEmpty === 'function') sEmpty(1);
        return true;
    }
    if (XRAY_OFF_CMDS.some(c => c.toLowerCase() === t)) {
        xrayEnabled = false;
        clearXrayMaterials();
        addLocalSystemMessage('★ 透视已关闭');
        sEmpty(1);
        return true;
    }
    return false;
}

// ============================================================
// 透视材质
// ============================================================
function ensureXrayMat(o) {
    if (!o.userData._origMat) o.userData._origMat = o.material;
    if (!o.userData._xrayMat) {
        const m = o.material.clone();
        m.depthTest = false;
        m.depthWrite = false;
        m.transparent = true;
        m.opacity = 0.92;
        m.color = new THREE.Color(0xff3355);
        if (m.emissive !== undefined) {
            m.emissive = new THREE.Color(0xff2244);
            m.emissiveIntensity = 0.85;
        }
        o.userData._xrayMat = m;
    }
}

function applyXrayMaterials(target) {
    if (!target || !target.mesh) return;
    target.mesh.traverse(o => {
        if (!o.isMesh) return;
        ensureXrayMat(o);
        o.material = o.userData._xrayMat;
        o.renderOrder = 9999;
    });
    target._xrayApplied = true;
}

function applyNormalMaterials(target) {
    if (!target || !target.mesh) return;
    target.mesh.traverse(o => {
        if (!o.isMesh) return;
        if (o.userData._origMat) o.material = o.userData._origMat;
        o.renderOrder = 0;
    });
    target._xrayApplied = false;
}

function getXrayCandidates() {
    const result = [];
    if (typeof p2 !== 'undefined' && p2) result.push(p2);
    if (typeof gameMode !== 'undefined'
        && gameMode === 'lan'
        && typeof LAN !== 'undefined'
        && LAN.models) {
        for (const player of LAN.models.values()) {
            if (player) result.push(player);
        }
    }
    return result;
}

function getXrayTargets() {
    if (typeof gameMode !== 'undefined'
        && gameMode === 'lan'
        && typeof LAN !== 'undefined'
        && LAN.models) {
        const targets = [];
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
            targets.push(player);
        }
        return targets;
    }
    return (typeof p2 !== 'undefined' && p2 && p2.baseVisible) ? [p2] : [];
}

function clearXrayMaterials() {
    for (const target of getXrayCandidates()) {
        if (target._xrayApplied) applyNormalMaterials(target);
    }
}

const _xrayEye = new THREE.Vector3();
const _xrayTarget = new THREE.Vector3();
const _xrayDir = new THREE.Vector3();
const _xrayRay = new THREE.Raycaster();

// ★ 收集烟雾云网格，作为遮挡物（只收足够浓的）
function collectSmokeOccluders(targets) {
    if (typeof activeSmokes === 'undefined' || !activeSmokes) return;
    for (const s of activeSmokes) {
        if (!s.cloudMesh) continue;
        const layers = s.cloudMesh.userData.layers;
        if (!layers || !layers.length) continue;
        let maxOpacity = 0;
        for (const m of layers) {
            if (m && m.material && typeof m.material.opacity === 'number') {
                if (m.material.opacity > maxOpacity) maxOpacity = m.material.opacity;
            }
        }
        if (maxOpacity < 0.4) continue;
        s.cloudMesh.traverse(o => { if (o.isMesh) targets.push(o); });
    }
}

// ============================================================
// ★ 优化：遮挡检测缓存
// ============================================================
const _occludedTargetCache = new WeakMap();

function isOpponentOccluded(target) {
    const now = performance.now();
    const cached = _occludedTargetCache.get(target);
    if (cached && now - cached.at < 100) return cached.occluded;
    if (!target || !target.baseVisible) return false;
    const occluded = _isOpponentOccludedUncached(target);
    _occludedTargetCache.set(target, { at: now, occluded });
    return occluded;
}

// 原 isOpponentOccluded 的完整逻辑（重命名，不做节流）
function _isOpponentOccludedUncached(target) {
    if (!target) return false;
    p1.cam.getWorldPosition(_xrayEye);

    const displayPosition = typeof window.LAN_SHARINGAN_GetRemoteVisualPosition === 'function'
        ? (window.LAN_SHARINGAN_GetRemoteVisualPosition(target) || target.pos)
        : target.pos;
    const scaleY = typeof window.LAN_SHARINGAN_GetRemoteVisualScaleY === 'function'
        ? window.LAN_SHARINGAN_GetRemoteVisualScaleY(target)
        : target.height / HEIGHT_STAND;
    const checkPoints = [
        displayPosition.y + 0.95 * scaleY,
        displayPosition.y + 1.62 * scaleY,
    ];

    const targets = wallMeshes.concat(crateMeshes);
    collectSmokeOccluders(targets);

    for (const y of checkPoints) {
        _xrayTarget.set(displayPosition.x, y, displayPosition.z);
        _xrayDir.copy(_xrayTarget).sub(_xrayEye);
        const dist = _xrayDir.length();
        if (dist < 0.5) return false;
        _xrayDir.normalize();

        _xrayRay.set(_xrayEye, _xrayDir);
        _xrayRay.near = 0;
        _xrayRay.far = dist - 0.15;

        const hits = _xrayRay.intersectObjects(targets, false);
        if (hits.length === 0) return false;
    }
    return true;
}

function updateXrayVisibility() {
    const candidates = getXrayCandidates();
    if (!xrayEnabled) {
        for (const target of candidates) {
            if (target._xrayApplied) applyNormalMaterials(target);
        }
        return;
    }
    const targets = new Set(getXrayTargets());
    for (const target of candidates) {
        if (!targets.has(target)
            || !target.baseVisible
            || !target.mesh
            || !target.mesh.visible) {
            if (target._xrayApplied) applyNormalMaterials(target);
            continue;
        }
        const occluded = isOpponentOccluded(target);
        if (occluded && !target._xrayApplied) applyXrayMaterials(target);
        else if (!occluded && target._xrayApplied) applyNormalMaterials(target);
    }
}

function isXrayOn() { return xrayEnabled; }

// ============================================================
// 聊天 UI
// ============================================================
function openChat() {
    if (chat.open) return;
    if (!chatInputEl) return;
    if (!running || isOver()) return;

    chat.open = true;
    chatInputEl.style.display = 'block';
    chatInputEl.value = '';

    if (document.pointerLockElement) document.exitPointerLock();

    setTimeout(() => {
        if (chat.open) chatInputEl.focus();
    }, 60);
}

function closeChat() {
    if (!chat.open) return;
    chat.open = false;

    if (chatInputEl) {
        chatInputEl.value = '';
        chatInputEl.style.display = 'none';
        chatInputEl.blur();
    }

    if (typeof isTouchDevice !== 'undefined' && !isTouchDevice &&
        running && !isOver() && typeof renderer !== 'undefined') {
        if (document.pointerLockElement !== renderer.domElement) {
            if (typeof window.requestGamePointerLock === 'function') {
                window.requestGamePointerLock();
            }
        }
    }
}

// ============================================================
// 消息管理
// ============================================================
function addChatMessage(fromId, text) {
    if (!text) return;
    const msg = { fromId, text, time: performance.now() };
    chat.messages.push(msg);
    renderChatMessages();

    setTimeout(() => {
        const idx = chat.messages.indexOf(msg);
        if (idx >= 0) {
            chat.messages.splice(idx, 1);
            renderChatMessages();
        }
    }, chat.maxAge);
}

function addLocalSystemMessage(text) {
    const msg = { fromId: 0, text, time: performance.now() };
    chat.messages.push(msg);
    renderChatMessages();

    setTimeout(() => {
        const idx = chat.messages.indexOf(msg);
        if (idx >= 0) {
            chat.messages.splice(idx, 1);
            renderChatMessages();
        }
    }, chat.maxAge);
}

function renderChatMessages() {
    if (!chatMessagesEl) return;
    const visible = chat.messages.slice(-chat.maxVisible);

    let enemyName = '对手';
    if (typeof gameMode !== 'undefined' && gameMode === 'online'
        && typeof NET !== 'undefined' && NET.getOpponentName) {
        enemyName = NET.getOpponentName();
    } else if (typeof gameMode !== 'undefined' && gameMode === 'ai') {
        // ★ 靶子模式名称
        enemyName = (typeof aiEnabled !== 'undefined' && !aiEnabled) ? '靶子' : 'AI';
    }

    chatMessagesEl.innerHTML = visible.map(m => {
        let cls, name;
        if (m.fromId === 0) {
            cls = 'system';
            name = '★';
        } else if (m.fromId === 1) {
            cls = 'self';
            name = '你';
        } else {
            cls = 'enemy';
            name = enemyName;
        }
        const safe = escapeHtml(m.text);
        return `<div class="chat-msg ${cls}"><span class="chat-name">${name}:</span>${safe}</div>`;
    }).join('');
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

// ============================================================
// AI 嘲讽
// ============================================================
function aiTaunt() {
    if (typeof gameMode === 'undefined' || gameMode !== 'ai') return;
    if (typeof aiEnabled !== 'undefined' && !aiEnabled) return;   // ★ 靶子不说话
    if (!running) return;

    aiStreak++;

    setTimeout(() => {
        if (!running) return;
        if (typeof aiEnabled !== 'undefined' && !aiEnabled) return;

        let pool;
        if (aiStreak >= 4) pool = CHAT_AI_TAUNTS_DOMINANT;
        else if (aiStreak >= 2) pool = CHAT_AI_TAUNTS_STREAK;
        else pool = CHAT_AI_TAUNTS_NORMAL;

        const text = pool[Math.floor(Math.random() * pool.length)];
        addChatMessage(2, text);

        if (aiStreak >= 3 && Math.random() < 0.5) {
            setTimeout(() => {
                if (!running) return;
                if (typeof aiEnabled !== 'undefined' && !aiEnabled) return;
                const extra = pool[Math.floor(Math.random() * pool.length)];
                if (extra !== text) addChatMessage(2, extra);
            }, 700 + Math.random() * 600);
        }
    }, 900);
}

function resetAiStreakOnPlayerKill() {
    aiStreak = 0;
}

// ============================================================
// 清空
// ============================================================
function clearChat() {
    chat.messages.length = 0;
    renderChatMessages();
    closeChat();
    aiStreak = 0;
    if (xrayEnabled) {
        xrayEnabled = false;
        clearXrayMaterials();
    }
    if (typeof window.AIM_LOCK_Reset === 'function') {
        window.AIM_LOCK_Reset();
    }
}

// ============================================================
// 暴露
// ============================================================
window.addChatMessage = addChatMessage;
window.aiTaunt = aiTaunt;
window.openChat = openChat;
window.closeChat = closeChat;
window.clearChat = clearChat;
window.isChatOpen = () => chat.open;
window.isXrayOn = isXrayOn;
window.resetAiStreakOnPlayerKill = resetAiStreakOnPlayerKill;
window.updateXrayVisibility = updateXrayVisibility;
window.renderChatMessages = renderChatMessages;

// 启动
initChat();
