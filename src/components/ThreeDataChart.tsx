import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RotateCcw } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import {
  computeNiceAxisScale,
  createRadialShadowTexture,
  createTextBadgeSprite,
  detectSoftwareWebGL,
  disposeObject3D,
  formatChartNumber,
  formatFieldLabel,
  wrapShortLabel,
} from './threeUtils';

interface ThreeDataChartProps {
  chartType: 'bar' | 'line' | 'pie' | 'area';
  data: Record<string, unknown>[];
  xKey: string;
  yKeys: string[];
  height?: number;
}

const PALETTE_HEX = [0x3c8dbc, 0xa61c24, 0x00a65a, 0x2c3e50, 0xf39c12, 0x00c0ef];
const PALETTE_CSS = ['#3c8dbc', '#a61c24', '#00a65a', '#2c3e50', '#f39c12', '#00c0ef'];

export function ThreeDataChart({
  chartType,
  data,
  xKey,
  yKeys,
  height = 330,
}: ThreeDataChartProps) {
  const { theme } = useTheme();
  const mountRef = useRef<HTMLDivElement>(null);
  const resetRef = useRef(0);
  const highlightedIndexRef = useRef<number | null>(null);
  const [hovered, setHovered] = useState<{
    index: number;
    label: string;
    metric: string;
    value: number;
  } | null>(null);
  const [webglError, setWebglError] = useState(false);

  const normalized = useMemo(() => {
    if (!data || data.length === 0 || yKeys.length === 0) return [];
    return data.slice(0, 14).map((row) => {
      const label = row[xKey] !== null && row[xKey] !== undefined ? String(row[xKey]) : 'Unknown';
      const values = yKeys.map((yk) => {
        const n = Number(row[yk]);
        return Number.isFinite(n) ? Math.max(0, n) : 0;
      });
      return { label, values };
    });
  }, [data, xKey, yKeys]);

  const totalPieValue = useMemo(() => {
    if (chartType !== 'pie') return 0;
    return normalized.reduce((acc, item) => acc + (item.values[0] || 0), 0);
  }, [chartType, normalized]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || normalized.length === 0) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 520, height);
    container.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    const isDark = theme === 'dark';
    scene.fog = new THREE.FogExp2(isDark ? 0x161e26 : 0xf4f7fa, 0.016);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      40,
      (container.clientWidth || 520) / height,
      0.1,
      100
    );

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = true;
    controls.minDistance = 4.0;
    controls.maxDistance = 18;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minPolarAngle = Math.PI * 0.1;

    // 3-point lighting + hemisphere
    const hemi = new THREE.HemisphereLight(
      isDark ? 0xdbeafe : 0xffffff,
      isDark ? 0x0f172a : 0xcbd5e1,
      0.9
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.75);
    keyLight.position.set(6, 9, 6);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x3c8dbc, 1.1);
    rimLight.position.set(-6, 4, -5);
    scene.add(rimLight);

    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(13, 9),
      new THREE.MeshBasicMaterial({
        map: createRadialShadowTexture(),
        transparent: true,
        depthWrite: false,
        opacity: isDark ? 0.5 : 0.22,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.04;
    scene.add(shadowPlane);

    const labelTextColor = isDark ? '#f1f5f9' : '#0f172a';
    const labelMutedColor = isDark ? '#cbd5e1' : '#334155';
    const badgeBg = isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.95)';
    const badgeBorder = isDark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(148, 163, 184, 0.5)';
    const axisLineColor = isDark ? 0x64748b : 0x475569;
    const gridLineColor = isDark ? 0x334155 : 0xcbd5e1;

    const interactiveMeshes: THREE.Mesh[] = [];
    const animTargets: Array<{
      mesh: THREE.Mesh;
      targetScaleY: number;
      targetPosY: number;
      valueSprite?: THREE.Sprite;
      unitHeight?: number;
    }> = [];

    let defaultPos: THREE.Vector3;
    let defaultTarget: THREE.Vector3;

    if (chartType === 'pie') {
      defaultPos = new THREE.Vector3(0, 5.5, 6.8);
      defaultTarget = new THREE.Vector3(0, 0.45, 0.15);

      const gridHelper = new THREE.GridHelper(
        10,
        12,
        isDark ? 0x334155 : 0xcbd5e1,
        isDark ? 0x1e293b : 0xe2e8f0
      );
      gridHelper.position.y = 0.001;
      scene.add(gridHelper);

      const stageMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(4.2, 4.4, 0.14, 64),
        new THREE.MeshStandardMaterial({
          color: isDark ? 0x0f172a : 0xe2e8f0,
          roughness: 0.45,
          metalness: 0.45,
        })
      );
      stageMesh.position.y = -0.08;
      stageMesh.receiveShadow = true;
      scene.add(stageMesh);

      const total = normalized.reduce((acc, item) => acc + item.values[0], 0) || 1;
      let startAngle = 0;
      const outerR = 2.35;
      const innerR = 0.98;

      const leaderMat = new THREE.LineBasicMaterial({
        color: axisLineColor,
        transparent: true,
        opacity: 0.7,
      });

      normalized.forEach((item, idx) => {
        const val = item.values[0];
        const sweep = Math.max(0.08, (val / total) * Math.PI * 2);
        const endAngle = startAngle + sweep - 0.03;
        const midAngle = startAngle + sweep * 0.5;

        const shape = new THREE.Shape();
        shape.absarc(0, 0, outerR, startAngle, Math.max(startAngle + 0.02, endAngle), false);
        shape.lineTo(
          Math.cos(Math.max(startAngle + 0.02, endAngle)) * innerR,
          Math.sin(Math.max(startAngle + 0.02, endAngle)) * innerR
        );
        shape.absarc(0, 0, innerR, Math.max(startAngle + 0.02, endAngle), startAngle, true);
        shape.closePath();

        const depth = 0.38 + (val / total) * 1.05;
        const geom = new THREE.ExtrudeGeometry(shape, {
          depth,
          bevelEnabled: true,
          bevelThickness: 0.05,
          bevelSize: 0.04,
          bevelSegments: 2,
          curveSegments: 28,
        });
        geom.rotateX(-Math.PI / 2);

        const colorHex = PALETTE_HEX[idx % PALETTE_HEX.length];
        const mat = new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: colorHex,
          emissiveIntensity: 0.14,
          roughness: 0.28,
          metalness: 0.35,
        });

        const wedge = new THREE.Mesh(geom, mat);
        wedge.castShadow = true;
        wedge.receiveShadow = true;
        wedge.scale.y = 0.01;
        wedge.userData = {
          index: idx,
          label: item.label,
          metric: yKeys[0],
          value: val,
          baseY: 0.02,
        };
        scene.add(wedge);
        interactiveMeshes.push(wedge);
        animTargets.push({ mesh: wedge, targetScaleY: 1, targetPosY: 0.02 });

        // Note: rotateX(-PI/2) maps 2D (x, y) -> 3D (x, 0, -y)
        const pct = ((val / total) * 100).toFixed(1);
        const anchorR = (innerR + outerR) * 0.55;
        const labelR = outerR + 0.72;
        const ax = Math.cos(midAngle) * anchorR;
        const az = -Math.sin(midAngle) * anchorR;
        const lx = Math.cos(midAngle) * labelR;
        const lz = -Math.sin(midAngle) * labelR;
        const ly = depth + 0.55;

        const stemGeom = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(ax, depth + 0.08, az),
          new THREE.Vector3(lx, ly - 0.14, lz),
        ]);
        scene.add(new THREE.Line(stemGeom, leaderMat));

        const callout = createTextBadgeSprite(
          [`${wrapShortLabel(item.label, 14, 1)[0]}`, `${formatChartNumber(val)} (${pct}%)`],
          {
            fontSize: 22,
            fontWeight: '700',
            textColor: labelTextColor,
            bgColor: badgeBg,
            borderColor: PALETTE_CSS[idx % PALETTE_CSS.length],
            worldHeight: 0.34,
            anisotropy: maxAnisotropy,
            depthTest: false,
          }
        );
        callout.position.set(lx, ly, lz);
        scene.add(callout);

        startAngle += sweep;
      });
    } else {
      const rawMax = Math.max(1, ...normalized.flatMap((d) => d.values));
      const { niceMax, ticks } = computeNiceAxisScale(rawMax, 4);
      const chartHeight = 3.0;
      const count = normalized.length;
      const seriesCount = yKeys.length;
      const span = Math.min(7.8, Math.max(3.2, count * 0.88));
      const stepX = count > 1 ? span / (count - 1) : 0;
      const colWidth = Math.min(0.46, Math.max(0.24, (span / Math.max(count, 1)) * 0.56));

      const leftAxisX = -span / 2 - Math.max(0.7, colWidth * 1.45);
      const rightEdgeX = span / 2 + Math.max(0.55, colWidth * 1.15);
      const backZ = -Math.max(0.95, seriesCount * colWidth * 0.75 + 0.45);
      const frontZ = Math.max(0.95, seriesCount * colWidth * 0.75 + 0.45);
      const staggerCategories = count > 5;

      defaultTarget = new THREE.Vector3(-0.15, 1.25, 0.22);
      defaultPos = new THREE.Vector3(
        span * 0.28 + 1.5,
        4.15,
        Math.max(7.9, span * 1.16)
      );

      // Subtle floor grid sized around axes
      const gridHelper = new THREE.GridHelper(
        Math.max(10, Math.ceil(span + 4)),
        12,
        isDark ? 0x334155 : 0xcbd5e1,
        isDark ? 0x1e293b : 0xe2e8f0
      );
      gridHelper.position.y = 0.001;
      scene.add(gridHelper);

      const spineMat = new THREE.LineBasicMaterial({ color: axisLineColor });
      const backGridMat = new THREE.LineBasicMaterial({
        color: gridLineColor,
        transparent: true,
        opacity: isDark ? 0.55 : 0.75,
      });

      // Y-axis vertical spine + X-axis front/back/left baselines
      const ySpineGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(leftAxisX, 0.015, backZ),
        new THREE.Vector3(leftAxisX, chartHeight + 0.28, backZ),
      ]);
      scene.add(new THREE.Line(ySpineGeom, spineMat));

      const xFrontGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(leftAxisX, 0.015, frontZ),
        new THREE.Vector3(rightEdgeX, 0.015, frontZ),
      ]);
      scene.add(new THREE.Line(xFrontGeom, spineMat));

      const xBackGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(leftAxisX, 0.015, backZ),
        new THREE.Vector3(rightEdgeX, 0.015, backZ),
      ]);
      scene.add(new THREE.Line(xBackGeom, spineMat));

      const zLeftGeom = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(leftAxisX, 0.015, backZ),
        new THREE.Vector3(leftAxisX, 0.015, frontZ),
      ]);
      scene.add(new THREE.Line(zLeftGeom, spineMat));

      // Y-axis ticks, backplane horizontal gridlines, and tick value markings
      ticks.forEach((tickVal) => {
        const ty = Math.max(0.015, (tickVal / niceMax) * chartHeight + 0.02);

        const hLineGeom = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(leftAxisX, ty, backZ),
          new THREE.Vector3(rightEdgeX, ty, backZ),
        ]);
        scene.add(new THREE.Line(hLineGeom, backGridMat));

        const tickGeom = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(leftAxisX - 0.14, ty, backZ),
          new THREE.Vector3(leftAxisX, ty, backZ),
        ]);
        scene.add(new THREE.Line(tickGeom, spineMat));

        const tickSprite = createTextBadgeSprite(formatChartNumber(tickVal), {
          fontSize: 24,
          fontWeight: '700',
          textColor: labelMutedColor,
          bgColor: badgeBg,
          borderColor: badgeBorder,
          worldHeight: 0.25,
          anisotropy: maxAnisotropy,
          depthTest: false,
          paddingX: 12,
          paddingY: 6,
        });
        tickSprite.position.set(leftAxisX - 0.46, ty, backZ);
        scene.add(tickSprite);
      });

      // Y-axis title badge
      const yAxisTitle = yKeys.map(formatFieldLabel).join(' / ').toUpperCase();
      const yTitleSprite = createTextBadgeSprite(yAxisTitle, {
        fontSize: 22,
        fontWeight: '700',
        textColor: isDark ? '#93c5fd' : '#1e40af',
        bgColor: isDark ? 'rgba(30, 58, 138, 0.45)' : 'rgba(239, 246, 255, 0.96)',
        borderColor: isDark ? 'rgba(96, 165, 250, 0.45)' : 'rgba(59, 130, 246, 0.35)',
        worldHeight: 0.25,
        anisotropy: maxAnisotropy,
        depthTest: false,
        paddingX: 14,
        paddingY: 7,
      });
      yTitleSprite.position.set(leftAxisX - 0.15, chartHeight + 0.62, backZ);
      scene.add(yTitleSprite);

      // X-axis title badge
      const xAxisTitle = formatFieldLabel(xKey).toUpperCase();
      const xTitleSprite = createTextBadgeSprite(xAxisTitle, {
        fontSize: 22,
        fontWeight: '700',
        textColor: isDark ? '#93c5fd' : '#1e40af',
        bgColor: isDark ? 'rgba(30, 58, 138, 0.45)' : 'rgba(239, 246, 255, 0.96)',
        borderColor: isDark ? 'rgba(96, 165, 250, 0.45)' : 'rgba(59, 130, 246, 0.35)',
        worldHeight: 0.24,
        anisotropy: maxAnisotropy,
        depthTest: false,
        paddingX: 14,
        paddingY: 6,
      });
      xTitleSprite.position.set(0, 0.08, frontZ + (staggerCategories ? 1.55 : 1.15));
      scene.add(xTitleSprite);

      const capMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.18,
        metalness: 0.88,
      });

      const ribbonPoints: THREE.Vector3[] = [];

      normalized.forEach((item, idx) => {
        const xBase = count > 1 ? -span / 2 + idx * stepX : 0;

        // X-axis tick stem & category label under each bar group
        const catZ = frontZ + (staggerCategories ? (idx % 2 === 0 ? 0.48 : 0.98) : 0.56);
        const catTickGeom = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(xBase, 0.015, frontZ),
          new THREE.Vector3(xBase, 0.015, catZ - 0.12),
        ]);
        scene.add(new THREE.Line(catTickGeom, spineMat));

        const wrappedCat = wrapShortLabel(item.label, count > 7 ? 11 : 15, 2);
        const catSprite = createTextBadgeSprite(wrappedCat, {
          fontSize: 22,
          fontWeight: '700',
          textColor: labelTextColor,
          bgColor: badgeBg,
          borderColor: badgeBorder,
          worldHeight: count > 8 ? 0.23 : 0.26,
          anisotropy: maxAnisotropy,
          depthTest: false,
          paddingX: 12,
          paddingY: 6,
        });
        catSprite.position.set(xBase, 0.14, catZ);
        scene.add(catSprite);

        item.values.forEach((val, sIdx) => {
          const zOffset =
            seriesCount > 1 ? (sIdx - (seriesCount - 1) / 2) * (colWidth * 1.35) : 0;
          const h = Math.max(0.08, (val / niceMax) * chartHeight);

          const w = colWidth * 0.5;
          const d = colWidth * 0.5;
          const shape = new THREE.Shape();
          shape.moveTo(-w, -d);
          shape.lineTo(w, -d);
          shape.lineTo(w, d);
          shape.lineTo(-w, d);
          shape.closePath();

          const geom = new THREE.ExtrudeGeometry(shape, {
            depth: 1,
            bevelEnabled: true,
            bevelThickness: 0.03,
            bevelSize: 0.03,
            bevelSegments: 2,
          });
          geom.rotateX(-Math.PI / 2);

          const colorHex = PALETTE_HEX[(seriesCount > 1 ? sIdx : idx) % PALETTE_HEX.length];
          const mat = new THREE.MeshStandardMaterial({
            color: colorHex,
            emissive: colorHex,
            emissiveIntensity: 0.14,
            roughness: 0.26,
            metalness: 0.38,
          });

          const bar = new THREE.Mesh(geom, mat);
          bar.position.set(xBase, 0.02, zOffset);
          bar.scale.set(1, 0.01, 1);
          bar.castShadow = true;
          bar.receiveShadow = true;
          bar.userData = {
            index: idx,
            label: item.label,
            metric: yKeys[sIdx],
            value: val,
            baseY: 0.02,
          };

          const plinth = new THREE.Mesh(
            new THREE.BoxGeometry(colWidth * 1.18, 0.05, colWidth * 1.18),
            capMat
          );
          plinth.position.set(xBase, 0.025, zOffset);
          scene.add(plinth);
          scene.add(bar);

          // Exact numeric value label anchored above the bar
          const valSprite = createTextBadgeSprite(formatChartNumber(val), {
            fontSize: 24,
            fontWeight: '700',
            textColor: labelTextColor,
            bgColor: badgeBg,
            borderColor: PALETTE_CSS[(seriesCount > 1 ? sIdx : idx) % PALETTE_CSS.length],
            worldHeight: 0.25,
            anisotropy: maxAnisotropy,
            depthTest: false,
            paddingX: 11,
            paddingY: 5,
          });
          valSprite.position.set(xBase, 0.32, zOffset);
          scene.add(valSprite);

          interactiveMeshes.push(bar);
          animTargets.push({
            mesh: bar,
            targetScaleY: h,
            targetPosY: 0.02,
            valueSprite: valSprite,
            unitHeight: 1,
          });

          if ((chartType === 'line' || chartType === 'area') && sIdx === 0) {
            ribbonPoints.push(new THREE.Vector3(xBase, h + 0.12, zOffset));
          }
        });
      });

      if ((chartType === 'line' || chartType === 'area') && ribbonPoints.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(ribbonPoints);
        const tubeGeom = new THREE.TubeGeometry(curve, 36, 0.045, 10, false);
        const tubeMat = new THREE.MeshStandardMaterial({
          color: 0x3c8dbc,
          emissive: 0x2b6b94,
          emissiveIntensity: 0.45,
          roughness: 0.2,
          metalness: 0.65,
        });
        const tube = new THREE.Mesh(tubeGeom, tubeMat);
        tube.castShadow = true;
        scene.add(tube);
      }
    }

    camera.position.copy(defaultPos);
    controls.target.copy(defaultTarget);
    controls.update();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycaster hover inspection
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let lastRaycast = 0;
    let activeMesh: THREE.Mesh | null = null;

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycast < 40) return;
      lastRaycast = now;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(interactiveMeshes, false);

      if (activeMesh && (!hits.length || hits[0].object !== activeMesh)) {
        const mat = activeMesh.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = 0.14;
        activeMesh = null;
      }

      if (hits.length > 0) {
        const hit = hits[0].object as THREE.Mesh;
        activeMesh = hit;
        const mat = hit.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = 0.72;
        renderer.domElement.style.cursor = 'pointer';
        setHovered({
          index: hit.userData.index,
          label: hit.userData.label,
          metric: hit.userData.metric,
          value: hit.userData.value,
        });
      } else {
        renderer.domElement.style.cursor = 'grab';
        setHovered(null);
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 520;
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let lastReset = resetRef.current;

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

      if (resetRef.current !== lastReset) {
        lastReset = resetRef.current;
        camera.position.copy(defaultPos);
        controls.target.copy(defaultTarget);
        controls.update();
      }

      const extHover = highlightedIndexRef.current;

      for (const item of animTargets) {
        item.mesh.scale.y = THREE.MathUtils.damp(item.mesh.scale.y, item.targetScaleY, 7, delta);
        const isFocused =
          item.mesh === activeMesh || (extHover !== null && item.mesh.userData.index === extHover);
        const lift = isFocused ? item.targetPosY + 0.12 : item.targetPosY;
        item.mesh.position.y = THREE.MathUtils.damp(item.mesh.position.y, lift, 10, delta);

        const mat = item.mesh.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = isFocused ? 0.68 : 0.14;

        if (item.valueSprite) {
          item.valueSprite.position.y = item.mesh.position.y + item.mesh.scale.y + 0.27;
        }
      }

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
      controls.dispose();
      disposeObject3D(scene);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [normalized, chartType, xKey, yKeys, height, theme]);

  if (normalized.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        No records returned from database.
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="relative w-full overflow-hidden rounded-lg border border-[#d2d6de] bg-[#f8fafc] dark:border-slate-800 dark:bg-[#0f1419]">
        <div ref={mountRef} style={{ height }} className="w-full" />

        {webglError && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/85 p-4 text-xs text-slate-300">
            WebGL 3D view unavailable on this device. Switch to 2D Flat above.
          </div>
        )}

        {/* Top-right hover inspector (kept away from left Y-axis ticks) */}
        <div className="pointer-events-none absolute top-2.5 right-2.5 z-10 rounded-lg border border-[#d2d6de] bg-white/95 px-3 py-1.5 text-xs text-slate-900 shadow-sm dark:border-white/10 dark:bg-[#1a2226]/95 dark:text-white">
          {hovered ? (
            <div>
              <span className="font-semibold text-[#3c8dbc] dark:text-[#6cb6e3]">{hovered.label}</span>
              <span className="mx-1.5 text-slate-400">·</span>
              <span className="font-mono tabular-nums">
                {formatFieldLabel(hovered.metric)}: {formatChartNumber(hovered.value)}
              </span>
            </div>
          ) : (
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Drag to orbit · Scroll to zoom · Hover to inspect
            </div>
          )}
        </div>

        {/* Reset Camera button */}
        <button
          type="button"
          onClick={() => {
            resetRef.current += 1;
          }}
          className="absolute right-2.5 bottom-2.5 z-10 inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white/95 px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-xs hover:bg-white dark:border-white/15 dark:bg-slate-950/90 dark:text-slate-200 dark:hover:bg-slate-900"
        >
          <RotateCcw className="h-3 w-3" />
          Reset View
        </button>
      </div>

      {/* Readable Marked Legend & Value Key Strip */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200/80 bg-[#f8fafc] px-2.5 py-2 dark:border-slate-800 dark:bg-[#0f1419]/70">
        {normalized.map((item, idx) => {
          const val = item.values[0] ?? 0;
          const color =
            yKeys.length > 1 ? PALETTE_CSS[0] : PALETTE_CSS[idx % PALETTE_CSS.length];
          const pctText =
            chartType === 'pie' && totalPieValue > 0
              ? ` (${((val / totalPieValue) * 100).toFixed(1)}%)`
              : '';
          const isHighlighted = hovered?.index === idx;
          return (
            <button
              key={`${item.label}-${idx}`}
              type="button"
              onMouseEnter={() => {
                highlightedIndexRef.current = idx;
                setHovered({
                  index: idx,
                  label: item.label,
                  metric: yKeys[0],
                  value: val,
                });
              }}
              onMouseLeave={() => {
                highlightedIndexRef.current = null;
                setHovered((prev) => (prev?.index === idx ? null : prev));
              }}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors ${
                isHighlighted
                  ? 'border-[#3c8dbc] bg-[#3c8dbc]/10 text-slate-900 dark:text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-[#3c8dbc]/50 dark:border-slate-800 dark:bg-[#161e26] dark:text-slate-300'
              }`}
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-xs"
                style={{ backgroundColor: color }}
              />
              <span className="max-w-[165px] truncate font-medium">{item.label}</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums dark:text-white">
                {yKeys.length > 1
                  ? item.values.map(formatChartNumber).join(' / ')
                  : `${formatChartNumber(val)}${pctText}`}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
