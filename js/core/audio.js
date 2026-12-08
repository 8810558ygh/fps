// ===== js/audio.js – 程序化音效（支持空间音频输出） =====
let AC = null;
let noiseBuf = null;
let killConfirmBus = null;
const masterGain = {};
const masterPan = { 1: -0.6, 2: 0.6 };

function audio() {
    if (!AC) {
        AC = new (window.AudioContext || window.webkitAudioContext)();
        [1, 2].forEach(id => {
            const g = AC.createGain();
            g.gain.value = 0.9;
            const p = AC.createStereoPanner();
            p.pan.value = masterPan[id];
            g.connect(p);
            p.connect(AC.destination);
            masterGain[id] = g;
        });
        killConfirmBus = AC.createGain();
        killConfirmBus.gain.value = 0.82;
        const limiter = AC.createDynamicsCompressor();
        limiter.threshold.value = -16;
        limiter.knee.value = 8;
        limiter.ratio.value = 5;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.12;
        killConfirmBus.connect(limiter);
        limiter.connect(AC.destination);
        noiseBuf = AC.createBuffer(1, AC.sampleRate * 0.3, AC.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (AC.state === 'suspended') AC.resume();
    return AC;
}

// ★ 核心：解析输出目标
//   dest 可以是：
//     · 数字 1 / 2 → 输出到对应的 masterGain（旧行为）
//     · 音频节点   → 直接输出到该节点（空间音频）
//     · undefined  → 默认 masterGain[1]
function _resolveAudioDest(dest) {
    if (typeof dest === 'number') return masterGain[dest] || masterGain[1];
    if (dest && typeof dest.connect === 'function') return dest;
    return masterGain[1];
}

function env(g, t, peak, dur) {
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
}

// ---- 四种武器射击音效 ----
function sShootRifle(dest) {
    const ac = audio(), t = ac.currentTime;
    const dst = _resolveAudioDest(dest);

    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1800;
    f.Q.value = 0.7;
    const g = ac.createGain();
    env(g, t, 0.5, 0.12);
    src.connect(f); f.connect(g); g.connect(dst);
    src.start(t); src.stop(t + 0.13);

    const o = ac.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(60, t + 0.07);
    const g2 = ac.createGain();
    env(g2, t, 0.2, 0.08);
    o.connect(g2); g2.connect(dst);
    o.start(t); o.stop(t + 0.08);
}

function sShootRevolver(dest) {
    const ac = audio(), t = ac.currentTime;
    const dst = _resolveAudioDest(dest);

    const bus = ac.createGain();
    bus.gain.value = 0.92;
    bus.connect(dst);

    function noiseBurst(type, fromHz, toHz, q, peak, duration, delay = 0) {
        const start = t + delay;
        const src = ac.createBufferSource();
        src.buffer = noiseBuf;
        const filter = ac.createBiquadFilter();
        filter.type = type;
        filter.frequency.setValueAtTime(fromHz, start);
        filter.frequency.exponentialRampToValueAtTime(toHz, start + duration);
        filter.Q.value = q;
        const gain = ac.createGain();
        env(gain, start, peak, duration);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(bus);
        src.start(start);
        src.stop(start + duration + 0.02);
    }

    function tone(type, fromHz, toHz, peak, duration, delay = 0) {
        const start = t + delay;
        const osc = ac.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(fromHz, start);
        osc.frequency.exponentialRampToValueAtTime(toHz, start + duration);
        const gain = ac.createGain();
        env(gain, start, peak, duration);
        osc.connect(gain);
        gain.connect(bus);
        osc.start(start);
        osc.stop(start + duration + 0.02);
    }

    // 第一声：清脆、短促的枪口爆响，不用长低频铺底。
    noiseBurst('bandpass', 2900, 1050, 0.72, 0.78, 0.095);
    noiseBurst('highpass', 4300, 2300, 0.42, 0.40, 0.038);
    noiseBurst('lowpass', 1500, 560, 0.68, 0.40, 0.07, 0.004);

    // 枪体冲击只负责“砰”的力度，衰减更快、音高更高。
    tone('triangle', 205, 76, 0.50, 0.085);
    tone('sine', 112, 58, 0.16, 0.13, 0.006);

    // 第二下：短促反射声，形成左轮干净利落的“砰、砰”。
    noiseBurst('bandpass', 920, 380, 0.82, 0.20, 0.055, 0.066);

    // 左轮特有的短促金属共鸣，压低到辅助层。
    tone('sine', 1580, 1180, 0.022, 0.075, 0.016);
    tone('sine', 2100, 1660, 0.013, 0.055, 0.022);

    // 转轮/击锤的轻微机械声。
    noiseBurst('highpass', 4300, 3200, 0.8, 0.065, 0.026, 0.052);

    // 只保留很短的中低频尾音，避免再次变成低沉的轰声。
    noiseBurst('lowpass', 460, 220, 0.75, 0.075, 0.115, 0.055);
}

function sShootSniper(dest) {
    const ac = audio(), t = ac.currentTime;
    const dst = _resolveAudioDest(dest);

    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 3000;
    f.Q.value = 0.4;
    const g = ac.createGain();
    env(g, t, 0.85, 0.25);
    src.connect(f); f.connect(g); g.connect(dst);
    src.start(t); src.stop(t + 0.26);

    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(80, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 0.3);
    const g2 = ac.createGain();
    env(g2, t, 0.4, 0.3);
    o.connect(g2); g2.connect(dst);
    o.start(t); o.stop(t + 0.31);
}

function sShootShotgun(dest) {
    const ac = audio(), t = ac.currentTime;
    const dst = _resolveAudioDest(dest);

    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 700;
    f.Q.value = 1.2;
    const g = ac.createGain();
    env(g, t, 0.45, 0.18);
    src.connect(f); f.connect(g); g.connect(dst);
    src.start(t); src.stop(t + 0.19);

    for (let i = 0; i < 3; i++) {
        const o = ac.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = 150 + Math.random() * 200;
        const g2 = ac.createGain();
        env(g2, t + i * 0.02, 0.08, 0.05);
        o.connect(g2); g2.connect(dst);
        o.start(t + i * 0.02);
        o.stop(t + i * 0.02 + 0.06);
    }
}

function sShootOdin(dest) {
    const ac = audio(), t = ac.currentTime;
    const dst = _resolveAudioDest(dest);

    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2000;
    f.Q.value = 1.5;
    const g = ac.createGain();
    env(g, t, 0.3, 0.05);
    src.connect(f); f.connect(g); g.connect(dst);
    src.start(t); src.stop(t + 0.06);

    const o = ac.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(200, t);
    o.frequency.exponentialRampToValueAtTime(100, t + 0.04);
    const g2 = ac.createGain();
    env(g2, t, 0.15, 0.04);
    o.connect(g2); g2.connect(dst);
    o.start(t); o.stop(t + 0.05);
}

function _meleeNoiseLayer(ac, dst, t, opts) {
    const startAt = t + opts.delay;
    const endAt = startAt + opts.duration;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.playbackRate.setValueAtTime(opts.rate, startAt);

    const filter = ac.createBiquadFilter();
    filter.type = opts.filterType || 'bandpass';
    filter.frequency.setValueAtTime(opts.from, startAt);
    filter.frequency.exponentialRampToValueAtTime(opts.to, startAt + opts.duration * 0.72);
    filter.Q.value = opts.q;

    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(opts.peak, startAt + opts.attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dst);
    src.start(startAt);
    src.stop(endAt + 0.01);
}

function _meleeToneLayer(ac, dst, t, opts) {
    const startAt = t + opts.delay;
    const osc = ac.createOscillator();
    osc.type = opts.type;
    osc.frequency.setValueAtTime(opts.from, startAt);
    osc.frequency.exponentialRampToValueAtTime(opts.to, startAt + opts.duration * 0.78);

    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(opts.peak, startAt + opts.attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + opts.duration);

    osc.connect(gain);
    gain.connect(dst);
    osc.start(startAt);
    osc.stop(startAt + opts.duration + 0.01);
}

// ★ 近战挥刀：刀风、空气尾音与刀身共振分层合成
function sMelee(destOrHeavy, isHeavy) {
    let dest = 1;
    if (typeof destOrHeavy === 'boolean') {
        isHeavy = destOrHeavy;
    } else {
        dest = destOrHeavy;
    }

    const ac = audio();
    const t = ac.currentTime;
    const dst = _resolveAudioDest(dest);
    const rate = 0.94 + Math.random() * 0.12;

    if (isHeavy) {
        _meleeNoiseLayer(ac, dst, t, {
            delay: 0.006, duration: 0.31, attack: 0.045, peak: 0.38,
            from: 260 * rate, to: 1900 * rate, q: 0.82, rate,
        });
        _meleeNoiseLayer(ac, dst, t, {
            delay: 0.018, duration: 0.24, attack: 0.022, peak: 0.05,
            from: 1050 * rate, to: 320 * rate, q: 0.68, rate,
        });
        _meleeToneLayer(ac, dst, t, {
            delay: 0.014, duration: 0.18, attack: 0.012, peak: 0.045,
            type: 'triangle', from: 880 * rate, to: 230 * rate,
        });
        _meleeToneLayer(ac, dst, t, {
            delay: 0.02, duration: 0.20, attack: 0.014, peak: 0.06,
            type: 'sine', from: 122, to: 50,
        });
    } else {
        _meleeNoiseLayer(ac, dst, t, {
            delay: 0.004, duration: 0.16, attack: 0.016, peak: 0.28,
            from: 1050 * rate, to: 3600 * rate, q: 1.08, rate,
        });
        _meleeNoiseLayer(ac, dst, t, {
            delay: 0.012, duration: 0.12, attack: 0.008, peak: 0.055,
            from: 3900 * rate, to: 1650 * rate, q: 0.72, rate,
        });
        _meleeToneLayer(ac, dst, t, {
            delay: 0.01, duration: 0.095, attack: 0.006, peak: 0.035,
            type: 'sine', from: 2350 * rate, to: 920 * rate,
        });
    }
}

// ---- 其他音效 ----
function sHit(dest) {
    const ac = audio(), t = ac.currentTime;
    const dst = _resolveAudioDest(dest);
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.value = 1300;
    const g = ac.createGain();
    env(g, t, 0.3, 0.07);
    o.connect(g); g.connect(dst);
    o.start(t); o.stop(t + 0.08);
}

function sKill(dest) {
    const ac = audio(), t = ac.currentTime;
    const dst = _resolveAudioDest(dest);
    [880, 1320].forEach((fr, i) => {
        const o = ac.createOscillator();
        o.type = 'sine';
        o.frequency.value = fr;
        const g = ac.createGain();
        env(g, t + i * 0.07, 0.25, 0.12);
        o.connect(g); g.connect(dst);
        o.start(t + i * 0.07);
        o.stop(t + i * 0.07 + 0.13);
    });
}

function _killConfirmTone(ac, dst, start, duration, peak, type, from, to) {
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, start);
    if (to !== from) {
        osc.frequency.exponentialRampToValueAtTime(to, start + duration * 0.82);
    }
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(dst);
    osc.start(start);
    osc.stop(start + duration + 0.02);
}

function _scheduleKillConfirmCue(ac, dst, start, tier, headshot, weapon) {
    const safeTier = Math.max(1, Math.min(4, Number(tier) || 1));
    const melee = ['knife', 'katana', 'melee'].includes(String(weapon || ''));
    const shift = Math.pow(2, (safeTier - 1) / 24);
    const click = ac.createBufferSource();
    click.buffer = noiseBuf;
    const clickFilter = ac.createBiquadFilter();
    clickFilter.type = 'highpass';
    clickFilter.frequency.value = headshot ? 3600 : 2900;
    clickFilter.Q.value = 0.8;
    const clickGain = ac.createGain();
    clickGain.gain.setValueAtTime(headshot ? 0.09 : 0.065, start);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.032);
    click.connect(clickFilter);
    clickFilter.connect(clickGain);
    clickGain.connect(dst);
    click.start(start);
    click.stop(start + 0.035);

    _killConfirmTone(ac, dst, start, 0.075, safeTier >= 2 ? 0.07 : 0.052,
        'sine', 185 * shift, 72);

    if (melee) {
        _killConfirmTone(ac, dst, start + 0.006, 0.12, 0.09,
            'triangle', 2450 * shift, 1050 * shift);
        _killConfirmTone(ac, dst, start + 0.052, 0.095, 0.05,
            'sine', 1580 * shift, 790 * shift);
        return;
    }

    const notes = safeTier === 1
        ? [880, 1320]
        : safeTier === 2
            ? [1046, 1318, 1568]
            : safeTier === 3
                ? [1175, 1482, 1760]
                : [1318, 1568, 1976, 2349];

    notes.forEach((frequency, index) => {
        const noteStart = start + 0.036 + index * 0.033;
        _killConfirmTone(
            ac,
            dst,
            noteStart,
            0.09,
            index === 0 ? 0.085 : 0.062,
            index === 0 ? 'sine' : 'triangle',
            frequency * shift,
            frequency * shift * 1.018
        );
    });

    if (headshot) {
        _killConfirmTone(
            ac,
            dst,
            start + 0.074,
            0.095,
            0.048,
            'sine',
            2180 * shift,
            2460 * shift
        );
    }

    if (safeTier >= 2) {
        _killConfirmTone(
            ac,
            dst,
            start + 0.012,
            0.13,
            Math.min(0.065, 0.035 + safeTier * 0.006),
            'triangle',
            330 * shift,
            165 * shift
        );
    }
}

// 击杀确认音固定在屏幕中央，只给击杀者本人播放。
function sKillConfirm(options = {}) {
    const ac = audio();
    const dst = options.destination && typeof options.destination.connect === 'function'
        ? options.destination
        : killConfirmBus;
    if (!dst) return;

    const start = ac.currentTime + 0.008;
    const streak = Math.max(1, Math.min(5, Number(options.streak) || 1));
    const weapon = String(options.weapon || '');
    if (streak >= 5) {
        const cueGap = 0.16;
        for (let tier = 1; tier <= 4; tier++) {
            _scheduleKillConfirmCue(
                ac,
                dst,
                start + (tier - 1) * cueGap,
                tier,
                false,
                weapon
            );
        }
        return;
    }
    _scheduleKillConfirmCue(
        ac,
        dst,
        start,
        streak,
        !!options.headshot,
        weapon
    );
}

function sDeath(dest) {
    const ac = audio(), t = ac.currentTime;
    const dst = _resolveAudioDest(dest);
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(320, t);
    o.frequency.exponentialRampToValueAtTime(50, t + 0.5);
    const g = ac.createGain();
    env(g, t, 0.35, 0.5);
    o.connect(g); g.connect(dst);
    o.start(t); o.stop(t + 0.5);
}

function sReload(dest) {
    const ac = audio(), t = ac.currentTime;
    const dst = _resolveAudioDest(dest);
    [0, 0.16].forEach(dt => {
        const o = ac.createOscillator();
        o.type = 'square';
        o.frequency.value = 420;
        const g = ac.createGain();
        env(g, t + dt, 0.15, 0.04);
        o.connect(g); g.connect(dst);
        o.start(t + dt); o.stop(t + dt + 0.05);
    });
}

function sEmpty(dest) {
    const ac = audio(), t = ac.currentTime;
    const dst = _resolveAudioDest(dest);
    const o = ac.createOscillator();
    o.type = 'square';
    o.frequency.value = 240;
    const g = ac.createGain();
    env(g, t, 0.12, 0.04);
    o.connect(g); g.connect(dst);
    o.start(t); o.stop(t + 0.05);
}

function sPickup(dest) {
    const ac = audio(), t = ac.currentTime;
    const dst = _resolveAudioDest(dest);
    [520, 780].forEach((fr, i) => {
        const o = ac.createOscillator();
        o.type = 'sine';
        o.frequency.value = fr;
        const g = ac.createGain();
        env(g, t + i * 0.06, 0.2, 0.1);
        o.connect(g); g.connect(dst);
        o.start(t + i * 0.06);
        o.stop(t + i * 0.06 + 0.11);
    });
}

function sWin(dest) {
    const ac = audio(), t = ac.currentTime;
    const dst = _resolveAudioDest(dest);
    [523, 659, 784, 1047].forEach((fr, i) => {
        const o = ac.createOscillator();
        o.type = 'triangle';
        o.frequency.value = fr;
        const g = ac.createGain();
        env(g, t + i * 0.13, 0.3, 0.22);
        o.connect(g); g.connect(dst);
        o.start(t + i * 0.13);
        o.stop(t + i * 0.13 + 0.24);
    });
}

// ---- 脚步（空间化版本 · 高频提升版） ----
function sFootstep(dest) {
    const ac = audio();
    const t = ac.currentTime;
    const dst = _resolveAudioDest(dest);

    // 低频"咚"
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(130 + Math.random() * 30, t);
    o.frequency.exponentialRampToValueAtTime(50, t + 0.08);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.075, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    o.connect(g); g.connect(dst);
    o.start(t); o.stop(t + 0.11);

    // 高频"啪"：增益提升，衰减稍长，让脚步更清晰、定位更准
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2800;
    f.Q.value = 1.2;
    const g2 = ac.createGain();
    g2.gain.setValueAtTime(0.065, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(f); f.connect(g2); g2.connect(dst);
    src.start(t); src.stop(t + 0.06);
}

// 本地自己的脚步声（旧的调用入口，保留）
function sFootstepSelf() { sFootstep(1); }

// ---- 落地（空间化 · 冲击感加强版） ----
//   impactNorm 允许 > 1.0：
//     1.0  ≈ 平地跳到落
//     1.3  ≈ 从 2.5m 高台落下
//     1.8  ≈ 从 5m 高台落下
function sLanding(dest, impactNorm) {
    impactNorm = Math.max(0, impactNorm || 0);
    const ac = audio();
    const t = ac.currentTime;
    const dst = _resolveAudioDest(dest);

    // ★ 核心：冲击系数从 0.22 起步，最大 0.57
    const v = 0.22 + impactNorm * 0.22;

    // 低频"砰"：主冲击
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(70 + impactNorm * 40, t);
    o.frequency.exponentialRampToValueAtTime(28, t + 0.16);
    const g = ac.createGain();
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    o.connect(g); g.connect(dst);
    o.start(t); o.stop(t + 0.2);

    // 高频"沙"：鞋底/碎屑摩擦
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1600;
    f.Q.value = 0.9;
    const g2 = ac.createGain();
    g2.gain.setValueAtTime(v * 0.6, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    src.connect(f); f.connect(g2); g2.connect(dst);
    src.start(t); src.stop(t + 0.1);

    // ★ 中频"啪"瞬态：落地瞬间"踩实"的感觉
    const src2 = ac.createBufferSource();
    src2.buffer = noiseBuf;
    const f2 = ac.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.setValueAtTime(3000, t);
    f2.frequency.exponentialRampToValueAtTime(1800, t + 0.04);
    f2.Q.value = 1.5;
    const g3 = ac.createGain();
    g3.gain.setValueAtTime(v * 0.55, t);
    g3.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    src2.connect(f2); f2.connect(g3); g3.connect(dst);
    src2.start(t); src2.stop(t + 0.05);
}

// 本地自己的落地声（旧的调用入口，保留）
function sLandingSelf(impactNorm) { sLanding(1, impactNorm); }

// ============================================================
// ★ 已删除：sFootstepEnemy(volume, pan) / sLandingEnemy(volume, pan, impactNorm)
//
// 原因：
//   · 这两个函数只在"没有空间音频系统"的早期版本存在，
//     当时靠手算 volume/pan，再直接播到 masterGain[1]。
//   · 引入 sound.js 的 emitWorldSound / PannerNode 池之后，
//     所有远端脚步 / 落地都统一走 emitWorldSound(name, x, y, z, isSelf)，
//     内部自己做 HRTF 定位与距离衰减。
//   · 旧函数里 volume 只用于"是否早退"，pan 完全被忽略，
//     一旦被误调用会静默走错声道，因此直接移除。
//
// 如果你在别处看到了 sFootstepEnemy / sLandingEnemy 的调用，
// 请改成：
//   sFootstepEnemy(...)  →  emitWorldSound('footstep', x, y, z, false)
//   sLandingEnemy(...)   →  emitWorldSound('landing',  x, y, z, false, { impactNorm })
// ============================================================

// ---- 投掷物音效 ----
function sSmokeThrow(dest) {
    const ac = audio();
    const t = ac.currentTime;
    const dst = _resolveAudioDest(dest);

    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(2000, t);
    f.frequency.exponentialRampToValueAtTime(600, t + 0.15);
    f.Q.value = 1.5;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.15, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    src.connect(f); f.connect(g); g.connect(dst);
    src.start(t); src.stop(t + 0.2);

    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(600, t);
    o.frequency.exponentialRampToValueAtTime(180, t + 0.12);
    const g2 = ac.createGain();
    g2.gain.setValueAtTime(0.08, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    o.connect(g2); g2.connect(dst);
    o.start(t); o.stop(t + 0.15);
}

function sSmokePop(dest) {
    const ac = audio();
    const t = ac.currentTime;
    const dst = _resolveAudioDest(dest);

    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(200, t);
    f.frequency.exponentialRampToValueAtTime(1200, t + 0.4);
    f.Q.value = 0.8;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    src.connect(f); f.connect(g); g.connect(dst);
    src.start(t); src.stop(t + 0.65);

    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(180, t);
    o.frequency.exponentialRampToValueAtTime(60, t + 0.35);
    const g2 = ac.createGain();
    g2.gain.setValueAtTime(0.15, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    o.connect(g2); g2.connect(dst);
    o.start(t); o.stop(t + 0.55);
}

function sFlashThrow(dest) {
    const ac = audio();
    const t = ac.currentTime;
    const dst = _resolveAudioDest(dest);

    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(2400, t);
    f.frequency.exponentialRampToValueAtTime(700, t + 0.12);
    f.Q.value = 1.8;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    src.connect(f); f.connect(g); g.connect(dst);
    src.start(t); src.stop(t + 0.18);

    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(900, t);
    o.frequency.exponentialRampToValueAtTime(220, t + 0.1);
    const g2 = ac.createGain();
    g2.gain.setValueAtTime(0.07, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g2); g2.connect(dst);
    o.start(t); o.stop(t + 0.13);
}

function sFlashDetonate(dest) {
    const ac = audio();
    const t = ac.currentTime;
    const dst = _resolveAudioDest(dest);

    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(4000, t);
    f.frequency.exponentialRampToValueAtTime(1500, t + 0.08);
    f.Q.value = 0.9;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    src.connect(f); f.connect(g); g.connect(dst);
    src.start(t); src.stop(t + 0.28);

    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(4500, t);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.18);
    const g2 = ac.createGain();
    g2.gain.setValueAtTime(0.18, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    o.connect(g2); g2.connect(dst);
    o.start(t); o.stop(t + 0.24);

    const o2 = ac.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(160, t);
    o2.frequency.exponentialRampToValueAtTime(40, t + 0.3);
    const g3 = ac.createGain();
    g3.gain.setValueAtTime(0.22, t);
    g3.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o2.connect(g3); g3.connect(dst);
    o2.start(t); o2.stop(t + 0.4);
}

function sExplosion(dest) {
    const ac = audio();
    const t = ac.currentTime;
    const dst = _resolveAudioDest(dest);

    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 0.6);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    o.connect(g); g.connect(dst);
    o.start(t); o.stop(t + 0.8);

    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(2000, t);
    f.frequency.exponentialRampToValueAtTime(300, t + 0.5);
    f.Q.value = 1.2;
    const g2 = ac.createGain();
    g2.gain.setValueAtTime(0.4, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    src.connect(f); f.connect(g2); g2.connect(dst);
    src.start(t); src.stop(t + 0.7);

    const src2 = ac.createBufferSource();
    src2.buffer = noiseBuf;
    const f2 = ac.createBiquadFilter();
    f2.type = 'highpass';
    f2.frequency.value = 3000;
    const g3 = ac.createGain();
    g3.gain.setValueAtTime(0.2, t);
    g3.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    src2.connect(f2); f2.connect(g3); g3.connect(dst);
    src2.start(t); src2.stop(t + 0.3);
}
