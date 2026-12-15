import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { animate } from 'animejs';
import { geoEquirectangular, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import worldAtlas from 'world-atlas/countries-110m.json';
import styles from './GlobalThreatMap.module.css';

const EARTH_R = 1;
const MARKER_R = 1.012;
const MAX_MARKERS = 36;

const severityColor = (sev) => {
    if (sev >= 9) return '#e05252';
    if (sev >= 7) return '#f59732';
    if (sev >= 4) return '#e3b23c';
    return '#14b8a6';
};

const latLonToVec3 = (lat, lon, r) => {
    const phi = ((90 - lat) * Math.PI) / 180;
    const theta = ((lon + 180) * Math.PI) / 180;
    return new THREE.Vector3(
        -r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi),
        r * Math.sin(phi) * Math.sin(theta)
    );
};

// Renders the world-atlas land polygons onto an equirectangular canvas so the
// globe shows real geography without shipping any external image asset.
// 1024x512 keeps sampling cheap on software (headless/VM) GPUs; hardware GL
// gets 2048x1024 so country seams stay crisp.
const buildWorldTexture = (hd = false) => {
    const W = hd ? 2048 : 1024;
    const H = hd ? 1024 : 512;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // deep space-void water — darker than the land so continents read clearly
    ctx.fillStyle = '#0a0f16';
    ctx.fillRect(0, 0, W, H);

    // Full-sphere equirectangular: scale H/π maps lat ±90° to the full canvas
    // height and lon ±180° to the full width. (H/2π used to squeeze the whole
    // world into the middle half of the texture, leaving the poles and the
    // Pacific-side "back" of the globe as blank void.)
    const projection = geoEquirectangular()
        .translate([W / 2, H / 2])
        .scale(H / Math.PI);
    const path = geoPath(projection, ctx);
    const countries = feature(worldAtlas, worldAtlas.objects.countries);

    // polar frost — a faint ice haze over the Arctic so the caps read as sea
    // ice rather than empty space (Antarctica is land and covers its band)
    const frost = ctx.createLinearGradient(0, 0, 0, H * 0.18);
    frost.addColorStop(0, 'rgba(190, 220, 232, 0.18)');
    frost.addColorStop(1, 'rgba(190, 220, 232, 0)');
    ctx.fillStyle = frost;
    ctx.fillRect(0, 0, W, H * 0.18);
    const frostS = ctx.createLinearGradient(0, H, 0, H * 0.82);
    frostS.addColorStop(0, 'rgba(190, 220, 232, 0.14)');
    frostS.addColorStop(1, 'rgba(190, 220, 232, 0)');
    ctx.fillStyle = frostS;
    ctx.fillRect(0, H * 0.82, W, H * 0.18);

    // graticule — fine 10° web for the open ocean, heavier 30° lines on top
    ctx.strokeStyle = 'rgba(13, 148, 136, 0.09)';
    ctx.lineWidth = hd ? 0.9 : 0.7;
    ctx.beginPath();
    for (let lon = -180; lon <= 180; lon += 10) {
        const pts = [];
        for (let lat = -80; lat <= 80; lat += 2) pts.push([lon, lat]);
        path({ type: 'LineString', coordinates: pts });
    }
    for (let lat = -80; lat <= 80; lat += 10) {
        const pts = [];
        for (let lon = -180; lon <= 180; lon += 2) pts.push([lon, lat]);
        path({ type: 'LineString', coordinates: pts });
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(13, 148, 136, 0.28)';
    ctx.lineWidth = hd ? 1.5 : 1;
    ctx.beginPath();
    for (let lon = -180; lon <= 180; lon += 30) {
        const pts = [];
        for (let lat = -90; lat <= 90; lat += 2) pts.push([lon, lat]);
        path({ type: 'LineString', coordinates: pts });
    }
    for (let lat = -90; lat <= 90; lat += 30) {
        const pts = [];
        for (let lon = -180; lon <= 180; lon += 2) pts.push([lon, lat]);
        path({ type: 'LineString', coordinates: pts });
    }
    ctx.stroke();

    // landmasses — lighter blue-grey against the void water
    ctx.beginPath();
    path({ type: 'FeatureCollection', features: countries.features });
    ctx.fillStyle = '#232e3a';
    ctx.fill();

    // country seams — clearly defined boundaries between landmasses
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
    ctx.lineWidth = hd ? 1.6 : 1.25;
    ctx.stroke();

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = hd ? 8 : 4;
    return texture;
};

// Keeps hotspots from piling on top of each other: any pair closer than
// minSep (radians) on the sphere gets pushed apart along a tangent, and truly
// coincident markers fan out with a stable cross-product tangent. Deterministic,
// runs over the top-N marker directions before they are placed on the globe.
const spreadMarkers = (dirs, minSep = 0.062, passes = 22) => {
    const Y = new THREE.Vector3(0, 1, 0);
    const X = new THREE.Vector3(1, 0, 0);
    const tangentAway = (v, mid) => {
        const t = v.clone().sub(mid.clone().multiplyScalar(v.dot(mid)));
        if (t.lengthSq() < 1e-10) {
            const ref = Math.abs(v.y) < 0.9 ? Y : X;
            return new THREE.Vector3().crossVectors(v, ref).normalize();
        }
        return t.normalize();
    };
    for (let p = 0; p < passes; p++) {
        let moved = 0;
        for (let i = 0; i < dirs.length; i++) {
            const a = dirs[i];
            for (let j = i + 1; j < dirs.length; j++) {
                const b = dirs[j];
                const cosAng = THREE.MathUtils.clamp(a.dot(b), -1, 1);
                if (cosAng < Math.cos(minSep)) continue;
                const mid = a.clone().add(b);
                if (mid.lengthSq() < 1e-12) {
                    // identical directions — push along opposite tangents
                    const ref = Math.abs(a.y) < 0.9 ? Y : X;
                    const t = new THREE.Vector3().crossVectors(a, ref).normalize();
                    a.addScaledVector(t, 0.05).normalize();
                    b.addScaledVector(t, -0.05).normalize();
                    moved++;
                    continue;
                }
                mid.normalize();
                const toA = tangentAway(a, mid);
                a.addScaledVector(toA, 0.045).normalize();
                b.addScaledVector(toA, -0.045).normalize();
                moved++;
            }
        }
        if (moved === 0) break;
    }
    return dirs;
};

/**
 * GlobeLayer — the god's-eye threat globe.
 *
 * Owns a three.js scene: a canvas-textured world sphere, floating severity
 * markers per region, drag-to-rotate, slow idle drift, hover tooltips, and
 * anime.js camera flights into a region when one is drilled. Falls back to
 * the flat SVG map via onUnsupported if WebGL is unavailable.
 */

// Great-circle route between two surface points, lifted off the sphere like a
// flight path so the origin→HQ link reads clearly instead of hugging the land.
const greatCirclePoints = (from, to, segments = 44) => {
    const a = from.clone().normalize();
    const b = to.clone().normalize();
    const dot = THREE.MathUtils.clamp(a.dot(b), -1, 1);
    const theta = Math.acos(dot);
    if (theta < 1e-4 || Math.PI - theta < 1e-4) return null;
    const lift = Math.min(0.12 + theta * 0.5, 0.42);
    const pts = new Array(segments + 1);
    for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const s = Math.sin((1 - t) * theta) / Math.sin(theta);
        const u = Math.sin(t * theta) / Math.sin(theta);
        pts[i] = a
            .clone()
            .multiplyScalar(s)
            .addScaledVector(b, u)
            .multiplyScalar(MARKER_R + lift * Math.sin(Math.PI * t));
    }
    return pts;
};

// Procedural cloud puff layer — soft radial blobs on a transparent canvas,
// so no external asset ships and weather reads subtle rather than cheesy.
const buildCloudTexture = () => {
    const W = 512;
    const H = 256;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    for (let i = 0; i < 130; i++) {
        const x = Math.random() * W;
        const y = H * 0.08 + Math.random() * H * 0.84;
        const r = 8 + Math.random() * 26;
        const alpha = 0.1 + Math.random() * 0.14;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(190, 235, 240, ${alpha})`);
        g.addColorStop(1, 'rgba(190, 235, 240, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
};

// Faint teal-tinted starfield far behind the globe for depth.
const buildStars = () => {
    const count = 380;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        const v = new THREE.Vector3().randomDirection().multiplyScalar(7 + Math.random() * 5);
        positions[i * 3] = v.x;
        positions[i * 3 + 1] = v.y;
        positions[i * 3 + 2] = v.z;
        const b = 0.3 + Math.random() * 0.55;
        colors[i * 3] = b * 0.55;
        colors[i * 3 + 1] = b * 0.85;
        colors[i * 3 + 2] = b * (0.9 + Math.random() * 0.1);
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
        size: 0.045,
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        sizeAttenuation: true,
        depthWrite: false
    });
    return new THREE.Points(geom, mat);
};
const GlobeLayer = ({ hotspots, hq, drill, onDrill, onTooltip, onUnsupported, rotatePaused = false, freshestRegion = null }) => {
    const containerRef = useRef(null);
    const [ready, setReady] = useState(false);
    const flightRef = useRef(null); // set inside the init effect, called by the drill watcher
    const prevDrill = useRef(drill?.region ?? null);
    const userPausedRef = useRef(rotatePaused); // auto-rotate master switch from the map
    const drillRef = useRef(drill?.region ?? null);
    const rotateApiRef = useRef(null); // set inside init: () => applyRotate()

    // keep the refs fresh for the rotate logic, and re-apply on toggle/drill
    useEffect(() => {
        userPausedRef.current = rotatePaused;
        rotateApiRef.current?.();
    }, [rotatePaused]);

    useEffect(() => {
        drillRef.current = drill?.region ?? null;
        rotateApiRef.current?.();
    }, [drill]);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        let renderer;
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        } catch {
            onUnsupported?.();
            return undefined;
        }

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(42, 1, 0.01, 100);
        const HOME = new THREE.Vector3(0, 0.55, 3.35);
        camera.position.copy(HOME);
        camera.lookAt(0, 0, 0);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        controls.enablePan = false;
        controls.minDistance = 1.35;
        controls.maxDistance = 6.5;
        controls.autoRotateSpeed = 0.55;

        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        // Auto-rotate pauses the moment the analyst grabs the globe and resumes
        // after a short idle — unless rotation is paused, a region is focused,
        // or the OS asked for reduced motion.
        let lastInteract = 0;
        let resumeTimer = 0;
        const applyRotate = () => {
            clearTimeout(resumeTimer);
            const want = !reducedMotion && !userPausedRef.current && !drillRef.current;
            controls.autoRotate = want && performance.now() - lastInteract > 3500;
        };
        rotateApiRef.current = applyRotate;
        applyRotate();

        // detect GL vendor early — software rasterizers get a cheaper texture
        // and a pixelRatio cap so the globe still runs smoothly in VMs/headless
        const gl = renderer.getContext();
        const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
        const rendererName = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '' : '';
        const softwareGpu = /swiftshader|llvmpipe|software/i.test(String(rendererName));

        // lights for gentle shading on the standard material sphere
        scene.add(new THREE.AmbientLight(0xffffff, 1.25));
        const sun = new THREE.DirectionalLight(0xffffff, 0.9);
        sun.position.set(-2, 1.5, 2.5);
        scene.add(sun);

        // ── the world ──────────────────────────────────────────────
        const texture = buildWorldTexture(!softwareGpu);
        const sphere = new THREE.Mesh(
            new THREE.SphereGeometry(EARTH_R, 96, 96),
            new THREE.MeshStandardMaterial({ map: texture, roughness: 0.92, metalness: 0.05 })
        );
        scene.add(sphere);

        // faint backlit rim so the sphere reads as a volume on dark canvas
        const rim = new THREE.Mesh(
            new THREE.SphereGeometry(1.06, 48, 48),
            new THREE.ShaderMaterial({
                side: THREE.BackSide,
                transparent: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                uniforms: { c: { value: new THREE.Color(0x0d9488) } },
                vertexShader: `
                    varying vec3 vNormal;
                    void main() {
                        vNormal = normalize(normalMatrix * normal);
                        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                    }`,
                fragmentShader: `
                    uniform vec3 c;
                    varying vec3 vNormal;
                    void main() {
                        float glow = pow(0.66 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 3.2);
                        gl_FragColor = vec4(c, clamp(glow * 0.42, 0.0, 0.34));
                    }`
            })
        );
        scene.add(rim);

        // markers — spread first so colliding hotspots fan out instead of stacking
        const sorted = [...hotspots].sort((a, b) => b.count - a.count);
        const maxCount = Math.max(1, ...sorted.map((h) => h.count));
        const top = sorted.slice(0, MAX_MARKERS);
        const full = new Map(hotspots.map((h) => [h.region, h]));
        const spreadDirs = top.map((h) => latLonToVec3(h.lat, h.lon, 1).normalize());
        spreadMarkers(spreadDirs);
        const movedDirs = new Map(top.map((h, i) => [h.region, spreadDirs[i]]));

        const markerSpheres = [];
        const markerGroup = new THREE.Group();

        top.forEach((h, i) => {
            const pos = spreadDirs[i].clone().multiplyScalar(MARKER_R);
            const color = new THREE.Color(severityColor(h.maxSeverity));
            const radius = Math.min(0.022 + Math.sqrt(h.count / maxCount) * 0.034, 0.06);

            const core = new THREE.Mesh(
                new THREE.SphereGeometry(radius, 20, 20),
                new THREE.MeshBasicMaterial({ color, transparent: true })
            );
            const halo = new THREE.Mesh(
                new THREE.SphereGeometry(radius * 1.75, 20, 20),
                new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.13 })
            );
            core.position.copy(pos);
            halo.position.copy(pos);
            core.userData.hotspot = h;
            core.userData.baseRadius = radius;
            core.userData.halo = halo;
            core.userData.phase = i * 0.9;
            core.userData.breatheSpeed = 1.5 + (i % 4) * 0.25;
            core.userData.freshest = freshestRegion && h.region === freshestRegion;

            markerGroup.add(core);
            markerGroup.add(halo);
            markerSpheres.push(core);
        });

        const hqPos = latLonToVec3(hq.lat, hq.lon, MARKER_R);
        const hqCore = new THREE.Mesh(
            new THREE.SphereGeometry(0.034, 20, 20),
            new THREE.MeshBasicMaterial({ color: 0x0d9488 })
        );
        const hqHalo = new THREE.Mesh(
            new THREE.SphereGeometry(0.072, 20, 20),
            new THREE.MeshBasicMaterial({ color: 0x0d9488, transparent: true, opacity: 0.18 })
        );
        hqCore.position.copy(hqPos);
        hqHalo.position.copy(hqPos);
        markerGroup.add(hqCore);
        markerGroup.add(hqHalo);

        scene.add(markerGroup);

        // billboard selection ring
        const ringGeom = new THREE.RingGeometry(0.085, 0.122, 48);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0x5eead4,
            transparent: true,
            opacity: 0.95,
            side: THREE.DoubleSide,
            depthTest: false
        });
        const ring = new THREE.Mesh(ringGeom, ringMat);
        ring.visible = false;
        scene.add(ring);

        // ── life ───────────────────────────────────────────────────
        // starfield for depth; clouds streak past slowly (real GPUs only);
        // hotspots breathe, fire expanding sonar pulses and the busiest
        // origins send a signal dot racing along an arc to HQ.
        const stars = buildStars();
        scene.add(stars);

        let clouds = null;
        if (!softwareGpu && !reducedMotion) {
            clouds = new THREE.Mesh(
                new THREE.SphereGeometry(1.008, 48, 48),
                new THREE.MeshBasicMaterial({
                    map: buildCloudTexture(),
                    transparent: true,
                    opacity: 0.2,
                    depthWrite: false
                })
            );
            scene.add(clouds);
        }

        const pulses = [];
        if (!reducedMotion) {
            const pulseGeom = new THREE.RingGeometry(0.8, 1.0, 40);
            top.slice(0, 12).forEach((h, i) => {
                const dir = movedDirs.get(h.region) || latLonToVec3(h.lat, h.lon, 1).normalize();
                const mesh = new THREE.Mesh(
                    pulseGeom,
                    new THREE.MeshBasicMaterial({
                        color: new THREE.Color(severityColor(h.maxSeverity)),
                        transparent: true,
                        opacity: 0,
                        depthWrite: false,
                        side: THREE.DoubleSide
                    })
                );
                mesh.position.copy(dir.clone().multiplyScalar(MARKER_R));
                mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
                scene.add(mesh);
                pulses.push({ mesh, speed: 0.5 + (i % 5) * 0.12, offset: i / 12 });
            });
        }

        const arcs = [];
        if (!reducedMotion) {
            const dotGeom = new THREE.SphereGeometry(0.022, 12, 12);
            top.slice(0, 6).forEach((h, i) => {
                if (h.region.toLowerCase() === String(hq.label).toLowerCase()) return;
                const from = (movedDirs.get(h.region) || latLonToVec3(h.lat, h.lon, 1).normalize())
                    .clone()
                    .multiplyScalar(MARKER_R);
                const hop = Math.acos(
                    THREE.MathUtils.clamp(from.clone().normalize().dot(hqPos.clone().normalize()), -1, 1)
                );
                if (hop < 0.14) return; // origin is practically HQ — skip the nub
                const pts = greatCirclePoints(from, hqPos);
                if (!pts) return;
                const color = new THREE.Color(severityColor(h.maxSeverity));
                const line = new THREE.Line(
                    new THREE.BufferGeometry().setFromPoints(pts),
                    new THREE.LineBasicMaterial({
                        color,
                        transparent: true,
                        opacity: 0.2,
                        blending: THREE.AdditiveBlending,
                        depthWrite: false
                    })
                );
                scene.add(line);
                const dot = new THREE.Mesh(
                    dotGeom,
                    new THREE.MeshBasicMaterial({ color: 0xa7f3d0, transparent: true, opacity: 0.95 })
                );
                scene.add(dot);
                arcs.push({ pts, line, dot, speed: 0.8 + (i % 4) * 0.18, offset: i / 6 });
            });
        }

        // ── sizing / rendering loop ────────────────────────────────
        renderer.setPixelRatio(softwareGpu ? 1 : Math.min(window.devicePixelRatio, 2));
        renderer.setSize(container.clientWidth, container.clientHeight);
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';
        renderer.domElement.style.display = 'block';
        renderer.domElement.setAttribute('aria-label', 'Interactive 3D threat origin globe');
        container.appendChild(renderer.domElement);

        const onResize = () => {
            const w = container.clientWidth;
            const h = container.clientHeight;
            if (w === 0 || h === 0) return;
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
        };
        const ro = new ResizeObserver(onResize);
        ro.observe(container);

        let flyTween = null;
        let hovered = null;
        const hoverTarget = { scale: 1, opacity: 0.3 };
        const hoverCurrent = { scale: 1, opacity: 0.13 };

        const raycast = (clientX, clientY) => {
            const rect = renderer.domElement.getBoundingClientRect();
            const ndc = new THREE.Vector2(
                ((clientX - rect.left) / rect.width) * 2 - 1,
                -((clientY - rect.top) / rect.height) * 2 + 1
            );
            const raycaster = new THREE.Raycaster();
            raycaster.setFromCamera(ndc, camera);

            // sphere front-face intersection acts as occlusion guard
            const sphereHit = raycaster.intersectObject(sphere, false);
            const maxDist = sphereHit.length > 0 ? sphereHit[0].distance : Infinity;

            const hits = raycaster.intersectObjects(markerSpheres, false);
            for (const hit of hits) {
                if (hit.distance > maxDist + 0.01) continue; // far side
                return hit.object.userData.hotspot;
            }
            return null;
        };

        const onPointerMove = (e) => {
            const h = raycast(e.clientX, e.clientY);
            renderer.domElement.style.cursor = h ? 'pointer' : 'grab';
            const rect = renderer.domElement.getBoundingClientRect();
            onTooltip(h ? { ...h, x: e.clientX - rect.left, y: e.clientY - rect.top } : null);
            hovered = h;
            hoverTarget.scale = h ? 1.55 : 1;
            hoverTarget.opacity = h ? 0.3 : 0.13;
        };

        let downPos = null;
        const onPointerDown = (e) => {
            downPos = [e.clientX, e.clientY];
            lastInteract = performance.now();
            applyRotate(); // manual interaction takes over
        };
        const onPointerUp = (e) => {
            const moved = downPos ? Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) : 99;
            downPos = null;
            if (moved < 6) {
                // a tap (not a drag) selects the region
                const h = raycast(e.clientX, e.clientY);
                if (h) onDrill(h);
            }
            // restore the idle spin shortly after the analyst lets go
            clearTimeout(resumeTimer);
            resumeTimer = setTimeout(() => {
                lastInteract = 0;
                applyRotate();
            }, 4000);
        };

        const onLeave = () => {
            hovered = null;
            onTooltip(null);
            renderer.domElement.style.cursor = 'grab';
            hoverTarget.scale = 1;
            hoverTarget.opacity = 0.13;
        };

        renderer.domElement.addEventListener('pointermove', onPointerMove);
        renderer.domElement.addEventListener('pointerleave', onLeave);
        renderer.domElement.addEventListener('pointerup', onPointerUp);

        const flyTo = (targetPos, duration) => {
            flyTween?.cancel?.();
            controls.enabled = false;
            const t = animate(camera.position, {
                x: targetPos.x,
                y: targetPos.y,
                z: targetPos.z,
                duration,
                ease: reducedMotion ? 'linear' : 'inOutCubic',
                onUpdate: () => camera.lookAt(0, 0, 0),
                onComplete: () => {
                    controls.enabled = true;
                    camera.lookAt(0, 0, 0);
                }
            });
            flyTween = t;
        };

        const setDrillFocus = (region, immediate) => {
            const target = HOME.clone();
            ring.visible = false;
            if (!region) lastInteract = 0; // back at world view → resume the spin
            applyRotate();
            const moved = region ? movedDirs.get(region) : null;
            if (region && full.has(region)) {
                const h = full.get(region);
                const dir = (moved || latLonToVec3(h.lat, h.lon, 1).normalize()).clone();
                target.copy(dir.multiplyScalar(2.05));
                target.y += 0.12;
                if (top.some((x) => x.region === region)) {
                    ring.position.copy((moved || latLonToVec3(h.lat, h.lon, 1)).clone().multiplyScalar(MARKER_R));
                    ring.visible = true;
                }
                applyRotate(); // drilled → spin pauses (drillRef is already updated)
            }
            flyTo(target, immediate ? 0 : 950);
        };

        flightRef.current = setDrillFocus;
        setDrillFocus(drill?.region ?? null, true);
        setReady(true);

        let raf = 0;
        const tick = (t) => {
            raf = requestAnimationFrame(tick);
            const time = (t || 0) / 1000;

            const k = 1 - Math.pow(0.001, 1 / 60);
            hoverCurrent.scale += (hoverTarget.scale - hoverCurrent.scale) * k;
            hoverCurrent.opacity += (hoverTarget.opacity - hoverCurrent.opacity) * Math.min(1, k * 1.4);

            for (const core of markerSpheres) {
                const h = core.userData.hotspot;
                const activeHover = hovered && hovered.region === h.region;
                const isDrilled = drill?.region === h.region;
                const drilledBoost = isDrilled ? 1.5 + Math.sin(time * 3) * 0.12 : 1;
                const hoverBoost = activeHover ? hoverCurrent.scale : 1;
                const breathe = reducedMotion ? 1 : 1 + Math.sin(time * core.userData.breatheSpeed + core.userData.phase) * (core.userData.freshest ? 0.09 : 0.045);
                core.scale.setScalar(hoverBoost * drilledBoost * breathe);
                if (core.userData.halo) core.userData.halo.scale.setScalar(hoverBoost * drilledBoost * breathe);
                core.material.opacity = 1;
            }
            hqHalo.material.opacity = 0.16 + Math.sin(time * 2) * 0.05;

            // expanding sonar pulses off the busiest hotspots
            for (const pu of pulses) {
                const ph = (time * pu.speed + pu.offset) % 1;
                pu.mesh.scale.setScalar(0.045 + ph * 0.15);
                pu.mesh.material.opacity = (1 - ph) * 0.3;
            }

            // signal dots racing from origin to HQ along the arcs
            for (const arc of arcs) {
                const u = (time * arc.speed + arc.offset) % 1;
                const idx = u * (arc.pts.length - 1);
                const i0 = Math.floor(idx);
                const i1 = Math.min(arc.pts.length - 1, i0 + 1);
                const f = idx - i0;
                arc.dot.position.copy(arc.pts[i0]).lerp(arc.pts[i1], f);
            }

            if (clouds) clouds.rotation.y += 0.0018;

            ring.lookAt(camera.position);
            if (ring.visible) {
                const pulse = 1 + Math.sin(time * 2.6) * 0.06;
                ring.scale.setScalar(pulse);
                ring.material.opacity = 0.75 + Math.sin(time * 2.6) * 0.2;
            }

            controls.update();
            renderer.render(scene, camera);
        };
        raf = requestAnimationFrame(tick);

        return () => {
            cancelAnimationFrame(raf);
            clearTimeout(resumeTimer);
            flyTween?.cancel?.();
            flightRef.current = null;
            rotateApiRef.current = null;
            ro.disconnect();
            renderer.domElement.removeEventListener('pointermove', onPointerMove);
            renderer.domElement.removeEventListener('pointerleave', onLeave);
            renderer.domElement.removeEventListener('pointerup', onPointerUp);
            sphere.geometry.dispose();
            sphere.material.map?.dispose?.();
            sphere.material.dispose();
            rim.geometry.dispose();
            rim.material.dispose();
            ring.geometry.dispose();
            ring.material.dispose();
            markerSpheres.forEach((m) => {
                m.geometry.dispose();
                m.material.dispose();
            });
            hqCore.geometry.dispose();
            hqCore.material.dispose();
            hqHalo.geometry.dispose();
            hqHalo.material.dispose();
            stars.geometry.dispose();
            stars.material.dispose();
            if (clouds) {
                clouds.geometry.dispose();
                clouds.material.map?.dispose?.();
                clouds.material.dispose();
            }
            pulses.forEach((p) => {
                p.mesh.geometry.dispose();
                p.mesh.material.dispose();
            });
            arcs.forEach((a) => {
                a.line.geometry.dispose();
                a.line.material.dispose();
                a.dot.geometry.dispose();
                a.dot.material.dispose();
            });
            controls.dispose();
            renderer.dispose();
            if (renderer.domElement.parentNode === container) {
                container.removeChild(renderer.domElement);
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hotspots, hq]);

    // watch the drilled region and fly the camera (init handles first value)
    useEffect(() => {
        const region = drill?.region ?? null;
        if (prevDrill.current === region) return;
        prevDrill.current = region;
        flightRef.current?.(region, false);
    }, [drill]);

    return (
        <div className={styles.globeWrap}>
            <div ref={containerRef} className={styles.globeCanvas} />
            {!ready && (
                <div className={styles.globeLoading}>
                    <span className={styles.drillPulse} />
                    <span>Calibrating globe…</span>
                </div>
            )}
        </div>
    );
};

export default GlobeLayer;