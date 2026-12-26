// One 3D world shared by every page. The planet shows where checks ran; each
// ring is a service, each tick on it one check, taller when slower.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { feature } from "topojson-client";
import land from "world-atlas/land-110m.json";
import { Satellite } from "./satellite";
import { Burn, Site } from "./fall";

export type Page = "Overview" | "Analytics" | "Regions" | "Incidents";
export type Tick = { ms: number | null; state: string } | null;
export type Beam = { ms: number | null; state: string } | undefined;

export const SLOTS = 160;
const RINGS = 10;
const SWEEP = (300 / 180) * Math.PI;
const RAD = Math.PI / 180;
export const COLORS: Record<string, string> = {
  Teams: "#8487f2",
  Outlook: "#2f9bff",
  "Microsoft 365": "#c274ee",
  "Entra ID": "#45cfe2",
  SharePoint: "#36c4a0",
  OneDrive: "#5c8dff",
  "Azure Portal": "#48c0ff",
  "Admin Center": "#a5cf6a",
  "Power BI": "#dcb24a",
  Defender: "#6f86ff",
};
export const PLACES: Record<string, [number, number]> = {
  India: [77, 20],
  UAE: [55, 25],
  USA: [-95, 38],
  UK: [-2, 53],
  Germany: [10, 51],
  Singapore: [104, 1],
  Australia: [134, -25],
  Japan: [139, 36],
};
const KIND: Record<string, number> = { Up: 1, Slow: 2, Down: 3, Unknown: 4 };
const radius = (ring: number) => 1.42 + ring * 0.165;
// Orbits on Overview. Everything circles at one speed, 36 degrees apart, so
// satellites never catch each other up.
const ORBITS = [2.1, 2.7, 1.72, 2.4, 1.98, 2.66, 1.76, 2.5, 2.08, 2.74].map((r, i) => ({
  r,
  phase: i * 36 * RAD,
  tilt: [9, -11, 15, 7, -15, 11, -9, 13, -7, -13][i] * RAD,
  node: (i * 67 + 20) * RAD,
}));
const SPEED = (2 * Math.PI) / 130;
const TRAIL = 46;
const LOW = 1.4; // Orbit height while a satellite is being followed
const GROUND = 1.004;

function onSphere(lon: number, lat: number, r: number, out = new THREE.Vector3()) {
  const c = Math.cos(lat * RAD);
  return out.set(Math.sin(lon * RAD) * c * r, Math.sin(lat * RAD) * r, Math.cos(lon * RAD) * c * r);
}

/** Direction of the real sun for a moment in time. */
function sunAt(date: Date) {
  const day = (Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(date.getUTCFullYear(), 0, 0)) / 864e5;
  const lat = -23.44 * Math.cos(((day + 10) / 365.25) * 2 * Math.PI);
  const lon = 180 - (date.getUTCHours() + date.getUTCMinutes() / 60) * 15;
  return onSphere(lon, lat, 1);
}

function landPoints() {
  const w = 1440, h = 720;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  const shape = feature(land as any, (land as any).objects.land) as any;
  const geometry = shape.geometry || shape.features[0].geometry;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  g.beginPath();
  for (const polygon of polygons)
    for (const line of polygon) {
      // Follow outlines that cross the date line instead of cutting back across the map
      let shift = 0;
      const path = line.map(([x, y]: number[], i: number) => {
        const step = i ? x - line[i - 1][0] : 0;
        if (Math.abs(step) > 180 && Math.abs(y) < 88) shift -= Math.sign(step) * 360;
        return [x + shift, y];
      });
      for (const copy of shift || path.some(([x]: number[]) => Math.abs(x) > 180) ? [0, 360, -360] : [0]) {
        path.forEach(([x, y]: number[], i: number) => g[i ? "lineTo" : "moveTo"]((180 + x + copy) * 4, (90 - y) * 4));
        g.closePath();
      }
    }
  g.fill("evenodd");
  const mask = g.getImageData(0, 0, w, h).data;
  const out: number[] = [], total = 52000, p = new THREE.Vector3();
  for (let i = 0; i < total; i++) {
    const lat = Math.asin(1 - (2 * (i + 0.5)) / total) / RAD;
    const lon = ((i * 137.50776405) % 360) - 180;
    const x = Math.min(w - 1, Math.floor((180 + lon) * 4)), y = Math.min(h - 1, Math.floor((90 - lat) * 4));
    if (mask[(y * w + x) * 4 + 3] > 128) out.push(...onSphere(lon, lat, 1.002, p).toArray());
  }
  return new Float32Array(out);
}

const tickVertex = /* glsl */ `
  attribute float aRing, aSlot, aValue, aKind;
  uniform float uHead[${RINGS}], uFocus[${RINGS}], uRadius[${RINGS}], uLift, uSlim; uniform mat3 uPlane[${RINGS}];
  varying float vRing, vSlot, vKind, vTop, vFocus; varying vec3 vN;
  void main() {
    int ring = int(aRing + .5);
    float r = uRadius[ring];
    float a = uHead[ring] - (aSlot + .5) / ${SLOTS}. * ${SWEEP.toFixed(5)};
    float tall = aValue * uLift * mix(.55, 1., uFocus[ring]);
    vec3 p = position;
    p.x *= r * ${(SWEEP / SLOTS).toFixed(6)} * .56 * mix(1., .4, uSlim);
    p.y *= tall * mix(1., .4, uSlim);
    p.z = p.z * .05 * mix(1., .36, uSlim) + r;
    float s = sin(a), c = cos(a);
    vN = vec3(normal.x * c + normal.z * s, normal.y, normal.z * c - normal.x * s);
    vRing = aRing; vSlot = aSlot; vKind = aKind; vTop = position.y; vFocus = uFocus[ring];
    gl_Position = projectionMatrix * modelViewMatrix * vec4(uPlane[ring] * vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s), 1.);
  }`;
const tickFragment = /* glsl */ `
  uniform vec3 uColor[${RINGS}], uGhost, uSlow, uDown, uMute;
  uniform float uAlarm, uFade, uPulse, uScrub, uGlow, uTime, uOnlyBad, uPaper, uTrail, uSolo, uGone[${RINGS}];
  varying float vRing, vSlot, vKind, vTop, vFocus; varying vec3 vN;
  void main() {
    float age = vSlot / ${SLOTS}.;
    float shade = .62 + .38 * max(dot(normalize(vN), normalize(vec3(.3, .8, .5))), 0.);
    vec3 c = uColor[int(vRing + .5)];
    float bad = step(1.5, vKind) * step(vKind, 3.5);
    // During a failure healthy rings lose their colour, so only the problem is lit
    c = mix(c, uMute, max(uAlarm, uOnlyBad) * .94);
    if (vKind > 1.5) c = uSlow;
    if (vKind > 2.5) c = uDown;
    float light = mix(1., .3, pow(age, .7)) * (1. + (vTop - .4) * .7) * uGlow;
    light = mix(light, 1.5 * uGlow, bad * .8);
    if (vKind > 2.5) light *= .85 + .3 * sin(uTime * 3.) * step(vSlot, .5);
    light *= mix(.28, 1., vFocus);
    light += 1.6 * exp(-pow((age - uPulse) * 22., 2.)) * uGlow;
    light += 1.5 * step(abs(vSlot - uScrub), .5) * uGlow;
    // On Overview only the latest checks trail behind each satellite
    float alpha = uFade * mix(1., smoothstep(${TRAIL}., ${TRAIL}. * .25, vSlot), uTrail);
    alpha *= mix(1., mix(.1, 1., vFocus), uSolo) * (1. - uGone[int(vRing + .5)] * uTrail);
    if (alpha < .01) discard;
    if (vKind < .5 || vKind > 3.5) { c = uGhost; light = shade = 1.; alpha *= .55; }
    vec3 paper = mix(uGhost, c * shade, clamp(light, 0., 1.));
    gl_FragColor = vec4(mix(c * light * shade, paper, uPaper), alpha);
  }`;

const PALETTE = {
  dark: { bg: "#050608", ghost: "#262a33", slow: "#ff8a1f", down: "#ff2b3a", mute: "#4a505c", core: "#090b10", land: "#aebfe2", night: "#3a4358", air: "#6ea8ff", glow: 1.08, bloom: 0.34 },
  light: { bg: "#e8ecf2", ghost: "#c3cad6", slow: "#e06a00", down: "#e0162b", mute: "#aeb6c4", core: "#f8fafc", land: "#27324a", night: "#8d99b0", air: "#8fb6ff", glow: 0.9, bloom: 0 },
};
const VIEWS: Record<Page, { yaw: number; pitch: number; dist: number; y: number }> = {
  Overview: { yaw: 0, pitch: 27 * RAD, dist: 10.6, y: 0 },
  Analytics: { yaw: 0, pitch: 82 * RAD, dist: 12.4, y: 0 },
  Regions: { yaw: 0, pitch: 12 * RAD, dist: 5, y: 0 },
  Incidents: { yaw: -26 * RAD, pitch: 48 * RAD, dist: 11.4, y: 0 },
};

const lerpSize = (near: number) => THREE.MathUtils.lerp(1, 0.55, near);

export class World {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  private planet = new THREE.Group();
  private u: Record<string, { value: any }>;
  private p: Record<string, { value: any }>;
  private value: THREE.InstancedBufferAttribute;
  private kind: THREE.InstancedBufferAttribute;
  private goal = new Float32Array(RINGS * SLOTS);
  private heads: THREE.Mesh[] = [];
  private craft: Satellite[] = [];
  private tracks: THREE.LineLoop[] = [];
  private sun = new THREE.DirectionalLight("#fff", 1.9);
  private burns: Burn[] = [];
  private sites: Site[] = [];
  // 0 is in orbit and 1 is on the ground, with where each one lands on Earth
  private fallen = new Array(RINGS).fill(0);
  private landing = Array.from({ length: RINGS }, () => new THREE.Vector3(0, 0, 1));
  private before = Array.from({ length: RINGS }, () => new THREE.Vector3());
  private flash = new Array(RINGS).fill(0);
  private sizes = new Array(RINGS).fill(0.0001);
  private low = new Array(RINGS).fill(0);
  private near = 0;
  private orbit = 0;
  private dust!: THREE.Points;
  private spread = 1;
  private follow = -1;
  private pose = { eye: new THREE.Vector3(0, 2, 17), look: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) };
  private from = { eye: new THREE.Vector3(), look: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) };
  private flight = 1;
  private flare: THREE.Mesh;
  private beams: Record<string, { mesh: THREE.Mesh; to: number }> = {};
  private stars: THREE.Points;
  private names: string[] = [];
  private states: string[] = [];
  private page: Page = "Overview";
  private region = "India";
  private focus = -1;
  private alarm = 0;
  private light = false;
  private spin = -60 * RAD;
  private cam = { yaw: -0.9, pitch: 0.12, dist: 17, y: 0 };
  private nudge = { yaw: 0, pitch: 0 };
  private fade = 1;
  private pulse = 9;
  private time = 0;
  private busy = 90;
  private last = 0;
  private drag: { x: number; y: number } | null = null;
  private still = matchMedia("(prefers-reduced-motion: reduce)");
  private watch: ResizeObserver;
  private off = new AbortController();
  private box = { x: 0, y: 0, w: 1, h: 1, vw: 1, vh: 1 };

  constructor(private canvas: HTMLCanvasElement, private stage: HTMLElement, private pins: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.34, 0.42, 0.7);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    const color = (c = "#000") => ({ value: new THREE.Color(c) });

    // Rings
    const count = RINGS * SLOTS;
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const ticks = new THREE.InstancedBufferGeometry();
    ticks.index = box.index;
    ticks.setAttribute("position", box.getAttribute("position"));
    ticks.setAttribute("normal", box.getAttribute("normal"));
    ticks.instanceCount = count;
    const attribute = (name: string, fill: (i: number) => number) => {
      const a = new THREE.InstancedBufferAttribute(Float32Array.from({ length: count }, (_, i) => fill(i)), 1);
      ticks.setAttribute(name, a);
      return a;
    };
    attribute("aRing", (i) => Math.floor(i / SLOTS));
    attribute("aSlot", (i) => i % SLOTS);
    this.value = attribute("aValue", () => 0.012);
    this.kind = attribute("aKind", () => 0);
    this.goal.fill(0.012);
    this.u = {
      uHead: { value: ORBITS.map((o) => o.phase - 0.8) },
      uRadius: { value: ORBITS.map((o) => o.r) },
      uPlane: { value: ORBITS.map(() => new THREE.Matrix3()) },
      uTrail: { value: 1 },
      uSolo: { value: 0 },
      uSlim: { value: 0 },
      uGone: { value: new Array(RINGS).fill(0) },
      uFocus: { value: new Array(RINGS).fill(1) },
      uColor: { value: Array.from({ length: RINGS }, () => new THREE.Color("#889")) },
      uGhost: color(), uSlow: color(), uDown: color(), uMute: color(),
      uAlarm: { value: 0 }, uFade: { value: 0 }, uPulse: { value: 9 }, uScrub: { value: -9 },
      uGlow: { value: 1 }, uTime: { value: 0 }, uLift: { value: 1 }, uOnlyBad: { value: 0 }, uPaper: { value: 0 },
    };
    const rings = new THREE.Mesh(ticks, new THREE.ShaderMaterial({ vertexShader: tickVertex, fragmentShader: tickFragment, uniforms: this.u, transparent: true }));
    rings.frustumCulled = false;
    rings.renderOrder = 2;
    this.scene.add(rings);
    for (let i = 0; i < RINGS; i++) {
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.034, 20, 14), new THREE.MeshBasicMaterial({ transparent: true }));
      head.renderOrder = 3;
      this.heads.push(head);
      this.scene.add(head);
    }
    // Satellites and the lines they travel
    const circle = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 200 }, (_, i) => new THREE.Vector3(Math.sin((i / 100) * Math.PI), 0, Math.cos((i / 100) * Math.PI))));
    for (let i = 0; i < RINGS; i++) {
      const line = new THREE.LineLoop(circle, new THREE.LineBasicMaterial({ transparent: true, depthWrite: false }));
      this.tracks.push(line);
      const craft = new Satellite();
      this.craft.push(craft);
      const burn = new Burn(), site = new Site();
      this.burns.push(burn);
      this.sites.push(site);
      this.scene.add(line, craft, burn, site);
    }
    const room = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.32;
    room.dispose();
    this.scene.add(this.sun);
    // A column of light over a service that is failing
    this.flare = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.016, 1.5, 12, 1, true).translate(0, 0.75, 0),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { uC: color(), uA: { value: 0 } },
        vertexShader: "varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
        fragmentShader: "varying float vY; uniform vec3 uC; uniform float uA; void main(){ gl_FragColor = vec4(uC * 1.8, uA * pow(1. - vY, 1.6)); }",
      }),
    );
    this.flare.renderOrder = 4;
    this.scene.add(this.flare);

    // Planet
    this.p = { uSun: { value: sunAt(new Date()) }, uCore: color(), uLand: color(), uNight: color(), uAir: color(), uSize: { value: 1 }, uLight: { value: 0 } };
    const core = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.ShaderMaterial({
      uniforms: this.p,
      vertexShader: "varying vec3 vP, vN, vV; void main(){ vP = position; vec4 m = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-m.xyz); gl_Position = projectionMatrix * m; }",
      fragmentShader: `varying vec3 vP, vN, vV; uniform vec3 uSun, uCore, uAir; uniform float uLight;
        void main(){ float day = smoothstep(-.25, .75, dot(normalize(vP), uSun)); float rim = pow(1. - max(dot(vN, vV), 0.), 2.6);
        vec3 c = uCore + uAir * (day * .10 + rim * (.14 + day * .5)) * mix(1., -.28, uLight); gl_FragColor = vec4(c, 1.); }`,
    }));
    const dots = new THREE.BufferGeometry();
    dots.setAttribute("position", new THREE.BufferAttribute(landPoints(), 3));
    const map = new THREE.Points(dots, new THREE.ShaderMaterial({
      uniforms: this.p, transparent: true, depthWrite: false,
      vertexShader: `uniform float uSize; uniform vec3 uSun; varying float vDay, vEdge;
        void main(){ vec4 m = modelViewMatrix * vec4(position, 1.); vDay = smoothstep(-.12, .4, dot(normalize(position), uSun));
        vEdge = smoothstep(.02, .4, dot(normalize(normalMatrix * position), normalize(-m.xyz)));
        gl_PointSize = uSize * mix(.8, 1.05, vDay) / -m.z; gl_Position = projectionMatrix * m; }`,
      fragmentShader: `uniform vec3 uLand, uNight; varying float vDay, vEdge;
        void main(){ float d = length(gl_PointCoord - .5); if (d > .5) discard;
        gl_FragColor = vec4(mix(uNight, uLand, vDay), smoothstep(.5, .32, d) * vEdge); }`,
    }));
    this.planet.add(core, map);
    for (const [name, [lon, lat]] of Object.entries(PLACES)) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.011, 1, 10).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ transparent: true }));
      onSphere(lon, lat, 1, mesh.position);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), mesh.position.clone().normalize());
      mesh.scale.y = 0.001;
      this.beams[name] = { mesh, to: 0.001 };
      this.planet.add(mesh);
    }
    this.scene.add(this.planet);
    const air = new THREE.Mesh(new THREE.SphereGeometry(1.2, 64, 48), new THREE.ShaderMaterial({
      uniforms: this.p, transparent: true, side: THREE.BackSide, depthWrite: false,
      vertexShader: "varying vec3 vN, vV; void main(){ vec4 m = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-m.xyz); gl_Position = projectionMatrix * m; }",
      fragmentShader: "varying vec3 vN, vV; uniform vec3 uAir; uniform float uLight; void main(){ float a = pow(clamp(dot(-vN, vV) * 1.55, 0., 1.), 4.2); gl_FragColor = vec4(uAir, a * mix(.36, .28, uLight)); }",
    }));
    air.renderOrder = 1;
    this.scene.add(air);

    // Distant stars
    const far = new Float32Array(700 * 3), v = new THREE.Vector3();
    for (let i = 0; i < 700; i++) v.randomDirection().multiplyScalar(30 + Math.random() * 12).toArray(far, i * 3);
    this.stars = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(far, 3)), new THREE.PointsMaterial({ size: 1.4, sizeAttenuation: false, color: "#7f8ba6", transparent: true, opacity: 0.55 }));
    this.scene.add(this.stars);

    // Specks between the orbits, seen drifting past while riding along
    const specks = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) v.randomDirection().multiplyScalar(1.16 + Math.random() * 1.3).toArray(specks, i * 3);
    this.dust = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(specks, 3)), new THREE.PointsMaterial({ size: 0.004, color: "#b9cdf5", transparent: true, opacity: 0, depthWrite: false }));
    this.scene.add(this.dust);

    this.setTheme(false);
    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(canvas);
    this.watch.observe(stage);
    this.listen();
    this.renderer.setAnimationLoop((now) => this.frame(now));
  }

  private listen() {
    const signal = this.off.signal, s = this.stage;
    s.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest("button, input, a")) return;
      this.drag = { x: e.clientX, y: e.clientY };
      s.setPointerCapture(e.pointerId);
    }, { signal });
    s.addEventListener("pointermove", (e) => {
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      this.drag = { x: e.clientX, y: e.clientY };
      this.nudge.yaw -= dx * 0.006;
      this.nudge.pitch = THREE.MathUtils.clamp(this.nudge.pitch + dy * 0.004, -0.9, 0.9);
      this.wake();
    }, { signal });
    for (const type of ["pointerup", "pointercancel"]) s.addEventListener(type, () => (this.drag = null), { signal });
    s.addEventListener("dblclick", () => { this.nudge = { yaw: 0, pitch: 0 }; this.wake(); }, { signal });
    addEventListener("resize", () => this.resize(), { signal });
    addEventListener("scroll", () => this.wake(4), { signal, passive: true });
  }

  private wake(frames = 90) { this.busy = Math.max(this.busy, frames); }

  /** The scene fills the window but centres on the free space between panels. */
  private resize() {
    const c = this.canvas.getBoundingClientRect(), s = this.stage.getBoundingClientRect();
    if (!c.width || !c.height) return;
    this.box = { x: s.left - c.left, y: s.top - c.top, w: Math.max(s.width, 1), h: Math.max(s.height, 1), vw: c.width, vh: c.height };
    const ratio = Math.min(devicePixelRatio, 1.75);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(c.width, c.height, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(c.width, c.height);
    this.camera.aspect = c.width / c.height;
    this.wake();
  }

  setTheme(light: boolean) {
    const c = PALETTE[light ? "light" : "dark"];
    this.light = light;
    this.scene.background = new THREE.Color(c.bg);
    this.u.uGhost.value.set(c.ghost);
    this.u.uSlow.value.set(c.slow);
    this.u.uDown.value.set(c.down);
    this.u.uMute.value.set(c.mute);
    this.u.uGlow.value = c.glow;
    this.p.uCore.value.set(c.core);
    this.p.uLand.value.set(c.land);
    this.p.uNight.value.set(c.night);
    this.p.uAir.value.set(c.air);
    this.p.uLight.value = this.u.uPaper.value = light ? 1 : 0;
    this.bloom.enabled = !light;
    this.bloom.strength = c.bloom;
    this.stars.visible = !light;
    (this.dust.material as THREE.PointsMaterial).color.set(light ? "#5b6b8c" : "#b9cdf5");
    this.names.forEach((n, i) => this.tint(n, i));
    this.wake();
  }
  private tint(name: string, i: number) {
    const c = this.u.uColor.value[i].set(COLORS[name] || "#8899aa");
    if (this.light) c.multiplyScalar(0.72);
  }

  /** Ticks per service, newest first. */
  setRings(names: string[], ticks: Tick[][], states: string[]) {
    this.names = names;
    this.states = states;
    names.forEach((n, i) => this.tint(n, i));
    for (let i = 0; i < RINGS * SLOTS; i++) {
      const t = ticks[Math.floor(i / SLOTS)]?.[i % SLOTS];
      const k = t ? KIND[t.state] || 0 : 0;
      this.kind.array[i] = k;
      this.goal[i] = !k || k === 4 ? 0.012 : k === 3 ? 0.62 : 0.03 + Math.sqrt(Math.min(t!.ms ?? 0, 4000) / 4000) * 0.52;
    }
    this.kind.needsUpdate = true;
    this.alarm = states.some((s) => s === "Down" || s === "Slow") ? 1 : 0;
    this.wake(150);
  }
  setBeams(beams: Record<string, Beam>) {
    for (const [name, b] of Object.entries(this.beams)) {
      const r = beams[name];
      b.mesh.visible = !!r;
      b.to = r ? 0.05 + Math.sqrt(Math.min(r.ms ?? 800, 1500) / 1500) * 0.42 : 0.001;
      (b.mesh.material as THREE.MeshBasicMaterial).color.set(!r ? "#667" : r.state === "Up" ? (this.light ? "#007f8c" : "#7df3ff") : r.state === "Down" ? "#ff2b3a" : "#ff8a1f");
    }
    this.wake();
  }
  setPage(page: Page) {
    if (page !== this.page) this.nudge = { yaw: 0, pitch: 0 };
    this.page = page;
    this.wake(200);
  }
  setRegion(name: string) { this.region = name; this.nudge = { yaw: 0, pitch: 0 }; this.wake(200); }
  setFocus(name: string) { this.focus = this.names.indexOf(name); this.wake(); }
  /** Fly to a satellite and travel with it, or back out with an empty name. */
  setFollow(name: string) {
    const next = this.names.indexOf(name);
    if (next === this.follow) return;
    this.follow = next;
    this.nudge = { yaw: 0, pitch: 0 };
    this.from.eye.copy(this.pose.eye);
    this.from.look.copy(this.pose.look);
    this.from.up.copy(this.pose.up);
    this.flight = this.still.matches ? 1 : 0;
    this.wake(200);
  }
  setScrub(slot: number | null) { this.u.uScrub.value = slot ?? -9; this.wake(4); }
  /** A wave of light runs back through time when a new check lands. */
  sweep() { if (!this.still.matches) this.pulse = -0.1; this.wake(120); }

  private frame(now: number) {
    if (document.hidden) return;
    const calm = this.still.matches;
    if (this.busy <= 0 && (calm || now - this.last < 32)) return;
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    this.busy--;
    if (!calm) this.time += dt;
    const ease = (k: number) => (calm ? 1 : 1 - Math.exp(-dt * k));
    const lerp = THREE.MathUtils.lerp, near = this.page === "Regions", chart = this.page === "Analytics" || this.page === "Incidents", home = this.page === "Overview";
    this.spread = lerp(this.spread, chart ? 0 : 1, ease(3.4));
    this.near = lerp(this.near, this.follow >= 0 ? 1 : 0, ease(1.9));
    // Everyone speeds up together while riding along, so the spacing holds
    if (!calm) this.orbit += dt * SPEED * (1 + this.near * 1.6);
    this.u.uTrail.value = this.spread;
    this.u.uSlim.value = this.near;
    this.u.uSolo.value = lerp(this.u.uSolo.value, this.follow >= 0 ? 1 : 0, ease(3));

    for (let i = 0; i < this.goal.length; i++) {
      const d = this.goal[i] - this.value.array[i];
      if (Math.abs(d) > 0.0005) { this.value.array[i] += d * ease(6 - (i % SLOTS) * 0.02); this.value.needsUpdate = true; this.wake(2); }
    }
    const head: number[] = this.u.uHead.value, focus: number[] = this.u.uFocus.value;
    for (let i = 0; i < RINGS; i++) {
      const o = ORBITS[i], goal = chart ? 172 * RAD : o.phase + this.orbit - 60 * RAD;
      const gap = Math.atan2(Math.sin(goal - head[i]), Math.cos(goal - head[i]));
      head[i] += gap * (chart || Math.abs(gap) > 0.02 ? ease(3.4) : 1);
      this.low[i] = lerp(this.low[i], this.follow === i ? 1 : 0, ease(1.9));
      this.u.uRadius.value[i] = lerp(radius(i), lerp(o.r, LOW, this.low[i]), this.spread);
      this.axis.set(Math.sin(o.node), 0, Math.cos(o.node));
      this.turn.setFromAxisAngle(this.axis, o.tilt * this.spread);
      this.u.uPlane.value[i].setFromMatrix4(this.matrix.makeRotationFromQuaternion(this.turn));
      const bad = this.states[i] === "Down" || this.states[i] === "Slow";
      focus[i] = lerp(focus[i], (this.follow >= 0 ? this.follow === i || this.focus === i : this.focus < 0 || this.focus === i) || (bad && this.page !== "Analytics") ? 1 : 0, ease(8));
    }
    this.fade = lerp(this.fade, near ? 0 : 1, ease(4));
    this.u.uFade.value = this.fade;
    this.u.uAlarm.value = lerp(this.u.uAlarm.value, this.alarm, ease(3));
    this.u.uOnlyBad.value = lerp(this.u.uOnlyBad.value, this.page === "Incidents" ? 1 : 0, ease(3));
    this.u.uLift.value = lerp(this.u.uLift.value, this.page === "Analytics" ? 0.55 : home ? 0.42 : 1, ease(3));
    if (this.pulse < 1.2) { this.pulse += dt * 0.75; this.wake(2); }
    this.u.uPulse.value = this.pulse;
    this.u.uTime.value = this.time;
    this.p.uSun.value.copy(sunAt(new Date()));

    // Camera
    const to = { ...VIEWS[this.page] }, [lon, lat] = PLACES[this.region];
    if (near) to.pitch = THREE.MathUtils.clamp(lat, -30, 42) * RAD;
    // Earth turns slowly. When a service has crashed, it turns to show where.
    const crashed = home && this.follow < 0 ? this.states.indexOf("Down") : -1, land = crashed >= 0 && this.fallen[crashed] > 0 ? this.landing[crashed] : null;
    if (near || land) {
      const turn = near ? -lon * RAD : 0.3 - Math.atan2(land!.x, land!.z);
      const gap = Math.atan2(Math.sin(turn - this.spin), Math.cos(turn - this.spin));
      this.spin += gap * ease(near ? 3.2 : 0.9);
    } else if (!calm) this.spin += dt * 0.03;
    this.planet.rotation.y = this.spin;
    const b = this.box, tan = Math.tan(this.camera.fov * RAD * 0.5);
    // Fit the rings (or planet) into the stage, whatever its shape
    const reach = near ? 1.42 : this.page === "Overview" ? 2.95 : 3.06;
    const dist = Math.max((reach * b.vh) / (tan * b.w), ((near ? 1.36 : this.page === "Overview" ? 1.7 : 3.12) * b.vh) / (tan * b.h)) * 1.02;
    const sway = calm || this.drag ? 0 : Math.sin(this.time * 0.22) * 0.03;
    const goal = { yaw: to.yaw + this.nudge.yaw + sway, pitch: THREE.MathUtils.clamp(to.pitch + this.nudge.pitch, -0.2, 1.5), dist, y: to.y };
    for (const k of ["yaw", "pitch", "dist", "y"] as const) this.cam[k] = lerp(this.cam[k], goal[k], ease(this.drag ? 14 : 3));
    const { yaw, pitch, dist: r, y } = this.cam;
    const eye = this.goalEye.set(Math.sin(yaw) * Math.cos(pitch) * r, y + Math.sin(pitch) * r, Math.cos(yaw) * Math.cos(pitch) * r), look = this.goalLook.set(0, y, 0), up = this.goalUp.set(0, 1, 0);
    this.moveCraft(ease, calm, dt);
    if (this.follow >= 0) this.chase(this.follow, eye, look, up, tan);
    if (this.flight < 1) {
      // Curve around the planet on the way, never through it
      this.flight = Math.min(1, this.flight + dt / 2.2);
      const t = this.flight, k = t * t * t * (t * (6 * t - 15) + 10);
      const a = this.from.eye.length(), b = eye.length(), angle = this.from.eye.angleTo(eye);
      this.axis.crossVectors(this.from.eye, eye);
      if (this.axis.lengthSq() < 1e-6) this.axis.set(0, 1, 0);
      this.pose.eye.copy(this.from.eye).applyAxisAngle(this.axis.normalize(), angle * k).setLength(lerp(a, b, k));
      this.pose.look.lerpVectors(this.from.look, look, k);
      this.pose.up.lerpVectors(this.from.up, up, k).normalize();
      this.wake(2);
    } else {
      this.pose.eye.copy(eye);
      this.pose.look.copy(look);
      this.pose.up.copy(up);
    }
    if (this.follow >= 0) this.wake(2);
    this.camera.position.copy(this.pose.eye);
    this.camera.up.copy(this.pose.up);
    this.camera.lookAt(this.pose.look);
    (this.dust.material as THREE.PointsMaterial).opacity = this.near * 0.75;
    this.camera.setViewOffset(b.vw, b.vh, b.vw / 2 - (b.x + b.w / 2), b.vh / 2 - (b.y + b.h / 2), b.vw, b.vh);
    this.p.uSize.value = (this.renderer.getPixelRatio() * b.vh * 0.0125) / tan / 1.6;
    this.sun.position.copy(this.p.uSun.value).applyAxisAngle(this.up, this.spin).multiplyScalar(10);

    // Newest check on each ring
    let failing = -1;
    this.heads.forEach((h, i) => {
      const a = head[i] + 0.012, bad = this.states[i] === "Down" ? this.u.uDown.value : this.states[i] === "Slow" ? this.u.uSlow.value : null;
      h.position.set(Math.sin(a) * this.u.uRadius.value[i], 0.02, Math.cos(a) * this.u.uRadius.value[i]).applyMatrix3(this.u.uPlane.value[i]);
      const m = h.material as THREE.MeshBasicMaterial;
      m.color.copy(bad || this.u.uColor.value[i]).lerp(this.u.uMute.value, bad ? 0 : this.u.uAlarm.value * 0.8);
      if (!this.light) m.color.multiplyScalar(1.35);
      m.opacity = this.fade * (1 - this.spread) * (0.3 + 0.7 * focus[i]);
      h.visible = m.opacity > 0.02;
      h.scale.setScalar(bad ? 1.5 + (calm ? 0 : Math.sin(this.time * 4) * 0.25) : 1);
      if (bad && (failing < 0 || this.states[i] === "Down")) failing = i;
    });
    const f = (this.flare.material as THREE.ShaderMaterial).uniforms;
    f.uA.value = lerp(f.uA.value, failing >= 0 && home && this.follow < 0 && this.states[failing] === "Down" ? 0.9 * THREE.MathUtils.smoothstep(this.fallen[failing], 0.9, 1) : 0, ease(3));
    if (failing >= 0) { this.flare.position.copy(this.craft[failing].position); this.flare.quaternion.setFromUnitVectors(this.up, this.out.copy(this.craft[failing].position).normalize()); f.uC.value.copy(this.states[failing] === "Down" ? this.u.uDown.value : this.u.uSlow.value); }
    if (!calm && (failing >= 0 || this.fallen.some((t) => t > 0 && t < 1))) this.wake(2);
    for (const [name, beam] of Object.entries(this.beams)) {
      beam.mesh.scale.y = lerp(beam.mesh.scale.y, near ? beam.to : beam.to * 0.5, ease(4));
      beam.mesh.scale.x = beam.mesh.scale.z = near && name === this.region ? 2 : 1;
    }
    this.scene.updateMatrixWorld();
    this.camera.updateMatrixWorld();
    this.place();
    this.composer.render(dt);
  }

  private axis = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private goalEye = new THREE.Vector3();
  private goalLook = new THREE.Vector3();
  private goalUp = new THREE.Vector3();
  private tumble = new THREE.Quaternion();
  private spinning = new THREE.Euler();
  private site = new THREE.Vector3();
  private course = new THREE.Vector3();
  private turn = new THREE.Quaternion();
  private matrix = new THREE.Matrix4();
  private out = new THREE.Vector3();
  private ahead = new THREE.Vector3();
  private north = new THREE.Vector3();
  private paint = new THREE.Color();
  private lampColor = new THREE.Color();
  private frameOf(i: number) {
    const a = this.u.uHead.value[i] + 0.36 / this.u.uRadius.value[i], plane = this.u.uPlane.value[i];
    this.out.set(Math.sin(a), 0, Math.cos(a)).applyMatrix3(plane);
    this.ahead.set(Math.cos(a), 0, -Math.sin(a)).applyMatrix3(plane);
    this.north.crossVectors(this.out, this.ahead);
  }
  /** Bend a satellite's path from its orbit down to the ground, or back up. */
  private descend(i: number, dt: number, calm: boolean) {
    const state = this.states[i], was = this.fallen[i];
    if (state === "Down" && was === 0) {
      // Come down a little further round, on ground that then turns with Earth
      const a = this.u.uHead.value[i] + 0.95;
      this.landing[i].set(Math.sin(a), 0, Math.cos(a)).applyMatrix3(this.u.uPlane.value[i]).applyAxisAngle(this.up, -this.spin).normalize();
    }
    if (state === "Down") this.fallen[i] = calm ? 1 : Math.min(1, was + dt / 5.5);
    else if (state && state !== "Unknown") this.fallen[i] = calm ? 0 : Math.max(0, was - dt / 5);
    const t = this.fallen[i];
    if (t === 1 && was < 1) this.flash[i] = 1;
    this.flash[i] = Math.max(0, this.flash[i] - dt * 0.9);
    let r = this.u.uRadius.value[i];
    if (t > 0) {
      this.site.copy(this.landing[i]).applyAxisAngle(this.up, this.spin);
      const angle = this.out.angleTo(this.site);
      this.axis.crossVectors(this.out, this.site);
      if (this.axis.lengthSq() < 1e-6) this.axis.set(0, 1, 0);
      this.out.applyAxisAngle(this.axis.normalize(), angle * THREE.MathUtils.smootherstep(t, 0, 1));
      this.ahead.crossVectors(this.up, this.out).normalize();
      this.north.crossVectors(this.out, this.ahead);
      r = THREE.MathUtils.lerp(r, GROUND + 0.012, Math.pow(t, 1.9));
    }
    return r;
  }
  private moveCraft(ease: (k: number) => number, calm: boolean, dt: number) {
    const shown = this.page === "Overview", lerp = THREE.MathUtils.lerp;
    this.craft.forEach((c, i) => {
      const state = this.states[i], bad = state === "Down" ? this.u.uDown.value : state === "Slow" ? this.u.uSlow.value : null;
      this.frameOf(i);
      const r = this.descend(i, dt, calm), t = this.fallen[i];
      c.position.copy(this.out).multiplyScalar(r);
      c.quaternion.setFromRotationMatrix(this.matrix.makeBasis(this.ahead, this.north, this.out));
      // Tumble on the way down and come to rest nose-first
      if (t > 0) c.quaternion.multiply(this.tumble.setFromEuler(this.spinning.set(t * t * 9.9, t * t * 6.7, t * 2.2)));
      const full = lerp(1.18, 0.4, this.near) * lerp(1, 0.62, Math.pow(t, 2));
      // Clear anyone else passing right in front of the camera
      const room = this.near > 0.05 && this.follow !== i ? lerp(1, THREE.MathUtils.smoothstep(c.position.distanceTo(this.camera.position), 0.45, 0.95), this.near) : 1;
      const size = this.sizes[i] = lerp(this.sizes[i], shown ? full : 0.0001, shown && this.sizes[i] > full * 0.9 ? 1 : ease(4));
      this.burnAt(i, c, t, size, dt);
      c.scale.setScalar(Math.max(0.0001, size * room));
      c.visible = size > 0.01;
      const quiet = bad ? 0 : this.u.uAlarm.value * 0.9, focus = this.u.uFocus.value[i];
      this.paint.copy(this.u.uColor.value[i]).lerp(this.u.uMute.value, quiet);
      if (bad) this.paint.copy(bad);
      this.lampColor.set(bad || (state === "Unknown" ? "#8a93a5" : "#7dffd0"));
      c.paint(this.paint, this.lampColor, bad && !calm ? 1.4 + Math.sin(this.time * 5) : 1.2, (1 - quiet * 0.5) * (0.5 + 0.5 * focus), this.light);
      const line = this.tracks[i], m = line.material as THREE.LineBasicMaterial;
      line.scale.setScalar(this.u.uRadius.value[i]);
      this.u.uGone.value[i] = THREE.MathUtils.smoothstep(t, 0, 0.35);
      line.quaternion.setFromAxisAngle(this.axis.set(Math.sin(ORBITS[i].node), 0, Math.cos(ORBITS[i].node)), ORBITS[i].tilt * this.spread);
      m.color.copy(this.paint);
      m.opacity = this.fade * this.spread * (this.follow === i || this.focus === i ? 0.7 : this.follow >= 0 ? 0.1 : 0.26);
      line.visible = m.opacity > 0.01;
    });
  }
  private burnAt(i: number, craft: Satellite, t: number, size: number, dt: number) {
    const burn = this.burns[i], site = this.sites[i], f = burn.material.uniforms, g = site.material.uniforms;
    const falling = this.states[i] === "Down", step = THREE.MathUtils.smoothstep;
    this.course.copy(craft.position).sub(this.before[i]);
    const speed = dt > 0 ? this.course.length() / dt : 0;
    this.before[i].copy(craft.position);
    // The burn starts as it meets the air; the climb back is lit by its engine
    f.uAmount.value = craft.visible ? (falling ? step(t, 0.3, 0.62) * (1 - step(t, 0.985, 1)) : step(t, 0, 0.2) * (1 - step(t, 0.97, 1))) : 0;
    burn.visible = f.uAmount.value > 0.01;
    if (burn.visible) {
      f.uHot.value.set(falling ? "#ffe2ad" : "#f2fdff");
      f.uCool.value.set(falling ? "#ff3a12" : "#35b8ff");
      f.uTime.value = this.time;
      if (speed > 0.0005) burn.quaternion.setFromUnitVectors(this.up, this.course.normalize().negate());
      // Start just behind the body so the logo stays in view
      burn.position.copy(craft.position).add(this.course.set(0, size * 0.09, 0).applyQuaternion(burn.quaternion));
      burn.scale.set(size * 1.5, size * (0.5 + Math.min(1.5, speed * 2.6)), size * 1.5);
    }
    g.uAmount.value = this.page === "Overview" ? step(t, 0.94, 1) : 0;
    site.visible = g.uAmount.value > 0.01;
    if (site.visible) {
      g.uColor.value.copy(this.u.uDown.value);
      g.uTime.value = this.still.matches ? 1.1 : this.time;
      g.uFlash.value = this.flash[i];
      site.position.copy(this.site.copy(this.landing[i]).applyAxisAngle(this.up, this.spin)).multiplyScalar(GROUND + 0.004);
      site.quaternion.setFromUnitVectors(this.forward, this.site);
      site.scale.setScalar(lerpSize(this.near));
      if (!this.still.matches) this.wake(2);
    }
  }
  private forward = new THREE.Vector3(0, 0, 1);

  /** Ride behind a satellite in low orbit, with Earth filling the view below. */
  private chase(i: number, eye: THREE.Vector3, look: THREE.Vector3, up: THREE.Vector3, tan: number) {
    const craft = this.craft[i], at = craft.position, b = this.box, t = THREE.MathUtils.smoothstep(this.fallen[i], 0.45, 1), mix = THREE.MathUtils.lerp;
    this.frameOf(i);
    this.descend(i, 0, false);
    // The satellite takes about a fifth of the free width
    const back = THREE.MathUtils.clamp((0.25 * b.vh) / (2 * tan * Math.min(b.w * 0.2, b.h * 0.31)), 0.55, 1.9);
    const yaw = mix(0.95, 0.5, t) + this.nudge.yaw, pitch = THREE.MathUtils.clamp(mix(0.3, 0.16, t) + this.nudge.pitch, -0.9, 1.2);
    eye.copy(at)
      .addScaledVector(this.out, Math.cos(yaw) * Math.cos(pitch) * back)
      .addScaledVector(this.ahead, -Math.sin(yaw) * Math.cos(pitch) * back)
      .addScaledVector(this.north, Math.sin(pitch) * back);
    if (eye.length() < 1.16) eye.setLength(1.16);
    look.copy(at).addScaledVector(this.out, 0.02);
    up.set(0, 1, 0).addScaledVector(this.out, mix(1.5, 0.5, t)).normalize();
  }

  private at = new THREE.Vector3();
  private ray = new THREE.Vector3();
  /** Keep the HTML names attached to their points, hiding any behind the planet. */
  private place() {
    const ox = this.canvas.getBoundingClientRect(), base = this.pins.getBoundingClientRect(), cam = this.camera.position;
    const taken: { x: number; y: number; w: number; h: number; d: number; el: HTMLElement }[] = [], home = this.page === "Overview";
    for (const el of this.pins.children as unknown as HTMLElement[]) {
      const service = el.dataset.service, place = el.dataset.place, i = service ? Math.max(0, this.names.indexOf(service)) : -1;
      if (service) {
        this.at.copy((home ? this.craft[i] : this.heads[i]).position);
        const svg = el.querySelector("svg");
        if (svg) this.craft[i].setLogo(svg);
      } else if (place) this.beams[place].mesh.localToWorld(this.at.set(0, 1, 0));
      this.ray.copy(this.at).sub(cam);
      const far = this.ray.length();
      this.ray.divideScalar(far);
      const mid = -cam.dot(this.ray), miss = cam.lengthSq() - mid * mid;
      const hidden = mid > 0 && mid < far && miss < 0.99;
      const side = place === "Germany" ? 1 : this.at.x;
      const px = (ox.height / (2 * Math.tan((this.camera.fov * RAD) / 2))) / far;
      this.at.project(this.camera);
      const x = ((this.at.x + 1) / 2) * ox.width + ox.left - base.left, y = ((1 - this.at.y) / 2) * ox.height + ox.top - base.top;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      const own = (el.lastElementChild as HTMLElement).offsetWidth, wide = own + 14;
      if (service && home) {
        // Names sit under their satellite; the whole craft is clickable
        el.style.setProperty("--reach", `${THREE.MathUtils.clamp(px * 0.25 * this.craft[i].scale.x, 22, 150).toFixed(0)}px`);
        el.style.setProperty("--drop", `${Math.max(18, px * 0.16 * this.craft[i].scale.x).toFixed(0)}px`);
        if (this.follow === i) taken.push({ x, y, w: px * 0.62 * this.craft[i].scale.x, h: px * 0.36 * this.craft[i].scale.x, d: 0, el });
        else taken.push({ x, y: y + px * 0.16 * this.craft[i].scale.x + 14, w: own, h: 32, d: far, el });
      }
      // Flip names that would run under a panel
      el.dataset.side = side < 0 ? (x - wide < -base.left ? "right" : "left") : x + wide > base.width ? "left" : "right";
      el.toggleAttribute("data-hidden", hidden || this.at.z > 1 || (home && i >= 0 && this.follow !== i && this.craft[i].scale.x < this.sizes[i] * 0.5));
      if (i >= 0) el.toggleAttribute("data-grounded", this.fallen[i] === 1);
    }
    // Where two names would overlap, the nearer satellite keeps its label, and none cover the one being followed
    taken.sort((a, b) => a.d - b.d).forEach((a, i) => {
      const crowded = taken.slice(0, i).some((b) => !b.el.hasAttribute("data-hidden") && Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2);
      a.el.toggleAttribute("data-crowded", crowded);
    });
  }

  dispose() {
    this.off.abort();
    this.watch.disconnect();
    this.renderer.setAnimationLoop(null);
    this.scene.traverse((o: any) => { o.geometry?.dispose(); o.material?.dispose(); });
    this.composer.dispose();
    this.renderer.dispose();
  }
}
