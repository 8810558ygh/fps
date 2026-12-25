// ===== js/core/keybinds.js – 玩家按键绑定 =====
(function () {
    'use strict';

    const STORAGE_KEY = 'pvp_keybinds_v1';
    const NORMAL = 'normal';
    const OBSERVER = 'observer';
    const BOTH = Object.freeze([NORMAL, OBSERVER]);
    const FIXED_CODES = new Set([
        'Escape',
        'MetaLeft',
        'MetaRight',
        'AltLeft',
        'AltRight',
        'CapsLock',
    ]);
    const NUMPAD_ALIASES = {
        Digit1: 'Numpad1',
        Digit2: 'Numpad2',
        Digit3: 'Numpad3',
        Digit4: 'Numpad4',
        Digit5: 'Numpad5',
        Enter: 'NumpadEnter',
    };

    const ACTIONS = Object.freeze({
        moveForward: { label: '前进', group: '移动', default: 'KeyW', modes: BOTH },
        moveBack: { label: '后退', group: '移动', default: 'KeyS', modes: BOTH },
        moveLeft: { label: '左移', group: '移动', default: 'KeyA', modes: BOTH },
        moveRight: { label: '右移', group: '移动', default: 'KeyD', modes: BOTH },
        jump: { label: '跳跃', group: '移动', default: 'Space', modes: [NORMAL] },
        crouch: { label: '下蹲', group: '移动', default: 'ShiftLeft', modes: [NORMAL] },

        fire: { label: '开火 / 攻击 / 投掷', group: '战斗', default: 'Mouse0', modes: [NORMAL] },
        aim: { label: '开镜', group: '战斗', default: 'Mouse2', modes: [NORMAL] },
        reload: { label: '换弹', group: '战斗', default: 'KeyR', modes: [NORMAL] },
        primaryWeapon: { label: '主武器', group: '战斗', default: 'Digit1', modes: [NORMAL] },
        secondaryWeapon: { label: '副武器', group: '战斗', default: 'Digit2', modes: [NORMAL] },
        meleeWeapon: { label: '近战武器', group: '战斗', default: 'Digit3', modes: [NORMAL] },
        utility: { label: '投掷物 / 医疗包', group: '战斗', default: 'Digit4', modes: [NORMAL] },
        flash: { label: '闪光弹', group: '战斗', default: 'Digit5', modes: [NORMAL] },
        nextWeapon: { label: '切换下一把武器', group: '战斗', default: 'MouseWheelDown', modes: [NORMAL] },
        weaponPanel: { label: '武器面板', group: '战斗', default: 'KeyB', modes: [NORMAL] },
        skill: { label: '异变轮战技能', group: '特殊模式', default: 'KeyX', modes: [NORMAL] },
        skillChoice1: { label: '异变技能选项一', group: '特殊模式', default: 'Digit7', modes: [NORMAL] },
        skillChoice2: { label: '异变技能选项二', group: '特殊模式', default: 'Digit8', modes: [NORMAL] },
        skillChoice3: { label: '异变技能选项三', group: '特殊模式', default: 'Digit9', modes: [NORMAL] },

        interact: { label: '互动', group: '交互', default: 'KeyE', modes: [NORMAL] },
        specialAction: { label: '特殊交互 / 传送', group: '交互', default: 'KeyF', modes: [NORMAL] },
        scoreboard: { label: '计分板', group: '交互', default: 'Tab', modes: BOTH },
        largeMap: { label: '查看大地图', group: '交互', default: 'KeyM', modes: BOTH },
        chat: { label: '聊天', group: '交互', default: 'Enter', modes: BOTH },

        freeObserver: { label: '切换自由旁观', group: '特殊模式', default: 'F4', modes: [NORMAL] },
        observerUp: { label: '旁观上升', group: '特殊模式', default: 'ShiftLeft', modes: [OBSERVER] },
        observerDown: { label: '旁观下降', group: '特殊模式', default: 'ControlLeft', modes: [OBSERVER] },
        toggleAI: { label: '单人人机开关', group: '特殊模式', default: 'KeyT', modes: [NORMAL] },
    });

    const DEFAULTS = Object.freeze(Object.fromEntries(
        Object.entries(ACTIONS).map(([action, config]) => [action, config.default])
    ));
    const bindings = { ...DEFAULTS };

    function isValidCode(code) {
        if (typeof code !== 'string' || !code || FIXED_CODES.has(code)) return false;
        return /^(?:Key[A-Z]|Digit[0-9]|Numpad[0-9]|F(?:[1-9]|1[0-2])|Shift(?:Left|Right)|Control(?:Left|Right)|Space|Tab|Enter|Backspace|Insert|Delete|Home|End|PageUp|PageDown|Arrow(?:Up|Down|Left|Right)|Bracket(?:Left|Right)|Semicolon|Quote|Comma|Period|Slash|Backslash|Minus|Equal|Backquote|Mouse[0-4]|MouseWheel(?:Up|Down))$/.test(code);
    }

    function load() {
        try {
            const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
            const saved = raw?.bindings && typeof raw.bindings === 'object'
                ? raw.bindings
                : {};
            for (const action of Object.keys(ACTIONS)) {
                if (isValidCode(saved[action])) bindings[action] = saved[action];
            }
        } catch {}
    }

    function save() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                version: 1,
                bindings,
            }));
        } catch {}
    }

    function get(action) {
        return Object.prototype.hasOwnProperty.call(ACTIONS, action)
            ? bindings[action]
            : '';
    }

    function modesConflict(first, second) {
        const a = ACTIONS[first]?.modes || [];
        const b = ACTIONS[second]?.modes || [];
        return a.some(mode => b.includes(mode));
    }

    function findConflict(action, code, ignoredAction = null) {
        for (const other of Object.keys(ACTIONS)) {
            if (other === action || other === ignoredAction) continue;
            if (bindings[other] === code && modesConflict(action, other)) return other;
        }
        return null;
    }

    function set(action, code) {
        if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) {
            return { ok: false, error: 'unknown-action' };
        }
        if (!isValidCode(code)) return { ok: false, error: 'invalid-key' };
        const conflict = findConflict(action, code);
        if (conflict) {
            return {
                ok: false,
                error: 'conflict',
                conflict,
                conflictLabel: ACTIONS[conflict].label,
            };
        }
        bindings[action] = code;
        save();
        window.dispatchEvent(new CustomEvent('keybinds-changed', {
            detail: { action, code },
        }));
        return { ok: true, action, code };
    }

    function reset(action) {
        if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) return false;
        bindings[action] = DEFAULTS[action];
        save();
        window.dispatchEvent(new CustomEvent('keybinds-changed', {
            detail: { action, code: bindings[action], reset: true },
        }));
        return true;
    }

    function resetAll() {
        for (const action of Object.keys(ACTIONS)) bindings[action] = DEFAULTS[action];
        save();
        window.dispatchEvent(new CustomEvent('keybinds-changed', {
            detail: { resetAll: true },
        }));
    }

    function eventCode(event) {
        if (!event) return '';
        if (event.type === 'wheel') {
            return Number(event.deltaY) < 0 ? 'MouseWheelUp' : 'MouseWheelDown';
        }
        if (event.type === 'mousedown' || event.type === 'mouseup'
            || event.type === 'click' || event.type === 'contextmenu') {
            return `Mouse${Number(event.button) || 0}`;
        }
        return typeof event.code === 'string' ? event.code : '';
    }

    function matchesCode(action, code) {
        const bound = get(action);
        if (!bound || !code) return false;
        if (bound === code) return true;
        return bound === DEFAULTS[action] && NUMPAD_ALIASES[bound] === code;
    }

    function matches(action, event) {
        return matchesCode(action, eventCode(event));
    }

    function isDown(
        action,
        keyState = (typeof keys !== 'undefined' ? keys : {}),
        mouseState = (typeof mouse !== 'undefined' ? mouse : {})
    ) {
        const code = get(action);
        if (!code) return false;
        if (code === 'Mouse0') return !!mouseState?.leftDown;
        if (code === 'Mouse2') return !!mouseState?.rightDown;
        if (code.startsWith('Mouse')) return false;
        if (matchesCode(action, 'ShiftLeft') && keyState?.ShiftLeft) return true;
        if (matchesCode(action, 'ShiftRight') && keyState?.ShiftRight) return true;
        return !!keyState?.[code];
    }

    function labelForCode(code) {
        if (!code) return '未绑定';
        if (code === 'Mouse0') return '鼠标左键';
        if (code === 'Mouse1') return '鼠标中键';
        if (code === 'Mouse2') return '鼠标右键';
        if (code === 'MouseWheelUp') return '滚轮向上';
        if (code === 'MouseWheelDown') return '滚轮向下';
        if (code === 'Space') return '空格';
        if (code === 'ShiftLeft') return '左 Shift';
        if (code === 'ShiftRight') return '右 Shift';
        if (code === 'ControlLeft') return '左 Ctrl';
        if (code === 'ControlRight') return '右 Ctrl';
        if (code.startsWith('Key')) return code.slice(3);
        if (code.startsWith('Digit')) return code.slice(5);
        if (code.startsWith('Numpad')) return `小键盘 ${code.slice(6)}`;
        if (code === 'ArrowUp') return '方向键上';
        if (code === 'ArrowDown') return '方向键下';
        if (code === 'ArrowLeft') return '方向键左';
        if (code === 'ArrowRight') return '方向键右';
        if (code === 'BracketLeft') return '[';
        if (code === 'BracketRight') return ']';
        return code;
    }

    function label(action) {
        return labelForCode(get(action));
    }

    load();
    window.KEYBINDS = Object.freeze({
        actions: ACTIONS,
        defaults: DEFAULTS,
        get,
        set,
        reset,
        resetAll,
        eventCode,
        matches,
        matchesCode,
        isDown,
        label,
        labelForCode,
        isValidCode,
    });
    window.KEYBINDS_Matches = matches;
    window.KEYBINDS_MatchesCode = matchesCode;
    window.KEYBINDS_IsDown = isDown;
    window.KEYBINDS_Label = label;
    window.KEYBINDS_LabelForCode = labelForCode;
})();
