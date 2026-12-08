(async function generateKillWeaponIcons() {
    'use strict';

    if (typeof THREE === 'undefined' || typeof window.makeWeaponModel !== 'function') {
        throw new Error('Three.js or makeWeaponModel is unavailable');
    }

    const WIDTH = 192;
    const HEIGHT = 64;
    const ASPECT = WIDTH / HEIGHT;
    const VIEW_DIRECTION = new THREE.Vector3(1, 0.12, -0.18).normalize();
    const DEFINITIONS = [
        { key: 'rifle', type: 'rifle', skinId: 'default' },
        { key: 'revolver', type: 'revolver', skinId: 'default' },
        { key: 'sniper', type: 'sniper', skinId: 'default' },
        { key: 'shotgun', type: 'shotgun', skinId: 'default' },
        { key: 'odin', type: 'odin', skinId: 'default' },
        { key: 'knife', type: 'knife', skinId: 'katana' },
        { key: 'smoke', type: 'smoke', skinId: 'default' },
        { key: 'flash', type: 'flash', skinId: 'default' },
        { key: 'medkit', type: 'medkit', skinId: 'default' },
    ];

    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Unable to create 2D icon canvas');

    const renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(1);
    renderer.setSize(WIDTH, HEIGHT, false);
    renderer.setClearColor(0x000000, 0);
    if (THREE.sRGBEncoding !== undefined) renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.domElement.width = WIDTH;
    renderer.domElement.height = HEIGHT;

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100);
    const whiteMaterial = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
    });

    function fitCamera(model) {
        const box = new THREE.Box3().setFromObject(model);
        if (box.isEmpty()) throw new Error('Weapon model has an empty bounding box');
        const center = box.getCenter(new THREE.Vector3());
        model.position.sub(center);
        model.updateMatrixWorld(true);

        const distance = Math.max(2, box.getSize(new THREE.Vector3()).length() * 2);
        camera.position.copy(VIEW_DIRECTION).multiplyScalar(distance);
        camera.up.set(0, 1, 0);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld(true);

        const inverse = camera.matrixWorldInverse;
        const min = box.min;
        const max = box.max;
        const point = new THREE.Vector3();
        let extentX = 0;
        let extentY = 0;
        for (let xi = 0; xi < 2; xi++) {
            for (let yi = 0; yi < 2; yi++) {
                for (let zi = 0; zi < 2; zi++) {
                    point.set(
                        xi ? max.x : min.x,
                        yi ? max.y : min.y,
                        zi ? max.z : min.z
                    ).sub(center).applyMatrix4(inverse);
                    extentX = Math.max(extentX, Math.abs(point.x));
                    extentY = Math.max(extentY, Math.abs(point.y));
                }
            }
        }
        const halfHeight = Math.max(extentY, extentX / ASPECT) * 1.1;
        camera.left = -halfHeight * ASPECT;
        camera.right = halfHeight * ASPECT;
        camera.top = halfHeight;
        camera.bottom = -halfHeight;
        camera.updateProjectionMatrix();
    }

    function imageToMasks() {
        ctx.clearRect(0, 0, WIDTH, HEIGHT);
        ctx.drawImage(renderer.domElement, 0, 0, WIDTH, HEIGHT);
        const pixels = ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
        const silhouette = new Uint8Array(WIDTH * HEIGHT);
        for (let i = 0, p = 0; i < pixels.length; i += 4, p++) {
            const alpha = pixels[i + 3];
            if (alpha >= 72) silhouette[p] = 1;
        }
        return { silhouette };
    }

    function maskToPath(mask, width, height) {
        const parts = [];
        for (let y = 0; y < height; y++) {
            let x = 0;
            while (x < width) {
                while (x < width && !mask[y * width + x]) x++;
                if (x >= width) break;
                const start = x;
                while (x < width && mask[y * width + x]) x++;
                const run = x - start;
                parts.push(`M${start} ${y}h${run}v1h-${run}z`);
            }
        }
        return parts.join('');
    }

    function disposeMaterial(material) {
        if (material && material !== whiteMaterial && material !== edgeMaterial) {
            material.dispose?.();
        }
    }

    function disposeModel(model) {
        model?.traverse(object => {
            if (object.geometry && !object.geometry._shared) object.geometry.dispose?.();
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            materials.forEach(disposeMaterial);
        });
    }

    function renderIcon(definition) {
        scene.clear();
        const model = window.makeWeaponModel(definition.type, whiteMaterial, {
            useHd: true,
            skinId: definition.skinId,
        });
        if (!model) throw new Error(`Unable to build icon model: ${definition.key}`);

        model.traverse(object => {
            if (!object.isMesh) return;
            object.material = whiteMaterial;
            object.castShadow = false;
            object.receiveShadow = false;
            object.visible = true;
        });
        scene.add(model);
        fitCamera(model);
        renderer.render(scene, camera);
        const masks = imageToMasks();
        const body = maskToPath(masks.silhouette, WIDTH, HEIGHT);
        scene.remove(model);
        disposeModel(model);
        if (!body) throw new Error(`Generated an empty silhouette: ${definition.key}`);
        return {
            viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
            body,
            detail: '',
        };
    }

    try {
        const icons = {};
        for (const definition of DEFINITIONS) {
            icons[definition.key] = renderIcon(definition);
        }
        return {
            version: 1,
            generatedAt: new Date().toISOString(),
            viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
            icons,
        };
    } finally {
        renderer.dispose();
    }
})();
