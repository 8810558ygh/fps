// ===== js/projectiles_shared.js – 投掷物共享常量 / 几何体 / 材质 / mesh 工厂 =====
// 从 game_projectiles.js 拆出，不改变任何对外接口

// ============================================================
// 投掷物注册表（被 chat.js / game.js 等多处引用）
// ============================================================
const activeSmokes = [];
const activeFlashes = [];

const SMOKE_PROJ_RADIUS = 0.09;
const SMOKE_PROJ_HALF_H = 0.12;

// Swept-sphere test against the same AABB colliders used by map generation.
// This catches thin walls even when a projectile crosses the whole wall
// between two physics frames.
function sweepProjectileWorld(prev, next, radius) {
    if (typeof colliders === 'undefined' || !Array.isArray(colliders)) return null;
    if (!prev || !next) return null;

    const r = Math.max(0, Number(radius) || 0);
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const eps = 1e-7;
    let bestT = Infinity;
    let bestNx = 0;
    let bestNy = 0;
    let bestNz = 0;
    let hasHit = false;

    for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        if (!c
            || !Number.isFinite(c.x0) || !Number.isFinite(c.x1)
            || !Number.isFinite(c.z0) || !Number.isFinite(c.z1)
            || !Number.isFinite(c.top)) {
            continue;
        }

        const x0 = Math.min(c.x0, c.x1) - r;
        const x1 = Math.max(c.x0, c.x1) + r;
        const z0 = Math.min(c.z0, c.z1) - r;
        const z1 = Math.max(c.z0, c.z1) + r;
        const bottomValue = Number.isFinite(c.bottom) ? c.bottom : 0;
        const y0 = Math.min(bottomValue, c.top) - r;
        const y1 = Math.max(bottomValue, c.top) + r;

        // Broad phase for the segment. This keeps the full sweep cheap enough
        // to run for both prediction and live projectile correction.
        if (Math.max(prev.x, next.x) < x0
            || Math.min(prev.x, next.x) > x1
            || Math.max(prev.y, next.y) < y0
            || Math.min(prev.y, next.y) > y1
            || Math.max(prev.z, next.z) < z0
            || Math.min(prev.z, next.z) > z1) {
            continue;
        }

        let tEnter = -Infinity;
        let tExit = Infinity;
        let enterAxis = -1;
        let enterSign = 0;
        let valid = true;

        for (let axisIndex = 0; axisIndex < 3; axisIndex++) {
            let p, d, min, max;
            if (axisIndex === 0) {
                p = prev.x; d = dx; min = x0; max = x1;
            } else if (axisIndex === 1) {
                p = prev.y; d = dy; min = y0; max = y1;
            } else {
                p = prev.z; d = dz; min = z0; max = z1;
            }

            if (Math.abs(d) <= eps) {
                if (p < min || p > max) {
                    valid = false;
                    break;
                }
                continue;
            }

            let near = (min - p) / d;
            let far = (max - p) / d;
            let sign = -1;
            if (near > far) {
                const tmp = near;
                near = far;
                far = tmp;
                sign = 1;
            }
            if (near > tEnter) {
                tEnter = near;
                enterAxis = axisIndex;
                enterSign = sign;
            }
            if (far < tExit) tExit = far;
            if (tEnter > tExit) {
                valid = false;
                break;
            }
        }
        if (!valid || tExit < 0 || tEnter > 1) continue;

        let t = 0;
        let nx = 0, ny = 0, nz = 0;
        if (tEnter >= 0 && enterAxis >= 0) {
            t = Math.max(0, tEnter);
            if (enterAxis === 0) nx = enterSign;
            else if (enterAxis === 1) ny = enterSign;
            else nz = enterSign;
        } else {
            // The previous position was already inside the expanded box.
            // Push out along the nearest face, unless the projectile is already
            // moving away from it.
            const distances = [
                prev.x - x0, x1 - prev.x,
                prev.y - y0, y1 - prev.y,
                prev.z - z0, z1 - prev.z,
            ];
            let face = 0;
            for (let j = 1; j < distances.length; j++) {
                if (distances[j] < distances[face]) face = j;
            }
            if (face === 0) nx = -1;
            else if (face === 1) nx = 1;
            else if (face === 2) ny = -1;
            else if (face === 3) ny = 1;
            else if (face === 4) nz = -1;
            else nz = 1;

            if (dx * nx + dy * ny + dz * nz >= 0) continue;
        }

        if (t < bestT) {
            bestT = t;
            bestNx = nx;
            bestNy = ny;
            bestNz = nz;
            hasHit = true;
        }
    }

    if (!hasHit || !Number.isFinite(bestT)) return null;
    return {
        t: bestT,
        x: prev.x + dx * bestT,
        y: prev.y + dy * bestT,
        z: prev.z + dz * bestT,
        nx: bestNx,
        ny: bestNy,
        nz: bestNz,
    };
}

function resolveProjectileWorld(s) {
    if (!s || !s.body) return false;

    const body = s.body;
    if (!Number.isFinite(s._sweepPrevX)
        || !Number.isFinite(s._sweepPrevY)
        || !Number.isFinite(s._sweepPrevZ)) {
        s._sweepPrevX = body.position.x;
        s._sweepPrevY = body.position.y;
        s._sweepPrevZ = body.position.z;
        return false;
    }

    if (!s._sweepPrev) s._sweepPrev = { x: 0, y: 0, z: 0 };
    const prev = s._sweepPrev;
    prev.x = s._sweepPrevX;
    prev.y = s._sweepPrevY;
    prev.z = s._sweepPrevZ;
    const hit = sweepProjectileWorld(prev, body.position, SMOKE_PROJ_RADIUS);
    if (hit) {
        const EPS = 0.001;
        body.position.set(
            hit.x + hit.nx * EPS,
            hit.y + hit.ny * EPS,
            hit.z + hit.nz * EPS
        );

        const vn = body.velocity.x * hit.nx
            + body.velocity.y * hit.ny
            + body.velocity.z * hit.nz;
        if (vn < 0) {
            const restitution = 0.35;
            const tangentRetain = 0.55;
            const vx = body.velocity.x - (1 + restitution) * vn * hit.nx;
            const vy = body.velocity.y - (1 + restitution) * vn * hit.ny;
            const vz = body.velocity.z - (1 + restitution) * vn * hit.nz;
            const normalSpeed = vx * hit.nx + vy * hit.ny + vz * hit.nz;
            body.velocity.set(
                hit.nx * normalSpeed
                    + (vx - hit.nx * normalSpeed) * tangentRetain,
                hit.ny * normalSpeed
                    + (vy - hit.ny * normalSpeed) * tangentRetain,
                hit.nz * normalSpeed
                    + (vz - hit.nz * normalSpeed) * tangentRetain
            );
        }
        body.wakeUp();
    }

    s._sweepPrevX = body.position.x;
    s._sweepPrevY = body.position.y;
    s._sweepPrevZ = body.position.z;
    return !!hit;
}

window.PROJECTILE_SWEEP_WORLD = sweepProjectileWorld;
window.resolveProjectileWorld = resolveProjectileWorld;

// ============================================================
// 投掷物几何体 / 材质共享
// ============================================================
const _projBodyGeo = new THREE.CylinderGeometry(
    SMOKE_PROJ_RADIUS, SMOKE_PROJ_RADIUS, SMOKE_PROJ_HALF_H * 2, 14
);
const _projCapGeo = new THREE.CylinderGeometry(
    SMOKE_PROJ_RADIUS + 0.01, SMOKE_PROJ_RADIUS + 0.01, 0.03, 14
);
const _projBandGeo = new THREE.CylinderGeometry(
    SMOKE_PROJ_RADIUS + 0.005, SMOKE_PROJ_RADIUS + 0.005, 0.045, 14
);

let _projMats = null;
function _ensureProjectileMaterials() {
    if (_projMats) return _projMats;
    const smokeMain = SMOKE_MAT.clone();
    smokeMain.emissiveIntensity = 0.7;
    const flashMain = FLASH_MAT.clone();
    flashMain.emissiveIntensity = 0.7;
    _projMats = {
        smokeMain,
        flashMain,
        smokeBand: SMOKE_BAND_MAT,
        flashBand: FLASH_BAND_MAT,
        smokeCap:  SMOKE_CAP_MAT,
        flashCap:  FLASH_CAP_MAT,
    };
    return _projMats;
}

// ============================================================
// 投掷物 mesh 工厂
// ============================================================
function createThrownProjectileMesh(kind) {
    const M = _ensureProjectileMaterials();
    const isFlash = (kind === 'flash');

    const mainMat = isFlash ? M.flashMain : M.smokeMain;
    const bandMat = isFlash ? M.flashBand : M.smokeBand;
    const capMat  = isFlash ? M.flashCap  : M.smokeCap;

    const mesh = new THREE.Mesh(_projBodyGeo, mainMat);
    mesh.castShadow = true;

    const capTop = new THREE.Mesh(_projCapGeo, capMat);
    capTop.position.y = SMOKE_PROJ_HALF_H + 0.015;
    mesh.add(capTop);

    const capBot = new THREE.Mesh(_projCapGeo, capMat);
    capBot.position.y = -SMOKE_PROJ_HALF_H - 0.015;
    mesh.add(capBot);

    const band = new THREE.Mesh(_projBandGeo, bandMat);
    mesh.add(band);

    return mesh;
}

// ============================================================
// 共享临时四元数（供 updateSmokes / updateFlashes 使用）
// ============================================================
const _projQuat = new THREE.Quaternion();

// ============================================================
// ★ 投掷物地形碰撞修正（仅对房主/单机生效）
//   如果投掷物掉到沙子高度以下，强行拉回表面并反弹
// ============================================================
function resolveProjectileTerrain(s) {
    if (typeof window.terrainHeightFn !== 'function') return;
    if (!s.body) return;
    
    // 罐子的半径大概 0.09，为了安全给 0.12 的容差
    const RADIUS = 0.12; 
    
    // 获取当前 x,z 坐标处的沙丘高度
    const terrY = window.terrainHeightFn(s.body.position.x, s.body.position.z);
    const targetY = terrY + RADIUS;
    
    // 如果低于地形高度，强行拉回表面
    if (s.body.position.y < targetY) {
        s.body.position.y = targetY;
        
        // 如果正在下坠，给一个反弹
        if (s.body.velocity.y < 0) {
            const bounce = 0.35; // 弹力系数（0~1）
            s.body.velocity.y = -s.body.velocity.y * bounce;
            
            // 增加地面摩擦
            s.body.velocity.x *= 0.60;
            s.body.velocity.z *= 0.60;
            
            // 速度极小时直接静止，防止在斜坡上无限抖动
            if (s.body.velocity.y < 0.5) {
                s.body.velocity.y = 0;
            }
        }
    }
}
