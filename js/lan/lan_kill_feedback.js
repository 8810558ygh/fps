// ===== js/lan/lan_kill_feedback.js – 局域网击杀确认与全员击杀播报 =====
(function () {
    'use strict';

    const RIFLE_ICON = `
        <path d="M3 12.2 12.6 10l4.9-3.1h8.1l2.8 3.1h15.8l3.3 3.1h12.1v3.2H49.2l-3.7 3.5H35.1l2.7 5.9h-7.1l-3.1-5.9H17.8l-3.8 2.1H8l3.4-4.2L3 15.3Z"/>
        <path d="M60.3 11.9h31v3.5h-31Z"/>
        <path d="M90.8 9.8h3.5v7.8h-3.5Z"/>
        <path d="M27.8 3.1h18.4v3.8H27.8Z"/>
        <path d="M32 6.9h10.3v3.2H32Z"/>
        <path class="detail" d="M16.5 11.2h9.2M25.8 13.5h10.6M50.1 14.3h9.1M66.1 14.2h18.9M36.8 18.9h7.4M30.1 20.2l-2.4 5.1M12.1 16.5l4-1.1"/>
    `;

    const KATANA_ICON = `
        <path d="M4 19.3 23.8 13l4.2 7.2L8.2 26Z"/>
        <path d="M25.5 11.8h8.1v8.8h-8.1Z"/>
        <path d="M32.6 12.1c14.5-2.5 35.4-5.8 59.7-8.6l2.7 3.3C70.3 10.1 51 13.6 35.7 19l-3.1-.9Z"/>
        <path d="M32.8 15.1c20.5-3.6 40.8-6.4 60.5-8.2l.4 1.4C74.5 10.8 54.3 13.7 35.1 18Z"/>
        <path class="detail" d="M8.1 20.4l16.9-6M13 22l16.7-6M88.1 7.2l4.1 1.2M48.2 13.8l32.4-4.3M29.2 13.2v6.2"/>
    `;

    const ICONS = Object.freeze({
        rifle: RIFLE_ICON,
        revolver: `
            <path d="M20.5 11.2h34.8l5.5 4.3 25.3 1.1v4.2l-25.1 1.7-5.7 4.2H35.5l-6.8 8.4h-8.8l5.3-10.8-8.1-4.3-4.9.9-4.1-4.4 8.6-1.7Z"/>
            <path d="M54.7 1.1 67.8-3l3.3 6.1-7.1 2.5.8 7.6-7.8.1Z"/>
            <circle cx="44.2" cy="16.6" r="8.8"/>
            <circle cx="44.2" cy="16.6" r="3.3" class="cut"/>
            <path class="detail" d="M73.1 15.2h11.6M28 15.7h8.4M35.5 21.1h15.7M31.8 26.8h7.4M67.4 2.4l2 4.7"/>
        `,
        sniper: `
            <path d="M2.5 13.4 14 12l5.2-2.4h13.2l2.8 2.6h12.3l2.6 2.8h8.4v3.2H51.4l-3.4 2.5H38.4l2.7 5.8h-6.6l-3-5.8H18.2l-4.1 1.9H8.1l3.3-3.9-8.9 1.1Z"/>
            <path d="M58.2 11.7h32.2v3.4H58.2Z"/>
            <path d="M90.8 9.9h3.4v7.1h-3.4Z"/>
            <path d="M25.5 4.3h29.3l2.4 2.2v4h-34v-4Z"/>
            <path d="M31.7 10.5h3.1v3.7h-3.1ZM45.4 10.5h3.1v3.7h-3.1Z"/>
            <path d="M53.3 16.5 57.7 18.7 53.3 20.9Z"/>
            <path class="detail" d="M30 8.2h20M18.3 12.2h11.5M51.7 14.1h7.1M67.3 14.1h18.8M34.5 20.1l-2.2 4.7M11.4 15.8l4.1-.8"/>
        `,
        shotgun: `
            <path d="M2.5 13.3 14 12l5.5-2.6h15.4l3.2 2.8h19.4v3H57.9v2.1H48l-3.2 3.1H36.2L39 26h-7l-2.8-5.7H18l-4.1 2H8l3.3-4.1-8.8 1.2Z"/>
            <path d="M57.1 10.6h31.2v3.1H57.1Z"/>
            <path d="M57.1 14.6h31.2v3.1H57.1Z"/>
            <path d="M46.9 16.9h17.8v4.2H46.9Z"/>
            <path d="M88.3 8.7h5.5v9.8h-5.5Z"/>
            <path class="detail" d="M16.7 11.9h9.7M28.3 13.8h10.5M49.8 18.5h11.2M63.2 12.2h17.7M63.2 16.2h17.7M31.7 20.4l-2.1 4.3"/>
        `,
        odin: `
            <path d="M2.5 12.7 12.8 11l4.3-3.4h21.4l3.3 3h10.4V14h10.2v3.2H51.7l-3.8 3.1H35.7l2.7 5.6h-7.1l-3-5.6h-10l-4.2 2.4H7.8l3.5-4.2-8.8 1.2Z"/>
            <path d="M53.7 11.1h36.8v3.2H53.7Z"/>
            <path d="M90 9.4h3.8v7.6H90Z"/>
            <path d="M21.2 19.2h25.2l4.2 5.6v3.8H20.3Z"/>
            <path d="M27.3 9.3h18.8v2.9H27.3Z"/>
            <path class="detail" d="M5.5 15.3l7.5-.7M15.6 11.8h8.8M35.8 13h10.7M57 12.7h18.6M25.7 22.2h18.4M26.5 25.3h16M37.8 19.2l2.1 9.1"/>
        `,
        knife: KATANA_ICON,
        katana: KATANA_ICON,
        melee: KATANA_ICON,
        barrel: `
            <path d="M29.5 7.2h30.8l5.2 5.2v16.2l-5.2 5.2H29.5l-5.2-5.2V12.4Z"/>
            <path class="cut" d="M25.2 13.2h39.7v4.2H25.2ZM25.2 23.2h39.7V27H25.2Z"/>
            <path d="M68.8 4.5 73 9.2l6.2-3.3-2.1 6.6 6.7 2.1-6.3 3.2 3.2 6.2-6.6-2-2.1 7-2.4-6.5-6.2 2.8 2.3-6.6-6.4-2.2 6.4-2.2-2.6-6.4 6.7 2.6Z"/>
            <path class="detail" d="M34 7.2v26.6M55.8 7.2v26.6M25.2 17.8h39.7M41.7 17.8v4.2M48.2 17.8v4.2"/>
        `,
        smoke: `
            <path d="M31.6 11.7h26.8l4.8 4.8v12.2l-4.8 4.8H31.6l-4.8-4.8V16.5Z"/>
            <path d="M39 11.7V8.1h5.3v3.6ZM49.3 11.7V6.2H55v5.5Z"/>
            <path d="M62.5 7.3c3.2-4.3 8.7-2.4 8.9 1.6 4.1-1.3 7.1 2.8 4.6 6.2 3.6 1.2 3.8 5.6.5 7.3-1.7 2.9-6.2 2.8-8.1.3-3.1 1.9-7.3-.3-7.2-3.8-3.1-1.7-2.9-6.1.6-7.4.1-1.6.7-3 1.7-4.2Z"/>
            <path class="detail" d="M31.8 17.2h26.4M31.8 26.4h26.4M38.1 12.1v17M51.1 11.8v17M65.2 11.1c.4 1.1 1.1 1.8 2.2 2.2M72.3 12c-.6.8-.9 1.7-.8 2.8"/>
        `,
        flash: `
            <path d="M31.4 12h27.2l4.8 4.8v12.1l-4.8 4.8H31.4L26.6 29V16.8Z"/>
            <path d="M39 12V8.3h5.2V12ZM49.2 12V6.3H55V12Z"/>
            <path d="M73.8 5.5 78 10l5.7-2.1-2.5 5.5 4.7 4-6 1.4-.8 6.2-4.5-4.3-5.7 2.3 2.4-5.8-4.5-4.2 6.2-.8Z"/>
            <path class="detail" d="M31.7 17.1h26.5M31.7 26.3h26.5M38 12.2v16.4M50.8 12.2v16.4M60.9 3.9l1.8 5.2M69.6 2.2l-.5 4.8M83.4 17.6l4.9-.5"/>
        `,
        medkit: `
            <path fill-rule="evenodd" d="M20.5 10.2h55l4.5 4.5v14.6l-4.5 4.5h-55l-4.5-4.5V14.7ZM38 14.1h20v4.1h4.5v6.4H58v4.1H38v-4.1h-4.5v-6.4H38Z"/>
            <path d="M38 10.2V6.7h20v3.5Z"/>
            <path class="detail" d="M27.3 14.7h6.8M27.3 24.8h6.8M62 14.7h6.7M62 24.8h6.7"/>
        `,
        default: RIFLE_ICON,
    });

    let feedEl = null;
    let confirmEl = null;
    let confirmWeaponEl = null;
    let confirmPipsEl = null;
    let confirmTimer = 0;
    let streakCount = 0;
    const attackerStreaks = new Map();

    function _icon(key) {
        const normalizedKey = key === 'katana' || key === 'melee'
            ? 'knife'
            : (key === 'default' ? 'rifle' : key);
        const generated = window.LAN_KILL_WEAPON_ICONS?.[normalizedKey];
        if (generated) {
            const detail = generated.detail
                ? `<path class="detail" d="${generated.detail}"></path>`
                : '';
            return `<svg viewBox="${generated.viewBox}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">`
                + `<path class="generated-body" d="${generated.body}"></path>${detail}</svg>`;
        }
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

    function _roman(value) {
        const table = [
            [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
            [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
            [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
        ];
        let remaining = Math.max(1, Math.floor(Number(value) || 1));
        let result = '';
        for (const [amount, numeral] of table) {
            while (remaining >= amount) {
                result += numeral;
                remaining -= amount;
            }
        }
        return result;
    }

    function _addFeedRow(data, selfId, streak) {
        const row = document.createElement('div');
        row.className = 'lan-kill-row';
        const ffa = data.ffa === true
            || window.LAN?.mode === 'ffa'
            || window.LAN?.mode === 'mutation';
        if (data.attackerId === selfId) row.classList.add('self-kill');
        if (data.targetId === selfId) row.classList.add('self-victim');
        if (data.headshot) row.classList.add('headshot');

        const killer = document.createElement('span');
        killer.className = `lan-kill-name ${ffa || data.attackerTeam === 'red' ? 'red' : 'blue'}`;
        killer.textContent = String(data.attackerName || data.attackerId || '玩家');

        const killerWrap = document.createElement('span');
        killerWrap.className = 'lan-kill-killer';
        killerWrap.appendChild(killer);
        if (streak >= 3) {
            row.classList.add('multi-kill');
            const badge = document.createElement('span');
            badge.className = 'lan-kill-streak';
            badge.textContent = _roman(streak);
            badge.setAttribute('aria-label', `${streak} 连杀`);
            killerWrap.appendChild(badge);
        }

        const weapon = document.createElement('span');
        weapon.className = 'lan-kill-weapon';
        weapon.innerHTML = _icon(String(data.weapon || 'default'));

        const victim = document.createElement('span');
        victim.className = `lan-kill-name ${ffa || data.targetTeam === 'red' ? 'red' : 'blue'}`;
        victim.textContent = String(data.targetName || data.targetId || '玩家');

        row.append(killerWrap, weapon, victim);
        feedEl.prepend(row);
        while (feedEl.children.length > 5) feedEl.lastElementChild.remove();
        setTimeout(() => {
            row.classList.add('leaving');
            setTimeout(() => row.remove(), 260);
        }, 5000);
    }

    function _showConfirm(data, streak) {
        streakCount = streak;
        confirmEl.classList.remove('show', 'headshot');
        confirmEl.dataset.streak = String(streakCount);
        if (data.headshot) confirmEl.classList.add('headshot');
        confirmWeaponEl.innerHTML = _icon(String(data.weapon || 'default'));

        confirmPipsEl.replaceChildren();
        for (let i = 0; i < streakCount; i++) {
            confirmPipsEl.appendChild(document.createElement('i'));
        }

        void confirmEl.offsetWidth;
        confirmEl.classList.add('show');
        if (typeof sKillConfirm === 'function') {
            try {
                sKillConfirm({
                    weapon: data.weapon,
                    headshot: !!data.headshot,
                    streak: streakCount,
                });
            } catch (error) {
                console.warn('[kill-feedback] 击杀确认音播放失败', error);
            }
        }
        clearTimeout(confirmTimer);
        confirmTimer = setTimeout(() => confirmEl.classList.remove('show'), 1550);
    }

    function handleKill(data) {
        if (!data || typeof gameMode === 'undefined'
            || (gameMode !== 'lan' && gameMode !== 'ai')) return;
        if (gameMode === 'lan' && !window.LAN?.active) return;
        if (!_ensureDom()) return;

        const selfId = gameMode === 'lan' ? window.LAN.selfId : 1;
        const ffa = data.ffa === true
            || window.LAN?.mode === 'ffa'
            || window.LAN?.mode === 'mutation';
        const streakKey = String(data.attackerId);
        const streak = (attackerStreaks.get(streakKey) || 0) + 1;
        attackerStreaks.set(streakKey, streak);
        if (ffa) {
            attackerStreaks.delete(String(data.targetId));
            if (data.targetId === selfId) {
                streakCount = 0;
                clearTimeout(confirmTimer);
                confirmTimer = 0;
                confirmEl.classList.remove('show', 'headshot');
                confirmEl.dataset.streak = '0';
            }
        }

        _addFeedRow(data, selfId, streak);
        const spectatingAttacker = gameMode === 'lan'
            && typeof window.LAN_isSpectating === 'function'
            && window.LAN_isSpectating()
            && window.LAN?.spectateNetId === data.attackerId;
        if ((data.attackerId === selfId || spectatingAttacker)
            && data.targetId !== selfId) {
            _showConfirm(data, streak);
        }
    }

    function reset() {
        streakCount = 0;
        attackerStreaks.clear();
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
