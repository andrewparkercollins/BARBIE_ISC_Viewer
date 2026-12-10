import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export function mountLayer(main, layer, z) {
    const parent = main.parentElement;

    if (getComputedStyle(parent).position === 'static')
        parent.style.position = 'relative';

    if (getComputedStyle(main).position === 'static')
        main.style.position = 'relative';

    main.style.zIndex = '2';

    Object.assign(layer.style, {
        position: 'absolute',
        zIndex: String(z),
        margin: '0',
        visibility: 'hidden'
    });

    parent.appendChild(layer);

    const resize = () => {
        const a = main.getBoundingClientRect();
        const b = parent.getBoundingClientRect();

        Object.assign(layer.style, {
            left: `${a.left-b.left+parent.scrollLeft-parent.clientLeft}px`,
            top: `${a.top-b.top+parent.scrollTop-parent.clientTop}px`,
            width: `${a.width}px`,
            height: `${a.height}px`
        });
    };

    new ResizeObserver(resize).observe(main);
    resize();

    return resize;
}


export class BarbieMeshView {
    constructor(main) {
        this.main = main;

        this.renderer = new THREE.WebGLRenderer({
            antialias: true,
            preserveDrawingBuffer: true,
            alpha: true
        });

        this.canvas = this.renderer.domElement;
        this.positionLayer = mountLayer(main, this.canvas, 3);

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x111827);

        this.clusterScene = new THREE.Scene();

        this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 3000);
        this.camera.up.set(0, 0, 1);

        this.group = new THREE.Group();
        this.clusterGroup = new THREE.Group();

        this.scene.add(this.group);
        this.clusterScene.add(this.clusterGroup);

        for (const scene of [this.scene, this.clusterScene]) {
            scene.add(new THREE.HemisphereLight(
                0xffffff, 0x526075, 2.0
            ));

            const key = new THREE.DirectionalLight(
                0xffffff, 2.0
            );
            key.position.set(-180, -150, 240);
            scene.add(key);

            const rim = new THREE.DirectionalLight(
                0xbed8ff, 0.7
            );
            rim.position.set(180, 100, 60);
            scene.add(rim);
        }

        this.target = new THREE.WebGLRenderTarget(1, 1, {
            depthBuffer: true,
            samples: 4
        });

        this.compositeMaterial = new THREE.ShaderMaterial({
            uniforms: {
                clusterTexture: { value: this.target.texture },
                alpha: { value: 0.7 }
            },

            vertexShader: `
                varying vec2 vUv;

                void main() {
                    vUv = uv;
                    gl_Position = vec4(position.xy, 0.0, 1.0);
                }
            `,

            fragmentShader: `
                varying vec2 vUv;
                uniform sampler2D clusterTexture;
                uniform float alpha;

                void main() {
                    vec4 c = texture2D(clusterTexture, vUv);

                    if (c.a < 0.001) discard;

                    gl_FragColor = vec4(
                        c.rgb / max(c.a, 0.001),
                        c.a * alpha
                    );

                    #include <colorspace_fragment>
                }
            `,

            transparent: true,
            depthTest: false,
            depthWrite: false,
            toneMapped: false
        });

        this.compositeScene = new THREE.Scene();
        this.compositeCamera = new THREE.Camera();

        this.compositeScene.add(
            new THREE.Mesh(
                new THREE.PlaneGeometry(2, 2),
                this.compositeMaterial
            )
        );

        this.loader = new OBJLoader();

        this.renderer.setPixelRatio(
            Math.min(window.devicePixelRatio || 1, 2)
        );

        this.controls = new OrbitControls(
            this.camera, this.canvas
        );

        this.controls.addEventListener('change', () => this.draw());

        new ResizeObserver(() => this.resize()).observe(main);
    }

    resize() {
        this.positionLayer();

        const r = this.main.getBoundingClientRect();

        if (!r.width || !r.height) return;

        this.renderer.setSize(r.width, r.height, false);

        this.target.setSize(
            this.canvas.width,
            this.canvas.height
        );

        this.camera.aspect = r.width / r.height;
        this.camera.updateProjectionMatrix();

        this.draw();
    }

    draw() {
        // Render statistical geometry separately, with normal
        // opaque depth testing. No overlapping alpha accumulation.

        this.renderer.setRenderTarget(this.target);
        this.renderer.setClearColor(0x000000, 0);
        this.renderer.autoClear = true;
        this.renderer.render(this.clusterScene, this.camera);

        // Render shaded anatomy.
        this.renderer.setRenderTarget(null);
        this.renderer.render(this.scene, this.camera);

        // Composite the statistical image once.
        this.renderer.autoClear = false;
        this.renderer.render(
            this.compositeScene,
            this.compositeCamera
        );
        this.renderer.autoClear = true;
    }

    async load(anatomyUrl, clusterFiles) {
        const objects = await Promise.all([
            this.loader.loadAsync(anatomyUrl),
            ...clusterFiles.map(x => this.loader.loadAsync(x.url))
        ]);

        for (const group of [this.group, this.clusterGroup]) {
            group.traverse(obj => {
                if (obj.geometry) obj.geometry.dispose();
                if (obj.material) obj.material.dispose();
            });
            group.clear();
        }

        const anatomy = objects[0];

        anatomy.traverse(obj => {
            if (!obj.isMesh) return;

            obj.material = new THREE.MeshStandardMaterial({
                color: 0x8290a4,
                roughness: 0.9,
                metalness: 0,
                transparent: false,
                flatShading: false
            });
        });

        this.group.add(anatomy);

        clusterFiles.forEach((file, i) => {
            const object = objects[i + 1];

            object.traverse(obj => {
                if (!obj.isMesh) return;

                const hasColors =
                    obj.geometry.hasAttribute('color');

                obj.material = new THREE.MeshStandardMaterial({
                    color: hasColors
                        ? 0xffffff
                        : file.sign === 'positive'
                            ? 0xff7020
                            : 0x359dff,

                    vertexColors: hasColors,
                    roughness: 0.65,
                    metalness: 0,
                    transparent: false,
                    depthWrite: true,
                    flatShading: false
                });
            });

            this.clusterGroup.add(object);
        });

        if (!this.initialized) {
            const bounds = new THREE.Box3().setFromObject(anatomy);

            const center = bounds.getCenter(new THREE.Vector3());
            const size = bounds.getSize(new THREE.Vector3());

            const distance =
                Math.max(size.x, size.y, size.z) /
                (2 * Math.tan(THREE.MathUtils.degToRad(17.5))) * 1.2;

            const direction =
                new THREE.Vector3(-1, -0.25, 0.18).normalize();

            this.controls.target.copy(center);

            this.camera.position.copy(center).addScaledVector(
                direction, distance
            );

            this.controls.update();
            this.initialized = true;
        }

        this.resize();
    }

    setOpacity(opacity) {
        this.compositeMaterial.uniforms.alpha.value = opacity;
        this.draw();
    }

    show() {
        this.main.style.visibility = 'hidden';
        this.canvas.style.visibility = 'visible';
        this.resize();
    }

    hide() {
        this.canvas.style.visibility = 'hidden';
        this.main.style.visibility = 'visible';
    }
}
