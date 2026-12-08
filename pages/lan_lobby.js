// ===== pages/lan_lobby.js – 局域网多人房间与团队 HUD =====
document.write(`
    <div id="lanLobbyOverlay">
        <div class="lan-panel">
            <div class="lan-topbar">
                <button id="lanBackBtn" class="lan-back-btn">← 返回大厅</button>
                <div>
                    <div class="lan-title">局 域 网 团 队 战</div>
                    <div id="lanLobbySubtitle" class="lan-subtitle">蓝队 vs 红队 · 每队最多 5 人</div>
                </div>
                <div id="lanConnectionState" class="lan-connection">未连接</div>
            </div>

            <div id="lanEntrySection" class="lan-entry">
                <button id="lanCreateBtn" class="lan-primary-btn">创建房间</button>
                <div class="lan-join-row">
                    <input id="lanRoomCodeInput" maxlength="5" placeholder="输入 5 位房间码"
                           autocomplete="off" spellcheck="false">
                    <button id="lanJoinBtn" class="lan-secondary-btn">加入房间</button>
                </div>
                <div id="lanServerHint" class="lan-server-hint">
                    正在准备局域网连接…
                </div>
            </div>

            <div id="lanRoomSection" class="lan-room" style="display:none;">
                <div class="lan-room-head">
                    <div>房间码 <strong id="lanRoomCode">-----</strong></div>
                    <div id="lanRoomMap" class="lan-room-map">
                        <span class="lan-room-map-label">地图</span>
                        <div class="lan-room-select-wrap">
                            <select id="lanRoomMapSelect" class="lan-room-select" aria-label="选择房间地图">
                                <option value="battlefield">战场</option>
                                <option value="desert">沙漠</option>
                                <option value="indoor_complex">设备间</option>
                                <option value="medieval_manor">庄园</option>
                            </select>
                        </div>
                    </div>
                    <div id="lanRoomMode" class="lan-room-mode">
                        <span class="lan-room-map-label">模式</span>
                        <div class="lan-room-select-wrap">
                            <select id="lanRoomModeSelect" class="lan-room-select" aria-label="选择房间模式">
                                <option value="team">团队作战</option>
                                <option value="survival">生存模式</option>
                            </select>
                        </div>
                    </div>
                    <div id="lanRoomPing">延迟：-</div>
                </div>

                <div id="lanShareInvite" class="lan-share-invite" style="display:none;">
                    <div class="lan-share-copy">
                        <strong>局域网联机码</strong>
                        <small>网页玩家输入此联机码或房主 IP，进入本大厅后再输入房间码。</small>
                    </div>
                    <div class="lan-share-row">
                        <input id="lanInviteDomain" type="text" readonly
                               placeholder="正在生成联机码…">
                        <button id="lanCopyInviteBtn" class="lan-primary-btn" type="button">复制联机码</button>
                    </div>
                    <div id="lanAlternateUrls" class="lan-share-alternate"></div>
                    <div class="lan-share-divider"></div>
                    <div class="lan-share-copy">
                        <strong>远程联机域名</strong>
                        <small>启动 Sakura 等内网穿透后，填写域名或“域名:端口”。</small>
                    </div>
                    <div class="lan-share-row">
                        <input id="lanRemoteDomainInput" type="text"
                               autocomplete="url" spellcheck="false"
                               placeholder="例如 frp-way.com:30598">
                        <button id="lanSaveRemoteDomainBtn" class="lan-secondary-btn" type="button">保存域名</button>
                    </div>
                    <div class="lan-share-row lan-remote-copy-row">
                        <input id="lanRemoteDomain" type="text" readonly
                               placeholder="尚未填写远程联机域名">
                        <button id="lanCopyRemoteDomainBtn" class="lan-primary-btn" type="button">复制远程域名</button>
                    </div>
                    <div id="lanRemoteDomainHint" class="lan-share-alternate"></div>
                </div>

                <div class="lan-teams">
                    <div class="lan-team blue">
                        <div class="lan-team-title">
                            <span>蓝 队</span>
                            <span id="lanBlueCount">0 / 5</span>
                        </div>
                        <div id="lanBlueList" class="lan-player-list"></div>
                    </div>
                    <div id="lanVersus" class="lan-versus">VS</div>
                    <div class="lan-team red">
                        <div class="lan-team-title">
                            <span>红 队</span>
                            <span id="lanRedCount">0 / 5</span>
                        </div>
                        <div id="lanRedList" class="lan-player-list"></div>
                    </div>
                </div>

                <div class="lan-actions">
                    <button id="lanSwitchBlue" class="lan-secondary-btn">加入蓝队</button>
                    <button id="lanSwitchRed" class="lan-secondary-btn">加入红队</button>
                    <button id="lanRoomVoiceBtn" class="lan-voice-toggle" type="button"
                            aria-pressed="false" title="开启麦克风">
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"/>
                            <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>
                        </svg>
                        <span id="lanRoomVoiceText">语音关闭</span>
                    </button>
                    <button id="lanReadyBtn" class="lan-primary-btn">准 备</button>
                    <button id="lanStartBtn" class="lan-primary-btn" style="display:none;">开始比赛</button>
                    <button id="lanLeaveRoomBtn" class="lan-danger-btn">离开房间</button>
                </div>
                <div id="lanRoomMessage" class="lan-room-message"></div>
            </div>
        </div>
    </div>

    <div id="lanIdentityOverlay">
        <form id="lanIdentityForm" class="lan-identity-card">
            <div class="lan-identity-kicker">
                房间邀请 · <strong id="lanIdentityRoomCode">-----</strong>
            </div>
            <h2>先设置游戏 ID</h2>
            <p>队友会在房间、战绩和观战界面中看到这个名字。</p>
            <label for="lanIdentityInput">游戏 ID</label>
            <input id="lanIdentityInput" type="text" maxlength="20"
                   autocomplete="off" spellcheck="false"
                   placeholder="输入你的游戏 ID">
            <div id="lanIdentityError" class="lan-identity-error"></div>
            <div class="lan-identity-actions">
                <button id="lanIdentityCancelBtn" class="lan-secondary-btn" type="button">暂不加入</button>
                <button id="lanIdentitySubmitBtn" class="lan-primary-btn" type="submit">使用此 ID 并加入</button>
            </div>
        </form>
    </div>

    <div id="lanMatchHud" style="display:none;">
        <div class="lan-score-side blue">
            <span>蓝队</span>
            <strong id="lanBlueScore">0</strong>
            <small id="lanBlueAlive">存活 0</small>
        </div>
        <div class="lan-round-box">
            <div id="lanRoundTimer">准备 5.0s</div>
            <div id="lanRoundNumber">第 1 回合</div>
        </div>
        <div class="lan-score-side red">
            <span>红队</span>
            <strong id="lanRedScore">0</strong>
            <small id="lanRedAlive">存活 0</small>
        </div>
    </div>

    <div id="lanNotice"></div>

    <div id="lanVoiceHud" style="display:none;">
        <button id="lanGameVoiceBtn" class="lan-voice-toggle" type="button"
                aria-pressed="false" title="开启麦克风">
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Z"/>
                <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M9 21h6"/>
            </svg>
            <span id="lanGameVoiceText">语音关闭</span>
        </button>
        <div id="lanVoicePeers"></div>
    </div>
    <div id="lanVoiceAudio" aria-hidden="true"></div>

    <div id="lanScoreboard">
        <div class="lan-board-head">蓝队 <span id="lanBoardBlueScore">0</span> : <span id="lanBoardRedScore">0</span> 红队</div>
        <div class="lan-board-columns">
            <div>
                <h3>蓝 队</h3>
                <div id="lanBoardBlueList"></div>
            </div>
            <div>
                <h3>红 队</h3>
                <div id="lanBoardRedList"></div>
            </div>
        </div>
    </div>

    <div id="lanOutcomeOverlay" style="display:none;" aria-hidden="true">
        <div class="lan-outcome-panel">
            <div class="lan-outcome-emblem" aria-hidden="true"></div>
            <div class="lan-outcome-title"></div>
            <div class="lan-outcome-subtitle"></div>
        </div>
    </div>

    <div id="lanEndOverlay" style="display:none;">
        <div class="lan-end-card">
            <div class="lan-summary-kicker">对局总结</div>
            <div id="lanEndTitle">比赛结束</div>
            <div id="lanEndScore">0 : 0</div>
            <div id="lanSummaryList" class="lan-summary-list"></div>
            <button id="lanReturnRoomBtn">返回房间</button>
        </div>
    </div>
`);
