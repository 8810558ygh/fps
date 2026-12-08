// ===== pages/lan_domain.js – 静态入口的房主域名输入 =====
document.write(`
    <div id="lanDomainEntryOverlay">
        <form id="lanDomainEntryForm" class="lan-domain-card">
            <div class="lan-domain-kicker">进入房主服务器</div>
            <h2>局域网联机</h2>
            <p>输入同一局域网内房主提供的 IP 或短联机码。</p>
            <label for="lanDomainEntryInput">房主 IP / 联机码</label>
            <input id="lanDomainEntryInput" type="text"
                   autocomplete="off" spellcheck="false"
                   placeholder="例如 L2abc123 或 192.168.1.100">
            <div id="lanDomainEntryMessage" class="lan-domain-message"></div>
            <div class="lan-domain-actions">
                <button id="lanDomainEntryCancel" class="lan-secondary-btn" type="button">返回大厅</button>
                <button id="lanDomainEntrySubmit" class="lan-primary-btn" type="submit">进入游戏</button>
            </div>
        </form>
    </div>
`);
