import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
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
import ChatPanel from "../components/ChatPanel";
import SiteHeader from "../components/SiteHeader";
import { VMDExporter } from "../engine/VMDExporter";
import type { PlanData } from "../services/api";
import type { MotionDraft } from "../types/motion-draft";
import "./mmdPage.css";

interface Props {
  draft: MotionDraft;
  setDraft: Dispatch<SetStateAction<MotionDraft>>;
}

export default function MMDPage({ draft, setDraft }: Props) {
  const playerRef = useRef<any>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const ikSolverRef = useRef<any>(null);
  const grantSolverRef = useRef<any>(null);
  const loaderRef = useRef<any>(null);
  const helperRef = useRef<any>(null);
  const meshRef = useRef<any>(null);
  const nativeMixerRef = useRef<THREE.AnimationMixer | null>(null);

  const [motionData, setMotionData] = useState<any>(null);
  const [pending, setPending] = useState<{plan:PlanData; title?:string; schedule?:string} | null>(draft.plan ? {plan:draft.plan} : null);
  const [schedule,setSchedule] = useState<string>();
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [playerVersion, setPlayerVersion] = useState(0);
  const [showMannequin, setShowMannequin] = useState(import.meta.env.DEV);
  const [mannequin, setMannequin] = useState<THREE.Group | null>(null);
  const [modelFailed, setModelFailed] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(() =>
    !import.meta.env.DEV || window.innerWidth > 1024);

  useEffect(() => {
    if (!mannequin || !meshRef.current) return;
    mannequin.visible = showMannequin;
    meshRef.current.visible = !showMannequin;
  }, [mannequin, showMannequin]);

  useEffect(() => {
    if (!mountRef.current) return;

    let disposed = false;
    let animationFrameId = 0;
    let qaProgress: number | null = null;
    let mesh: any = null;
    let releaseMannequin: (() => void) | undefined;
    let sortedPmxBonesData: any[] | null = null;

    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // =========================
    // Scene
    // =========================

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x18282b);

    // =========================
    // Camera
    // =========================

    const camera = new THREE.PerspectiveCamera(
      45,
      window.innerWidth / window.innerHeight,
      1,
      1000
    );

    if (import.meta.env.DEV) camera.position.set(0, 3, Math.max(34, 18 / camera.aspect));
    else camera.position.set(0, 15, 40);

    // =========================
    // Renderer
    // =========================

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
    });

    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;

    renderer.domElement.style.display = "block";
    renderer.domElement.style.position = "absolute";
    renderer.domElement.style.top = "0";
    renderer.domElement.style.left = "0";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.style.pointerEvents = "auto";

    mountRef.current.appendChild(renderer.domElement);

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

    controls.target.set(0, import.meta.env.DEV ? 1.5 : 10, 0);
    controls.update();

    if (import.meta.env.DEV) {
      Object.assign(window, {
        __mmdQaView: (azimuth: number, polar: number, targetY = 10, radius = 40, targetX = 0, targetZ = 0) => {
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

    const hemiLight = new THREE.HemisphereLight(0xf2fdff, 0x4b6556, 1.2);
    scene.add(hemiLight);

    //Do not cast shadow 
    const dir = new THREE.DirectionalLight(0xffffff, 1.5);
    dir.position.set(-30, 50, 25);
    scene.add(dir);

    // =========================
    // Ground
    // =========================

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(200, 200),
      new THREE.MeshStandardMaterial({
        color: 0x243936,
      })
    );

    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -10;
    floor.receiveShadow = true;

    scene.add(floor);

    // =========================
    // MMD Setup
    // =========================

    const loader = new MMDLoader();
    const helper = new MMDAnimationHelper();
    loaderRef.current = loader;
    helperRef.current = helper;

    console.log("Starting MMD load...");

    loader.loadWithAnimation(
      "/models/cyrene.pmx",
      "/motions/motion.vmd",
      (mmd) => {
        if (disposed) {
          console.warn("MMD load finished after cleanup. Ignoring stale load.");
          return;
        }

        console.log("MMD loaded successfully:", mmd);

        mesh = mmd.mesh;
        meshRef.current = mesh;

        mesh.castShadow = true;
        mesh.receiveShadow = true;

        // Keep model aligned with your floor/camera setup
        mesh.position.set(0, -10, 0);

        scene.add(mesh);
        if (import.meta.env.DEV) {
          mesh.visible = false;
          import("../engine/Mannequin").then(async ({ loadMannequin, disposeMannequin }) => {
            if (disposed) return;
            const display = await loadMannequin(mesh);
            if (disposed) return disposeMannequin(display);
            scene.add(display);
            releaseMannequin = () => disposeMannequin(display);
            setMannequin(display);
          }).catch((error) => {
            if (disposed) return;
            console.error("Could not load development mannequin", error);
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
      }
    );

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
        player?.update(
          qaProgress === null || !player.motion
            ? undefined
            : qaProgress * (player.motion.duration ?? 0)
        );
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

    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);
      updatePose();
      renderer.render(scene, camera);
    };

    animate();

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

    const onResize = () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();

      renderer.setSize(window.innerWidth, window.innerHeight);
    };

    window.addEventListener("resize", onResize);

    // =========================
    // Cleanup
    // =========================

    return () => {
      disposed = true;

      window.removeEventListener("resize", onResize);
      document.body.style.overflow = previousBodyOverflow;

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

      if (
        mountRef.current &&
        renderer.domElement.parentElement === mountRef.current
      ) {
        mountRef.current.removeChild(renderer.domElement);
      }
    };
  }, []);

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
      if (title) setDraft(current=>({plan:pendingPlan,title,revision:current.revision+1}));
      setSchedule(pending.schedule);
      setMotionData(next);
      setPlaybackError(notice);
    } catch (error) {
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

    playerRef.current.loadMotion(motionData);
  }, [motionData, playerVersion]);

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

    const vmd = VMDExporter.export(motionData, playerRef.current);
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

  return (
    <>
      <SiteHeader overlay />
      {/* Three.js Canvas */}
      <div ref={mountRef} className="mmd-stage" />

      {import.meta.env.DEV && (
        <aside className="model-view" aria-label="Development model"
          data-model={modelFailed ? "cyrene" : !mannequin ? "loading" : showMannequin ? "mannequin" : "cyrene"}>
          {modelFailed ? <span role="alert">Mannequin unavailable · Showing Cyrene</span>
            : !mannequin ? <span role="status">Loading mannequin…</span> : <>
              <div role="group" aria-label="Display model">
                <button type="button" aria-pressed={showMannequin}
                  onClick={() => setShowMannequin(true)}>Mannequin</button>
                <button type="button" aria-pressed={!showMannequin}
                  onClick={() => setShowMannequin(false)}>Cyrene</button>
              </div>
              {showMannequin && <div className="model-sides">
                <span>Right</span><span>Left</span>
              </div>}
            </>}
        </aside>
      )}

      {/* Chat UI Overlay */}
      <div className="mmd-controls">
        {import.meta.env.DEV && (
          <button type="button" className="controls-toggle" aria-expanded={controlsOpen}
            aria-controls="motion-input" onClick={() => setControlsOpen(!controlsOpen)}>
            {controlsOpen ? "Hide controls" : "Show controls"}
          </button>
        )}
        <div id="motion-input" hidden={!controlsOpen}>
          <ChatPanel
            onMotionGenerated={(motion) => {
              setPending(null);
              setDraft(current=>({...current,plan:null}));
              setMotionData(motion);
              setPlaybackError(null);
            }}
            schedule={schedule}
            onPlanGenerated={(fragment,title,description) => {
              const plan = completePlan(draft.plan,fragment);
              const valid = planSchema.safeParse(plan);
              if (!valid.success) throw Error("Check the plan’s durations, operators and targets. " + valid.error.issues[0].message);
              if (description && new TextEncoder().encode(JSON.stringify({ title, plan })).byteLength > 300_000)
                throw Error("The complete draft would exceed 300,000 UTF-8 bytes. Shorten the continuation or start a new plan.");
              setPending({plan,title,schedule:description});
            }}
            playbackError={playbackError}
            current={draft.plan}
          />
        </div>
      </div>

      {/* Buttons Overlay */}
      <div className="mmd-export">
        <button
          onClick={downloadVMD}
          disabled={!motionData}
        >
          Download VMD
        </button>
      </div>

    </>
  );
}
