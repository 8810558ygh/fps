// ===== js/weapons/weapon_skins.js – 武器皮肤选择与模型解析 =====
(function () {
    'use strict';

    const STORAGE_KEY = 'pvp_weapon_skins_v1';
    const WEAPON_TYPES = ['rifle', 'revolver', 'sniper', 'shotgun', 'odin', 'knife', 'smoke', 'flash', 'medkit'];

    const SKINS = {
        rifle: [{ id: 'default', name: '原版' }],
        revolver: [{ id: 'default', name: '原版' }],
        sniper: [{ id: 'default', name: '原版' }],
        shotgun: [{ id: 'default', name: '原版' }],
        odin: [{ id: 'default', name: '原版' }],
        knife: [
            { id: 'default', name: '原版军刀' },
            { id: 'katana', name: '日本武士刀' },
        ],
        smoke: [{ id: 'default', name: '原版' }],
        flash: [
            { id: 'default', name: '原皮' },
            { id: 'sharingan', name: '写轮眼' },
        ],
        medkit: [{ id: 'default', name: '原版' }],
    };

    const selected = {};

    function _normalizeType(type) {
        return WEAPON_TYPES.includes(type) ? type : 'rifle';
    }

    function _skinExists(type, skinId) {
        return (SKINS[type] || []).some(skin => skin.id === skinId);
    }

    function _readStored() {
        try {
            const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
            return data && typeof data === 'object' ? data : {};
        } catch {
            return {};
        }
    }

    function _writeStored() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(selected));
        } catch {}
    }

    for (const type of WEAPON_TYPES) selected[type] = 'default';
    const stored = _readStored();
    for (const type of WEAPON_TYPES) {
        const id = String(stored[type] || 'default');
        selected[type] = _skinExists(type, id) ? id : 'default';
    }

    function getSelected(type) {
        type = _normalizeType(type);
        return selected[type] || 'default';
    }

    function getSkin(type, skinId) {
        type = _normalizeType(type);
        const id = skinId || getSelected(type);
        return (SKINS[type] || []).find(skin => skin.id === id)
            || (SKINS[type] || [])[0]
            || null;
    }

    function getBuilder(type, skinId, viewmodel) {
        type = _normalizeType(type);
        skinId = skinId || getSelected(type);
        if (type === 'knife' && skinId === 'katana'
            && window.__HD_KATANA) {
            const builder = viewmodel
                ? window.__HD_KATANA.buildViewmodel
                : window.__HD_KATANA.buildWorld;
            if (typeof builder === 'function') return builder;
        }
        const globals = {
            rifle: window.__HD_RIFLE,
            revolver: window.__HD_REVOLVER,
            sniper: window.__HD_SNIPER,
            shotgun: window.__HD_SHOTGUN,
            odin: window.__HD_ODIN,
            knife: window.__HD_KNIFE,
            smoke: window.__HD_SMOKE,
            flash: window.__HD_FLASH,
            medkit: window.__HD_MEDKIT,
        };
        const entry = globals[type];
        if (!entry) return null;
        const builder = viewmodel ? entry.buildViewmodel : entry.buildWorld;
        return typeof builder === 'function' ? builder : null;
    }

    function setSkin(type, skinId, options = {}) {
        type = _normalizeType(type);
        skinId = String(skinId || 'default');
        if (!_skinExists(type, skinId)) skinId = 'default';
        const changed = selected[type] !== skinId;
        selected[type] = skinId;
        if (options.persist !== false) _writeStored();
        if (changed) {
            window.dispatchEvent(new CustomEvent('weapon-skin-changed', {
                detail: { type, skinId },
            }));
        }
        return skinId;
    }

    function setAll(values, options = {}) {
        if (!values || typeof values !== 'object') return;
        for (const type of WEAPON_TYPES) {
            if (!values[type]) continue;
            setSkin(type, values[type], { persist: false });
        }
        if (options.persist !== false) _writeStored();
    }

    function getAll() {
        return { ...selected };
    }

    function getPlayerSkinId(player, type) {
        type = _normalizeType(type);
        if (player?.skinIds && _skinExists(type, player.skinIds[type])) {
            return player.skinIds[type];
        }
        if (player && (player === window.p1 || player.id === 1)) {
            return getSelected(type);
        }
        return 'default';
    }

    window.WEAPON_SKINS = SKINS;
    window.WEAPON_SKIN_GetSelected = getSelected;
    window.WEAPON_SKIN_GetSkin = getSkin;
    window.WEAPON_SKIN_GetBuilder = getBuilder;
    window.WEAPON_SKIN_Set = setSkin;
    window.WEAPON_SKIN_SetAll = setAll;
    window.WEAPON_SKIN_GetAll = getAll;
    window.WEAPON_SKIN_GetPlayerSkinId = getPlayerSkinId;
})();
