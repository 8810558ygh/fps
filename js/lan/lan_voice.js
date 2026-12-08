// ===== js/lan/lan_voice.js – 局域网 WebRTC 语音 =====
(function () {
    'use strict';

    const VOICE = {
        roomCode: '',
        joined: false,
        micEnabled: false,
        inGame: false,
        localStream: null,
        micTrack: null,
        silentAudioContext: null,
        silentTrack: null,
        audioContext: null,
        analyser: null,
        levelData: null,
        levelTimer: 0,
        speaking: false,
        participants: new Map(),
        peers: new Map(),
        pendingCandidates: new Map(),
        lastError: '',
    };

    const installedClient = !!(window.electronAPI && window.electronAPI.isElectron);
    const peerSupported = installedClient
        && typeof window.RTCPeerConnection === 'function';
    const micSupported = installedClient && !!(navigator.mediaDevices
        && typeof navigator.mediaDevices.getUserMedia === 'function');

    function byId(id) {
        return document.getElementById(id);
    }

    function notify(message, duration = 2200) {
        if (typeof window.lanNotify === 'function') {
            window.lanNotify(message, duration);
        }
    }

    function inLanRoom() {
        return typeof LAN !== 'undefined'
            && !!LAN.room
            && LANNET.connected;
    }

    function isOfferer(peerId) {
        return String(LAN.selfId || '') < String(peerId || '');
    }

    function sendSignal(targetId, signal) {
        if (!targetId || !signal) return false;
        return LANNET.send({
            type: 'voiceSignal',
            targetId,
            signal,
        });
    }

    function updateControls() {
        const supported = peerSupported && inLanRoom();
        const buttonState = !supported
            ? '语音不可用'
            : (!micSupported ? '仅可收听' : (VOICE.micEnabled ? '语音开启' : '语音关闭'));
        for (const [buttonId, textId] of [
            ['lanRoomVoiceBtn', 'lanRoomVoiceText'],
            ['lanGameVoiceBtn', 'lanGameVoiceText'],
        ]) {
            const button = byId(buttonId);
            const text = byId(textId);
            if (button) {
                button.style.display = installedClient ? '' : 'none';
                button.disabled = !supported || !micSupported;
                button.classList.toggle('voice-on', VOICE.micEnabled);
                button.classList.toggle('voice-speaking', VOICE.micEnabled && VOICE.speaking);
                button.setAttribute('aria-pressed', VOICE.micEnabled ? 'true' : 'false');
                button.title = !supported
                    ? '加入局域网房间后可使用语音'
                    : (!micSupported
                        ? '当前网页环境不能使用麦克风，请使用安装版'
                        : (VOICE.micEnabled ? '关闭麦克风' : '开启麦克风'));
            }
            if (text) text.textContent = buttonState;
        }
        const hud = byId('lanVoiceHud');
        if (hud) {
            hud.style.display = installedClient && VOICE.inGame && inLanRoom()
                ? 'flex'
                : 'none';
        }
    }

    function refreshRoster() {
        const room = typeof LAN !== 'undefined' ? LAN.room : null;
        if (!room || !Array.isArray(room.players)) return;
        for (const player of room.players) {
            const row = document.querySelector(
                `.lan-player-row[data-player-id="${CSS.escape(String(player.id || ''))}"]`
            );
            const badge = row?.querySelector('.lan-voice-seat');
            if (!badge || player.isAI) continue;
            const participant = player.id === LAN.selfId
                ? {
                    id: player.id,
                    micEnabled: VOICE.micEnabled,
                    speaking: VOICE.micEnabled && VOICE.speaking,
                }
                : VOICE.participants.get(player.id);
            badge.className = 'lan-voice-seat'
                + (participant?.micEnabled ? ' is-on' : '')
                + (participant?.speaking ? ' is-speaking' : '');
            badge.textContent = participant?.micEnabled
                ? (participant.speaking ? '正在说话' : '麦克风开启')
                : '麦克风关闭';
        }
    }

    function refreshPeers() {
        const container = byId('lanVoicePeers');
        if (!container) return;
        container.replaceChildren();
        for (const participant of VOICE.participants.values()) {
            const item = document.createElement('span');
            item.className = 'lan-voice-peer'
                + (participant.micEnabled ? ' is-on' : '')
                + (participant.speaking ? ' is-speaking' : '');
            item.textContent = participant.name || '队友';
            container.appendChild(item);
        }
        refreshRoster();
        updateControls();
    }

    function closePeer(peerId) {
        const entry = VOICE.peers.get(peerId);
        if (!entry) return;
        clearTimeout(entry.restartTimer);
        try { entry.pc.close(); } catch {}
        try { entry.audio.pause(); } catch {}
        if (entry.audio) {
            entry.audio.srcObject = null;
            entry.audio.remove();
        }
        VOICE.peers.delete(peerId);
        VOICE.pendingCandidates.delete(peerId);
    }

    function closeAllPeers() {
        for (const peerId of Array.from(VOICE.peers.keys())) closePeer(peerId);
    }

    function flushCandidates(entry) {
        if (!entry.remoteDescriptionSet) return;
        const candidates = entry.pendingCandidates.splice(0);
        for (const candidate of candidates) {
            entry.pc.addIceCandidate(candidate).catch(() => {});
        }
    }

    async function sendOffer(peerId, iceRestart = false) {
        const entry = ensurePeer(peerId);
        if (!entry || !isOfferer(peerId)) return;
        if (entry.makingOffer) {
            entry.offerAgain = true;
            entry.offerAgainIceRestart = entry.offerAgainIceRestart || iceRestart;
            return;
        }
        entry.makingOffer = true;
        try {
            const offer = await entry.pc.createOffer({ iceRestart: !!iceRestart });
            if (entry.pc.signalingState !== 'stable') return;
            await entry.pc.setLocalDescription(offer);
            sendSignal(peerId, { description: entry.pc.localDescription });
        } catch (error) {
            console.warn('[voice] 创建连接失败', peerId, error);
        } finally {
            entry.makingOffer = false;
            if (entry.offerAgain) {
                const restartAgain = !!entry.offerAgainIceRestart;
                entry.offerAgain = false;
                entry.offerAgainIceRestart = false;
                setTimeout(() => sendOffer(peerId, restartAgain), 80);
            }
        }
    }

    function scheduleOffer(peerId) {
        if (!isOfferer(peerId)) return;
        const entry = ensurePeer(peerId);
        if (!entry) return;
        clearTimeout(entry.offerTimer);
        entry.offerTimer = setTimeout(() => sendOffer(peerId), 0);
    }

    function getSilentTrack() {
        if (VOICE.silentTrack) return VOICE.silentTrack;
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return null;
        const context = new AudioContextClass();
        const destination = context.createMediaStreamDestination();
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        gain.gain.value = 0;
        oscillator.connect(gain);
        gain.connect(destination);
        oscillator.start();
        VOICE.silentAudioContext = context;
        VOICE.silentTrack = destination.stream.getAudioTracks()[0] || null;
        context.resume().catch(() => {});
        return VOICE.silentTrack;
    }

    function stopSilentTrack() {
        if (VOICE.silentTrack) VOICE.silentTrack.stop();
        VOICE.silentTrack = null;
        if (VOICE.silentAudioContext) {
            VOICE.silentAudioContext.close().catch(() => {});
            VOICE.silentAudioContext = null;
        }
    }

    function ensurePeer(peerId, createTransceiver = true) {
        if (!peerSupported || !peerId || peerId === LAN.selfId) return null;
        const existing = VOICE.peers.get(peerId);
        if (existing) return existing;

        const pc = new RTCPeerConnection({
            iceServers: [],
            bundlePolicy: 'max-bundle',
            rtcpMuxPolicy: 'require',
        });
        const audio = document.createElement('audio');
        audio.autoplay = true;
        audio.playsInline = true;
        audio.volume = 0.9;
        byId('lanVoiceAudio')?.appendChild(audio);

        const entry = {
            pc,
            transceiver: null,
            audio,
            pendingCandidates: [],
            remoteDescriptionSet: false,
            makingOffer: false,
            offerAgain: false,
            offerAgainIceRestart: false,
            offerTimer: 0,
            restartTimer: 0,
        };
        VOICE.peers.set(peerId, entry);

        if (createTransceiver) {
            entry.transceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
            const initialTrack = VOICE.micTrack && VOICE.micEnabled
                ? VOICE.micTrack
                : getSilentTrack();
            if (initialTrack) {
                entry.transceiver.sender.replaceTrack(initialTrack).catch(() => {});
            }
        }
        pc.onicecandidate = event => {
            if (!event.candidate) return;
            const candidate = typeof event.candidate.toJSON === 'function'
                ? event.candidate.toJSON()
                : event.candidate;
            sendSignal(peerId, { candidate });
        };
        pc.ontrack = event => {
            const stream = event.streams[0] || new MediaStream([event.track]);
            entry.audio.srcObject = stream;
            entry.audio.play().catch(() => {});
        };
        pc.onnegotiationneeded = () => scheduleOffer(peerId);
        pc.onconnectionstatechange = () => {
            const state = pc.connectionState;
            if (state === 'connected') {
                clearTimeout(entry.restartTimer);
                if (!VOICE.micEnabled) {
                    entry.transceiver?.sender.replaceTrack(null).catch(() => {});
                }
                return;
            }
            if (state !== 'failed' && state !== 'disconnected') return;
            clearTimeout(entry.restartTimer);
            entry.restartTimer = setTimeout(() => {
                if (!VOICE.peers.has(peerId)) return;
                if (isOfferer(peerId)) sendOffer(peerId, true);
                else sendSignal(peerId, { kind: 'restart' });
            }, state === 'failed' ? 300 : 1800);
        };
        return entry;
    }

    async function handleOffer(fromId, description) {
        if (isOfferer(fromId)) return;
        const entry = ensurePeer(fromId, false);
        if (!entry) return;
        const queued = VOICE.pendingCandidates.get(fromId) || [];
        VOICE.pendingCandidates.delete(fromId);
        entry.pendingCandidates.push(...queued);
        try {
            if (entry.pc.signalingState !== 'stable') {
                await entry.pc.setLocalDescription({ type: 'rollback' });
            }
            await entry.pc.setRemoteDescription(description);
            entry.remoteDescriptionSet = true;
            flushCandidates(entry);
            entry.transceiver = entry.pc.getTransceivers()
                .find(transceiver => transceiver.receiver?.track?.kind === 'audio')
                || entry.pc.getTransceivers()[0]
                || entry.pc.addTransceiver('audio', { direction: 'sendrecv' });
            entry.transceiver.direction = 'sendrecv';
            const initialTrack = VOICE.micTrack && VOICE.micEnabled
                ? VOICE.micTrack
                : getSilentTrack();
            if (initialTrack) {
                await entry.transceiver.sender.replaceTrack(initialTrack);
            }
            const answer = await entry.pc.createAnswer();
            await entry.pc.setLocalDescription(answer);
            sendSignal(fromId, { description: entry.pc.localDescription });
        } catch (error) {
            console.warn('[voice] 建立接收连接失败', fromId, error);
        }
    }

    async function handleAnswer(fromId, description) {
        const entry = VOICE.peers.get(fromId);
        if (!entry) return;
        try {
            await entry.pc.setRemoteDescription(description);
            entry.remoteDescriptionSet = true;
            flushCandidates(entry);
        } catch (error) {
            console.warn('[voice] 应用连接应答失败', fromId, error);
        }
    }

    async function handleCandidate(fromId, candidate) {
        const entry = VOICE.peers.get(fromId);
        if (!entry) {
            const queued = VOICE.pendingCandidates.get(fromId) || [];
            queued.push(candidate);
            VOICE.pendingCandidates.set(fromId, queued.slice(-40));
            return;
        }
        if (!entry.remoteDescriptionSet) {
            entry.pendingCandidates.push(candidate);
            return;
        }
        try {
            await entry.pc.addIceCandidate(candidate);
        } catch {}
    }

    function handleSignal(message) {
        const fromId = String(message.fromId || '');
        if (!fromId || !message.signal || typeof message.signal !== 'object') return;
        const signal = message.signal;
        if (signal.description) {
            if (signal.description.type === 'offer') {
                handleOffer(fromId, signal.description);
            } else if (signal.description.type === 'answer') {
                handleAnswer(fromId, signal.description);
            }
            return;
        }
        if (signal.candidate) {
            handleCandidate(fromId, signal.candidate);
            return;
        }
        if (signal.kind === 'restart' && isOfferer(fromId)) {
            sendOffer(fromId, true);
            return;
        }
    }

    function applyPresence(participants) {
        const next = new Map();
        for (const participant of Array.isArray(participants) ? participants : []) {
            const id = String(participant?.id || '');
            if (!id || id === LAN.selfId) continue;
            next.set(id, {
                id,
                name: String(participant.name || '队友'),
                team: participant.team === 'red' ? 'red' : 'blue',
                micEnabled: !!participant.micEnabled,
                speaking: !!participant.micEnabled && !!participant.speaking,
            });
        }
        VOICE.participants = next;
        for (const peerId of Array.from(VOICE.peers.keys())) {
            if (!next.has(peerId)) closePeer(peerId);
        }
        for (const peerId of next.keys()) {
            if (isOfferer(peerId)) {
                ensurePeer(peerId);
                scheduleOffer(peerId);
            }
        }
        refreshPeers();
    }

    function stopLevelMonitor() {
        clearInterval(VOICE.levelTimer);
        VOICE.levelTimer = 0;
        VOICE.speaking = false;
        VOICE.analyser = null;
        VOICE.levelData = null;
        if (VOICE.audioContext) {
            VOICE.audioContext.close().catch(() => {});
            VOICE.audioContext = null;
        }
    }

    function sendMicState() {
        if (!VOICE.joined) return;
        LANNET.send({
            type: 'voiceState',
            micEnabled: VOICE.micEnabled,
            speaking: VOICE.micEnabled && VOICE.speaking,
        });
    }

    function setSpeaking(speaking) {
        if (VOICE.speaking === speaking) return;
        VOICE.speaking = speaking;
        sendMicState();
        refreshRoster();
        updateControls();
    }

    function startLevelMonitor() {
        stopLevelMonitor();
        if (!VOICE.localStream) return;
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return;
        const context = new AudioContextClass();
        const source = context.createMediaStreamSource(VOICE.localStream);
        const analyser = context.createAnalyser();
        const silentGain = context.createGain();
        analyser.fftSize = 512;
        silentGain.gain.value = 0;
        source.connect(analyser);
        analyser.connect(silentGain);
        silentGain.connect(context.destination);
        VOICE.audioContext = context;
        VOICE.analyser = analyser;
        VOICE.levelData = new Uint8Array(analyser.fftSize);
        context.resume().catch(() => {});
        VOICE.levelTimer = setInterval(() => {
            if (!VOICE.analyser || !VOICE.levelData || !VOICE.micEnabled) return;
            VOICE.analyser.getByteTimeDomainData(VOICE.levelData);
            let sum = 0;
            for (const value of VOICE.levelData) {
                const normalized = (value - 128) / 128;
                sum += normalized * normalized;
            }
            const rms = Math.sqrt(sum / VOICE.levelData.length);
            setSpeaking(rms > 0.025);
        }, 120);
    }

    async function enableMic() {
        if (!micSupported || VOICE.micEnabled) return;
        try {
            if (!VOICE.localStream) {
                VOICE.localStream = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        channelCount: 1,
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true,
                    },
                    video: false,
                });
                VOICE.micTrack = VOICE.localStream.getAudioTracks()[0] || null;
                VOICE.micTrack?.addEventListener('ended', () => {
                    disableMic('麦克风已断开');
                }, { once: true });
            }
            if (!VOICE.micTrack) throw new Error('No microphone track');
            VOICE.micTrack.enabled = true;
            VOICE.micEnabled = true;
            for (const [peerId, entry] of VOICE.peers) {
                if (!entry.transceiver) continue;
                try {
                    await entry.transceiver.sender.replaceTrack(VOICE.micTrack);
                } catch {
                    sendSignal(peerId, { kind: 'restart' });
                }
            }
            startLevelMonitor();
            sendMicState();
            VOICE.lastError = '';
            refreshPeers();
            notify('麦克风已开启', 1400);
        } catch (error) {
            VOICE.lastError = error?.name || 'MicrophoneError';
            const message = error?.name === 'NotAllowedError'
                ? '未获得麦克风权限'
                : (error?.name === 'NotFoundError' ? '没有检测到麦克风' : '麦克风开启失败');
            notify(message, 2600);
            disableMic('', false);
        }
    }

    function disableMic(message = '麦克风已关闭', shouldNotify = true) {
        VOICE.micEnabled = false;
        VOICE.speaking = false;
        stopLevelMonitor();
        if (VOICE.micTrack) VOICE.micTrack.enabled = false;
        for (const entry of VOICE.peers.values()) {
            entry.transceiver?.sender.replaceTrack(null).catch(() => {});
        }
        sendMicState();
        refreshPeers();
        if (message && shouldNotify) notify(message, 1400);
    }

    async function toggleMic() {
        if (!installedClient) return;
        if (!inLanRoom()) {
            notify('请先加入局域网房间', 1800);
            updateControls();
            return;
        }
        joinChannel();
        if (!micSupported) {
            notify('当前网页不能使用麦克风，请使用安装版', 3000);
            return;
        }
        if (VOICE.micEnabled) disableMic();
        else await enableMic();
    }

    function joinChannel() {
        if (!inLanRoom() || VOICE.joined || !peerSupported) {
            updateControls();
            return;
        }
        VOICE.joined = true;
        LANNET.send({ type: 'voiceJoin' });
        sendMicState();
        updateControls();
    }

    function disconnectChannel(keepMic = false) {
        if (VOICE.joined) LANNET.send({ type: 'voiceLeave' });
        VOICE.joined = false;
        closeAllPeers();
        VOICE.pendingCandidates.clear();
        VOICE.participants.clear();
        if (!keepMic) {
            VOICE.micEnabled = false;
            VOICE.speaking = false;
            stopLevelMonitor();
            if (VOICE.micTrack) VOICE.micTrack.enabled = false;
            if (VOICE.localStream) {
                for (const track of VOICE.localStream.getTracks()) track.stop();
            }
            VOICE.localStream = null;
            VOICE.micTrack = null;
            stopSilentTrack();
        }
        refreshPeers();
        updateControls();
    }

    function syncRoom(room) {
        if (!installedClient) {
            VOICE.roomCode = room?.code || '';
            VOICE.inGame = !!room && room.phase !== 'lobby';
            updateControls();
            return;
        }
        if (!room || !room.code) {
            disconnectChannel(false);
            VOICE.roomCode = '';
            VOICE.inGame = false;
            updateControls();
            return;
        }
        if (VOICE.roomCode && VOICE.roomCode !== room.code) {
            disconnectChannel(false);
        }
        VOICE.roomCode = room.code;
        VOICE.inGame = room.phase !== 'lobby';
        joinChannel();
        refreshRoster();
        updateControls();
    }

    function stop() {
        disconnectChannel(false);
        VOICE.roomCode = '';
        VOICE.inGame = false;
        updateControls();
    }

    function handleMessage(message) {
        if (!installedClient) return false;
        if (!message || typeof message.type !== 'string') return false;
        if (message.type === 'voicePresence') {
            applyPresence(message.participants);
            return true;
        }
        if (message.type === 'voiceSignal') {
            handleSignal(message);
            return true;
        }
        if (message.type === 'matchStart') {
            VOICE.inGame = true;
            updateControls();
            return false;
        }
        if (message.type === 'returnedToLobby' || message.type === 'hostLeft') {
            VOICE.inGame = false;
            updateControls();
            if (message.type === 'hostLeft') stop();
            return false;
        }
        return false;
    }

    function getState() {
        return {
            roomCode: VOICE.roomCode,
            joined: VOICE.joined,
            micEnabled: VOICE.micEnabled,
            speaking: VOICE.speaking,
            participants: Array.from(VOICE.participants.values()),
            peers: Array.from(VOICE.peers.entries()).map(([id, entry]) => ({
                id,
                connectionState: entry.pc.connectionState,
                signalingState: entry.pc.signalingState,
                sendingTrack: !!entry.transceiver?.sender.track,
                sendingTrackState: entry.transceiver?.sender.track?.readyState || '',
                sendingTrackEnabled: !!entry.transceiver?.sender.track?.enabled,
                transceiverDirection: entry.transceiver?.direction || '',
                currentDirection: entry.transceiver?.currentDirection || '',
                transceiverMid: entry.transceiver?.mid || '',
                transceivers: entry.pc.getTransceivers().map(transceiver => ({
                    mid: transceiver.mid,
                    direction: transceiver.direction,
                    currentDirection: transceiver.currentDirection,
                    hasSenderTrack: !!transceiver.sender.track,
                    hasReceiverTrack: !!transceiver.receiver.track,
                })),
                remoteTrack: !!entry.audio.srcObject,
            })),
        };
    }

    async function getPeerStats() {
        const result = {};
        for (const [peerId, entry] of VOICE.peers) {
            const stats = await entry.pc.getStats();
            let inboundBytes = 0;
            let outboundBytes = 0;
            let audioLevel = 0;
            stats.forEach(report => {
                if (report.type === 'inbound-rtp' && report.kind === 'audio') {
                    inboundBytes += Number(report.bytesReceived) || 0;
                    audioLevel = Math.max(audioLevel, Number(report.audioLevel) || 0);
                }
                if (report.type === 'outbound-rtp' && report.kind === 'audio') {
                    outboundBytes += Number(report.bytesSent) || 0;
                }
            });
            result[peerId] = { inboundBytes, outboundBytes, audioLevel };
        }
        return result;
    }

    byId('lanRoomVoiceBtn')?.addEventListener('click', event => {
        event.preventDefault();
        toggleMic();
    });
    byId('lanGameVoiceBtn')?.addEventListener('click', event => {
        event.preventDefault();
        toggleMic();
    });
    window.addEventListener('lan-connection-lost', () => {
        disconnectChannel(true);
    });
    window.addEventListener('pagehide', stop);

    window.LAN_VOICE_toggleMic = toggleMic;
    window.LAN_VOICE_syncRoom = syncRoom;
    window.LAN_VOICE_refreshRoster = refreshRoster;
    window.LAN_VOICE_handleMessage = handleMessage;
    window.LAN_VOICE_stop = stop;
    window.LAN_VOICE_getState = getState;
    window.LAN_VOICE_getPeerStats = getPeerStats;
    updateControls();
})();
