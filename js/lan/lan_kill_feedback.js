// ===== js/lan/lan_kill_feedback.js – 局域网击杀确认与全员击杀播报 =====
(function () {
    'use strict';

    const ICONS = Object.freeze({
        rifle: [
            '<path d="M3 14h12l5-5h18l3 3h13v5H51l-3 4h-9l-2-4H29l-4 7h-9l2-8H3z"/>',
            '<path d="M25 17l3 10h8l3-10M32 9V5h10v4M53 7h6M72 13h21M54 19h12M17 17h7"/>',
        ].join(''),
        sniper: [
            '<path d="M2 15h17l4-4h17l3 2h9v5H41l-3 4h-8l-2-4H26l-4 7h-8l2-8H2z"/>',
            '<rect x="30" y="3" width="24" height="7" rx="2"/><path d="M39 10v5M45 10v5M56 8h7M75 12h19M20 21h10l3-6M28 9V5h8"/>',
        ].join(''),
        shotgun: [
            '<path d="M2 15h17l4-4h17l3 3h13v5H52l-3 4h-9l-2-4H27l-4 7h-8l2-8H2z"/>',
            '<path d="M53 11h30M53 15h30M27 17h19l-2 7H30zM38 11V7h9v4M18 17h8"/>',
        ].join(''),
        odin: [
            '<path d="M2 13h11l5-4h21l3 3h11v7H50l-4 4H33l-3-4H19l-4 6H6l2-7H2z"/>',
            '<path d="M54 10h7l3-3h9v4h19M29 7h20M29 29h16l4-12M35 4v3M58 19h12"/>',
        ].join(''),
        knife: [
            '<path d="M8 20h16l8-6c7-5 14-7 24-8 8-1 14 0 20 3-9 2-17 6-23 11l-6 6H27l-6 4H7z"/>',
            '<path d="M24 14v12M31 13v13M39 12v6M83 12l7 1-7 2M6 19h17"/>',
        ].join(''),
        melee: [
            '<path d="M8 20h16l8-6c7-5 14-7 24-8 8-1 14 0 20 3-9 2-17 6-23 11l-6 6H27l-6 4H7z"/>',
            '<path d="M24 14v12M31 13v13M39 12v6M83 12l7 1-7 2M6 19h17"/>',
        ].join(''),
        barrel: [
            '<path d="M31 9h25l5 5v15l-5 5H31l-5-5V14zM26 14h40M26 24h40"/>',
            '<path d="M46 3l3 7 7-4-2 8 7 3-8 2 2 7-6-4-4 7-1-8-8 3 4-7-7-4 8-1-3-7 6 4z"/>',
        ].join(''),
        smoke: [
            '<path d="M37 7h22l3 4v15l-3 4H37l-3-4V11zM34 13h28M34 24h28"/>',
            '<path d="M43 7V4h10v3M53 3h10l4-2M70 2l4 4-4 4-4-4z"/>',
        ].join(''),
        flash: [
            '<path d="M37 7h22l3 4v15l-3 4H37l-3-4V11zM34 13h28M34 24h28"/>',
            '<path d="M51 4h9M55 1v3M76 6l3 5 6 1-4 4 1 6-6-3-5 3 1-6-4-4 6-1z"/>',
        ].join(''),
        medkit: [
            '<rect x="22" y="9" width="52" height="18" rx="3"/><path d="M38 9V5h20v4M43 13h10v4h5v5h-5v5H43v-5h-5v-5h5z"/>',
        ].join(''),
        default: [
            '<path d="M3 14h12l5-5h18l3 3h13v5H51l-3 4h-9l-2-4H29l-4 7h-9l2-8H3z"/>',
            '<path d="M25 17l3 10h8l3-10M32 9V5h10v4M72 13h21M54 19h12"/>',
        ].join(''),
    });

    let feedEl = null;
    let confirmEl = null;
    let confirmWeaponEl = null;
    let confirmPipsEl = null;
    let confirmTimer = 0;
    let streakCount = 0;
    let streakUntil = 0;

    function _icon(key) {
        const paths = ICONS[key] || ICONS.default;
        return `<svg viewBox="0 0 96 32" aria-hidden="true">${paths}</svg>`;
    }

    function _ensureDom() {
        if (!document.body) return false;
        if (!feedEl) {
            feedEl = document.createElement('div');
            feedEl.id = 'lanKillFeed';
            feedEl.setAttribute('aria-live', 'polite');
            document.body.appendChild(feedEl);
        }
        if (!confirmEl) {
            confirmEl = document.createElement('div');
            confirmEl.id = 'lanKillConfirm';
            confirmEl.setAttribute('aria-hidden', 'true');
            confirmEl.innerHTML = [
                '<span class="lan-kill-confirm-slash"></span>',
                '<span class="lan-kill-confirm-core"></span>',
                '<span class="lan-kill-confirm-weapon"></span>',
                '<span class="lan-kill-confirm-pips"></span>',
            ].join('');
            confirmWeaponEl = confirmEl.querySelector('.lan-kill-confirm-weapon');
            confirmPipsEl = confirmEl.querySelector('.lan-kill-confirm-pips');
            document.body.appendChild(confirmEl);
        }
        return true;
    }

    function _addFeedRow(data, selfId) {
        const row = document.createElement('div');
        row.className = 'lan-kill-row';
        if (data.attackerId === selfId) row.classList.add('self-kill');
        if (data.targetId === selfId) row.classList.add('self-victim');
        if (data.headshot) row.classList.add('headshot');

        const killer = document.createElement('span');
        killer.className = `lan-kill-name ${data.attackerTeam === 'red' ? 'red' : 'blue'}`;
        killer.textContent = String(data.attackerName || data.attackerId || '玩家');

        const weapon = document.createElement('span');
        weapon.className = 'lan-kill-weapon';
        weapon.innerHTML = _icon(String(data.weapon || 'default'));

        const victim = document.createElement('span');
        victim.className = `lan-kill-name ${data.targetTeam === 'red' ? 'red' : 'blue'}`;
        victim.textContent = String(data.targetName || data.targetId || '玩家');

        row.append(killer, weapon, victim);
        feedEl.prepend(row);
        while (feedEl.children.length > 5) feedEl.lastElementChild.remove();
        setTimeout(() => {
            row.classList.add('leaving');
            setTimeout(() => row.remove(), 260);
        }, 5000);
    }

    function _showConfirm(data) {
        const now = performance.now();
        streakCount = now <= streakUntil ? Math.min(5, streakCount + 1) : 1;
        streakUntil = now + 4000;

        confirmEl.classList.remove('show', 'headshot');
        confirmEl.dataset.streak = String(streakCount);
        if (data.headshot) confirmEl.classList.add('headshot');
        confirmWeaponEl.innerHTML = _icon(String(data.weapon || 'default'));

        confirmPipsEl.replaceChildren();
        for (let i = 1; i < streakCount; i++) {
            confirmPipsEl.appendChild(document.createElement('i'));
        }

        void confirmEl.offsetWidth;
        confirmEl.classList.add('show');
        clearTimeout(confirmTimer);
        confirmTimer = setTimeout(() => confirmEl.classList.remove('show'), 1550);
    }

    function handleKill(data) {
        if (!data || typeof gameMode === 'undefined'
            || (gameMode !== 'lan' && gameMode !== 'ai')) return;
        if (gameMode === 'lan' && !window.LAN?.active) return;
        if (!_ensureDom()) return;

        const selfId = gameMode === 'lan' ? window.LAN.selfId : 1;
        _addFeedRow(data, selfId);
        if (data.attackerId === selfId && data.targetId !== selfId) {
            _showConfirm(data);
        }
    }

    function reset() {
        streakCount = 0;
        streakUntil = 0;
        clearTimeout(confirmTimer);
        confirmTimer = 0;
        if (feedEl) feedEl.replaceChildren();
        if (confirmEl) {
            confirmEl.classList.remove('show', 'headshot');
            confirmEl.dataset.streak = '0';
        }
    }

    window.KILL_FEED = Object.freeze({ handleKill, reset });
    window.LAN_KILL_FEED = window.KILL_FEED;
})();
