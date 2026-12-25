// 步枪、机枪开镜：主世界只渲染一次，从主画面裁切镜片区域，
// 再单独绘制持枪模型，避免重复渲染整个场景。
const _scopeLens = {
    active: false,
    canvas: null,
    ctx: null,
    cssLeft: 0,
    cssTop: 0,
    cssSize: 0,
    sourceLeft: 0,
    sourceTop: 0,
    sourceSize: 0,
};

let _scopeVmScene = null;
let _scopeVmLightSignature = '';
let _scopeVmLightPairs = [];

const _scopeWorldCenter = new THREE.Vector3();
const _scopeWorldEdgeX = new THREE.Vector3();
const _scopeWorldEdgeY = new THREE.Vector3();
const _scopeNdcCenter = new THREE.Vector3();
const _scopeNdcEdgeX = new THREE.Vector3();
const _scopeNdcEdgeY = new THREE.Vector3();
const _scopeLightTarget = new THREE.Vector3();

// ============================================================
// 可选旧方案：第二摄像机画中画（PiP）
// ============================================================
let _scopeCam = null;
let _scopeRT = null;
let _scopeMat = null;
let _pipCachedLensF = null;
let _pipCachedLensB = null;
let _pipOrigMatF = null;
let _pipOrigMatB = null;
let _pipActive = false;
let _pipFrameCounter = 0;
const _pipOriginalMaterials = new WeakMap();

const PIP_UPDATE_EVERY_N_FRAMES = 2;
const PIP_RT_SIZE_DESKTOP = 192;
const PIP_RT_SIZE_MOBILE = 160;
const SCOPE_LENS_CANVAS_SIZE = 320;

function _useLegacyScopePip() {
    const mode = typeof window.SETTINGS_GetScopeMode === 'function'
        ? window.SETTINGS_GetScopeMode()
        : (window.SETTINGS?.graphics?.scopeMode || 'lens');
    return mode === 'pip';
}

function _ensureLegacyScopeResources() {
    if (_scopeCam) return;
    const scopeFov = isTouchDevice ? 14 : 10;
    _scopeCam = new THREE.PerspectiveCamera(scopeFov, 1, 0.02, 250);
    _scopeCam.rotation.order = 'YXZ';
    _scopeCam.updateProjectionMatrix();

    const rtSize = isTouchDevice ? PIP_RT_SIZE_MOBILE : PIP_RT_SIZE_DESKTOP;
    _scopeRT = new THREE.WebGLRenderTarget(rtSize, rtSize, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        depthBuffer: true,
        stencilBuffer: false,
        generateMipmaps: false,
    });

    _scopeMat = new THREE.MeshBasicMaterial({
        map: _scopeRT.texture,
        toneMapped: false,
        depthWrite: true,
        depthTest: true,
    });
}

function _restoreLegacyScopePip() {
    let restored = false;
    if (_pipCachedLensF
        && _pipOrigMatF
        && (!_scopeMat || _pipCachedLensF.material === _scopeMat)) {
        _pipCachedLensF.material = _pipOrigMatF;
        restored = true;
    }
    if (_pipCachedLensB
        && _pipOrigMatB
        && (!_scopeMat || _pipCachedLensB.material === _scopeMat)) {
        _pipCachedLensB.material = _pipOrigMatB;
        restored = true;
    }
    _pipActive = false;
    return restored;
}

function _updateLegacyScopePip() {
    if (typeof p1 === 'undefined' || !p1 || !p1.vm || p1.vm.children.length === 0) {
        _restoreLegacyScopePip();
        return false;
    }
    const vmGun = p1.vm.children[0];
    if (!vmGun || !vmGun.userData) {
        _restoreLegacyScopePip();
        return false;
    }
    const lensF = vmGun.userData.lensMeshF;
    const lensB = vmGun.userData.lensMeshB;
    if (!lensF) {
        _restoreLegacyScopePip();
        return false;
    }

    if (_pipActive
        && (lensF !== _pipCachedLensF || (lensB || null) !== _pipCachedLensB)) {
        _restoreLegacyScopePip();
    }
    if (lensF !== _pipCachedLensF || (lensB || null) !== _pipCachedLensB) {
        _pipCachedLensF = lensF;
        _pipCachedLensB = lensB || null;
        if (!_pipOriginalMaterials.has(lensF)) {
            _pipOriginalMaterials.set(lensF, lensF.material);
        }
        _pipOrigMatF = _pipOriginalMaterials.get(lensF);
        if (lensB) {
            if (!_pipOriginalMaterials.has(lensB)) {
                _pipOriginalMaterials.set(lensB, lensB.material);
            }
            _pipOrigMatB = _pipOriginalMaterials.get(lensB);
        } else {
            _pipOrigMatB = null;
        }
        _pipActive = false;
    }

    const now = performance.now();
    const lanSpectating = typeof window.LAN_isSpectating === 'function'
        && window.LAN_isSpectating();
    const viewerCanSeeScope = lanSpectating || (p1.hp > 0 && now >= p1.deadUntil);
    const isADS = running && gameState === 'combat'
        && p1.aiming
        && p1.weapon
        && (p1.weapon.key === 'rifle' || p1.weapon.key === 'odin')
        && !p1.isMelee && !p1.isSmoke && !p1.isFlash
        && p1.vm.visible
        && viewerCanSeeScope;

    if (isADS !== _pipActive) {
        _pipActive = isADS;
        if (isADS) {
            _ensureLegacyScopeResources();
            _pipCachedLensF.material = _scopeMat;
            if (_pipCachedLensB) _pipCachedLensB.material = _scopeMat;
            _pipFrameCounter = PIP_UPDATE_EVERY_N_FRAMES;
        } else {
            _restoreLegacyScopePip();
            return false;
        }
    }
    if (!_pipActive) return false;

    _pipFrameCounter++;
    if (_pipFrameCounter < PIP_UPDATE_EVERY_N_FRAMES) return true;
    _pipFrameCounter = 0;

    _scopeCam.position.copy(p1.cam.position);
    _scopeCam.quaternion.copy(p1.cam.quaternion);
    const vmWasVisible = p1.vm.visible;
    p1.vm.visible = false;

    const shadowPrevAuto = renderer.shadowMap.autoUpdate;
    const shadowPrevNeeds = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;

    const prevRT = renderer.getRenderTarget();
    renderer.setRenderTarget(_scopeRT);
    renderer.clear();
    renderer.render(scene, _scopeCam);
    renderer.setRenderTarget(prevRT);

    renderer.shadowMap.autoUpdate = shadowPrevAuto;
    renderer.shadowMap.needsUpdate = shadowPrevNeeds;
    p1.vm.visible = vmWasVisible;
    return true;
}

function _ensureScopeLensOverlay() {
    if (_scopeLens.canvas) return _scopeLens.canvas;
    const canvas = document.createElement('canvas');
    canvas.id = 'scopeLensOverlay';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = SCOPE_LENS_CANVAS_SIZE;
    canvas.height = SCOPE_LENS_CANVAS_SIZE;
    document.body.appendChild(canvas);
    _scopeLens.canvas = canvas;
    _scopeLens.ctx = canvas.getContext('2d');
    return canvas;
}

function hideScopeLensOverlay() {
    _scopeLens.active = false;
    if (_scopeLens.canvas) {
        _scopeLens.canvas.style.display = 'none';
    }
}

function _scopeWeaponActive() {
    return typeof p1 !== 'undefined'
        && !!p1
        && !!p1.weapon
        && (p1.weapon.key === 'rifle' || p1.weapon.key === 'odin')
        && !!p1.vm
        && p1.vm.visible
        && p1.vm.children.length > 0;
}

function _projectScopeLens(mesh, camera, width, height) {
    if (!mesh || !mesh.geometry) return null;
    const radius = Number(mesh.geometry.parameters?.radius) || 0.02;

    mesh.getWorldPosition(_scopeWorldCenter);
    mesh.localToWorld(_scopeWorldEdgeX.set(radius, 0, 0));
    mesh.localToWorld(_scopeWorldEdgeY.set(0, radius, 0));

    _scopeNdcCenter.copy(_scopeWorldCenter).project(camera);
    _scopeNdcEdgeX.copy(_scopeWorldEdgeX).project(camera);
    _scopeNdcEdgeY.copy(_scopeWorldEdgeY).project(camera);
    if (!Number.isFinite(_scopeNdcCenter.x)
        || !Number.isFinite(_scopeNdcCenter.y)
        || _scopeNdcCenter.z < -1
        || _scopeNdcCenter.z > 1) {
        return null;
    }

    const x = (_scopeNdcCenter.x * 0.5 + 0.5) * width;
    const y = (-_scopeNdcCenter.y * 0.5 + 0.5) * height;
    const dx = (_scopeNdcEdgeX.x - _scopeNdcCenter.x) * 0.5 * width;
    const dy = (-_scopeNdcEdgeX.y + _scopeNdcCenter.y) * 0.5 * height;
    const ex = (_scopeNdcEdgeY.x - _scopeNdcCenter.x) * 0.5 * width;
    const ey = (-_scopeNdcEdgeY.y + _scopeNdcCenter.y) * 0.5 * height;
    const radiusX = Math.hypot(dx, dy);
    const radiusY = Math.hypot(ex, ey);
    const screenRadius = Math.max(radiusX, radiusY);
    if (!Number.isFinite(screenRadius) || screenRadius < 2) return null;
    return { x, y, radius: screenRadius };
}

function _updateLensScopePip() {
    if (typeof p1 === 'undefined' || !p1 || !p1.vm || p1.vm.children.length === 0) {
        hideScopeLensOverlay();
        return false;
    }

    const now = performance.now();
    const lanSpectating = typeof window.LAN_isSpectating === 'function'
        && window.LAN_isSpectating();
    const viewerCanSeeScope = lanSpectating || (p1.hp > 0 && now >= p1.deadUntil);
    const isADS = running && gameState === 'combat'
        && p1.aiming
        && _scopeWeaponActive()
        && !p1.isMelee && !p1.isSmoke && !p1.isFlash
        && viewerCanSeeScope;

    if (!isADS) {
        hideScopeLensOverlay();
        return false;
    }

    const gun = p1.vm.children[0];
    const lensF = gun?.userData?.lensMeshF || null;
    const lensB = gun?.userData?.lensMeshB || null;
    if (!lensF && !lensB) {
        hideScopeLensOverlay();
        return false;
    }

    p1.cam.updateMatrixWorld(true);
    p1.vm.updateMatrixWorld(true);
    const width = window.innerWidth;
    const height = window.innerHeight;
    const front = _projectScopeLens(lensF, p1.cam, width, height);
    const back = _projectScopeLens(lensB, p1.cam, width, height);
    const lens = !front
        ? back
        : (!back || front.radius >= back.radius ? front : back);
    if (!lens) {
        hideScopeLensOverlay();
        return false;
    }

    const canvas = _ensureScopeLensOverlay();
    const cssSize = lens.radius * 2;

    _scopeLens.cssLeft = lens.x - lens.radius;
    _scopeLens.cssTop = lens.y - lens.radius;
    _scopeLens.cssSize = cssSize;
    _scopeLens.sourceLeft = lens.x - lens.radius;
    _scopeLens.sourceTop = lens.y - lens.radius;
    _scopeLens.sourceSize = cssSize;
    canvas.style.left = `${_scopeLens.cssLeft}px`;
    canvas.style.top = `${_scopeLens.cssTop}px`;
    canvas.style.width = `${cssSize}px`;
    canvas.style.height = `${cssSize}px`;
    canvas.style.display = 'block';
    _scopeLens.active = true;
    return true;
}

function shouldRenderScopeViewModelSeparately() {
    return !_useLegacyScopePip() && _scopeLens.active;
}

function hideScopePipLayers() {
    hideScopeLensOverlay();
    _restoreLegacyScopePip();
}

function updateScopePip() {
    if (_useLegacyScopePip()) {
        hideScopeLensOverlay();
        return _updateLegacyScopePip();
    }
    _restoreLegacyScopePip();
    return _updateLensScopePip();
}

function captureScopeLensOverlay() {
    if (!_scopeLens.active || !_scopeLens.canvas || !_scopeLens.ctx) return false;
    const source = renderer?.domElement;
    if (!source || !source.width || !source.height) return false;
    const rect = source.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;

    const scaleX = source.width / rect.width;
    const scaleY = source.height / rect.height;
    const sx = Math.max(0, (_scopeLens.sourceLeft - rect.left) * scaleX);
    const sy = Math.max(0, (_scopeLens.sourceTop - rect.top) * scaleY);
    const sw = Math.max(1, _scopeLens.sourceSize * scaleX);
    const sh = Math.max(1, _scopeLens.sourceSize * scaleY);
    const size = _scopeLens.canvas.width;
    const ctx = _scopeLens.ctx;

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(size * 0.5, size * 0.5, size * 0.5, 0, Math.PI * 2);
    ctx.clip();
    try {
        ctx.drawImage(source, sx, sy, sw, sh, 0, 0, size, size);
    } catch {
        return false;
    }
    ctx.restore();
    return true;
}

function _isInsideScopeViewModel(object) {
    for (let current = object; current; current = current.parent) {
        if (current === p1.vm) return true;
    }
    return false;
}

function _syncScopeViewModelLights() {
    const sourceLights = [];
    scene.traverse(object => {
        if (!object.isLight || _isInsideScopeViewModel(object)) return;
        sourceLights.push(object);
    });
    const signature = sourceLights.map(light => light.uuid).join(',');
    if (!_scopeVmScene) _scopeVmScene = new THREE.Scene();
    _scopeVmScene.environment = scene.environment || null;
    if ('environmentIntensity' in scene) {
        _scopeVmScene.environmentIntensity = scene.environmentIntensity;
    }

    if (signature !== _scopeVmLightSignature) {
        _scopeVmLightSignature = signature;
        for (const pair of _scopeVmLightPairs) {
            if (pair.clone?.parent) pair.clone.parent.remove(pair.clone);
            if (pair.cloneTarget?.parent) pair.cloneTarget.parent.remove(pair.cloneTarget);
        }
        _scopeVmLightPairs = sourceLights.map(source => {
            const clone = source.clone(false);
            clone.castShadow = false;
            clone.receiveShadow = false;
            delete clone.shadow;
            _scopeVmScene.add(clone);
            let cloneTarget = null;
            if (source.target) {
                cloneTarget = source.target.clone(true);
                cloneTarget.castShadow = false;
                cloneTarget.receiveShadow = false;
                _scopeVmScene.add(cloneTarget);
                if (clone.target) clone.target = cloneTarget;
            }
            return { source, clone, cloneTarget };
        });
    }

    for (const pair of _scopeVmLightPairs) {
        const { source, clone, cloneTarget } = pair;
        clone.visible = source.visible;
        clone.position.copy(source.position);
        clone.quaternion.copy(source.quaternion);
        clone.scale.copy(source.scale);
        clone.intensity = source.intensity;
        if (source.color && clone.color) clone.color.copy(source.color);
        if (source.groundColor && clone.groundColor) {
            clone.groundColor.copy(source.groundColor);
        }
        if ('distance' in source) clone.distance = source.distance;
        if ('decay' in source) clone.decay = source.decay;
        if ('angle' in source) clone.angle = source.angle;
        if ('penumbra' in source) clone.penumbra = source.penumbra;
        if (cloneTarget && source.target) {
            source.target.getWorldPosition(_scopeLightTarget);
            cloneTarget.position.copy(_scopeLightTarget);
        }
    }
}

function renderScopeViewModelPass(camera) {
    if (!_scopeLens.active || !camera) return false;
    _syncScopeViewModelLights();
    const worldParent = camera.parent || scene;
    if (camera.parent) camera.parent.remove(camera);
    _scopeVmScene.add(camera);

    const previousAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(_scopeVmScene, camera);
    renderer.autoClear = previousAutoClear;

    _scopeVmScene.remove(camera);
    (worldParent || scene).add(camera);
    return true;
}

function _warmupLegacyScopePip() {
    _ensureLegacyScopeResources();
    if (!_scopeCam || !_scopeRT || !_scopeMat) return false;
    if (typeof p1 !== 'undefined' && p1?.cam) {
        _scopeCam.position.copy(p1.cam.position);
        _scopeCam.quaternion.copy(p1.cam.quaternion);
    } else {
        _scopeCam.position.set(0, 5, 10);
        _scopeCam.lookAt(0, 0, 0);
    }
    _scopeCam.updateMatrixWorld(true);

    const prevRT = renderer.getRenderTarget();
    const prevAuto = renderer.shadowMap.autoUpdate;
    const prevNeeds = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    try {
        renderer.setRenderTarget(_scopeRT);
        renderer.clear();
        renderer.render(scene, _scopeCam);
        renderer.setRenderTarget(prevRT);
    } catch {
        try { renderer.setRenderTarget(prevRT); } catch {}
    }

    let plane = null;
    let geometry = null;
    try {
        geometry = new THREE.PlaneGeometry(0.5, 0.5);
        plane = new THREE.Mesh(geometry, _scopeMat);
        plane.position.set(0, 54.5, 0);
        plane.frustumCulled = false;
        scene.add(plane);
        scene.updateMatrixWorld(true);
        renderer.compile?.(scene, p1?.cam || _scopeCam);
    } catch {} finally {
        if (plane?.parent) plane.parent.remove(plane);
        geometry?.dispose?.();
    }
    renderer.shadowMap.autoUpdate = prevAuto;
    renderer.shadowMap.needsUpdate = prevNeeds;
    return true;
}

function _warmupLensScope() {
    const canvas = _ensureScopeLensOverlay();
    const ctx = _scopeLens.ctx;
    const source = renderer?.domElement;
    if (ctx && source?.width && source?.height) {
        try {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.beginPath();
            ctx.arc(
                canvas.width * 0.5,
                canvas.height * 0.5,
                canvas.width * 0.5,
                0,
                Math.PI * 2
            );
            ctx.clip();
            ctx.drawImage(
                source,
                0,
                0,
                source.width,
                source.height,
                0,
                0,
                canvas.width,
                canvas.height
            );
            ctx.restore();
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        } catch {}
    }
    if (typeof p1 === 'undefined' || !p1?.vm || !p1.cam) return true;

    const wasActive = _scopeLens.active;
    const wasVmVisible = p1.vm.visible;
    const prevRT = renderer.getRenderTarget();
    try {
        _scopeLens.active = true;
        p1.vm.visible = true;
        _syncScopeViewModelLights();
        renderScopeViewModelPass(p1.cam);
    } catch {} finally {
        _scopeLens.active = wasActive;
        p1.vm.visible = wasVmVisible;
        try { renderer.setRenderTarget(prevRT); } catch {}
        hideScopeLensOverlay();
    }
    return true;
}

window.warmupScopePip = function () {
    if (_useLegacyScopePip()) return _warmupLegacyScopePip();
    return _warmupLensScope();
};
