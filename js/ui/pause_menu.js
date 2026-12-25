// ===== js/ui/pause_menu.js – 局内 Esc 菜单 =====
(function () {
    'use strict';

    let _open = false;
    let _ignoreDomEscapeUntil = 0;
    let _lastDomEscapeAt = -Infinity;

    const $ = id => document.getElementById(id);

    function _settingsIsOpen() {
        return document.body.classList.contains('settings-open')
            || ($('settingsOverlay') && $('settingsOverlay').style.display === 'block');
    }

    function _chatIsOpen() {
        return typeof window.isChatOpen === 'function' && window.isChatOpen();
    }

    function _gameIsActive() {
        return typeof running !== 'undefined'
            && running
            && typeof isOver === 'function'
            && !isOver();
    }

    function _inGame() {
        return typeof running !== 'undefined' && running;
    }

    function _clearGameInput() {
        if (typeof keys !== 'undefined' && keys) {
            for (const code in keys) keys[code] = false;
        }
        if (typeof mouse !== 'undefined' && mouse) {
            mouse.leftDown = false;
            mouse.rightDown = false;
            mouse.aim = false;
        }
        if (typeof p1 !== 'undefined' && p1 && p1.input) {
            p1.input.forward = 0;
            p1.input.right = 0;
            p1.input.fire = false;
            p1.input.aim = false;
            p1.input.jump = false;
            p1.input.crouch = false;
        }
    }

    function _closeGamePanels() {
        if (typeof window.closeWeaponPanel === 'function') {
            window.closeWeaponPanel(false);
        }
        if (typeof window.Shop !== 'undefined'
            && typeof window.Shop.isOpen === 'function'
            && window.Shop.isOpen()
            && typeof window.Shop.close === 'function') {
            window.Shop.close();
        }
        if (typeof window.StatsPanel !== 'undefined'
            && typeof window.StatsPanel.isOpen === 'function'
            && window.StatsPanel.isOpen()
            && typeof window.StatsPanel.close === 'function') {
            window.StatsPanel.close();
        }
        if (typeof window.MINIMAP_IsLarge === 'function'
            && window.MINIMAP_IsLarge()
            && typeof window.MINIMAP_CloseLarge === 'function') {
            window.MINIMAP_CloseLarge();
        }
    }

    function _syncStatus() {
        const status = $('pauseMenuStatus');
        if (!status) return;
        if (!_inGame()) {
            status.textContent = '当前不在对局中';
            return;
        }
        const isNetworked = typeof gameMode !== 'undefined'
            && (gameMode === 'lan' || gameMode === 'online');
        status.textContent = isNetworked
            ? '联机对局仍在继续，其他玩家不会暂停'
            : '游戏已暂停';
    }

    function openMenu(force = false) {
        if (_open || (!force && _settingsIsOpen())) return false;

        _open = true;
        _clearGameInput();
        _closeGamePanels();

        if (document.pointerLockElement) document.exitPointerLock();

        const overlay = $('pauseMenuOverlay');
        if (overlay) {
            overlay.style.display = 'flex';
            overlay.classList.add('pause-menu-open');
            overlay.setAttribute('aria-hidden', 'false');
        }
        document.body.classList.add('pause-menu-open');
        _syncStatus();

        const settingsButton = $('pauseMenuSettingsBtn');
        if (settingsButton) {
            setTimeout(() => settingsButton.focus({ preventScroll: true }), 0);
        }
        return true;
    }

    function closeMenu(restorePointerLock = true) {
        if (!_open) return false;

        _open = false;
        _clearGameInput();

        const overlay = $('pauseMenuOverlay');
        if (overlay) {
            overlay.classList.remove('pause-menu-open');
            overlay.style.display = 'none';
            overlay.setAttribute('aria-hidden', 'true');
        }
        document.body.classList.remove('pause-menu-open');

        if (restorePointerLock
            && _gameIsActive()
            && !_settingsIsOpen()
            && !_chatIsOpen()
            && typeof isTouchDevice !== 'undefined'
            && !isTouchDevice
            && typeof window.requestGamePointerLock === 'function') {
            Promise.resolve(window.requestGamePointerLock()).then(locked => {
                if (!locked
                    && window.electronAPI
                    && typeof window.requestElectronNativeCapture === 'function') {
                    window.requestElectronNativeCapture();
                }
            });
            setTimeout(() => {
                if (_open
                    || _settingsIsOpen()
                    || _chatIsOpen()
                    || document.pointerLockElement
                    || !window.electronAPI
                    || typeof window.requestElectronNativeCapture !== 'function') {
                    return;
                }
                window.requestElectronNativeCapture();
            }, 140);
        }
        return true;
    }

    function handleEscape() {
        if (_settingsIsOpen()) {
            const alreadyOpen = _open;
            if (typeof window.SETTINGS_Close === 'function') window.SETTINGS_Close();
            if (!alreadyOpen) return openMenu(true);
            return true;
        }
        if (_chatIsOpen()) {
            const alreadyOpen = _open;
            if (typeof window.closeChat === 'function') window.closeChat();
            if (!alreadyOpen) return openMenu(true);
            return true;
        }
        if (_open) return closeMenu(true);
        return openMenu();
    }

    function handleNativeEscape() {
        // Electron 的 before-input-event 与页面 keydown 可能同时到达。
        // 原生入口先处理，紧接着到达的同一物理按键事件在这里忽略。
        if (performance.now() - _lastDomEscapeAt < 250) return true;
        _ignoreDomEscapeUntil = performance.now() + 250;
        return handleEscape();
    }

    window.addEventListener('keydown', event => {
        if (event.code !== 'Escape') {
            if (_open && !_settingsIsOpen()) {
                event.stopPropagation();
            }
            return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        if (performance.now() < _ignoreDomEscapeUntil) {
            _ignoreDomEscapeUntil = 0;
            return;
        }
        _lastDomEscapeAt = performance.now();
        handleEscape();
    }, true);

    function initControls() {
        const settingsButton = $('pauseMenuSettingsBtn');
        if (settingsButton) {
            settingsButton.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                if (typeof window.SETTINGS_Open === 'function') {
                    window.SETTINGS_Open();
                }
            });
        }

        const quitButton = $('pauseMenuQuitBtn');
        if (quitButton) {
            quitButton.addEventListener('click', async event => {
                event.preventDefault();
                event.stopPropagation();
                _clearGameInput();
                quitButton.disabled = true;

                if (window.electronAPI
                    && typeof window.electronAPI.quitGame === 'function') {
                    try {
                        await window.electronAPI.quitGame();
                    } catch (error) {
                        console.warn('[pause] 退出游戏失败', error);
                        quitButton.disabled = false;
                    }
                    return;
                }

                quitButton.disabled = false;
                if (typeof window.toast === 'function') {
                    window.toast('网页版无法直接关闭程序，请关闭浏览器页面');
                }
            });
        }
    }

    window.PAUSE_MENU_Open = openMenu;
    window.PAUSE_MENU_Close = () => closeMenu(true);
    window.PAUSE_MENU_Hide = () => closeMenu(false);
    window.PAUSE_MENU_IsOpen = () => _open;
    window.PAUSE_MENU_ShouldFreezeGame = () => (
        _open
        && typeof gameMode !== 'undefined'
        && gameMode !== 'lan'
        && gameMode !== 'online'
    );
    window.PAUSE_MENU_HandleEscape = handleEscape;
    window.PAUSE_MENU_HandleNativeEscape = handleNativeEscape;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initControls, { once: true });
    } else {
        initControls();
    }
})();
