"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  ArrowRight,
  Box,
  Compass,
  Eye,
  MapPin,
  RotateCcw,
  RotateCw,
  Snowflake,
  Thermometer,
} from "lucide-react";
import { BinOccupancy, StorageRecommendation } from "@/lib/types";
import { useLanguage } from "@/context/LanguageContext";
import { cn } from "@/lib/utils";
import { Badge, Button } from "@/components/ui/primitives";

interface Warehouse3DMapProps {
  bins: BinOccupancy[];
  recommendations: StorageRecommendation[];
  onApplyMove?: (recId: string, batchId: number, targetBinId: number, title: string) => void;
  busyId?: string | null;
}

type CameraPreset = "iso" | "top" | "dock";

function makeLabelSprite(code: string, fillPct: number, condition: string, isQuar: boolean): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 84;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    // Pill background
    ctx.fillStyle = isQuar
      ? "rgba(190, 18, 60, 0.94)"
      : condition === "COLD_2_8C" || condition === "FROZEN"
      ? "rgba(3, 105, 161, 0.94)"
      : "rgba(15, 41, 66, 0.94)";
    ctx.beginPath();
    ctx.roundRect(8, 8, 240, 68, 16);
    ctx.fill();

    // Accent left strip
    ctx.fillStyle = isQuar
      ? "#FDA4AF"
      : fillPct > 85
      ? "#FB7185"
      : fillPct >= 60
      ? "#FBBF24"
      : "#10B981";
    ctx.beginPath();
    ctx.roundRect(8, 8, 10, 68, [16, 0, 0, 16]);
    ctx.fill();

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 24px monospace";
    ctx.textAlign = "left";
    ctx.fillText(code, 28, 39);

    ctx.fillStyle = "#CBD5E1";
    ctx.font = "600 17px sans-serif";
    ctx.fillText(`${fillPct}% FULL · ${condition}`, 28, 63);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.9, 0.95, 1);
  return sprite;
}

function makeFloorTag(text: string, bg: string, fg: string): THREE.Mesh {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(6, 6, 500, 84, 18);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.font = "bold 36px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 256, 48);
  }
  const tex = new THREE.CanvasTexture(canvas);
  const geo = new THREE.PlaneGeometry(5.6, 1.05);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

export function Warehouse3DMap({
  bins,
  recommendations,
  onApplyMove,
  busyId,
}: Warehouse3DMapProps) {
  const { t } = useLanguage();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [selectedBinId, setSelectedBinId] = useState<number | null>(bins[0]?.bin_id ?? null);
  const [autoRotate, setAutoRotate] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const autoRotateRef = useRef(false);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  // Compute deterministic 3D coordinates for every bin based on warehouse_type & dock_distance_score
  const binPositions = useMemo(() => {
    const posMap = new Map<number, { x: number; z: number }>();
    const mainBins = bins.filter((b) => b.warehouse_type === "MAIN");
    const bufBins = bins.filter((b) => b.warehouse_type === "BUFFER");
    const blkBins = bins.filter((b) => b.warehouse_type === "BLOCKING_ZONE");

    // MAIN warehouse bins in center (x: -4.2 to +2.4, z ordered by dock_distance_score from front +2.5 to back -5.5)
    mainBins.forEach((b, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = -3.8 + col * 3.4;
      const distNorm = (b.dock_distance_score - 1) / 9; // 0 near dock, 1 deep back
      const z = 2.6 - distNorm * 6.8 - row * 0.6;
      posMap.set(b.bin_id, { x, z });
    });

    // BUFFER bins near front-left Loading Dock staging
    bufBins.forEach((b, idx) => {
      posMap.set(b.bin_id, { x: -7.8, z: 3.4 - idx * 3.4 });
    });

    // BLOCKING_ZONE / Quarantine bins isolated on the right wing
    blkBins.forEach((b, idx) => {
      posMap.set(b.bin_id, { x: 7.4, z: 1.8 - idx * 3.6 });
    });

    return posMap;
  }, [bins]);

  const setCameraPreset = (preset: CameraPreset) => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    if (preset === "iso") {
      cam.position.set(11.5, 11.2, 13.5);
      ctrl.target.set(0, 0.8, 0);
    } else if (preset === "top") {
      cam.position.set(0, 21.5, 0.01);
      ctrl.target.set(0, 0, 0);
    } else if (preset === "dock") {
      cam.position.set(-1.5, 6.5, 15.8);
      ctrl.target.set(0, 1.2, -1);
    }
    ctrl.update();
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    } catch {
      setWebglError("WebGL 3D rendering is unavailable in this browser. Switch to 2D Grid view.");
      return;
    }

    const width = container.clientWidth || 860;
    const height = 470;
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf1f5f9);
    scene.fog = new THREE.Fog(0xf1f5f9, 28, 52);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(11.5, 11.2, 13.5);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.minDistance = 7;
    controls.maxDistance = 32;
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 0.85;
    controls.target.set(0, 0.8, 0);
    controls.update();
    controlsRef.current = controls;

    // Lighting
    const hemi = new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.05);
    scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.15);
    dirLight.position.set(12, 20, 14);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    dirLight.shadow.camera.near = 2;
    dirLight.shadow.camera.far = 48;
    const d = 16;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    scene.add(dirLight);

    // Concrete Floor Slab
    const floorGeo = new THREE.BoxGeometry(22, 0.3, 15.5);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.set(0, -0.15, -0.2);
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(22, 22, 0x94a3b8, 0xcbd5e1);
    grid.position.set(0, 0.01, -0.2);
    scene.add(grid);

    // Zone Floor Pads: Buffer (left), Main (center), Quarantine (right), Loading Dock Apron (front)
    const addZonePad = (x: number, z: number, w: number, depth: number, color: number) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, depth),
        new THREE.MeshStandardMaterial({ color, roughness: 0.9, transparent: true, opacity: 0.55 })
      );
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.015, z);
      m.receiveShadow = true;
      scene.add(m);
    };
    addZonePad(-7.8, 1.5, 4.4, 8.6, 0xfef3c7); // Inbound Buffer Amber
    addZonePad(-0.4, -0.8, 10.6, 11.4, 0xeef3f8); // Main Warehouse Atlas Tint
    addZonePad(7.4, 0.2, 4.6, 9.5, 0xffe4e6); // Quarantine Rose

    // Loading Dock Apron at Front (z = +6.6)
    const dockBar = new THREE.Mesh(
      new THREE.BoxGeometry(16.5, 0.14, 1.8),
      new THREE.MeshStandardMaterial({ color: 0x0f2942, roughness: 0.6 })
    );
    dockBar.position.set(-1.5, 0.07, 6.4);
    dockBar.receiveShadow = true;
    scene.add(dockBar);

    const dockTag = makeFloorTag("LOADING DOCK BAY (DIST 1)", "#1B56C6", "#FFCA18");
    dockTag.position.set(-1.5, 0.16, 6.4);
    scene.add(dockTag);

    const quarTag = makeFloorTag("QUARANTINE ZONE", "#BE123C", "#FFFFFF");
    quarTag.position.set(7.4, 0.03, 5.4);
    quarTag.scale.set(0.75, 0.75, 1);
    scene.add(quarTag);

    // Quarantine Safety Perimeter Posts
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, metalness: 0.3, roughness: 0.5 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0xfb7185, transparent: true, opacity: 0.55 });
    const qx1 = 5.2, qx2 = 9.6, qz1 = -4.4, qz2 = 4.8;
    [
      [qx1, qz1], [qx2, qz1], [qx1, qz2], [qx2, qz2], [qx1, 0.2], [qx2, 0.2],
    ].forEach(([px, pz]) => {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 8), postMat);
      p.position.set(px, 0.55, pz);
      scene.add(p);
    });
    const leftFence = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, qz2 - qz1), railMat);
    leftFence.position.set(qx1, 0.9, (qz1 + qz2) / 2);
    scene.add(leftFence);

    // Build 3D Racks & Stacked Pallets for each Bin
    const clickableMeshes: THREE.Object3D[] = [];
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x0f2942, metalness: 0.55, roughness: 0.35 });
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.45, roughness: 0.4 });
    const palletMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.85 });
    const selectionRings = new Map<number, THREE.Mesh>();

    bins.forEach((b) => {
      const p = binPositions.get(b.bin_id) || { x: 0, z: 0 };
      const group = new THREE.Group();
      group.position.set(p.x, 0, p.z);

      const rackW = 2.4;
      const rackD = 1.65;
      const rackH = 3.1;

      const isCold = b.storage_condition === "COLD_2_8C" || b.storage_condition === "FROZEN";
      const isQuar = b.storage_condition === "QUARANTINE" || b.warehouse_type === "BLOCKING_ZONE";

      // Invisible hit-box for super easy clicking
      const hitBox = new THREE.Mesh(
        new THREE.BoxGeometry(rackW + 0.25, rackH + 0.4, rackD + 0.25),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      hitBox.position.set(0, rackH / 2, 0);
      hitBox.userData = { binId: b.bin_id };
      group.add(hitBox);
      clickableMeshes.push(hitBox);

      // Selection ring on floor
      const ringGeo = new THREE.RingGeometry(1.48, 1.68, 32);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: b.bin_id === selectedBinId ? 0.95 : 0.0,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, 0.03, 0);
      group.add(ring);
      selectionRings.set(b.bin_id, ring);

      // 4 Vertical Steel Uprights
      [
        [-rackW / 2, -rackD / 2],
        [rackW / 2, -rackD / 2],
        [-rackW / 2, rackD / 2],
        [rackW / 2, rackD / 2],
      ].forEach(([ux, uz]) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, rackH, 0.09), steelMat);
        post.position.set(ux, rackH / 2, uz);
        post.castShadow = true;
        group.add(post);
      });

      // 3 Shelf Levels
      [0.12, 1.12, 2.12, 3.05].forEach((sy) => {
        const frontBeam = new THREE.Mesh(new THREE.BoxGeometry(rackW, 0.07, 0.07), beamMat);
        frontBeam.position.set(0, sy, rackD / 2);
        group.add(frontBeam);
        const backBeam = new THREE.Mesh(new THREE.BoxGeometry(rackW, 0.07, 0.07), beamMat);
        backBeam.position.set(0, sy, -rackD / 2);
        group.add(backBeam);
      });

      // Cold-Chain Insulated Translucent Blue Glass Enclosure
      if (isCold) {
        const chamber = new THREE.Mesh(
          new THREE.BoxGeometry(rackW + 0.18, rackH + 0.1, rackD + 0.18),
          new THREE.MeshPhysicalMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.22,
            roughness: 0.1,
            metalness: 0.1,
          })
        );
        chamber.position.set(0, rackH / 2, 0);
        group.add(chamber);
      }

      // Stacked 3D Pallet Crates proportional to real fill_pct (up to 6 crates across 3 levels x 2 bays)
      const crateCount = b.used_units <= 0 ? 0 : Math.max(1, Math.min(6, Math.ceil((b.fill_pct / 100) * 6)));
      const crateColor = isQuar
        ? 0xe11d48
        : isCold
        ? 0x0284c7
        : b.fill_pct > 85
        ? 0xe11d48
        : b.fill_pct >= 60
        ? 0xf59e0b
        : 0x059669;

      const crateMat = new THREE.MeshStandardMaterial({ color: crateColor, roughness: 0.42, metalness: 0.08 });

      for (let i = 0; i < crateCount; i++) {
        const lvl = Math.floor(i / 2); // 0, 1, 2
        const slot = i % 2; // 0 left, 1 right
        const cx = slot === 0 ? -0.56 : 0.56;
        const cy = 0.2 + lvl * 1.0;

        // Wood pallet base
        const pallet = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.1, 1.3), palletMat);
        pallet.position.set(cx, cy, 0);
        pallet.castShadow = true;
        group.add(pallet);

        // Cargo crate on top
        const crateH = 0.68;
        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.92, crateH, 1.2), crateMat);
        crate.position.set(cx, cy + 0.05 + crateH / 2, 0);
        crate.castShadow = true;
        crate.receiveShadow = true;
        crate.userData = { binId: b.bin_id };
        group.add(crate);
        clickableMeshes.push(crate);
      }

      // Floating Label Sprite above rack
      const label = makeLabelSprite(b.code, b.fill_pct, b.storage_condition, isQuar);
      label.position.set(0, rackH + 0.72, 0);
      group.add(label);

      scene.add(group);
    });

    // Animated 3D Curved Optimization Flow Arcs for actionable moves!
    const animatedDots: Array<{ mesh: THREE.Mesh; curve: THREE.QuadraticBezierCurve3; phase: number }> = [];
    recommendations.forEach((rec, idx) => {
      if (!rec.recommended_bin_id || !rec.current_bin_code) return;
      const srcBin = bins.find((x) => x.code === rec.current_bin_code);
      const dstPos = binPositions.get(rec.recommended_bin_id);
      if (!srcBin || !dstPos) return;
      const srcPos = binPositions.get(srcBin.bin_id);
      if (!srcPos) return;

      const start = new THREE.Vector3(srcPos.x, 3.3, srcPos.z);
      const end = new THREE.Vector3(dstPos.x, 3.3, dstPos.z);
      const mid = new THREE.Vector3((start.x + end.x) / 2, 5.8 + idx * 0.4, (start.z + end.z) / 2);
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);

      const tubeGeo = new THREE.TubeGeometry(curve, 32, 0.055, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.85 });
      scene.add(new THREE.Mesh(tubeGeo, tubeMat));

      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0x059669 })
      );
      scene.add(dot);
      animatedDots.push({ mesh: dot, curve, phase: idx * 0.35 });
    });

    // Raycaster for clicking bins in 3D
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const onPointerDown = (ev: PointerEvent) => {
      downPos = { x: ev.clientX, y: ev.clientY };
    };

    const onPointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - downPos.x, ev.clientY - downPos.y);
      if (dist > 6) return; // User was orbiting, not clicking
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const hitBinId = hits[0].object.userData?.binId as number | undefined;
        if (hitBinId !== undefined) {
          setSelectedBinId(hitBinId);
          selectionRings.forEach((mesh, id) => {
            (mesh.material as THREE.MeshBasicMaterial).opacity = id === hitBinId ? 0.95 : 0.0;
          });
        }
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const onResize = () => {
      if (!container) return;
      const nw = container.clientWidth || 860;
      camera.aspect = nw / height;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, height);
    };
    window.addEventListener("resize", onResize);

    // Animation loop
    let animId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      animId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      animatedDots.forEach((ad) => {
        const u = (t * 0.38 + ad.phase) % 1;
        ad.mesh.position.copy(ad.curve.getPoint(u));
      });
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bins, recommendations, binPositions]);

  const selectedBin = useMemo(
    () => bins.find((b) => b.bin_id === selectedBinId) || bins[0] || null,
    [bins, selectedBinId]
  );

  const selectedBinRecs = useMemo(() => {
    if (!selectedBin) return [];
    return recommendations.filter(
      (r) => r.current_bin_code === selectedBin.code || r.recommended_bin_id === selectedBin.bin_id
    );
  }, [selectedBin, recommendations]);

  if (webglError) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
        {webglError}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      {/* 3D Interactive Canvas Container */}
      <div className="xl:col-span-8 rounded-2xl border-2 border-brand/15 bg-slate-100 overflow-hidden shadow-sm">
        {/* 3D Camera Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 bg-brand text-white px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 font-bold">
            <Box className="h-4 w-4 text-brand-accent" />
            <span>{t("map3dTitle")}</span>
            <span className="hidden sm:inline text-slate-300 font-normal">
              {t("map3dHint")}
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setCameraPreset("iso")}
              className="rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1 font-semibold inline-flex items-center gap-1"
            >
              <Compass className="h-3 w-3 text-brand-accent" /> {t("camIso")}
            </button>
            <button
              type="button"
              onClick={() => setCameraPreset("top")}
              className="rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1 font-semibold inline-flex items-center gap-1"
            >
              <Eye className="h-3 w-3 text-brand-accent" /> {t("camTop")}
            </button>
            <button
              type="button"
              onClick={() => setCameraPreset("dock")}
              className="rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1 font-semibold"
            >
              {t("camDock")}
            </button>
            <button
              type="button"
              onClick={() => setAutoRotate((v) => !v)}
              className={cn(
                "rounded-lg px-2.5 py-1 font-semibold inline-flex items-center gap-1",
                autoRotate ? "bg-brand-accent-bg text-white" : "bg-white/10 hover:bg-white/20"
              )}
            >
              <RotateCw className="h-3 w-3" /> {t("camSpin")}
            </button>
            <button
              type="button"
              onClick={() => {
                setAutoRotate(false);
                setCameraPreset("iso");
              }}
              className="rounded-lg bg-white/10 hover:bg-white/20 px-2 py-1"
              title="Reset camera"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div ref={mountRef} className="w-full h-[470px] cursor-grab active:cursor-grabbing" />

        {/* Legend Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white border-t border-slate-200 px-4 py-2 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-brand-accent-bg" /> {t("legendOptimal")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" /> {t("legendHigh")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" /> {t("legendCold")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-rose-600" /> {t("legendQuar")}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-brand-accent" /> {t("legendAiPath")}
            </span>
          </div>
          <span className="font-mono text-slate-400">{bins.length} Active 3D Racks</span>
        </div>
      </div>

      {/* Right Side Live Selected Bin Inspector */}
      <div className="xl:col-span-4 rounded-2xl border border-slate-200 bg-white p-4 space-y-4 shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-brand-accent-text">
              {t("selectedSlotLabel")}
            </div>
            {selectedBin ? (
              <div className="flex items-center gap-1.5 mt-0.5">
                <MapPin className="h-4 w-4 text-brand" />
                <span className="font-mono font-extrabold text-base text-brand">{selectedBin.code}</span>
              </div>
            ) : (
              <div className="text-sm text-slate-400">Click a rack in 3D</div>
            )}
          </div>
          {selectedBin && (
            <Badge
              variant={
                selectedBin.storage_condition === "QUARANTINE"
                  ? "danger"
                  : selectedBin.storage_condition === "COLD_2_8C"
                  ? "info"
                  : "success"
              }
            >
              {selectedBin.storage_condition === "COLD_2_8C" ? (
                <span className="inline-flex items-center gap-1">
                  <Snowflake className="h-3 w-3" /> {selectedBin.storage_condition}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <Thermometer className="h-3 w-3" /> {selectedBin.storage_condition}
                </span>
              )}
            </Badge>
          )}
        </div>

        {/* Quick Bin Selector Pills */}
        <div className="flex flex-wrap gap-1.5">
          {bins.map((b) => (
            <button
              key={b.bin_id}
              type="button"
              onClick={() => setSelectedBinId(b.bin_id)}
              className={cn(
                "rounded-lg px-2 py-1 font-mono text-[11px] font-bold border transition-all",
                selectedBin?.bin_id === b.bin_id
                  ? "bg-brand text-white border-brand"
                  : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-brand-soft"
              )}
            >
              {b.code}
            </button>
          ))}
        </div>

        {selectedBin && (
          <>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
              <div className="font-bold text-brand">{selectedBin.zone_name}</div>
              <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600">
                <div>Warehouse: <strong className="font-mono">{selectedBin.warehouse_code}</strong></div>
                <div>Coords: <strong className="font-mono">{selectedBin.aisle}/{selectedBin.rack}/{selectedBin.level}</strong></div>
                <div>Dock Distance: <strong className="font-mono">{selectedBin.dock_distance_score}/10</strong></div>
                <div>Fill: <strong className="font-mono">{selectedBin.fill_pct}%</strong></div>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
                <div
                  className={cn(
                    "h-full rounded-full",
                    selectedBin.fill_pct > 85
                      ? "bg-rose-600"
                      : selectedBin.fill_pct >= 60
                      ? "bg-amber-500"
                      : "bg-brand-accent-bg"
                  )}
                  style={{ width: `${Math.min(100, selectedBin.fill_pct)}%` }}
                />
              </div>
              <div className="text-[11px] font-mono text-slate-500 text-end">
                {selectedBin.used_units.toLocaleString()} / {selectedBin.max_capacity_units.toLocaleString()} units
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold uppercase text-slate-500">
                {t("lotsInsideLabel")} {selectedBin.code} ({selectedBin.batches.length})
              </div>
              {selectedBin.batches.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
                  {t("emptySlotMsg")}
                </div>
              ) : (
                selectedBin.batches.map((lot) => (
                  <div
                    key={lot.id}
                    className="rounded-xl border border-slate-200 p-2.5 space-y-1 bg-white"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-xs text-brand">{lot.lot_number}</span>
                      <Badge variant={lot.conformity_status === "BLOCKED" ? "danger" : "success"}>
                        {lot.conformity_status}
                      </Badge>
                    </div>
                    <div className="text-xs text-slate-700 truncate">{lot.item_name}</div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                      <span>{lot.qc_stage_code}</span>
                      <span className="font-bold text-brand">
                        {lot.quantity} {lot.uom} · {lot.days_until_expiry}d left
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {selectedBinRecs.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="text-xs font-bold uppercase text-brand-accent-text">{t("linkedAiOptLabel")}</div>
                {selectedBinRecs.map((rec) => (
                  <div key={rec.id} className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 space-y-2 text-xs">
                    <div className="font-bold text-brand">{rec.title}</div>
                    <div className="text-slate-600">{rec.reason}</div>
                    {rec.recommended_bin_id && onApplyMove && (
                      <Button
                        size="sm"
                        disabled={busyId === rec.id}
                        onClick={() => onApplyMove(rec.id, rec.batch_id, rec.recommended_bin_id!, rec.title)}
                        className="w-full"
                      >
                        <ArrowRight className="h-3.5 w-3.5" /> Apply Move → {rec.recommended_bin_code}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
