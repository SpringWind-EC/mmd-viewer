import { lazy, Suspense, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { Inspector } from "../dev/DevLab";
import * as THREE from "three";
import { MMDLoader } from "three/examples/jsm/loaders/MMDLoader.js";
import { MMDAnimationHelper } from "three/examples/jsm/animation/MMDAnimationHelper.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CCDIKSolver } from "three/examples/jsm/animation/CCDIKSolver.js";

import { MotionPlayer } from "../engine/MotionPlayer";
import { constraintNotice } from "../engine/MotionTracks";
import { compileMotionPlan, compileMotionSequence } from "../engine/MotionCompiler";
import { completePlan } from "../engine/PlanChain";
import { planSchema } from "../../server/src/plan-schema";
import MotionComposer from "../components/MotionComposer";
import { Button, CircularProgress, IconButton, Menu, MenuItem, Tooltip } from "@mui/material";
import { Box, Camera, ChevronDown, Grid2X2, Maximize, Minimize, Mouse, PanelRightOpen, RotateCcw, UserRound } from "lucide-react";
import Timeline, { type Transport } from "../components/Timeline";
import { initialClip } from "../starters";
import { studioStage } from "./stage";
import SiteHeader from "../components/SiteHeader";
import { VMDExporter } from "../engine/VMDExporter";
import type { PlanData } from "../services/api";
import type { MotionDraft } from "../types/motion-draft";
import "./mmdPage.css";

const DevLab = import.meta.env.DEV ? lazy(() => import("../dev/DevLab")) : null;

interface Props {
  active: boolean;
  lab?: boolean;
  draft: MotionDraft;
  setDraft: Dispatch<SetStateAction<MotionDraft>>;
}

export default function MMDPage({ draft, setDraft, active, lab = false }: Props) {
  const [inspect, setInspect] = useState(true);
  const [inspector, setInspector] = useState<Inspector | null>(null);
  const seekAfterLoad = useRef<{ motion: unknown; time: number } | null>(null);
  const [fixtureRevision, setFixtureRevision] = useState(0);
  const playerRef = useRef<any>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const ikSolverRef = useRef<any>(null);
  const grantSolverRef = useRef<any>(null);
  const loaderRef = useRef<any>(null);
  const helperRef = useRef<any>(null);
  const meshRef = useRef<any>(null);
  const nativeMixerRef = useRef<THREE.AnimationMixer | null>(null);

  const [motionData, setMotionData] = useState<any>(draft.raw ?? null);
  const [pending, setPending] = useState<{plan:PlanData; title?:string; schedule?:string; seekSeconds?:number} | null>(draft.plan ? {plan:draft.plan} : null);
  const [schedule,setSchedule] = useState<string>();
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [playerVersion, setPlayerVersion] = useState(0);
  const [showMannequin, setShowMannequin] = useState(() => import.meta.env.DEV &&
    !(lab && new URLSearchParams(location.search).get("model") === "cyrene"));
  const [mannequin, setMannequin] = useState<THREE.Group | null>(null);
  const [modelFailed, setModelFailed] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(true);
  const [focus, setFocus] = useState(false);
  const [grid, setGrid] = useState(true);
  const [cameraAnchor, setCameraAnchor] = useState<HTMLElement | null>(null);
  const [loadingError, setLoadingError] = useState("");
  const cameraView = useRef<(azimuth: number) => void>(() => {});
  const lightModel = useRef<(mannequin: boolean) => void>(() => {});
  const stage = useRef<ReturnType<typeof studioStage> | null>(null);
  const transport = useRef<Transport>({ time: 0, duration: 0, playing: false, speed: 1, loop: false });
  const firstPreview = useRef(draft.openId === 0 && draft.plan === initialClip.plan);
  const opened = useRef(draft.openId);
  const setRendering = useRef<(visible: boolean) => void>(() => {});

  useEffect(() => {
    if (!active) return;
    const exit = (e: KeyboardEvent) => { if (e.key === "Escape") setFocus(false); };
    window.addEventListener("keydown", exit);
    return () => window.removeEventListener("keydown", exit);
  }, [active]);

  useEffect(() => { stage.current?.setGrid(grid); }, [grid]);

  useEffect(() => {
    if (!mannequin || !meshRef.current) return;
    mannequin.visible = showMannequin;
    meshRef.current.visible = !showMannequin;
    lightModel.current(showMannequin);
  }, [mannequin, showMannequin]);

  useEffect(() => {
    if (!mountRef.current) return;

    let disposed = false;
    let animationFrameId = 0;
    let qaProgress: number | null = null;
    let mesh: any = null;
    let releaseMannequin: (() => void) | undefined;
    let sortedPmxBonesData: any[] | null = null;

    const mount = mountRef.current;
    const clockState = transport.current;

    // =========================
    // Scene
    // =========================

    const scene = new THREE.Scene();
    stage.current = studioStage(scene);

    // =========================
    // Camera
    // =========================

    const camera = new THREE.PerspectiveCamera(
      45,
      mount.clientHeight ? mount.clientWidth / mount.clientHeight : window.innerWidth / window.innerHeight,
      1,
      1000
    );


    // =========================
    // Renderer
    // =========================

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      stage.current.dispose();
      setLoadingError("WebGL is unavailable. Enable hardware acceleration and reload the studio.");
      return;
    }

    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.setSize(mount.clientWidth, mount.clientHeight, false);

    renderer.domElement.style.display = "block";
    renderer.domElement.style.position = "absolute";
    renderer.domElement.style.top = "0";
    renderer.domElement.style.left = "0";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.pointerEvents = "auto";

    mount.appendChild(renderer.domElement);

    // =========================
    // Orbit Controls
    // =========================

    const controls = new OrbitControls(camera, renderer.domElement);

    controls.enabled = true;
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;

    controls.enableRotate = true;
    controls.enableZoom = true;
    controls.enablePan = true;

    controls.rotateSpeed = 0.8;
    controls.zoomSpeed = 1.0;
    controls.panSpeed = 0.8;

    controls.screenSpacePanning = true;
    controls.minDistance = 10;
    controls.maxDistance = 100;

    controls.minPolarAngle = 0;
    controls.maxPolarAngle = Math.PI;

    const home = -0.26;
    cameraView.current = (azimuth) => {
      controls.target.set(0, 1.1, 0);
      const distance = Math.max(34, 21 / camera.aspect);
      camera.position.copy(controls.target).add(
        new THREE.Vector3().setFromSphericalCoords(distance, 1.39, azimuth));
      controls.update();
    };
    cameraView.current(home);

    let capturing = false;
    function resize() {
      const width = capturing ? window.innerWidth : mount.clientWidth;
      const height = capturing ? window.innerHeight : mount.clientHeight;
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    }

    if (import.meta.env.DEV) {
      Object.assign(window, {
        __mmdQaView: (azimuth: number, polar: number, targetY = 10, radius = 40, targetX = 0, targetZ = 0) => {
          setFocus(true);
          controls.minDistance = Math.min(controls.minDistance, radius);
          controls.target.set(targetX, targetY, targetZ);
          camera.position.copy(controls.target).add(
            new THREE.Vector3().setFromSphericalCoords(radius, polar, azimuth)
          );
          controls.update();
        },
        __mmdQaProgress: (progress: number | null) => {
          qaProgress = progress;
        },
        __mmdQaDuration: () => playerRef.current?.motion?.duration ?? null,
        __mmdQaFeet: () => {
          if (!mesh) return null;
          return Object.fromEntries(["右足首", "右足首D", "左足首", "左足首D"].map((name) => [
            name, mesh.skeleton.getBoneByName(name)?.getWorldPosition(new THREE.Vector3()).y,
          ]));
        },
        __mmdQaBones: (names: string[]) => {
          if (!mesh) return null;
          return Object.fromEntries(names.map((name) => {
            const bone = mesh.skeleton.getBoneByName(name);
            const position = bone?.getWorldPosition(new THREE.Vector3());
            return [name, position ? [position.x, position.y, position.z] : null];
          }));
        },
        __mmdQaBoneRotations: (names: string[]) => {
          if (!mesh) return null;
          return Object.fromEntries(names.map((name) => {
            const bone = mesh.skeleton.getBoneByName(name);
            return [name, bone ? bone.quaternion.toArray() : null];
          }));
        },
        __mmdQaKnees: () => {
          if (!mesh) return null;
          return Object.fromEntries(["右", "左"].map((prefix) => {
            const wrist = mesh.skeleton.getBoneByName(`${prefix}手首`);
            const knee = mesh.skeleton.getBoneByName(`${prefix}ひざD`);
            const shoulder = mesh.skeleton.getBoneByName(`${prefix}腕`);
            const elbow = mesh.skeleton.getBoneByName(`${prefix}ひじ`);
            if (!wrist || !knee || !shoulder || !elbow) return [prefix, null];
            const position = (bone: THREE.Bone) => bone.getWorldPosition(new THREE.Vector3());
            const s = position(shoulder);
            const e = position(elbow);
            const w = position(wrist);
            const k = position(knee);
            return [prefix, {
              wristKnee: w.distanceTo(k),
              shoulderKnee: s.distanceTo(k),
              armLength: s.distanceTo(e) + e.distanceTo(w),
            }];
          }));
        },
      });
    }

    // =========================
    // Lights
    // =========================

    const ambient = new THREE.AmbientLight(0xffffff, 0.45);
    scene.add(ambient);

    const hemiLight = new THREE.HemisphereLight(0xf2fdff, 0x81729b, 1.2);
    scene.add(hemiLight);

    //Do not cast shadow 
    const dir = new THREE.DirectionalLight(0xffffff, 1.5);
    dir.position.set(-30, 50, 25);
    scene.add(dir);

    const rim = new THREE.DirectionalLight(0xc8beff, 1.65);
    rim.position.set(15, 15, -20);
    scene.add(rim);
    // Toon materials on the PMX include ambient color. Give them a softer key.
    lightModel.current = mannequin => {
      ambient.intensity = mannequin ? .45 : .22;
      hemiLight.intensity = mannequin ? 1.2 : .66;
      dir.intensity = mannequin ? 1.5 : .85;
      rim.intensity = mannequin ? 1.65 : .82;
    };
    lightModel.current(false);

    // =========================
    // MMD Setup
    // =========================

    const loader = new MMDLoader();
    const helper = new MMDAnimationHelper();
    loaderRef.current = loader;
    helperRef.current = helper;

    const loadModel = () => loader.loadWithAnimation(
      "/models/cyrene.pmx",
      "/motions/motion.vmd",
      (mmd) => {
        if (disposed) return;

        mesh = mmd.mesh;
        meshRef.current = mesh;
        for (const material of mesh.material) {
          material.emissiveIntensity = .55;
          if (material.opacity === 0) material.visible = false;
          if (material.transparent) material.alphaTest = .01;
        }

        mesh.castShadow = true;
        mesh.receiveShadow = true;

        // Keep model aligned with your floor/camera setup
        mesh.position.set(0, -10, 0);

        scene.add(mesh);
        {
          mesh.visible = !import.meta.env.DEV;
          import("../engine/Mannequin").then(async ({ loadMannequin, disposeMannequin }) => {
            if (disposed) return;
            const display = await loadMannequin(mesh);
            if (disposed) return disposeMannequin(display);
            display.traverse(child => { if (child instanceof THREE.GridHelper) child.visible = false; });
            scene.add(display);
            releaseMannequin = () => disposeMannequin(display);
            setMannequin(display);
          }).catch((error) => {
            if (disposed) return;
            console.error("Could not load mannequin", error);
            mesh.visible = true;
            setModelFailed(true);
          });
        }

        // =========================
        // BUILT-IN PMX IK SETUP
        // =========================
        // Use the PMX model's own IK definitions.
        // This is safer than manually creating leg IK rules.

        const pmxIKs = mesh.geometry.userData.MMD?.iks;
        const pmxBones = mesh.geometry.userData.MMD?.bones;

        const helperAny = helper as any;
        
        if (
          mesh.geometry.userData.MMD?.format === "pmx" &&
          Array.isArray(pmxBones) &&
          typeof helperAny._sortBoneDataArray === "function"
        ) {
          sortedPmxBonesData = helperAny._sortBoneDataArray(pmxBones.slice());
        }

        if (!pmxIKs || pmxIKs.length === 0) {
          console.warn("No built-in PMX IK data found.");
        } else {
          console.log("Using built-in PMX IKs:", pmxIKs);

          ikSolverRef.current = new CCDIKSolver(mesh, pmxIKs);

          console.log("Built-in PMX IK solver enabled.");
        }

        const pmxGrants = mesh.geometry.userData.MMD?.grants;

        if (!pmxGrants || pmxGrants.length === 0) {
          console.warn("No built-in PMX grant data found.");
        } else {
          grantSolverRef.current = helper.createGrantSolver(mesh);

          console.log("Built-in PMX grant solver enabled.");
        }

        // AI / Manual Motion Player
        playerRef.current = new MotionPlayer(mesh);

        // MMD Helper
        helper.add(mesh, {
          ik: false,
          grant: false,
          physics: false,
        });
        setPlayerVersion((version) => version + 1);
        if (import.meta.env.DEV) setInspector({
          mesh,
          seek(seconds) {
            qaProgress = null;
            clockState.playing = false;
            clockState.time = seconds;
            updatePose();
            renderer.render(scene, camera);
          },
          image() {
            renderer.render(scene, camera);
            return renderer.domElement.toDataURL("image/png");
          },
        });
      }, undefined, () => {
        if (!disposed) setLoadingError("Couldn’t load the model. Check the local model files and reload.");
      }
    );

    // Strict Mode immediately cleans up its first setup. Avoid starting a second PMX load.
    queueMicrotask(() => { if (!disposed) loadModel(); });

    // =========================
    // Animation Loop
    // =========================

    const clock = new THREE.Clock();

    const updatePose = () => {
      const delta = clock.getDelta();

      // Let MMD helper update first.
      helper.update(delta);

      if (nativeMixerRef.current) {
        const helperAny = helper as any;

        if (mesh && typeof helperAny._restoreBones === "function") {
          helperAny._restoreBones(mesh);
        }

        nativeMixerRef.current.update(delta);

        if (mesh && typeof helperAny._saveBones === "function") {
          helperAny._saveBones(mesh);
        }
      } else {
        // Then apply your generated/manual motion.
        const player = playerRef.current;
        if (player?.motion) {
          if (qaProgress === null && clockState.playing) {
            clockState.time += delta * clockState.speed;
            if (clockState.time >= clockState.duration) {
              if (clockState.loop) clockState.time %= clockState.duration;
              else {
                clockState.time = clockState.duration;
                clockState.playing = false;
              }
            }
          }
          const time = qaProgress === null ? clockState.time : qaProgress * clockState.duration;
          if (qaProgress !== null) clockState.time = time;
          // MotionPlayer wraps a loop at exactly duration. Expose its final pose when scrubbing.
          player.update(qaProgress === null && player.motion.loop && time === clockState.duration ? time - 1e-8 : time);
        }
      }

      // Then solve PMX grants/IK in MMD bone order after controller bones move.
      if (mesh) {
        const helperAny = helper as any;
        if (
          sortedPmxBonesData &&
          typeof helperAny._animatePMXMesh === "function"
        ) {
          helperAny._animatePMXMesh(
            mesh,
            sortedPmxBonesData,
            ikSolverRef.current,
            grantSolverRef.current
          );
        } else {
          if (ikSolverRef.current) {
            mesh.updateMatrixWorld(true);
            ikSolverRef.current.update();
          }

          if (grantSolverRef.current) {
            mesh.updateMatrixWorld(true);
            grantSolverRef.current.update();
          }
        }
      }

      controls.update();
    };

    let rendering = false;
    const animate = () => {
      if (!rendering || capturing || disposed) return;
      animationFrameId = requestAnimationFrame(animate);
      updatePose();
      renderer.render(scene, camera);
    };

    setRendering.current = visible => {
      if (visible === rendering) return;
      rendering = visible;
      if (visible) {
        // Discard elapsed time spent browsing other pages.
        clock.start();
        resize();
        animate();
      } else {
        cancelAnimationFrame(animationFrameId);
        clock.stop();
      }
    };

    if (import.meta.env.DEV) {
      // Offline captures need an atomic seek, PMX solve and canvas readback.
      // Keep the normal viewer's pose path, even when encoding is slower
      // than real time. A null seek returns control to the animation loop.
      Object.assign(window, {
        __mmdQaCapture: (progress: number | null, prepare?: (view: {
          mesh: THREE.SkinnedMesh; scene: THREE.Scene; camera: THREE.PerspectiveCamera;
          renderer: THREE.WebGLRenderer;
        }) => void) => {
          cancelAnimationFrame(animationFrameId);
          qaProgress = progress;
          // Offline captures use the requested viewport dimensions independently of the editor.
          if (capturing !== (progress !== null)) {
            capturing = progress !== null;
            resize();
          }
          if (progress === null) return animate();
          updatePose();
          prepare?.({ mesh, scene, camera, renderer });
          renderer.render(scene, camera);
          return renderer.domElement;
        },
      });
    }

    // =========================
    // Resize Support
    // =========================

    const observer = new ResizeObserver(resize);
    observer.observe(mount);

    // =========================
    // Cleanup
    // =========================

    return () => {
      disposed = true;
      setRendering.current = () => {};

      observer.disconnect();
      stage.current?.dispose();
      stage.current = null;

      cancelAnimationFrame(animationFrameId);

      controls.dispose();
      releaseMannequin?.();
      if (import.meta.env.DEV) {
        delete (window as Window & { __mmdQaCapture?: unknown }).__mmdQaCapture;
        delete (window as Window & { __mmdQaView?: unknown }).__mmdQaView;
        delete (window as Window & { __mmdQaProgress?: unknown }).__mmdQaProgress;
        delete (window as Window & { __mmdQaDuration?: unknown }).__mmdQaDuration;
        delete (window as Window & { __mmdQaFeet?: unknown }).__mmdQaFeet;
        delete (window as Window & { __mmdQaBones?: unknown }).__mmdQaBones;
        delete (window as Window & { __mmdQaBoneRotations?: unknown }).__mmdQaBoneRotations;
        delete (window as Window & { __mmdQaKnees?: unknown }).__mmdQaKnees;
      }

      if (mesh) {
        scene.remove(mesh);
      }

      renderer.dispose();

      playerRef.current = null;
      ikSolverRef.current = null;
      grantSolverRef.current = null;
      loaderRef.current = null;
      helperRef.current = null;
      meshRef.current = null;
      nativeMixerRef.current = null;

      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const sync = () => setRendering.current(!document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      setRendering.current(false);
    };
  }, [active]);

  useEffect(() => {
    if (opened.current === draft.openId) return;
    opened.current = draft.openId;
    firstPreview.current = false;
    setPending(draft.plan ? { plan: draft.plan } : null);
    setControlsOpen(true);
    setFocus(false);
  }, [draft.openId, draft.plan]);

  // =========================
  // Load AI / Manual Motion
  // =========================

  useEffect(() => {
    if (!pending || !meshRef.current) return;
    const {plan:pendingPlan,title} = pending;
    try {
      const next = "segments" in pendingPlan
        ? compileMotionSequence(pendingPlan, meshRef.current)
        : compileMotionPlan(pendingPlan, meshRef.current);
      const notice = constraintNotice(next);
      if (pending.seekSeconds !== undefined) {
        seekAfterLoad.current = { motion: next, time: pending.seekSeconds };
        setFixtureRevision(n => n + 1);
      }
      if (title) {
        firstPreview.current = false;
        setDraft(current => ({plan:pendingPlan, title, openId:current.openId}));
      }
      setSchedule(pending.schedule);
      setMotionData(next);
      setPlaybackError(notice);
    } catch (error) {
      seekAfterLoad.current = null;
      setPlaybackError(error instanceof Error ? error.message : "Could not resolve motion plan.");
    }
  }, [pending, playerVersion,setDraft]);

  useEffect(() => {
    if (!motionData || !playerRef.current) {
      return;
    }

    nativeMixerRef.current?.stopAllAction();
    nativeMixerRef.current = null;

    if (motionData.sourceFormat === "native-vmd" && motionData.nativeVmdUrl) {
      const loader = loaderRef.current;
      const helper = helperRef.current;
      const mesh = meshRef.current;

      if (!loader || !mesh) {
        return;
      }

      playerRef.current.resetToRestPose();
      helper?._saveBones?.(mesh);

      loader.loadAnimation(
        motionData.nativeVmdUrl,
        mesh,
        (animation: THREE.AnimationClip) => {
          const mixer = new THREE.AnimationMixer(mesh);
          const action = mixer.clipAction(animation);

          action.reset();
          action.setLoop(
            motionData.loop === true ? THREE.LoopRepeat : THREE.LoopOnce,
            motionData.loop === true ? Infinity : 1
          );
          action.clampWhenFinished = motionData.holdFinalPose !== false;
          action.play();

          nativeMixerRef.current = mixer;
        },
        undefined,
        (error: ErrorEvent | Error) => {
          console.error("Failed to load native VMD motion:", error);
        }
      );
      return;
    }

    try {
      playerRef.current.loadMotion(motionData);
      if (window.innerWidth <= 860 && mountRef.current && mountRef.current.getBoundingClientRect().top < 0) {
        window.scrollTo(0, 0);
      }
      Object.assign(transport.current, {
        duration: motionData.duration, loop: !!motionData.loop,
        time: firstPreview.current ? initialClip.pose * motionData.duration : 0,
        playing: !firstPreview.current,
      });
      firstPreview.current = false;
      if (seekAfterLoad.current && seekAfterLoad.current.motion === motionData) {
        inspector?.seek(Math.min(motionData.duration, seekAfterLoad.current.time));
        seekAfterLoad.current = null;
      }
    } catch (error) {
      setPlaybackError(error instanceof Error ? error.message : "Unable to play this motion.");
    }
  }, [motionData, playerVersion, inspector]);

  // =========================
  // UI
  // =========================

  const downloadVMD = () => {
    if (!motionData) return;

    if (motionData.sourceFormat === "native-vmd") {
      const a = document.createElement("a");
      a.href = motionData.nativeVmdUrl;
      a.download = "ai_motion.vmd";
      a.click();
      return;
    }

    let vmd;
    try { vmd = VMDExporter.export(motionData, playerRef.current); }
    catch (error) {
      setPlaybackError(error instanceof Error ? error.message : "Unable to export VMD.");
      setControlsOpen(true);
      return;
    }
    const safeBuffer = new Uint8Array(vmd);

    const blob = new Blob([safeBuffer], {
      type: "application/octet-stream",
    });

    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = "ai_motion.vmd";
    a.click();

    URL.revokeObjectURL(url);
  };

  const ready = playerVersion > 0 && (mannequin || modelFailed);
  const cameraAngles = { Perspective: -.26, Front: 0, Left: Math.PI / 2, Back: Math.PI, Right: -Math.PI / 2 };
  return (
    <div className={focus ? "studio focus" : "studio"}>
      {active && <SiteHeader/>}
      <main className="workbench">
        <div className="viewer">
          <div className="viewport">
            <div ref={mountRef} className="mmd-stage" />
            {!ready && <div className="stage-status row" role={loadingError ? "alert" : "status"}>
              {loadingError || <><CircularProgress size={20}/>Loading model…</>}
            </div>}
            <div className="stage-bar row between">
              <aside className="model-view row" aria-label="Display model"
                data-model={!ready ? "loading" : mannequin && showMannequin ? "mannequin" : "cyrene"}>
                {!modelFailed && <Button startIcon={<Box size={15}/>} aria-pressed={showMannequin} onClick={() => setShowMannequin(true)}>Mannequin</Button>}
                <Button startIcon={<UserRound size={15}/>} aria-pressed={!showMannequin || modelFailed} onClick={() => setShowMannequin(false)}>Cyrene</Button>
                {modelFailed && <span role="alert">Mannequin unavailable</span>}
              </aside>
              <div className="view-tools row">
                <Tooltip title="Camera views"><IconButton aria-label="Camera views" onClick={e => setCameraAnchor(e.currentTarget)}><Camera size={18}/><ChevronDown size={13}/></IconButton></Tooltip>
                <Menu anchorEl={cameraAnchor} open={active && !!cameraAnchor} onClose={() => setCameraAnchor(null)}>
                  {Object.entries(cameraAngles).map(([label, angle]) => <MenuItem key={label} onClick={() => {cameraView.current(angle);setCameraAnchor(null);}}>{label}</MenuItem>)}
                </Menu>
                <Tooltip title="Floor grid"><IconButton aria-label="Floor grid" aria-pressed={grid} onClick={() => setGrid(!grid)}><Grid2X2 size={17}/></IconButton></Tooltip>
                <Tooltip title="Reset view"><IconButton aria-label="Reset view" onClick={() => cameraView.current(cameraAngles.Perspective)}><RotateCcw size={17}/></IconButton></Tooltip>
                <Tooltip title="Focus view"><IconButton aria-label="Focus view" onClick={() => setFocus(true)}><Maximize size={17}/></IconButton></Tooltip>
                {!controlsOpen && <Button onClick={() => setControlsOpen(true)} aria-expanded={false} startIcon={<PanelRightOpen size={16}/>}>Show controls</Button>}
              </div>
            </div>
            {focus && <Tooltip title="Exit focus view (Esc)"><IconButton className="exit-focus" aria-label="Exit focus view" onClick={() => setFocus(false)}><Minimize/></IconButton></Tooltip>}
            <div className="stage-bottom row between">
              <div>{mannequin && showMannequin && <div className="model-sides row"><span>Right</span><span>Left</span></div>}</div>
              <span className="row mouse-tips"><Mouse size={15}/>Drag to orbit <i/> Scroll to zoom</span>
            </div>
          </div>
          {active && <Timeline transport={transport.current} title={draft.title} download={downloadVMD} savable={!!draft.plan} focus={focus}/>}
        </div>
        <div id="motion-input" className={lab ? "dev-tools" : undefined} hidden={!controlsOpen}
          onInputCapture={() => {
            // Multi-case capture scripts paste the next JSON while the QA camera is full screen.
            // Restore the real Apply button before their next coordinate-based click.
            if (import.meta.env.DEV && focus) setFocus(false);
          }}>
          {lab && DevLab && <>
            <div className="lab-switch" role="group" aria-label="Dev tools">
              <Button aria-pressed={inspect} onClick={() => setInspect(true)}>Inspect</Button>
              <Button aria-pressed={!inspect} onClick={() => setInspect(false)}>Composer</Button>
            </div>
            <div hidden={!inspect} className="lab-content">
              <Suspense fallback={<CircularProgress size={18}/>}>
                <DevLab inspector={inspector} clock={transport.current} title={draft.title} current={draft.plan}
                  model={showMannequin && !modelFailed ? "mannequin" : "cyrene"} error={playbackError}
                  load={(plan,title,time) => setPending({plan,title,seekSeconds:time})}/>
              </Suspense>
            </div>
          </>}
          <div hidden={lab && inspect} className="composer-content">
          <MotionComposer key={draft.openId + ":" + fixtureRevision} collapse={() => setControlsOpen(false)}
            onMotionGenerated={(motion,title) => {
              // A late file read or AI response must not replace a newer library selection.
              if (opened.current !== draft.openId) return;
              if (!motion.duration || !Number.isFinite(motion.duration) || motion.duration <= 0 || motion.keyframes.length < 2 ||
                motion.keyframes.some(frame => !Number.isFinite(frame?.time))) throw Error("Use a positive duration and at least two timed keyframes.");
              firstPreview.current = false;
              setPending(null);
              setDraft(current => ({title, openId:current.openId, plan:null, raw:motion}));
              setMotionData(motion);
              setPlaybackError(null);
            }}
            schedule={schedule}
            onPlanGenerated={(fragment,title,description) => {
              if (opened.current !== draft.openId) return;
              const plan = completePlan(draft.plan,fragment);
              const valid = planSchema.safeParse(plan);
              if (!valid.success) throw Error("Check the plan’s durations, operators and targets. " + valid.error.issues[0].message);
              if (description && new TextEncoder().encode(JSON.stringify({ title, plan })).byteLength > 300_000)
                throw Error("The complete draft would exceed 300,000 UTF-8 bytes. Shorten the continuation or start a new plan.");
              setPending({plan,title,schedule:description});
            }}
            playbackError={playbackError}
            clearError={() => setPlaybackError(null)}
            current={draft.plan}
          />
          </div>
        </div>
      </main>
    </div>
  );
}
