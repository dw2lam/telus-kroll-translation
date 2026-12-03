import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer, OrbitControls, useGLTF } from '@react-three/drei'
import { Suspense, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import printerUrl from '@/assets/3d/printer.glb?url'
import vialUrl from '@/assets/3d/vial.glb?url'

/** One sheet that comes out of the printer, drawn by the label layout code. */
export interface SceneLabel {
  id: string
  widthIn: number
  heightIn: number
  /** The printed panel as a PNG data URL. */
  image: string
  /** 0 sits on the vial; 1 is laminated over it (panel 1 over panel 2). */
  layer: number
}

export type PrintPhase = 'idle' | 'printing' | 'applying' | 'done'

interface Props {
  labels: SceneLabel[]
  /** Change it to replay the run from the start. */
  runKey: number
  /** Called whenever the visible phase changes. */
  onPhase?: (phase: PrintPhase, labelIndex: number) => void
  /** Called once the bottle is fully labelled. */
  onDone?: () => void
  paused?: boolean
  /** 0 = panel 1 flat on the vial, 1 = peeled back to show the panel under it. */
  peel?: number
}

// World units are inches, so the label sheet and the vial share one scale. The printer and the
// filled vial are the same models as the walkthrough video's Blender scene (video/blender), exported
// in metres: a desktop label printer at QL-800 proportions and a 16 dram amber vial.
const METRES = 39.3701
const BOTTLE_RADIUS = 0.693
const LABEL_CENTRE = 1.3
const BOTTLE_POS = new THREE.Vector3(2.5, 0, 1.2)
const PRINTER_POS = new THREE.Vector3(-2.7, 0, -1.9)
const PRINTER_YAW = 0.36
/** The exit slot inside the output mouth, in printer space (front faces +z). */
const SLOT = new THREE.Vector3(0, 0.058 * METRES, 0.1065 * METRES - 0.25)

// Seconds per step, per label.
const FEED = 2.4
const HOLD = 0.35
const LIFT = 1.1
const WRAP = 1.0
const TURN = 1.1
const PER_LABEL = FEED + HOLD + LIFT + WRAP + TURN

const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const clamp01 = (t: number): number => Math.min(1, Math.max(0, t))

/** Every panel goes on the front of the vial at the same height; panel 1 laminates over panel 2. */
function placement(label: SceneLabel): { height: number; radius: number } {
  return { height: LABEL_CENTRE, radius: BOTTLE_RADIUS + 0.012 + label.layer * 0.012 }
}

function useLabelTexture(label: SceneLabel): THREE.Texture {
  const texture = useMemo(() => {
    const t = new THREE.TextureLoader().load(label.image)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return t
  }, [label.image])
  useEffect(() => () => texture.dispose(), [texture])
  return texture
}

/**
 * Bends a flat strip round a cylinder of `radius` (0 flat, 1 fully wrapped), then
 * peels `peel` of it back from its left-hand edge (the side facing the camera), curling away from the vial.
 */
function bend(geometry: THREE.PlaneGeometry, flat: Float32Array, amount: number, radius: number, peel = 0): void {
  const pos = geometry.attributes.position as THREE.BufferAttribute
  const k = amount / radius
  const { width, widthSegments } = geometry.parameters
  const columns = widthSegments + 1
  const rows = pos.count / columns
  const start = width / 2 - peel * width * 0.72
  const along = (u: number): [number, number] => (k < 1e-5 ? [u, 0] : [Math.sin(u * k) / k, (Math.cos(u * k) - 1) / k])
  // The flap leaves the vial along its tangent at the peel line, lifted outward and curling.
  const [px, pz] = along(start)
  const a = start * k
  const tangent: [number, number] = [Math.cos(a), -Math.sin(a)]
  const normal: [number, number] = [Math.sin(a), Math.cos(a)]
  const lift = peel * 1.35
  const curl = peel * 0.9
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c
      // Mirrored so the flap lifts from the left edge; `along` is odd in x and even in z.
      const u = -flat[i * 3]
      const v = flat[i * 3 + 1]
      if (peel <= 0 || u <= start) {
        const [x, z] = along(u)
        pos.setXYZ(i, -x, v, z)
        continue
      }
      const t = u - start
      // Integrate a constant-curvature curl so the flap rolls rather than folds.
      const phi = (s: number): number => lift + curl * s
      const steps = 8
      let x = px
      let z = pz
      for (let n = 0; n < steps; n++) {
        const s = ((n + 0.5) / steps) * t
        const p = phi(s)
        x += (Math.cos(p) * tangent[0] + Math.sin(p) * normal[0]) * (t / steps)
        z += (Math.cos(p) * tangent[1] + Math.sin(p) * normal[1]) * (t / steps)
      }
      pos.setXYZ(i, -x, v, z)
    }
  }
  pos.needsUpdate = true
  geometry.computeVertexNormals()
}

const printerMatrix = new THREE.Matrix4().compose(PRINTER_POS, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, PRINTER_YAW, 0)), new THREE.Vector3(1, 1, 1))

/** The label leaving the exit slot face up, long side across the slot, `feed` of the way out. */
function feedMatrix(label: SceneLabel, feed: number): THREE.Matrix4 {
  // Label x across the slot, its top edge back toward the printer, printed face up.
  const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0))
  const droop = Math.max(0, feed - 0.5) * 0.22
  basis.multiply(new THREE.Matrix4().makeRotationX(droop))
  basis.setPosition(SLOT.x, SLOT.y, SLOT.z + feed * label.heightIn - label.heightIn / 2)
  return printerMatrix.clone().multiply(basis)
}

/** Where a label sits once applied: tangent to the vial at `angle`, in vial space. */
function appliedLocal(label: SceneLabel): THREE.Matrix4 {
  const { height, radius } = placement(label)
  return new THREE.Matrix4().makeTranslation(0, height, radius)
}

function bottleMatrix(turn: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(BOTTLE_POS, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, 0)), new THREE.Vector3(1, 1, 1))
}

/** How far the vial has turned at time `t`: facing the printer while labelled, then a gentle sway. */
function bottleTurn(t: number, count: number): number {
  const end = count * PER_LABEL - TURN
  const base = -0.14
  if (t <= end) return base
  const s = t - end
  return base + Math.sin(s * 0.6) * 0.42 * Math.min(1, s / 1.5)
}

function decompose(m: THREE.Matrix4): { p: THREE.Vector3; q: THREE.Quaternion } {
  const p = new THREE.Vector3()
  const q = new THREE.Quaternion()
  m.decompose(p, q, new THREE.Vector3())
  return { p, q }
}

function LabelSheet({ label, index, clock, count, peel }: { label: SceneLabel; index: number; clock: React.RefObject<number>; count: number; peel: React.RefObject<number> }) {
  const texture = useLabelTexture(label)
  const front = useRef<THREE.Mesh>(null)
  const back = useRef<THREE.Mesh>(null)
  const geometry = useMemo(() => new THREE.PlaneGeometry(label.widthIn, label.heightIn, 96, 1), [label.widthIn, label.heightIn])
  const flat = useMemo(() => Float32Array.from(geometry.attributes.position.array as Float32Array), [geometry])
  const lastBend = useRef('')

  useEffect(() => () => geometry.dispose(), [geometry])

  useFrame(() => {
    const t = (clock.current ?? 0) - index * PER_LABEL
    const meshes = [front.current, back.current]
    if (!meshes[0] || !meshes[1]) return
    const visible = t > 0
    let matrix: THREE.Matrix4
    let amount = 0
    if (t < FEED + HOLD) {
      matrix = feedMatrix(label, ease(clamp01(t / FEED)))
    } else {
      const lift = ease(clamp01((t - FEED - HOLD) / LIFT))
      amount = ease(clamp01((t - FEED - HOLD - LIFT) / WRAP))
      const target = bottleMatrix(bottleTurn(clock.current ?? 0, count)).multiply(appliedLocal(label))
      if (lift >= 1) {
        matrix = target
      } else {
        // Peel off the tray and swing over to the vial on a short arc.
        const a = decompose(feedMatrix(label, 1))
        const b = decompose(target)
        const p = a.p.clone().lerp(b.p, lift)
        p.y += Math.sin(lift * Math.PI) * 1.1
        const q = a.q.clone().slerp(b.q, lift)
        matrix = new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1))
      }
    }
    const peeled = label.layer > 0 && amount >= 1 ? (peel.current ?? 0) : 0
    const key = `${amount.toFixed(4)}:${peeled.toFixed(4)}`
    if (key !== lastBend.current) {
      bend(geometry, flat, amount, placement(label).radius, peeled)
      lastBend.current = key
    }
    for (const m of meshes) {
      m!.visible = visible
      m!.matrix.copy(matrix)
      m!.matrixWorldNeedsUpdate = true
    }
  })

  return (
    <>
      <mesh ref={front} geometry={geometry} matrixAutoUpdate={false} castShadow>
        <meshStandardMaterial map={texture} roughness={0.55} side={THREE.FrontSide} />
      </mesh>
      <mesh ref={back} geometry={geometry} matrixAutoUpdate={false}>
        <meshStandardMaterial color="#f3efe6" roughness={0.8} side={THREE.BackSide} />
      </mesh>
    </>
  )
}

/** Clones a loaded model so each mount owns its materials (the LED is animated). */
function useModel(url: string): THREE.Group {
  const { scene } = useGLTF(url, false, false)  // uncompressed GLBs: no Draco/meshopt decoders (WASM is blocked by the CSP)
  return useMemo(() => {
    const copy = scene.clone(true)
    copy.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.material = (mesh.material as THREE.Material).clone()
      mesh.castShadow = true
      mesh.receiveShadow = true
    })
    return copy
  }, [scene])
}

function Printer({ clock, count }: { clock: React.RefObject<number>; count: number }) {
  const body = useRef<THREE.Group>(null)
  const model = useModel(printerUrl)
  const led = useMemo(() => {
    let found: THREE.MeshStandardMaterial | null = null
    model.traverse((o) => {
      if (o.name.startsWith('status_led') && (o as THREE.Mesh).isMesh) found = (o as THREE.Mesh).material as THREE.MeshStandardMaterial
    })
    return found as THREE.MeshStandardMaterial | null
  }, [model])
  useFrame(() => {
    const t = clock.current ?? 0
    const local = t % PER_LABEL
    const printing = t < count * PER_LABEL && local > 0 && local < FEED
    if (body.current) body.current.position.y = printing ? Math.sin(t * 90) * 0.004 : 0
    if (led) {
      led.emissive.set(printing || t >= count * PER_LABEL - TURN ? '#3ddc84' : '#f5a623')
      led.emissiveIntensity = printing ? 2 + Math.sin(t * 18) * 1 : 1.5
    }
  })
  return (
    <group position={PRINTER_POS} rotation={[0, PRINTER_YAW, 0]}>
      <group ref={body} scale={METRES}>
        <primitive object={model} />
      </group>
    </group>
  )
}

/** The filled amber vial with its child-resistant cap, turned by the timeline. */
function Vial({ clock, count }: { clock: React.RefObject<number>; count: number }) {
  const group = useRef<THREE.Group>(null)
  const model = useModel(vialUrl)
  useMemo(() => {
    model.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || !(mesh.material as THREE.Material).name.startsWith('amber')) return
      // Translucent amber plastic: real-time stand-in for the Blender volume shader.
      mesh.material = new THREE.MeshPhysicalMaterial({
        name: 'amber',
        color: '#f4a04a',
        roughness: 0.24,
        transmission: 1,
        // thickness is in model space (metres) and scales with the mesh: ~2 mm of plastic
        thickness: 0.002,
        ior: 1.5,
        attenuationColor: new THREE.Color('#e0801f'),
        attenuationDistance: 1.6,
        side: THREE.DoubleSide,
      })
      mesh.castShadow = true
    })
  }, [model])
  useFrame(() => {
    if (group.current) group.current.rotation.y = bottleTurn(clock.current ?? 0, count)
  })
  return (
    <group ref={group} position={BOTTLE_POS}>
      <group scale={METRES}>
        <primitive object={model} />
      </group>
    </group>
  )
}

useGLTF.preload(printerUrl, false, false)
useGLTF.preload(vialUrl, false, false)

function Timeline({ clock, runKey, count, paused, onPhase, onDone }: { clock: React.RefObject<number>; runKey: number; count: number; paused: boolean; onPhase?: Props['onPhase']; onDone?: () => void }) {
  const last = useRef<string>('')
  const finished = useRef(false)
  useEffect(() => {
    clock.current = 0
    finished.current = false
    last.current = ''
  }, [runKey, clock])
  useFrame((_, delta) => {
    if (!paused) clock.current = (clock.current ?? 0) + Math.min(delta, 0.05)
    const t = clock.current ?? 0
    const total = count * PER_LABEL - TURN
    const index = Math.min(count - 1, Math.floor(t / PER_LABEL))
    const local = t - index * PER_LABEL
    const phase: PrintPhase = t >= total ? 'done' : local < FEED + HOLD ? 'printing' : 'applying'
    const key = `${phase}:${index}`
    if (key !== last.current) {
      last.current = key
      onPhase?.(phase, index)
    }
    if (phase === 'done' && !finished.current) {
      finished.current = true
      onDone?.()
    }
  })
  return null
}

const TARGET = new THREE.Vector3(0, 2.1, 0)
/** The view direction: up and in front of the scene. */
const VIEW_DIR = new THREE.Vector3(0, 4.9, 14.2).normalize()

/** Frames the printer and the vial whatever the canvas's shape: backs the camera off until both fit. */
function CameraRig() {
  const { camera, size } = useThree()
  useEffect(() => {
    const persp = camera as THREE.PerspectiveCamera
    const vHalf = THREE.MathUtils.degToRad(persp.fov / 2)
    const hHalf = Math.atan(Math.tan(vHalf) * (size.width / Math.max(1, size.height)))
    // The printer and vial span about 9 either side of the target and 6 above and below it.
    const distance = Math.max(22, 6 / Math.tan(vHalf), 9 / Math.tan(hHalf))
    camera.position.copy(TARGET).addScaledVector(VIEW_DIR, distance)
    camera.lookAt(TARGET)
  }, [camera, size.width, size.height])
  return null
}

/** Eases the peel value toward its target so the flap moves rather than jumps. */
function PeelDriver({ target, peel }: { target: number; peel: React.RefObject<number> }) {
  useFrame((_, delta) => {
    const current = peel.current ?? 0
    const step = Math.min(1, delta * 2.2)
    peel.current = Math.abs(target - current) < 0.001 ? target : current + (target - current) * step
  })
  return null
}

export default function PrintScene({ labels, runKey, onPhase, onDone, paused = false, peel: peelTarget = 0 }: Props) {
  const clock = useRef(0)
  const peel = useRef(0)
  return (
    <Canvas shadows={{ type: THREE.PCFShadowMap }} dpr={[1, 2]} camera={{ position: [0.2, 6.2, 14.2], fov: 34 }} gl={{ antialias: true, preserveDrawingBuffer: true }}>
      <color attach="background" args={['#e6e7e8']} />
      <CameraRig />
      <ambientLight intensity={0.35} />
      <directionalLight position={[4, 9, 6]} intensity={1.6} castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004}>
        <orthographicCamera attach="shadow-camera" args={[-8, 8, 8, -8, 0.5, 30]} />
      </directionalLight>
      <Environment resolution={256} frames={1}>
        <Lightformer intensity={2.2} position={[0, 6, 4]} scale={[12, 4, 1]} />
        <Lightformer intensity={1.2} position={[-6, 3, 0]} rotation={[0, Math.PI / 2, 0]} scale={[10, 4, 1]} />
        <Lightformer intensity={1} position={[6, 2, -2]} rotation={[0, -Math.PI / 2, 0]} scale={[10, 4, 1]} color="#ffe2c4" />
      </Environment>
      <PeelDriver target={peelTarget} peel={peel} />
      <Timeline clock={clock} runKey={runKey} count={labels.length} paused={paused} onPhase={onPhase} onDone={onDone} />
      <Suspense fallback={null}>
        <Printer clock={clock} count={labels.length} />
        <Vial clock={clock} count={labels.length} />
      </Suspense>
      {labels.map((label, i) => (
        <LabelSheet key={`${runKey}:${label.id}`} label={label} index={i} clock={clock} count={labels.length} peel={peel} />
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[60, 60]} />
        <meshStandardMaterial color="#d9d9d6" roughness={0.6} />
      </mesh>
      <ContactShadows position={[0, 0.002, 0]} opacity={0.35} scale={18} blur={2.4} far={4} />
      <OrbitControls target={[0, 2.1, 0]} enablePan={false} minDistance={6} maxDistance={40} maxPolarAngle={Math.PI / 2.1} />
    </Canvas>
  )
}
