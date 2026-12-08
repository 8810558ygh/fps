// ===== pages/lan_domain.js – 静态入口的房主域名输入 =====
document.write(`
    <div id="lanDomainEntryOverlay">
        <form id="lanDomainEntryForm" class="lan-domain-card">
            <div class="lan-domain-kicker">进入房主服务器</div>
            <h2>输入联机码</h2>
            <p>局域网输入房主 IP 或短联机码；Sakura 请使用 TCP 隧道，或为 HTTP 隧道启用自动 HTTPS。</p>
            <label for="lanDomainEntryInput">局域网 IP / 联机码 / 远程域名</label>
            <input id="lanDomainEntryInput" type="text"
                   autocomplete="url" spellcheck="false"
                   placeholder="例如 L2abc123、192.168.1.100 或 frp-way.com:30598">
            <div id="lanDomainEntryMessage" class="lan-domain-message"></div>
            <div class="lan-domain-actions">
                <button id="lanDomainEntryCancel" class="lan-secondary-btn" type="button">返回大厅</button>
                <button id="lanDomainEntrySubmit" class="lan-primary-btn" type="submit">进入游戏</button>
            </div>
        </form>
    </div>
`);
