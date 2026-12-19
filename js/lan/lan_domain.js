// ===== js/lan/lan_domain.js – 静态入口域名解析 =====
(function () {
    'use strict';

    const CONFIG_STORAGE_KEY = 'heroes-duel-lan-config-v1';
    const DEFAULT_CONFIG = Object.freeze({
        staticEntryHosts: ['8810558ygh.github.io'],
        staticEntryPathPrefixes: ['/fps/'],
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
            .match(/^(?:l|1)?([0-9a-z]{1,7})(?:-([0-9a-z]{1,4}))?$/i);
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

    function parseDomainInput(value) {
        let raw = String(value || '').trim();
        if (!raw || raw.startsWith('//')) return '';
        if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)
            && !/^https?:\/\//i.test(raw)) return '';
        if (!/^https?:\/\//i.test(raw)) raw = `http://${raw}`;
        let parsed;
        try {
            parsed = new URL(raw);
        } catch {
            return '';
        }
        if (!['http:', 'https:'].includes(parsed.protocol)) return '';
        const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
        if (!host || host.length > 253) return '';
        const validHost = host === 'localhost'
            || host.split('.').every(label => (
                label.length > 0
                && label.length <= 63
                && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)
            ));
        if (!validHost) return '';
        const defaultPort = parsed.protocol === 'https:' ? 443 : 8090;
        const port = parsed.port ? Number(parsed.port) : defaultPort;
        if (!Number.isInteger(port) || port < 1 || port > 65535) return '';
        const includePort = !(
            (parsed.protocol === 'https:' && port === 443)
            || (parsed.protocol === 'http:' && port === 80)
        );
        const path = parsed.pathname && parsed.pathname !== '/'
            ? parsed.pathname
            : '/';
        return `${parsed.protocol}//${host}${includePort ? `:${port}` : ''}${path}`;
    }

    async function resolveDomain(value) {
        const ipTarget = parseLanIpInput(value);
        if (ipTarget) return ipTarget;
        const raw = String(value || '').trim();
        const codeLike = raw
            && raw.toLowerCase() !== 'localhost'
            && !/[./:]/.test(raw);
        if (codeLike) {
            const codeTarget = parseLanCodeInput(raw);
            if (codeTarget) return codeTarget;
            throw new Error('短联机码无效或不完整');
        }
        const codeTarget = parseLanCodeInput(value);
        if (codeTarget) return codeTarget;
        const domainTarget = parseDomainInput(value);
        if (domainTarget) return domainTarget;
        throw new Error('仅支持房主 IP、域名或短联机码');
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
    window.LAN_DOMAIN_EncodeAddress = encodeAddress;
    window.LAN_DOMAIN_ParseCodeInput = parseLanCodeInput;
    window.LAN_DOMAIN_ParseIpInput = parseLanIpInput;
    window.LAN_DOMAIN_ParseDomainInput = parseDomainInput;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bind);
    } else {
        bind();
    }
})();
