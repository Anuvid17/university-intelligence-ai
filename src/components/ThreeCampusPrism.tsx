import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { createRadialShadowTexture, detectSoftwareWebGL, disposeObject3D } from './threeUtils';

const TABLE_NODES = [
  { name: 'students', role: 'Scholar profiles & departments', color: 0x3c8dbc },
  { name: 'courses', role: 'Academic curriculum catalog', color: 0xa61c24 },
  { name: 'enrollments', role: 'Student-course registrations', color: 0x00c0ef },
  { name: 'attendance', role: 'Session attendance tracking', color: 0x00a65a },
  { name: 'assessments', role: 'Exam marks & academic grades', color: 0xf39c12 },
  { name: 'fee_payments', role: 'Tuition ledger & balances', color: 0x5fa8d3 },
];

interface ThreeCampusPrismProps {
  compact?: boolean;
  className?: string;
}

export function ThreeCampusPrism({ compact = false, className = '' }: ThreeCampusPrismProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);
  const explodeTargetRef = useRef(0);
  const resetSignalRef = useRef(0);

  const [paused, setPaused] = useState(false);
  const [explode, setExplode] = useState(0);
  const [hoveredNode, setHoveredNode] = useState<{ name: string; role: string } | null>(null);
  const [webglLost, setWebglLost] = useState(false);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    explodeTargetRef.current = explode;
  }, [explode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglLost(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 500, container.clientHeight || 420);

    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x1a2226, 0.03);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || 500) / (container.clientHeight || 420),
      0.1,
      100
    );
    camera.position.set(0, 2.2, compact ? 7.2 : 8.2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 4.6;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI * 0.62;
    controls.minPolarAngle = Math.PI * 0.18;

    // 3-Point studio lighting + HemisphereLight
    const hemi = new THREE.HemisphereLight(0xb8d4e8, 0x1a2226, 0.8);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5eb, 1.85);
    keyLight.position.set(5, 7, 5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x3c8dbc, 1.45);
    rimLight.position.set(-5, 3, -5);
    scene.add(rimLight);

    // Master sculpture group (bottom-grounded plinth + suspended prism core)
    const sculpture = new THREE.Group();
    scene.add(sculpture);

    // 1. Contact shadow plane
    const shadowTex = createRadialShadowTexture();
    const contactPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(6.5, 6.5),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.7 })
    );
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.y = -2.02;
    sculpture.add(contactPlane);

    // 2. Stepped architectural pedestal (3 parts)
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.42,
      metalness: 0.65,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.18,
      metalness: 0.92,
    });

    const baseTier1 = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.35, 0.22, 48), baseMat);
    baseTier1.position.y = -1.9;
    baseTier1.receiveShadow = true;
    sculpture.add(baseTier1);

    const baseTier2 = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.7, 0.18, 48), baseMat);
    baseTier2.position.y = -1.7;
    baseTier2.receiveShadow = true;
    sculpture.add(baseTier2);

    const baseRing = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.025, 16, 72), trimMat);
    baseRing.rotation.x = Math.PI / 2;
    baseRing.position.y = -1.6;
    sculpture.add(baseRing);

    // 3. Central crystalline assembly
    const coreGroup = new THREE.Group();
    coreGroup.position.y = 0.25;
    sculpture.add(coreGroup);

    const innerCoreMat = new THREE.MeshStandardMaterial({
      color: 0x3c8dbc,
      emissive: 0x2b6b94,
      emissiveIntensity: 0.8,
      roughness: 0.2,
      metalness: 0.35,
    });
    const innerCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.72, 0), innerCoreMat);
    innerCore.castShadow = true;
    coreGroup.add(innerCore);

    const cageMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.16,
      metalness: 0.9,
      wireframe: true,
    });
    const cageMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.08, 0), cageMat);
    coreGroup.add(cageMesh);

    const outerGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x9ecce8,
      roughness: 0.08,
      metalness: 0.05,
      transmission: isSoftwareGl ? 0 : 0.72,
      transparent: true,
      opacity: isSoftwareGl ? 0.34 : 0.92,
      ior: 1.52,
      thickness: 1.2,
      clearcoat: 1.0,
      depthWrite: false,
    });
    const outerGlass = new THREE.Mesh(new THREE.OctahedronGeometry(1.38, 1), outerGlassMat);
    outerGlass.renderOrder = 2;
    coreGroup.add(outerGlass);

    // 4. Dual brushed titanium orbital gyro rings
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.88, 0.032, 16, 96), trimMat);
    ring1.rotation.x = Math.PI * 0.36;
    ring1.rotation.y = Math.PI * 0.14;
    coreGroup.add(ring1);

    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(2.22, 0.024, 16, 96), trimMat);
    ring2.rotation.x = -Math.PI * 0.28;
    ring2.rotation.z = Math.PI * 0.22;
    coreGroup.add(ring2);

    // 5. Six orbiting schema monolith satellites
    const satelliteGroup = new THREE.Group();
    coreGroup.add(satelliteGroup);

    const clickableMeshes: THREE.Mesh[] = [];
    const nodeGroups: Array<{ group: THREE.Group; baseRadius: number; angle: number; yOffset: number }> = [];

    TABLE_NODES.forEach((node, idx) => {
      const angle = (idx / TABLE_NODES.length) * Math.PI * 2;
      const baseRadius = 2.45;
      const yOffset = Math.sin(idx * 1.4) * 0.42;

      const nodeContainer = new THREE.Group();
      const pillar = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.46, 0.28),
        new THREE.MeshStandardMaterial({
          color: node.color,
          emissive: node.color,
          emissiveIntensity: 0.25,
          roughness: 0.28,
          metalness: 0.55,
        })
      );
      pillar.castShadow = true;
      pillar.userData = { nodeName: node.name, nodeRole: node.role, baseColor: node.color };
      clickableMeshes.push(pillar);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.34), trimMat);
      cap.position.y = 0.26;
      nodeContainer.add(pillar);
      nodeContainer.add(cap);

      nodeContainer.position.set(Math.cos(angle) * baseRadius, yOffset, Math.sin(angle) * baseRadius);
      satelliteGroup.add(nodeContainer);
      nodeGroups.push({ group: nodeContainer, baseRadius, angle, yOffset });
    });

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycaster for hovering the 6 database table nodes
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let lastRaycast = 0;
    let activeHover: THREE.Mesh | null = null;

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycast < 45) return;
      lastRaycast = now;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);

      if (activeHover && (!hits.length || hits[0].object !== activeHover)) {
        const mat = activeHover.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = 0.25;
        activeHover.scale.set(1, 1, 1);
        activeHover = null;
      }

      if (hits.length > 0) {
        const hitMesh = hits[0].object as THREE.Mesh;
        activeHover = hitMesh;
        const mat = hitMesh.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = 0.9;
        hitMesh.scale.set(1.18, 1.18, 1.18);
        renderer.domElement.style.cursor = 'pointer';
        setHoveredNode({
          name: hitMesh.userData.nodeName,
          role: hitMesh.userData.nodeRole,
        });
      } else {
        renderer.domElement.style.cursor = 'grab';
        setHoveredNode(null);
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 500;
      const h = container.clientHeight || 420;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    const clock = new THREE.Clock();
    let frameId = 0;
    let currentExplode = 0;
    let lastResetSignal = resetSignalRef.current;
    let simTime = 0;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    };

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.1);

      if (resetSignalRef.current !== lastResetSignal) {
        lastResetSignal = resetSignalRef.current;
        camera.position.set(0, 2.2, compact ? 7.2 : 8.2);
        controls.target.set(0, 0, 0);
        controls.update();
      }

      if (!pausedRef.current) {
        simTime += delta;
        innerCore.rotation.y += delta * 0.55;
        innerCore.rotation.x = Math.sin(simTime * 0.7) * 0.2;
        cageMesh.rotation.y -= delta * 0.28;
        outerGlass.rotation.y += delta * 0.18;
        ring1.rotation.z += delta * 0.32;
        ring2.rotation.y -= delta * 0.25;
        satelliteGroup.rotation.y += delta * 0.22;
      }

      currentExplode = THREE.MathUtils.damp(currentExplode, explodeTargetRef.current, 6, delta);
      outerGlass.scale.setScalar(1 + currentExplode * 0.25);
      cageMesh.scale.setScalar(1 + currentExplode * 0.15);
      nodeGroups.forEach((n) => {
        const r = n.baseRadius + currentExplode * 0.85;
        n.group.position.set(
          Math.cos(n.angle) * r,
          n.yOffset + Math.sin(simTime * 1.3 + n.angle) * 0.08,
          Math.sin(n.angle) * r
        );
      });

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [compact]);

  return (
    <div className={`relative h-full w-full overflow-hidden ${className}`}>
      <div ref={mountRef} className="h-full w-full" />

      {webglLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/90 p-6 text-center text-xs text-slate-300">
          Interactive 3D scene paused (WebGL context unavailable).
        </div>
      )}

      {hoveredNode && (
        <div className="pointer-events-none absolute top-5 right-5 z-20 rounded-lg border border-white/15 bg-[#1a2226]/90 px-3.5 py-2 text-xs text-white shadow-lg">
          <div className="font-mono font-semibold text-[#6cb6e3]">{hoveredNode.name}</div>
          <div className="mt-0.5 text-[11px] text-slate-300">{hoveredNode.role}</div>
        </div>
      )}

      {/* Compact non-occluding bottom control bar */}
      <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-white/15 bg-[#1a2226]/85 px-3.5 py-2 text-xs text-slate-200">
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          className="inline-flex items-center gap-1.5 whitespace-nowrap font-medium hover:text-white"
        >
          {paused ? <Play className="h-3.5 w-3.5 text-[#6cb6e3]" /> : <Pause className="h-3.5 w-3.5 text-[#6cb6e3]" />}
          {paused ? 'Resume' : 'Pause'}
        </button>

        <div className="h-3.5 w-px bg-white/15" />

        <label className="flex items-center gap-2 whitespace-nowrap text-[11px] text-slate-300">
          <span>Expand</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={explode}
            onChange={(e) => setExplode(Number(e.target.value))}
            className="h-1.5 w-20 accent-[#3c8dbc]"
          />
        </label>

        <div className="h-3.5 w-px bg-white/15" />

        <button
          type="button"
          onClick={() => {
            setExplode(0);
            resetSignalRef.current += 1;
          }}
          className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium hover:text-white"
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
      </div>
    </div>
  );
}
