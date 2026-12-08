// ===== js/lan/lan_domain.js – 静态入口域名解析 =====
(function () {
    'use strict';

    const CONFIG_STORAGE_KEY = 'heroes-duel-lan-config-v1';
    const DEFAULT_CONFIG = Object.freeze({
        staticEntryHosts: ['8810558ygh.github.io'],
        staticEntryPathPrefixes: ['/fps/'],
        allowedRemoteSuffixes: [],
        allowAnyHttpsRemoteDomain: true,
        heartbeatMs: 20000,
        ttlSeconds: 90,
    });

    let configPromise = null;
    let resolving = false;

    function byId(id) {
        return document.getElementById(id);
    }

    function normalizeStringList(value, fallback) {
        const list = Array.isArray(value) ? value : fallback;
        return [...new Set((list || [])
            .map(item => String(item || '').trim().toLowerCase())
            .filter(Boolean))];
    }

    function normalizeConfig(value) {
        const source = value && typeof value === 'object' ? value : {};
        return {
            staticEntryHosts: normalizeStringList(
                source.staticEntryHosts,
                DEFAULT_CONFIG.staticEntryHosts
            ),
            staticEntryPathPrefixes: normalizeStringList(
                source.staticEntryPathPrefixes,
                DEFAULT_CONFIG.staticEntryPathPrefixes
            ),
            allowedRemoteSuffixes: normalizeStringList(
                source.allowedRemoteSuffixes,
                DEFAULT_CONFIG.allowedRemoteSuffixes
            ),
            allowAnyRemoteDomain:
                source.allowAnyRemoteDomain !== false,
            heartbeatMs: Math.max(10000, Number(source.heartbeatMs) || 20000),
            ttlSeconds: Math.max(60, Math.min(300, Number(source.ttlSeconds) || 90)),
        };
    }

    function readLocalOverride() {
        try {
            return JSON.parse(localStorage.getItem(CONFIG_STORAGE_KEY) || '{}');
        } catch {
            return {};
        }
    }

    async function loadConfig(force = false) {
        if (!force && configPromise) return configPromise;
        configPromise = (async () => {
            let fileConfig = {};
            try {
                const response = await fetch(
                    new URL('lan-config.json', document.baseURI),
                    { cache: 'no-store' }
                );
                if (response.ok) fileConfig = await response.json();
            } catch (error) {
                console.warn('[lan-domain] 配置文件读取失败', error);
            }
            const override = window.HEROES_DUEL_LAN_CONFIG_OVERRIDE
                && typeof window.HEROES_DUEL_LAN_CONFIG_OVERRIDE === 'object'
                ? window.HEROES_DUEL_LAN_CONFIG_OVERRIDE
                : readLocalOverride();
            return normalizeConfig({
                ...DEFAULT_CONFIG,
                ...(fileConfig || {}),
                ...(override || {}),
            });
        })();
        return configPromise;
    }

    function isElectron() {
        return !!(window.electronAPI && window.electronAPI.isElectron);
    }

    async function shouldUseEntryPage() {
        if (isElectron()) return false;
        const config = await loadConfig();
        const host = location.hostname.toLowerCase();
        const path = location.pathname || '/';
        if (config.staticEntryHosts.includes(host)) return true;
        return config.staticEntryPathPrefixes.some(prefix => (
            prefix === '/'
                ? path === '/'
                : path === prefix || path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)
        ));
    }

    function normalizeDomainInput(value) {
        let raw = String(value || '').trim();
        if (!raw) throw new Error('请输入房主 IP、联机码或远程域名');
        if (raw.includes('/') && !/^[a-z]+:\/\//i.test(raw)) {
            throw new Error('这里只填写域名，不要填写路径');
        }
        if (!/^[a-z]+:\/\//i.test(raw)) {
            const portMatch = raw.match(/:(\d{1,5})$/);
            const inferredScheme = portMatch && Number(portMatch[1]) !== 443
                ? 'http'
                : 'https';
            raw = `${inferredScheme}://${raw}`;
        }

        let parsed;
        try {
            parsed = new URL(raw);
        } catch {
            throw new Error('域名格式不正确');
        }
        if (!['http:', 'https:'].includes(parsed.protocol)) {
            throw new Error('只支持 HTTP 或 HTTPS 域名');
        }
        if (parsed.username || parsed.password) {
            throw new Error('域名中不能包含账号信息');
        }
        if (parsed.search || parsed.hash
            || (parsed.pathname && parsed.pathname !== '/')) {
            throw new Error('这里只填写域名，不要包含端口后的路径或参数');
        }

        const hostname = parsed.hostname.toLowerCase();
        if (!hostname || hostname === 'localhost' || !hostname.includes('.')) {
            throw new Error('请输入完整的远程域名');
        }
        return {
            protocol: parsed.protocol,
            hostname,
            host: parsed.host.toLowerCase(),
            port: parsed.port,
        };
    }

    function suffixMatches(hostname, suffix) {
        const normalized = String(suffix || '')
            .toLowerCase()
            .replace(/^\.+/, '');
        return !!normalized && (
            hostname === normalized || hostname.endsWith(`.${normalized}`)
        );
    }

    function privateIpv4(value) {
        const parts = String(value || '').split('.').map(Number);
        if (parts.length !== 4
            || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) {
            return false;
        }
        if (parts[0] === 10) return true;
        if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
        return parts[0] === 192 && parts[1] === 168;
    }

    function parseLanIpInput(value) {
        let raw = String(value || '').trim();
        if (!raw) return '';
        if (/^https?:\/\//i.test(raw)) {
            try {
                raw = new URL(raw).host;
            } catch {
                return '';
            }
        }
        const match = raw.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/);
        if (!match || !privateIpv4(match[1])) return '';
        const port = match[2] ? Number(match[2]) : 8090;
        if (!Number.isInteger(port) || port < 1024 || port > 65535) return '';
        return `http://${match[1]}:${port}/`;
    }

    function encodeAddress(value) {
        const parsed = new URL(String(value || ''));
        if (parsed.protocol !== 'http:' || !privateIpv4(parsed.hostname)) {
            throw new Error('只能编码私有 IPv4 的 HTTP 地址');
        }
        const port = Number(parsed.port);
        if (!Number.isInteger(port) || port < 1024 || port > 65535) {
            throw new Error('房主服务器端口无效');
        }
        const ipNumber = parsed.hostname
            .split('.')
            .reduce((value, part) => value * 256 + Number(part), 0);
        const ipCode = ipNumber.toString(36);
        const portCode = port === 8090 ? '' : `-${port.toString(36)}`;
        return `L${ipCode}${portCode}`;
    }

    function parseLanCodeInput(value) {
        const match = String(value || '')
            .trim()
            .match(/^l([0-9a-z]{1,7})(?:-([0-9a-z]{1,4}))?$/i);
        if (!match) return '';
        const ipNumber = parseInt(match[1], 36);
        if (!Number.isInteger(ipNumber) || ipNumber < 0 || ipNumber > 0xffffffff) return '';
        const address = [
            Math.floor(ipNumber / 0x1000000) % 256,
            Math.floor(ipNumber / 0x10000) % 256,
            Math.floor(ipNumber / 0x100) % 256,
            ipNumber % 256,
        ].join('.');
        const port = match[2] ? parseInt(match[2], 36) : 8090;
        if (!privateIpv4(address) || port < 1024 || port > 65535) return '';
        return `http://${address}:${port}/`;
    }

    async function resolveDomain(value) {
        const ipTarget = parseLanIpInput(value);
        if (ipTarget) return ipTarget;
        const codeTarget = parseLanCodeInput(value);
        if (codeTarget) return codeTarget;
        const domain = normalizeDomainInput(value);
        const config = await loadConfig();

        const allowed = config.allowAnyRemoteDomain
            || config.allowedRemoteSuffixes.some(suffix => (
                suffixMatches(domain.hostname, suffix)
            ));
        if (!allowed) {
            throw new Error('该远程域名不在允许列表中，请检查 lan-config.json');
        }
        return `${domain.protocol}//${domain.host}/`;
    }

    function setMessage(text, isError = true) {
        const el = byId('lanDomainEntryMessage');
        if (!el) return;
        el.textContent = text || '';
        el.classList.toggle('error', !!isError);
    }

    function setBusy(value) {
        resolving = !!value;
        const submit = byId('lanDomainEntrySubmit');
        const input = byId('lanDomainEntryInput');
        if (submit) {
            submit.disabled = resolving;
            submit.textContent = resolving ? '正在连接…' : '进入游戏';
        }
        if (input) input.disabled = resolving;
    }

    function closeEntry() {
        if (resolving) return;
        const overlay = byId('lanDomainEntryOverlay');
        if (overlay) overlay.style.display = 'none';
        setMessage('');
    }

    async function openEntry() {
        const overlay = byId('lanDomainEntryOverlay');
        const input = byId('lanDomainEntryInput');
        if (!overlay || !input) return;
        setMessage('');
        overlay.style.display = 'flex';
        await loadConfig();
        setTimeout(() => input.focus(), 30);
    }

    async function submitEntry(event) {
        if (event) event.preventDefault();
        if (resolving) return;
        const input = byId('lanDomainEntryInput');
        if (!input) return;

        setBusy(true);
        setMessage('');
        try {
            const destination = await resolveDomain(input.value);
            location.assign(destination);
        } catch (error) {
            setBusy(false);
            setMessage(error?.message || '无法连接到房主');
            input.focus();
        }
    }

    function bind() {
        const form = byId('lanDomainEntryForm');
        const cancel = byId('lanDomainEntryCancel');
        form?.addEventListener('submit', submitEntry);
        cancel?.addEventListener('click', closeEntry);
    }

    window.LAN_DOMAIN_LoadConfig = loadConfig;
    window.LAN_DOMAIN_ShouldUseEntry = shouldUseEntryPage;
    window.LAN_DOMAIN_OpenEntry = openEntry;
    window.LAN_DOMAIN_CloseEntry = closeEntry;
    window.LAN_DOMAIN_Resolve = resolveDomain;
    window.LAN_DOMAIN_NormalizeInput = normalizeDomainInput;
    window.LAN_DOMAIN_EncodeAddress = encodeAddress;
    window.LAN_DOMAIN_ParseCodeInput = parseLanCodeInput;
    window.LAN_DOMAIN_ParseIpInput = parseLanIpInput;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bind);
    } else {
        bind();
    }
})();
