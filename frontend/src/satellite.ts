// A small spacecraft per service: logo plates, solar wings in the service's
// colour, a dish pointed at Earth and a status light.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const canvas = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

/** Local axes: +Z points away from Earth, +X along the orbit. */
export class Satellite extends THREE.Group {
  private wing: THREE.MeshStandardMaterial;
  private band: THREE.MeshStandardMaterial;
  private lamp: THREE.MeshBasicMaterial;
  private plate: THREE.MeshBasicMaterial;
  private logo = "";

  constructor() {
    super();
    const metal = new THREE.MeshStandardMaterial({ color: "#8b93a3", metalness: 0.8, roughness: 0.42 });
    const dark = new THREE.MeshStandardMaterial({ color: "#2a2e37", metalness: 0.7, roughness: 0.45 });
    const cells = canvas(256, 128, (g) => {
      g.fillStyle = "#fff";
      g.fillRect(0, 0, 256, 128);
      for (let x = 0; x < 8; x++)
        for (let y = 0; y < 4; y++) {
          const shine = g.createLinearGradient(x * 32, y * 32, x * 32 + 32, y * 32 + 32);
          shine.addColorStop(0, "#5a5a5a");
          shine.addColorStop(1, "#262626");
          g.fillStyle = shine;
          g.fillRect(x * 32 + 1.5, y * 32 + 1.5, 29, 29);
        }
    });
    this.wing = new THREE.MeshStandardMaterial({ map: cells, emissiveMap: cells, metalness: 0.2, roughness: 0.62 });
    this.band = new THREE.MeshStandardMaterial({ metalness: 0.3, roughness: 0.4 });
    this.lamp = new THREE.MeshBasicMaterial();
    this.plate = new THREE.MeshBasicMaterial({ color: "#fff" });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      this.add(mesh);
      return mesh;
    };
    add(new RoundedBoxGeometry(0.17, 0.17, 0.15, 4, 0.02), metal);
    add(new RoundedBoxGeometry(0.176, 0.022, 0.156, 2, 0.006), this.band, 0, -0.066);
    const face = new THREE.PlaneGeometry(0.125, 0.125);
    add(face, this.plate, 0, 0.012, 0.0762);
    add(face, this.plate, 0, 0.012, -0.0762).rotation.y = Math.PI;
    for (const side of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.006, 0.006, 0.09, 8).rotateZ(Math.PI / 2), metal, side * 0.125);
      for (const n of [0, 1]) {
        const panel = add(new THREE.BoxGeometry(0.115, 0.15, 0.005), this.wing, side * (0.222 + n * 0.122));
        panel.rotation.x = -0.25;
      }
    }
    // The dish faces Earth from the underside
    const dish = add(new THREE.SphereGeometry(0.06, 24, 12, 0, Math.PI * 2, 0, 1.05), metal, 0, -0.105, -0.035);
    (dish.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    dish.rotation.x = 0.7;
    add(new THREE.CylinderGeometry(0.004, 0.004, 0.09, 6), dark, 0.05, 0.125);
    add(new THREE.SphereGeometry(0.012, 14, 10), this.lamp, 0.05, 0.172);
  }

  /** Use the same drawing as the interface, rasterised onto the plates. */
  setLogo(svg: SVGElement) {
    const source = new XMLSerializer().serializeToString(svg);
    if (source === this.logo) return;
    this.logo = source;
    const image = new Image();
    image.onload = () => {
      this.plate.map?.dispose();
      this.plate.map = canvas(256, 256, (g) => {
        g.fillStyle = "#eef1f7";
        g.fillRect(0, 0, 256, 256);
        g.drawImage(image, 30, 30, 196, 196);
      });
      this.plate.needsUpdate = true;
    };
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(source.replace(/width="\d+" height="\d+"/, 'width="352" height="352"'));
  }

  paint(color: THREE.Color, lamp: THREE.Color, blink: number, dim: number, light: boolean) {
    this.wing.color.copy(color);
    this.wing.emissive.copy(color).multiplyScalar(light ? 0.15 : 0.5 * dim);
    this.band.color.copy(color);
    this.lamp.color.copy(lamp).multiplyScalar(blink);
    this.plate.color.setScalar((light ? 1 : 0.6) * (0.35 + 0.65 * dim));
  }
}
