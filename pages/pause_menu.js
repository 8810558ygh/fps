// ===== pages/pause_menu.js – 局内 Esc 菜单 =====
document.write(`
    <div id="pauseMenuOverlay" role="dialog" aria-modal="true" aria-hidden="true" aria-labelledby="pauseMenuTitle">
        <div class="pause-menu-card">
            <div class="pause-menu-brand">双雄对决</div>
            <h2 id="pauseMenuTitle">游戏菜单</h2>
            <p id="pauseMenuStatus" class="pause-menu-status">游戏已暂停</p>

            <div class="pause-menu-actions">
                <button id="pauseMenuSettingsBtn" class="pause-menu-button" type="button">
                    <span class="pause-menu-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none"
                             stroke="currentColor" stroke-width="1.8"
                             stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="12" cy="12" r="3"></circle>
                            <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.09a1.7 1.7 0 0 0-1.03-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3v-4h.09A1.7 1.7 0 0 0 4.65 8.9a1.7 1.7 0 0 0-.34-1.88L4.25 6.96 7.08 4.13l.06.06a1.7 1.7 0 0 0 1.88.34A1.7 1.7 0 0 0 10.05 3V3h4v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06a1.7 1.7 0 0 0-.34 1.88 1.7 1.7 0 0 0 1.56 1.03H21v4h-.09A1.7 1.7 0 0 0 19.4 15Z"></path>
                        </svg>
                    </span>
                    <span>设置</span>
                </button>

                <button id="pauseMenuQuitBtn" class="pause-menu-button pause-menu-button-danger" type="button">
                    <span class="pause-menu-icon" aria-hidden="true">
                        <svg viewBox="0 0 24 24" width="22" height="22" fill="none"
                             stroke="currentColor" stroke-width="1.8"
                             stroke-linecap="round" stroke-linejoin="round">
                            <path d="M10 5H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h5"></path>
                            <path d="M14 8l4 4-4 4"></path>
                            <path d="M8 12h10"></path>
                        </svg>
                    </span>
                    <span>退出游戏</span>
                </button>
            </div>

            <div class="pause-menu-hint">
                按 <kbd>Esc</kbd> 返回游戏
            </div>
        </div>
    </div>
`);
