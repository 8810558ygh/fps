// ===== js/ui/settings.js – 设置系统（准星 + 灵敏度 + 画面） =====
// 入口：大厅右上角齿轮按钮
// 关闭：设置页左上角"← 返回"
// 无快捷键，纯鼠标点击

(function () {
    'use strict';

    const STORAGE_KEY = 'pvp_settings_v1';

    const GRAPHICS_PRESETS = {
        performance: {
            renderScale: 0.65,
            shadowQuality: 'off',
            fogDistance: 85,
            effectDensity: 0.45,
            zombieMaxAlive: 10,
        },
        balanced: {
            renderScale: 0.90,
            shadowQuality: 'medium',
            fogDistance: 120,
            effectDensity: 0.75,
            zombieMaxAlive: 16,
        },
        quality: {
            renderScale: 1.00,
            shadowQuality: 'high',
            fogDistance: 150,
            effectDensity: 1.00,
            zombieMaxAlive: 20,
        },
    };

    const SHADOW_SETTINGS = {
        off:    { enabled: false, size: 512,  type: THREE.BasicShadowMap, updateFrames: 10 },
        low:    { enabled: true,  size: 512,  type: THREE.BasicShadowMap, updateFrames: 8 },
        medium: { enabled: true,  size: 1024, type: THREE.PCFShadowMap,  updateFrames: 4 },
        high:   { enabled: true,  size: 2048, type: THREE.PCFSoftShadowMap, updateFrames: 3 },
    };

    // ============================================================
    // 默认配置
    // ============================================================
    const DEFAULTS = {
        crosshair: {
            color: '#ffffff',
            dot: 4,
            len: 13,
            thick: 2,
            gap: 0,
            opacity: 0.95,
            outline: false,
            outlineThick: 1,
        },
        sensitivity: {
            mouse: 22,
            adsMul: 1.00,
            vertMul: 1.00,
            invertY: false,
            touch: 60,
        },
        display: {
            mode: 'fullscreen',
        },
        performance: {
            autoOptimization: true,
        },
        graphics: {
            preset: 'balanced',
            renderScale: 0.90,
            shadowQuality: 'medium',
            fogDistance: 120,
            effectDensity: 0.75,
            zombieMaxAlive: 16,      // 池容量固定 50，此项只控制同屏数量
            lanRemoteWeaponDetail: 'simple',
            scopeMode: 'lens',
            shadows: true,           // 兼容旧代码的派生字段
        },
    };

    function mergeDefaults(target, src) {
        for (const k in DEFAULTS) {
            if (typeof DEFAULTS[k] === 'object' && DEFAULTS[k] !== null) {
                if (!target[k]) target[k] = {};
                for (const kk in DEFAULTS[k]) {
                    if (src && src[k] && src[k][kk] !== undefined) {
                        target[k][kk] = src[k][kk];
                    } else if (target[k][kk] === undefined) {
                        target[k][kk] = DEFAULTS[k][kk];
                    }
                }
            } else if (src && src[k] !== undefined) {
                target[k] = src[k];
            } else if (target[k] === undefined) {
                target[k] = DEFAULTS[k];
            }
        }
    }

    // ============================================================
    // 全局配置
    // ============================================================
    const SETTINGS = JSON.parse(JSON.stringify(DEFAULTS));
    window.SETTINGS = SETTINGS;

    window.SETTINGS_RT = {
        mouseSens: DEFAULTS.sensitivity.mouse / 10000,
        touchSens: DEFAULTS.sensitivity.touch / 10000,
    };

    function refreshRuntime() {
        const s = SETTINGS.sensitivity;
        window.SETTINGS_RT.mouseSens = s.mouse / 10000;
        window.SETTINGS_RT.touchSens = s.touch / 10000;
    }

    function _clamp(v, min, max) {
        return Math.max(min, Math.min(max, Number(v)));
    }

    function _normalizeGraphics() {
        const g = SETTINGS.graphics;
        g.renderScale = _clamp(g.renderScale, 0.5, 1.0);
        g.fogDistance = _clamp(g.fogDistance, 70, 150);
        g.effectDensity = _clamp(g.effectDensity, 0.2, 1.0);
        g.zombieMaxAlive = _clamp(g.zombieMaxAlive, 5, 45);
        if (!['simple', 'detailed'].includes(g.lanRemoteWeaponDetail)) {
            g.lanRemoteWeaponDetail = 'simple';
        }
        if (!['lens', 'pip'].includes(g.scopeMode)) {
            g.scopeMode = 'lens';
        }
        if (!SHADOW_SETTINGS[g.shadowQuality]) g.shadowQuality = 'medium';
        if (!GRAPHICS_PRESETS[g.preset] && g.preset !== 'custom') g.preset = 'custom';
        g.shadows = g.shadowQuality !== 'off';
    }

    function _normalizeDisplay() {
        if (!SETTINGS.display || typeof SETTINGS.display !== 'object') {
            SETTINGS.display = { mode: 'fullscreen' };
        }
        if (!['fullscreen', 'windowed'].includes(SETTINGS.display.mode)) {
            SETTINGS.display.mode = 'fullscreen';
        }
    }

    async function applyDisplayMode() {
        _normalizeDisplay();
        const mode = SETTINGS.display.mode;
        if (window.electronAPI
            && typeof window.electronAPI.setDisplayMode === 'function') {
            try {
                return await window.electronAPI.setDisplayMode(mode);
            } catch (error) {
                console.warn('[settings] 窗口模式切换失败', error);
                return null;
            }
        }

        try {
            if (mode === 'windowed') {
                if (document.fullscreenElement && document.exitFullscreen) {
                    await document.exitFullscreen();
                }
            } else if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
                await document.documentElement.requestFullscreen();
            }
        } catch {}
        return null;
    }

    window.SETTINGS_ApplyDisplayMode = applyDisplayMode;
    window.SETTINGS_IsWindowed = () => {
        _normalizeDisplay();
        return SETTINGS.display.mode === 'windowed';
    };

    function _applyPresetValues(name) {
        const preset = GRAPHICS_PRESETS[name];
        if (!preset) return false;
        SETTINGS.graphics.preset = name;
        Object.assign(SETTINGS.graphics, preset);
        SETTINGS.graphics.shadows = SETTINGS.graphics.shadowQuality !== 'off';
        return true;
    }

    function _markCustom() {
        SETTINGS.graphics.preset = 'custom';
        SETTINGS.graphics.shadows = SETTINGS.graphics.shadowQuality !== 'off';
    }

    let _gameGraphicsPrewarm = false;

    function _isAutoPerformanceMode() {
        if (!SETTINGS.performance.autoOptimization) return false;
        if (_gameGraphicsPrewarm) return true;
        return (typeof running !== 'undefined' && running
            && typeof gameMode !== 'undefined'
            && ['ai', 'online', 'lan', 'survival'].includes(gameMode));
    }

    function getEffectivePixelRatio() {
        const isTouch = window.matchMedia('(pointer: coarse)').matches;
        const isOnline = (typeof gameMode !== 'undefined' && gameMode === 'online');
        const autoPerformanceMode = _isAutoPerformanceMode();
        const isDesert = (typeof getCurrentMapId === 'function' && getCurrentMapId() === 'desert');
        const baseCap = (isTouch || autoPerformanceMode)
            ? 1
            : ((isOnline || isDesert) ? 1.5 : 2);
        const dpr = Math.min(window.devicePixelRatio || 1, baseCap);
        let scale = _clamp(SETTINGS.graphics.renderScale, 0.5, 1.0);
        if (autoPerformanceMode) {
            scale = Math.min(scale, 0.65);
        }
        return Math.max(0.5, dpr * scale);
    }

    window.SETTINGS_GetPixelRatio = getEffectivePixelRatio;
    window.SETTINGS_GetEffectDensity = function () {
        const density = _clamp(SETTINGS.graphics.effectDensity, 0.2, 1.0);
        return _isAutoPerformanceMode() ? Math.min(density, 0.55) : density;
    };
    window.SETTINGS_ShouldUseDynamicLights = function () {
        return SETTINGS.graphics.effectDensity >= 0.65 && !_isAutoPerformanceMode();
    };
    window.SETTINGS_GetLanRemoteWeaponDetail = function () {
        return SETTINGS.graphics.lanRemoteWeaponDetail === 'detailed'
            ? 'detailed'
            : 'simple';
    };
    window.SETTINGS_GetScopeMode = function () {
        _normalizeGraphics();
        return SETTINGS.graphics.scopeMode === 'pip' ? 'pip' : 'lens';
    };

    function applyLanRemoteWeaponDetail() {
        if (typeof window.LAN_RefreshRemoteWeaponDetail === 'function') {
            window.LAN_RefreshRemoteWeaponDetail();
        }
    }

    // ============================================================
    // 持久化
    // ============================================================
    function save() {
        let serialized = '';
        try {
            serialized = JSON.stringify(SETTINGS);
            localStorage.setItem(STORAGE_KEY, serialized);
        } catch (e) {
            console.warn('[settings] 保存失败', e);
        }
        if (serialized
            && window.electronAPI
            && typeof window.electronAPI.setSettings === 'function') {
            window.electronAPI.setSettings(SETTINGS).catch(error => {
                console.warn('[settings] 文件保存失败', error);
            });
        }
    }

    async function load() {
        let parsed = null;
        let loadedFromElectron = false;
        if (window.electronAPI
            && typeof window.electronAPI.getSettings === 'function') {
            try {
                const record = await window.electronAPI.getSettings();
                if (record && record.settings && typeof record.settings === 'object') {
                    parsed = record.settings;
                    loadedFromElectron = true;
                }
            } catch (error) {
                console.warn('[settings] 文件读取失败', error);
            }
        }
        try {
            if (!parsed) {
                const raw = localStorage.getItem(STORAGE_KEY);
                if (!raw) return false;
                parsed = JSON.parse(raw);
            }
            mergeDefaults(SETTINGS, parsed);
            if (parsed
                && parsed.performance?.autoOptimization === undefined
                && parsed.network?.lanOptimization !== undefined) {
                SETTINGS.performance.autoOptimization = !!parsed.network.lanOptimization;
            }

            // 旧版本只有 shadows 开关，迁移为新的阴影质量字段。
            if (parsed && parsed.graphics
                && parsed.graphics.shadowQuality === undefined
                && parsed.graphics.shadows !== undefined) {
                SETTINGS.graphics.shadowQuality = parsed.graphics.shadows ? 'high' : 'off';
                SETTINGS.graphics.preset = 'custom';
            }

            _normalizeDisplay();
            _normalizeGraphics();
            refreshRuntime();
            if (!loadedFromElectron
                && window.electronAPI
                && typeof window.electronAPI.setSettings === 'function') {
                window.electronAPI.setSettings(SETTINGS).catch(() => {});
            }
            return true;
        } catch (e) {
            console.warn('[settings] 读取失败，使用默认值', e);
            return false;
        }
    }

    // ============================================================
    // 准星应用
    // ============================================================
    function applyCrosshair() {
        const c = SETTINGS.crosshair;
        const targets = document.querySelectorAll('#crosshair, .ch-preview');

        const v = {
            '--ch-color': c.color,
            '--ch-opacity': String(c.opacity),
            '--ch-len': c.len + 'px',
            '--ch-thick': c.thick + 'px',
            '--ch-gap': c.gap + 'px',
            '--ch-dot': c.dot + 'px',
            '--ch-outline': (c.outline ? c.outlineThick : 0) + 'px',
            '--ch-outline-color': 'rgba(0,0,0,0.85)',
        };
        targets.forEach(el => {
            for (const k in v) el.style.setProperty(k, v[k]);
        });

        const dotDisplay = c.dot > 0 ? '' : 'none';
        document.querySelectorAll('#crosshair .ch-dot, .ch-preview .ch-dot')
            .forEach(el => { el.style.display = dotDisplay; });

        const lineDisplay = c.len > 0 ? '' : 'none';
        document.querySelectorAll('#crosshair .ch-line, .ch-preview .ch-line')
            .forEach(el => { el.style.display = lineDisplay; });
    }

    // ============================================================
    // 画面应用
    // ============================================================
    let _lastShadowEnabled = null;
    let _lastShadowType = null;

    window.PERF_CaptureMapAtmosphere = function () {
        if (typeof scene === 'undefined' || !scene || !scene.fog) return;
        const fog = scene.fog;
        if (fog.isFogExp2) {
            scene.userData.perfFogBase = {
                type: 'exp2',
                density: fog.density,
            };
        } else if (fog.isFog) {
            scene.userData.perfFogBase = {
                type: 'linear',
                near: fog.near,
                far: fog.far,
            };
        }
        window.PERF_ApplyMapAtmosphere();
    };

    window.PERF_ApplyMapAtmosphere = function () {
        if (typeof scene === 'undefined' || !scene || !scene.fog) return;
        const base = scene.userData.perfFogBase;
        if (!base) return;

        const distance = _clamp(SETTINGS.graphics.fogDistance, 70, 150);
        if (base.type === 'exp2') {
            // 以 120m 作为调校基准；雾距越短，密度越高。
            scene.fog.density = base.density * (120 / distance);
        } else if (base.type === 'linear') {
            const far = Math.min(base.far, distance);
            scene.fog.far = far;
            scene.fog.near = Math.min(base.near, far * 0.55);
        }
    };

    function _applyMapLightDensity() {
        if (typeof scene === 'undefined' || !scene) return 0;
        const lights = [];
        scene.traverse(o => {
            if (o.isPointLight && o.userData && o.userData.isMapLight) lights.push(o);
        });

        const density = window.SETTINGS_GetEffectDensity();
        const wanted = lights.length > 0
            ? Math.max(1, Math.round(lights.length * density))
            : 0;
        for (let i = 0; i < lights.length; i++) {
            lights[i].visible = i < wanted;
        }
        return wanted;
    }

    function _updateGraphicsHint() {
        const g = SETTINGS.graphics;
        const el = document.getElementById('gfxQualityHint');
        if (!el) return;

        const presetName = {
            performance: '性能优先',
            balanced: '均衡',
            quality: '画质优先',
            custom: '自定义',
        }[g.preset] || '自定义';
        const effective = getEffectivePixelRatio().toFixed(2);
        const autoPerformanceMode = _isAutoPerformanceMode();
        el.textContent = autoPerformanceMode
            ? `自动优化已启用 · 实际像素比 ${effective}× · 阴影关闭 · 基础画质“${presetName}”`
            : `当前：${presetName} · 3D 分辨率 ${Math.round(g.renderScale * 100)}% · 实际像素比 ${effective}×`;

        document.querySelectorAll('#qualityPresetRow .quality-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.qualityPreset === g.preset);
        });
    }

    function applyGraphics(force) {
        if (typeof renderer === 'undefined' || !renderer) return;

        _normalizeGraphics();
        const g = SETTINGS.graphics;
        const autoPerformanceMode = _isAutoPerformanceMode();
        const effectiveShadowQuality = autoPerformanceMode ? 'off' : g.shadowQuality;
        const shadow = SHADOW_SETTINGS[effectiveShadowQuality] || SHADOW_SETTINGS.medium;

        // 像素比是最稳妥的全局性能杠杆，直接改变主画面的片元着色开销。
        if (typeof window.refreshRenderQualityForMap === 'function') {
            window.refreshRenderQualityForMap();
        } else {
            renderer.setPixelRatio(getEffectivePixelRatio());
        }

        const shadowStateChanged = (
            _lastShadowEnabled !== shadow.enabled
            || _lastShadowType !== shadow.type
        );
        _lastShadowEnabled = shadow.enabled;
        _lastShadowType = shadow.type;

        renderer.shadowMap.enabled = shadow.enabled;
        renderer.shadowMap.type = shadow.type;
        if (typeof sun !== 'undefined' && sun) {
            sun.castShadow = shadow.enabled;
            if (sun.shadow.mapSize.x !== shadow.size || sun.shadow.mapSize.y !== shadow.size) {
                sun.shadow.mapSize.set(shadow.size, shadow.size);
                if (sun.shadow.map) {
                    sun.shadow.map.dispose();
                    sun.shadow.map = null;
                }
            }
        }

        if (shadowStateChanged) {
            _forceRecompileMaterials();
        }
        if (shadow.enabled && typeof window.requestShadowUpdate === 'function') {
            window.requestShadowUpdate();
        }

        window.PERF_ApplyMapAtmosphere();
        const mapLights = _applyMapLightDensity();

        if (force || shadowStateChanged) {
            console.log(
                '[settings] 画面设置:',
                '3D 分辨率', Math.round(g.renderScale * 100) + '%',
                '阴影', effectiveShadowQuality,
                '自动优化', autoPerformanceMode ? '开启' : '关闭',
                '雾距', Math.round(g.fogDistance) + 'm',
                '特效', Math.round(g.effectDensity * 100) + '%',
                '地图灯光', mapLights
            );
        }
    }

    // ============================================================
    // ★ 应用僵尸设置（只应用同屏上限，池容量固定 50）
    // ============================================================
    function applyZombieSettings() {
        const g = SETTINGS.graphics;
        if (typeof window.setSurvivalMaxAlive === 'function') {
            window.setSurvivalMaxAlive(g.zombieMaxAlive);
        }
    }
    window.SETTINGS_ApplyZombie = applyZombieSettings;
    window.SETTINGS_PreparePerformanceMode = function () {
        _gameGraphicsPrewarm = true;
        applyGraphics(true);
        _syncGraphicsUI();
    };
    window.SETTINGS_CancelPerformanceMode = function () {
        _gameGraphicsPrewarm = false;
        applyGraphics(true);
        _syncGraphicsUI();
    };
    window.SETTINGS_PrepareLanMatch = window.SETTINGS_PreparePerformanceMode;
    window.SETTINGS_CancelLanPreload = window.SETTINGS_CancelPerformanceMode;

    // ============================================================
    // 玩家资料与本地战绩
    // ============================================================
    function _setProfileStatus(message, isError) {
        const el = document.getElementById('profileSaveStatus');
        if (!el) return;
        el.textContent = message || '';
        el.classList.toggle('error', !!isError);
    }

    function _canEditPlayerId() {
        return typeof running === 'undefined' || !running;
    }

    function _formatMatchTime(value) {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return '时间未知';
        return date.toLocaleString('zh-CN', {
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        });
    }

    function _formatDuration(seconds) {
        const total = Math.max(0, Number(seconds) || 0);
        const minutes = Math.floor(total / 60);
        const remain = Math.floor(total % 60);
        return minutes > 0 ? `${minutes}分${remain}秒` : `${remain}秒`;
    }

    function _renderProfileMatches() {
        const list = document.getElementById('profileMatchList');
        if (!list || !window.PROFILE) return;

        const matches = window.PROFILE.matches || [];
        list.replaceChildren();
        if (matches.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'profile-empty';
            empty.textContent = window.PROFILE.ready
                ? '还没有比赛记录，完成一局局域网对战后会显示在这里。'
                : '正在读取本机战绩…';
            list.appendChild(empty);
            return;
        }

        const mapNames = {
            battlefield: '战场',
            desert: '沙漠',
            indoor_complex: '设备间',
            medieval_manor: '庄园',
            abandoned_factory: '废弃工厂',
            mixed: '五地图轮战',
        };
        const resultNames = { win: '胜利', loss: '失败', draw: '平局' };

        for (const match of matches.slice(0, 8)) {
            const row = document.createElement('div');
            row.className = `profile-match-row ${match.result || 'draw'}`;
            row.dataset.matchId = match.matchId || '';
            row.tabIndex = 0;
            row.setAttribute('role', 'button');
            row.setAttribute('aria-label', '查看这一局的比赛总结');

            const result = document.createElement('span');
            result.className = 'profile-match-result';
            result.textContent = resultNames[match.result] || '平局';

            const detail = document.createElement('div');
            detail.className = 'profile-match-detail';
            const title = document.createElement('strong');
            title.textContent = match.mode === 'ffa'
                ? `${mapNames[match.mapId] || match.mapId || '未知地图'} · 乱斗`
                : (match.mode === 'mutation'
                    ? `异变轮战 · ${match.rounds || 0} 轮 · 五地图随机`
                    : `${mapNames[match.mapId] || match.mapId || '未知地图'} · ${match.blueScore || 0} : ${match.redScore || 0}`);
            const meta = document.createElement('small');
            meta.textContent = `${_formatMatchTime(match.playedAt)} · ${_formatDuration(match.durationSeconds)}`;
            detail.append(title, meta);

            const score = document.createElement('div');
            score.className = 'profile-match-score';
            const kd = document.createElement('strong');
            kd.textContent = match.mode === 'ffa'
                ? `${match.kills || 0} / ${match.deaths || 0}`
                : (match.mode === 'mutation'
                    ? `${match.energy || 0}`
                    : `${match.kills || 0} / ${match.deaths || 0} / ${match.assists || 0}`);
            const label = document.createElement('small');
            label.textContent = match.mode === 'ffa'
                ? '击杀 / 死亡'
                : (match.mode === 'mutation' ? '最终能量' : '击杀 / 死亡 / 助攻');
            score.append(kd, label);

            row.append(result, detail, score);
            const openSummary = () => {
                if (typeof window.LAN_ShowHistorySummary === 'function') {
                    window.LAN_ShowHistorySummary(match);
                }
            };
            row.addEventListener('click', openSummary);
            row.addEventListener('keydown', event => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                openSummary();
            });
            list.appendChild(row);
        }
    }

    function _syncProfileUI() {
        if (!window.PROFILE) return;
        const $ = id => document.getElementById(id);
        const info = window.PROFILE.info || {};
        const id = info.id || '';

        if ($('profilePlayerId') && document.activeElement !== $('profilePlayerId')) {
            $('profilePlayerId').value = id;
        }
        if ($('profileAvatar')) {
            $('profileAvatar').textContent = Array.from(id || '玩')[0] || '玩';
        }
        if ($('profileDataPath')) {
            $('profileDataPath').textContent = info.directory || '正在读取…';
            $('profileDataPath').title = info.directory || '';
        }
        if ($('profileOpenFolderBtn')) {
            $('profileOpenFolderBtn').disabled = !info.electron;
            $('profileOpenFolderBtn').textContent = info.electron ? '打开文件夹' : '仅桌面版可用';
        }
        const canEditId = _canEditPlayerId();
        if ($('profilePlayerId')) {
            $('profilePlayerId').disabled = !canEditId;
            $('profilePlayerId').title = canEditId ? '' : '游戏进行中，返回大厅后才能修改游戏 ID';
        }
        if ($('profileSaveIdBtn')) {
            $('profileSaveIdBtn').disabled = !canEditId;
            $('profileSaveIdBtn').title = canEditId ? '' : '游戏进行中，返回大厅后才能修改游戏 ID';
        }
        const saveStatus = $('profileSaveStatus');
        if (!canEditId) {
            _setProfileStatus('游戏进行中，游戏 ID 只能在大厅修改', false);
        } else if (saveStatus?.textContent === '游戏进行中，游戏 ID 只能在大厅修改') {
            _setProfileStatus('', false);
        }

        const summary = window.PROFILE_GetSummary();
        if ($('profileTotalGames')) $('profileTotalGames').textContent = summary.games;
        if ($('profileTotalWins')) $('profileTotalWins').textContent = summary.wins;
        if ($('profileKd')) $('profileKd').textContent = summary.kd;
        if ($('profileKillsDeaths')) $('profileKillsDeaths').textContent = `${summary.kills} / ${summary.deaths}`;
        if ($('profileTotalDamage')) $('profileTotalDamage').textContent = summary.damage.toLocaleString('zh-CN');

        _renderProfileMatches();
    }

    function _bindProfileControls() {
        const idInput = document.getElementById('profilePlayerId');
        const saveButton = document.getElementById('profileSaveIdBtn');

        async function savePlayerId() {
            if (!window.PROFILE || !idInput || !saveButton) return;
            if (!_canEditPlayerId()) {
                _setProfileStatus('游戏进行中，游戏 ID 只能在大厅修改', true);
                return;
            }
            await window.PROFILE.readyPromise;
            const value = idInput.value.trim();
            if (!value) {
                _setProfileStatus('玩家 ID 不能为空', true);
                idInput.focus();
                return;
            }

            saveButton.disabled = true;
            saveButton.textContent = '保存中…';
            const result = await window.PROFILE_SetId(value);
            saveButton.disabled = false;
            saveButton.textContent = '保存 ID';

            if (!result || !result.ok) {
                _setProfileStatus((result && result.message) || '保存失败', true);
                return;
            }
            _setProfileStatus('已保存，联机时会使用新 ID', false);
            _syncProfileUI();
            if (typeof toast === 'function') toast(`玩家 ID 已改为：${window.PROFILE_GetId()}`);
        }

        saveButton?.addEventListener('click', savePlayerId);
        idInput?.addEventListener('keydown', event => {
            if (event.key === 'Enter') savePlayerId();
        });
        idInput?.addEventListener('input', () => _setProfileStatus('', false));

        document.getElementById('profileRefreshBtn')?.addEventListener('click', async () => {
            if (window.PROFILE) await window.PROFILE_RefreshMatches();
            _syncProfileUI();
            _setProfileStatus('战绩已刷新', false);
        });

        document.getElementById('profileOpenFolderBtn')?.addEventListener('click', async () => {
            if (!window.PROFILE) return;
            const result = await window.PROFILE_OpenDataFolder();
            if (!result || !result.ok) {
                _setProfileStatus((result && result.message) || '无法打开资料文件夹', true);
            }
        });
    }

    // 遍历场景 + 武器模板，让所有材质重新编译
    function _forceRecompileMaterials() {
        if (typeof scene !== 'undefined' && scene) {
            scene.traverse(o => {
                if (!o.isMesh && !o.isPoints && !o.isLine) return;
                const mats = Array.isArray(o.material) ? o.material : [o.material];
                for (const m of mats) {
                    if (m && m.needsUpdate !== undefined) {
                        m.needsUpdate = true;
                    }
                }
            });
        }

        if (typeof window.markAllWeaponTemplatesDirty === 'function') {
            try { window.markAllWeaponTemplatesDirty(); } catch (e) {}
        }
    }

    // ============================================================
    // 面板打开 / 关闭
    // ============================================================
    let _open = false;
    let _keyCaptureAction = null;
    let _keybindStatusTimer = 0;

    function _setKeybindStatus(text, isError = false) {
        const node = document.getElementById('keybindStatus');
        if (!node) return;
        clearTimeout(_keybindStatusTimer);
        node.textContent = text || '';
        node.classList.toggle('error', !!isError);
        if (text) {
            _keybindStatusTimer = setTimeout(() => {
                node.textContent = '';
                node.classList.remove('error');
            }, 2600);
        }
    }

    function _renderKeybindList() {
        const list = document.getElementById('keybindList');
        if (!list || !window.KEYBINDS) return;
        const grouped = new Map();
        for (const [action, config] of Object.entries(window.KEYBINDS.actions)) {
            if (!grouped.has(config.group)) grouped.set(config.group, []);
            grouped.get(config.group).push([action, config]);
        }
        list.innerHTML = [...grouped.entries()].map(([group, rows]) => `
            <div class="keybind-group">
                <div class="keybind-group-title">${group}</div>
                <div class="keybind-rows">
                    ${rows.map(([action, config]) => {
                        const capturing = _keyCaptureAction === action;
                        const value = capturing
                            ? '请按下新按键…'
                            : window.KEYBINDS.label(action);
                        const changed = window.KEYBINDS.get(action) !== config.default;
                        return `
                            <div class="keybind-row${capturing ? ' capturing' : ''}">
                                <span>${config.label}</span>
                                <button type="button" class="keybind-bind-btn"
                                        data-keybind-action="${action}">${value}</button>
                                <button type="button" class="keybind-reset-btn"
                                        data-keybind-reset="${action}"
                                        ${changed ? '' : 'disabled'}>默认</button>
                            </div>
                        `;
                    }).join('')}
                </div>
            </div>
        `).join('');
    }

    function _cancelKeyCapture() {
        if (!_keyCaptureAction) return;
        _keyCaptureAction = null;
        _renderKeybindList();
    }

    function _handleKeybindCapture(event) {
        if (!_keyCaptureAction || !window.KEYBINDS) return;
        if (event.type === 'keydown' && event.code === 'Escape') {
            event.preventDefault();
            event.stopImmediatePropagation();
            _cancelKeyCapture();
            _setKeybindStatus('已取消修改');
            return;
        }
        if (event.type === 'mousedown') {
            if (event.button < 0 || event.button > 4) return;
        } else if (event.type === 'wheel') {
            if (!Number(event.deltaY)) return;
        } else if (event.type !== 'keydown') {
            return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        const action = _keyCaptureAction;
        const code = window.KEYBINDS.eventCode(event);
        _keyCaptureAction = null;
        const result = window.KEYBINDS.set(action, code);
        if (!result.ok) {
            if (result.error === 'conflict') {
                _setKeybindStatus(`与“${result.conflictLabel}”冲突，未修改`, true);
            } else {
                _setKeybindStatus('该按键不能用于此操作', true);
            }
        } else {
            _setKeybindStatus(
                `“${window.KEYBINDS.actions[action].label}”已改为 ${window.KEYBINDS.label(action)}`
            );
        }
        _renderKeybindList();
    }

    function _bindKeybindControls() {
        const list = document.getElementById('keybindList');
        list?.addEventListener('click', event => {
            const bind = event.target.closest('[data-keybind-action]');
            if (bind) {
                _keyCaptureAction = bind.dataset.keybindAction;
                _renderKeybindList();
                _setKeybindStatus('请按下新的键盘按键、鼠标键或滚轮，Esc 取消');
                return;
            }
            const reset = event.target.closest('[data-keybind-reset]');
            if (reset) {
                const action = reset.dataset.keybindReset;
                window.KEYBINDS?.reset(action);
                _renderKeybindList();
            }
        });
        document.getElementById('keybindResetAllBtn')?.addEventListener('click', () => {
            _cancelKeyCapture();
            window.KEYBINDS?.resetAll();
            _renderKeybindList();
            _setKeybindStatus('全部操作已恢复默认按键');
        });
        window.addEventListener('keydown', _handleKeybindCapture, true);
        window.addEventListener('mousedown', _handleKeybindCapture, true);
        window.addEventListener('wheel', _handleKeybindCapture, { capture: true, passive: false });
        window.addEventListener('keybinds-changed', _renderKeybindList);
        _renderKeybindList();
    }

    function openPanel() {
        if (_open) return;
        _open = true;

        document.body.classList.add('settings-open');
        const panel = document.getElementById('settingsOverlay');
        if (panel) panel.style.display = 'block';

        const content = document.querySelector('.settings-content');
        if (content) content.scrollTop = 0;

        syncUIFromSettings();
        _syncProfileUI();
        _renderKeybindList();
    }

    function closePanel() {
        if (!_open) return;
        _open = false;
        _cancelKeyCapture();

        document.body.classList.remove('settings-open');
        const panel = document.getElementById('settingsOverlay');
        if (panel) panel.style.display = 'none';

        save();
    }

    // ============================================================
    // Tab 切换
    // ============================================================
    function bindTabs() {
        const tabs = document.querySelectorAll('#settingsTabs .stab');
        const pages = document.querySelectorAll('.settings-page');
        tabs.forEach(btn => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.tab;
                tabs.forEach(b => b.classList.toggle('active', b === btn));
                pages.forEach(p => {
                    p.style.display = (p.dataset.page === key) ? 'block' : 'none';
                });
                const content = document.querySelector('.settings-content');
                if (content) content.scrollTop = 0;
            });
        });
    }

    // ============================================================
    // 控件绑定
    // ============================================================
    function bindControls() {
        const $ = id => document.getElementById(id);
        _bindProfileControls();
        _bindKeybindControls();

        // ---------- 准星 ----------
        function bindCh(key, elId, valId, fmt) {
            const el = $(elId), val = $(valId);
            if (!el) return;
            el.addEventListener('input', () => {
                const v = parseFloat(el.value);
                SETTINGS.crosshair[key] = v;
                if (val) val.textContent = fmt ? fmt(v) : v;
                applyCrosshair();
            });
        }
        bindCh('dot',   'chDot',   'chDotVal',   v => v + ' px');
        bindCh('len',   'chLen',   'chLenVal',   v => v + ' px');
        bindCh('thick', 'chThick', 'chThickVal', v => v + ' px');
        bindCh('gap',   'chGap',   'chGapVal',   v => v + ' px');
        bindCh('outlineThick', 'chOutlineThick', 'chOutlineThickVal', v => v + ' px');

        $('chOpacity')?.addEventListener('input', e => {
            const v = parseInt(e.target.value, 10) / 100;
            SETTINGS.crosshair.opacity = v;
            const val = $('chOpacityVal');
            if (val) val.textContent = v.toFixed(2);
            applyCrosshair();
        });

        $('chOutline')?.addEventListener('change', e => {
            SETTINGS.crosshair.outline = e.target.checked;
            applyCrosshair();
        });

        $('chColor')?.addEventListener('input', e => {
            SETTINGS.crosshair.color = e.target.value;
            applyCrosshair();
        });

        document.querySelectorAll('.swatch').forEach(btn => {
            btn.addEventListener('click', () => {
                const hex = btn.dataset.color;
                SETTINGS.crosshair.color = hex;
                const ci = $('chColor');
                if (ci) ci.value = hex;
                applyCrosshair();
            });
        });

        // ---------- 灵敏度 ----------
        function bindSens(key, elId, valId, fmt, transform) {
            const el = $(elId), val = $(valId);
            if (!el) return;
            el.addEventListener('input', () => {
                const raw = parseFloat(el.value);
                const v = transform ? transform(raw) : raw;
                SETTINGS.sensitivity[key] = v;
                if (val) val.textContent = fmt ? fmt(v) : v;
                refreshRuntime();
            });
        }
        bindSens('mouse',  'sensMouse', 'sensMouseVal', v => v);
        bindSens('touch',  'sensTouch', 'sensTouchVal', v => v);
        bindSens('adsMul', 'sensAds',   'sensAdsVal',   v => v.toFixed(2) + '×', r => r / 100);
        bindSens('vertMul','sensVert',  'sensVertVal',  v => v.toFixed(2) + '×', r => r / 100);

        $('sensInvertY')?.addEventListener('change', e => {
            SETTINGS.sensitivity.invertY = e.target.checked;
        });

        // ---------- 画面 ----------
        const displayModeEl = $('gfxDisplayMode');
        if (displayModeEl) {
            displayModeEl.addEventListener('change', async () => {
                SETTINGS.display.mode =
                    displayModeEl.value === 'windowed' ? 'windowed' : 'fullscreen';
                _syncGraphicsUI();
                save();
                await applyDisplayMode();
            });
        }

        document.querySelectorAll('#qualityPresetRow .quality-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const name = btn.dataset.qualityPreset;
                if (!_applyPresetValues(name)) return;
                applyGraphics(true);
                applyZombieSettings();
                _syncGraphicsUI();
            });
        });

        const lanOptimizationEl = $('gfxLanOptimization');
        if (lanOptimizationEl) {
            lanOptimizationEl.addEventListener('change', () => {
                SETTINGS.performance.autoOptimization = lanOptimizationEl.checked;
                applyGraphics(true);
                _syncGraphicsUI();
            });
        }

        const lanRemoteWeaponDetailEl = $('gfxLanRemoteWeaponDetail');
        if (lanRemoteWeaponDetailEl) {
            lanRemoteWeaponDetailEl.addEventListener('change', () => {
                SETTINGS.graphics.lanRemoteWeaponDetail =
                    lanRemoteWeaponDetailEl.value === 'detailed' ? 'detailed' : 'simple';
                applyLanRemoteWeaponDetail();
                _syncGraphicsUI();
            });
        }

        const scopeModeEl = $('gfxScopeMode');
        if (scopeModeEl) {
            scopeModeEl.addEventListener('change', () => {
                SETTINGS.graphics.scopeMode =
                    scopeModeEl.value === 'pip' ? 'pip' : 'lens';
                _syncGraphicsUI();
                save();
                if (typeof window.warmupScopePip === 'function') {
                    requestAnimationFrame(() => window.warmupScopePip());
                }
            });
        }

        const renderScaleEl = $('gfxRenderScale');
        if (renderScaleEl) {
            renderScaleEl.addEventListener('input', () => {
                SETTINGS.graphics.renderScale = parseInt(renderScaleEl.value, 10) / 100;
                _markCustom();
                applyGraphics();
                _syncGraphicsUI();
            });
        }

        const shadowQualityEl = $('gfxShadowQuality');
        if (shadowQualityEl) {
            shadowQualityEl.addEventListener('change', () => {
                SETTINGS.graphics.shadowQuality = shadowQualityEl.value;
                _markCustom();
                applyGraphics(true);
                _syncGraphicsUI();
            });
        }

        const fogDistanceEl = $('gfxFogDistance');
        if (fogDistanceEl) {
            fogDistanceEl.addEventListener('input', () => {
                SETTINGS.graphics.fogDistance = parseInt(fogDistanceEl.value, 10);
                _markCustom();
                applyGraphics();
                _syncGraphicsUI();
            });
        }

        const effectDensityEl = $('gfxEffectDensity');
        if (effectDensityEl) {
            effectDensityEl.addEventListener('input', () => {
                SETTINGS.graphics.effectDensity = parseInt(effectDensityEl.value, 10) / 100;
                _markCustom();
                applyGraphics();
                _syncGraphicsUI();
            });
        }

        // 同屏僵尸上限（池容量固定 50）
        const gfxZombieMaxAlive    = $('gfxZombieMaxAlive');

        if (gfxZombieMaxAlive) {
            gfxZombieMaxAlive.addEventListener('input', () => {
                const v = parseInt(gfxZombieMaxAlive.value, 10);
                SETTINGS.graphics.zombieMaxAlive = v;
                _markCustom();
                applyZombieSettings();
                _syncGraphicsUI();
            });
        }
    }

    // ============================================================
    // 画面控件刷新
    // ============================================================
    function _syncGraphicsUI() {
        const $ = id => document.getElementById(id);
        const g = SETTINGS.graphics;
        const displayMode = SETTINGS.display.mode === 'windowed'
            ? 'windowed'
            : 'fullscreen';
        const shadowLabels = {
            off: '关闭',
            low: '低',
            medium: '中',
            high: '高',
        };

        if ($('gfxRenderScale'))        $('gfxRenderScale').value = Math.round(g.renderScale * 100);
        if ($('gfxRenderScaleVal'))     $('gfxRenderScaleVal').textContent = Math.round(g.renderScale * 100) + '%';
        if ($('gfxShadowQuality'))      $('gfxShadowQuality').value = g.shadowQuality;
        if ($('gfxShadowQualityVal'))   $('gfxShadowQualityVal').textContent = shadowLabels[g.shadowQuality] || '中';
        if ($('gfxFogDistance'))        $('gfxFogDistance').value = Math.round(g.fogDistance);
        if ($('gfxFogDistanceVal'))     $('gfxFogDistanceVal').textContent = Math.round(g.fogDistance) + ' m';
        if ($('gfxEffectDensity'))      $('gfxEffectDensity').value = Math.round(g.effectDensity * 100);
        if ($('gfxEffectDensityVal'))   $('gfxEffectDensityVal').textContent = Math.round(g.effectDensity * 100) + '%';
        if ($('gfxZombieMaxAlive'))     $('gfxZombieMaxAlive').value = Math.round(g.zombieMaxAlive);
        if ($('gfxZombieMaxAliveVal'))  $('gfxZombieMaxAliveVal').textContent = Math.round(g.zombieMaxAlive);
        if ($('gfxLanOptimization'))    $('gfxLanOptimization').checked = !!SETTINGS.performance.autoOptimization;
        if ($('gfxLanRemoteWeaponDetail')) {
            $('gfxLanRemoteWeaponDetail').value =
                g.lanRemoteWeaponDetail === 'detailed' ? 'detailed' : 'simple';
        }
        if ($('gfxLanRemoteWeaponDetailVal')) {
            $('gfxLanRemoteWeaponDetailVal').textContent =
                g.lanRemoteWeaponDetail === 'detailed' ? '精细' : '流畅';
        }
        if ($('gfxScopeMode')) {
            $('gfxScopeMode').value = g.scopeMode === 'pip' ? 'pip' : 'lens';
        }
        if ($('gfxScopeModeVal')) {
            $('gfxScopeModeVal').textContent =
                g.scopeMode === 'pip' ? '画中画' : '镜片画面';
        }
        if ($('gfxDisplayMode')) $('gfxDisplayMode').value = displayMode;
        if ($('gfxDisplayModeVal')) {
            $('gfxDisplayModeVal').textContent =
                displayMode === 'windowed' ? '小窗口' : '全屏';
        }

        _updateGraphicsHint();
    }

    // ============================================================
    // 从 SETTINGS 反向刷新 UI
    // ============================================================
    function syncUIFromSettings() {
        const $ = id => document.getElementById(id);
        const c = SETTINGS.crosshair;
        const s = SETTINGS.sensitivity;
        const g = SETTINGS.graphics;

        if ($('chColor'))        $('chColor').value        = c.color;
        if ($('chDot'))          $('chDot').value          = c.dot;
        if ($('chLen'))          $('chLen').value          = c.len;
        if ($('chThick'))        $('chThick').value        = c.thick;
        if ($('chGap'))          $('chGap').value          = c.gap;
        if ($('chOpacity'))      $('chOpacity').value      = Math.round(c.opacity * 100);
        if ($('chOutline'))      $('chOutline').checked    = !!c.outline;
        if ($('chOutlineThick')) $('chOutlineThick').value = c.outlineThick;

        if ($('chDotVal'))          $('chDotVal').textContent          = c.dot + ' px';
        if ($('chLenVal'))          $('chLenVal').textContent          = c.len + ' px';
        if ($('chThickVal'))        $('chThickVal').textContent        = c.thick + ' px';
        if ($('chGapVal'))          $('chGapVal').textContent          = c.gap + ' px';
        if ($('chOpacityVal'))      $('chOpacityVal').textContent      = c.opacity.toFixed(2);
        if ($('chOutlineThickVal')) $('chOutlineThickVal').textContent = c.outlineThick + ' px';

        if ($('sensMouse'))   $('sensMouse').value    = s.mouse;
        if ($('sensAds'))     $('sensAds').value      = Math.round(s.adsMul * 100);
        if ($('sensVert'))    $('sensVert').value     = Math.round(s.vertMul * 100);
        if ($('sensInvertY')) $('sensInvertY').checked = !!s.invertY;
        if ($('sensTouch'))   $('sensTouch').value    = s.touch;

        if ($('sensMouseVal')) $('sensMouseVal').textContent = s.mouse;
        if ($('sensAdsVal'))   $('sensAdsVal').textContent   = s.adsMul.toFixed(2) + '×';
        if ($('sensVertVal'))  $('sensVertVal').textContent  = s.vertMul.toFixed(2) + '×';
        if ($('sensTouchVal')) $('sensTouchVal').textContent = s.touch;

        _syncGraphicsUI();

        applyCrosshair();
        _syncProfileUI();
    }

    // ============================================================
    // 触屏设备才显示触摸灵敏度
    // ============================================================
    function toggleTouchUI() {
        const isTouch = window.matchMedia('(pointer: coarse)').matches;
        const section = document.getElementById('touchSection');
        if (section) section.style.display = isTouch ? 'block' : 'none';
    }

    // ============================================================
    // 初始化
    // ============================================================
    async function init() {
        const hadSavedSettings = await load();
        if (!hadSavedSettings && window.matchMedia('(pointer: coarse)').matches) {
            _applyPresetValues('performance');
        }
        _normalizeDisplay();
        _normalizeGraphics();
        refreshRuntime();
        applyCrosshair();
        applyDisplayMode();

        const btn = document.getElementById('settingsBtn');
        if (btn) {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (typeof audio === 'function') audio();
                openPanel();
            });
        }

        const closeBtn = document.getElementById('settingsCloseBtn');
        if (closeBtn) closeBtn.addEventListener('click', closePanel);

        const resetBtn = document.getElementById('settingsResetBtn');
        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                mergeDefaults(SETTINGS, DEFAULTS);
                refreshRuntime();
                applyCrosshair();
                applyGraphics(true);
                applyZombieSettings();
                applyLanRemoteWeaponDetail();
                applyDisplayMode();
                syncUIFromSettings();
                window.KEYBINDS?.resetAll();
                _renderKeybindList();
                save();
                if (typeof toast === 'function') toast('已恢复默认设置');
            });
        }

        bindTabs();
        bindControls();
        window.addEventListener('profile-ready', _syncProfileUI);
        window.addEventListener('profile-updated', _syncProfileUI);
        toggleTouchUI();
        syncUIFromSettings();

        const tryApply = (attempt) => {
            if (typeof renderer !== 'undefined' && renderer) {
                applyGraphics(true);
            } else if (attempt < 20) {
                setTimeout(() => tryApply(attempt + 1), 50);
            }
        };
        tryApply(0);

        applyZombieSettings();

        console.log('[settings] 设置系统已就绪（准星 + 灵敏度 + 画面）');
    }

    // ============================================================
    // 对外暴露
    // ============================================================
    window.SETTINGS_Open  = openPanel;
    window.SETTINGS_Close = closePanel;
    window.SETTINGS_Save  = save;
    window.SETTINGS_ApplyGraphics = applyGraphics;
    window.PERF_ReapplyMapQuality = function () {
        if (typeof window.PERF_CaptureMapAtmosphere === 'function') {
            window.PERF_CaptureMapAtmosphere();
        }
        _applyMapLightDensity();
        _syncGraphicsUI();
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
