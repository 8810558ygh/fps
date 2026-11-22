// ===== js/lan/lan_kill_feedback.js – 局域网击杀确认与全员击杀播报 =====
(function () {
    'use strict';

    const ICONS = Object.freeze({
        rifle: '<path d="M3 12h8l4-4h15l2 3h11v5H31l-3 3h-7l-2-3H3z"/><path d="M23 17h7l-2 7h-5zM45 8h10v3H45z"/>',
        sniper: '<path d="M3 13h16l3-3h17l2 2h11v4H39l-2 3h-6l-2-3H3z"/><path d="M23 6h13v4H23zM28 10h3v9h-3zM26 18h8l-2 5h-4z"/>',
        shotgun: '<path d="M3 11h14l3-3h19l2 3h9v5H39l-3 3h-7l-2-3H3z"/><path d="M18 16h7l3 7h-6zM42 8h9v3h-9z"/>',
        odin: '<path d="M3 10h10l4-3h18l3 3h12v7H36l-3 3h-9l-2-3H12l-3 4H3z"/><path d="M25 20h12l3 5H27zM16 17h5v8h-5z"/>',
        knife: '<path d="M8 18h15l4-4h20l-4 5H27l-8 7H8z"/><path d="M47 12h10l9 3-9 2H47z"/>',
        melee: '<path d="M8 18h15l4-4h20l-4 5H27l-8 7H8z"/><path d="M47 12h10l9 3-9 2H47z"/>',
        barrel: '<path d="M34 2l5 9 9-4-3 9 10 3-9 5 6 9-10-1v8l-8-6-5 7-2-9-9 4 4-9-9-4 10-4-5-8 10 3z"/>',
        smoke: '<path d="M22 18h28l2 5H27z"/><circle cx="34" cy="11" r="7"/><path d="M48 5h9v5h-9z"/>',
        flash: '<path d="M22 18h28l2 5H27z"/><circle cx="34" cy="11" r="7"/><path d="M49 3l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"/>',
        medkit: '<path d="M18 10h36v14H18z"/><path d="M32 12h8v4h4v7h-4v4h-8v-4h-4v-7h4z"/>',
        default: '<path d="M4 12h10l4-4h16l2 3h33v5H36l-3 3h-8l-2-3H4z"/>',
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
        return `<svg viewBox="0 0 72 28" aria-hidden="true">${paths}</svg>`;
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
