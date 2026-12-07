import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const PLUM = 0x7b4a6a;
const CHARCOAL = 0x2b1f2b;
const PINK = 0xe27a9f;
const CREAM = 0xf5f0ed;

export interface Scene {
  canvas: HTMLCanvasElement;
  dispose: () => void;
}

/**
 * Hero scene: a glossy padlock (the OpsVPN logo in 3D) floating in front of a
 * dotted globe with animated connection arcs between server locations.
 * Click the lock to "unlock" it.
 */
export function createScene(locations: { lat: number; lon: number }[]): Scene | null {
  const canvas = document.createElement('canvas');
  canvas.className = 'block h-full w-full';
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0.2, 9);

  // ------------------------------------------------------------ lights
  scene.add(new THREE.HemisphereLight(0xffffff, 0xf2d6e2, 0.45));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(3, 5, 6);
  scene.add(key);
  const rim = new THREE.PointLight(PINK, 18, 20);
  rim.position.set(-4, 1, -2);
  scene.add(rim);

  const root = new THREE.Group();
  scene.add(root);

  // ------------------------------------------------------------ globe
  const globe = new THREE.Group();
  const R = 2.6;
  {
    // fibonacci-sphere dots
    const N = 1800;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const t = Math.PI * (3 - Math.sqrt(5)) * i;
      pos.set([Math.cos(t) * r * R, y * R, Math.sin(t) * r * R], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dots = new THREE.Points(
      g,
      new THREE.PointsMaterial({ color: PLUM, size: 0.028, transparent: true, opacity: 0.45, sizeAttenuation: true, depthWrite: false }),
    );
    globe.add(dots);

    // soft inner sphere
    const inner = new THREE.Mesh(
      new THREE.SphereGeometry(R * 0.985, 48, 48),
      new THREE.MeshBasicMaterial({ color: 0xfdf1f6, transparent: true, opacity: 0.7, depthWrite: false }),
    );
    globe.add(inner);

    // equator rings
    for (const [rad, op] of [[R * 1.18, 0.25], [R * 1.32, 0.12]] as const) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(rad, 0.006, 8, 180),
        new THREE.MeshBasicMaterial({ color: PLUM, transparent: true, opacity: op }),
      );
      ring.rotation.x = Math.PI / 2.15;
      globe.add(ring);
    }
  }

  const toVec = (lat: number, lon: number, r = R) => {
    const phi = ((90 - lat) * Math.PI) / 180;
    const th = ((lon + 180) * Math.PI) / 180;
    return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
  };

  // server markers + arcs (each arc has a travelling pulse)
  const pulses: { curve: THREE.QuadraticBezierCurve3; mesh: THREE.Mesh; speed: number; offset: number }[] = [];
  const pts = locations.map((l) => toVec(l.lat, l.lon));
  const user = toVec(35.7, 51.4); // the visitor's side of the world
  {
    const markerMat = new THREE.MeshBasicMaterial({ color: PINK });
    const haloMat = new THREE.MeshBasicMaterial({ color: PINK, transparent: true, opacity: 0.25, side: THREE.DoubleSide });
    for (const p of [...pts, user]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 16), markerMat);
      m.position.copy(p);
      globe.add(m);
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.07, 0.12, 32), haloMat);
      halo.position.copy(p.clone().multiplyScalar(1.001));
      halo.lookAt(p.clone().multiplyScalar(2));
      globe.add(halo);
    }
    const arcMat = new THREE.LineBasicMaterial({ color: PLUM, transparent: true, opacity: 0.55 });
    const pulseMat = new THREE.MeshBasicMaterial({ color: PINK });
    pts.forEach((p, i) => {
      const mid = p.clone().add(user).multiplyScalar(0.5);
      mid.setLength(R + p.distanceTo(user) * 0.45);
      const curve = new THREE.QuadraticBezierCurve3(user, mid, p);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(64)), arcMat);
      globe.add(line);
      const pulse = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 12), pulseMat);
      globe.add(pulse);
      pulses.push({ curve, mesh: pulse, speed: 0.18 + (i % 3) * 0.05, offset: i / pts.length });
    });
  }
  globe.position.set(0.2, 0.1, -3.4);
  globe.scale.setScalar(1.12);
  globe.rotation.set(0.35, -1.9, 0);
  root.add(globe);

  // ------------------------------------------------------------ padlock
  const lock = new THREE.Group();
  const plum = new THREE.MeshPhysicalMaterial({ color: PLUM, roughness: 0.4, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.2 });
  const charcoal = new THREE.MeshPhysicalMaterial({ color: CHARCOAL, roughness: 0.25, metalness: 0.25, clearcoat: 0.8 });
  const cream = new THREE.MeshPhysicalMaterial({ color: CREAM, roughness: 0.35, clearcoat: 0.6 });
  const pink = new THREE.MeshPhysicalMaterial({ color: PINK, roughness: 0.25, clearcoat: 1, emissive: PINK, emissiveIntensity: 0.15 });
  const white = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, clearcoat: 1 });

  const body = new THREE.Mesh(new RoundedBoxGeometry(2.3, 1.75, 0.9, 6, 0.32), plum);
  body.position.y = -0.55;
  lock.add(body);

  // shackle: half torus + two legs
  const shackle = new THREE.Group();
  const sr = 0.62;
  const thick = 0.17;
  // the group's origin sits on the left leg so it can swing open around it
  const arc = new THREE.Mesh(new THREE.TorusGeometry(sr, thick, 24, 64, Math.PI), charcoal);
  arc.position.set(sr, 0.75, 0);
  shackle.add(arc);
  for (const x of [0, 2 * sr]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(thick, thick, 0.85, 24), charcoal);
    leg.position.set(x, 0.33, 0);
    shackle.add(leg);
  }
  shackle.position.x = -sr;
  lock.add(shackle);

  // keyhole
  const keyhole = new THREE.Group();
  const kc = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 32), cream);
  kc.rotation.x = Math.PI / 2;
  kc.position.y = 0.08;
  keyhole.add(kc);
  const ks = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.48, 0.08, 4, 0.06), cream);
  ks.position.y = -0.18;
  keyhole.add(ks);
  keyhole.position.set(0, -0.55, 0.46);
  lock.add(keyhole);

  // pink status dot with white ring (top-right corner of the body)
  const dot = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.16, 48), white);
  ring.rotation.x = Math.PI / 2;
  dot.add(ring);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.23, 32, 32), pink);
  core.scale.z = 0.7;
  core.position.z = 0.05;
  dot.add(core);
  dot.position.set(1.12, 0.3, 0.38);
  lock.add(dot);

  lock.scale.setScalar(1.05);
  lock.rotation.set(0.08, -0.35, 0);
  root.add(lock);

  // ------------------------------------------------------------ floating particles
  const sparkles = (() => {
    const N = 140;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) pos.set([(Math.random() - 0.5) * 12, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 6 - 1], i * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color: PINK, size: 0.045, transparent: true, opacity: 0.6, depthWrite: false }));
    root.add(p);
    return p;
  })();

  // soft contact shadow
  const shadowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(43,31,43,0.35)');
    grd.addColorStop(1, 'rgba(43,31,43,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.1), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -2.05;
  root.add(shadow);

  // ------------------------------------------------------------ interaction
  const mouse = new THREE.Vector2();
  const target = new THREE.Vector2();
  const onMove = (e: PointerEvent) => {
    target.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
  };
  addEventListener('pointermove', onMove, { passive: true });

  let unlocked = false;
  let shackleY = 0;
  let spin = 0;
  const ray = new THREE.Raycaster();
  const onClick = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    if (ray.intersectObject(lock, true).length) {
      unlocked = !unlocked;
      spin = 1;
      canvas.dispatchEvent(new CustomEvent('lock-toggle', { detail: unlocked, bubbles: true }));
    }
  };
  canvas.addEventListener('click', onClick);
  const onHover = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    canvas.style.cursor = ray.intersectObject(lock, true).length ? 'pointer' : '';
  };
  canvas.addEventListener('pointermove', onHover);

  // ------------------------------------------------------------ layout + loop
  const resize = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // keep the whole composition in view on narrow screens
    camera.position.z = w / h < 0.9 ? 12.5 : w / h < 1.2 ? 10.5 : 9;
    camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  let visible = true;
  const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
  io.observe(canvas);

  const clock = new THREE.Clock();
  let raf = 0;
  const tick = () => {
    raf = requestAnimationFrame(tick);
    if (!visible || document.hidden) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;
    const m = reduced ? 0 : 1;

    mouse.lerp(target, 0.05);
    root.rotation.y = mouse.x * 0.25 * m;
    root.rotation.x = mouse.y * 0.12 * m;

    globe.rotation.y += dt * 0.06 * m;
    lock.position.y = Math.sin(t * 1.1) * 0.12 * m;
    lock.rotation.y = -0.35 + Math.sin(t * 0.5) * 0.18 * m + spin * Math.PI * 2;
    spin = Math.max(0, spin - dt * 1.4);
    shadow.scale.setScalar(1 - lock.position.y * 0.6);
    (shadow.material as THREE.MeshBasicMaterial).opacity = 0.9 - lock.position.y;

    // unlock animation: shackle lifts and swings open
    const goal = unlocked ? 1 : 0;
    shackleY += (goal - shackleY) * Math.min(1, dt * 7);
    shackle.position.y = shackleY * 0.45;
    shackle.rotation.y = shackleY * Math.PI * 0.85;
    pink.emissiveIntensity = 0.15 + (unlocked ? 0.6 : 0.2 * (0.5 + 0.5 * Math.sin(t * 3)));

    for (const p of pulses) {
      const k = (t * p.speed + p.offset) % 1;
      p.mesh.position.copy(p.curve.getPoint(k));
      p.mesh.scale.setScalar(0.6 + Math.sin(k * Math.PI) * 0.8);
    }
    sparkles.rotation.y = t * 0.02 * m;
    sparkles.position.y = Math.sin(t * 0.3) * 0.1 * m;

    renderer.render(scene, camera);
  };
  resize();
  tick();

  return {
    canvas,
    dispose: () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      removeEventListener('pointermove', onMove);
      renderer.dispose();
      pmrem.dispose();
    },
  };
}
