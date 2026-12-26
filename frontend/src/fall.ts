// What surrounds a satellite when it leaves or regains its orbit: the burn
// behind it, and the marker where it came down.
import * as THREE from "three";

const vertex = "varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }";

/** A streak that points along +Y, brightest at its base. */
export class Burn extends THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  constructor() {
    super(
      new THREE.CylinderGeometry(0.003, 0.05, 1, 20, 24, true).translate(0, 0.5, 0),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { uHot: { value: new THREE.Color() }, uCool: { value: new THREE.Color() }, uAmount: { value: 0 }, uTime: { value: 0 } },
        vertexShader: vertex,
        fragmentShader: `varying vec2 vU; uniform vec3 uHot, uCool; uniform float uAmount, uTime;
          void main(){
            float along = vU.y, flicker = .72 + .28 * sin(vU.x * 38. + uTime * 31.) * sin(along * 22. - uTime * 44.);
            float body = pow(1. - along, 1.7) * flicker;
            gl_FragColor = vec4(mix(uCool, uHot, pow(1. - along, 2.5)) * 1.3, clamp(body * uAmount, 0., 1.));
          }`,
      }),
    );
    this.renderOrder = 5;
    this.visible = false;
  }
}

/** Rings spreading from the crash site, lying flat on the ground. */
export class Site extends THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  constructor() {
    super(
      new THREE.CircleGeometry(0.34, 72),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uColor: { value: new THREE.Color() }, uAmount: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 } },
        vertexShader: vertex,
        fragmentShader: `varying vec2 vU; uniform vec3 uColor; uniform float uAmount, uTime, uFlash;
          void main(){
            float d = length(vU - .5) * 2., rings = 0.;
            for (int i = 0; i < 3; i++) {
              float r = fract(uTime * .28 + float(i) / 3.);
              rings += smoothstep(.045, 0., abs(d - r)) * pow(1. - r, 1.4);
            }
            float glow = exp(-d * 7.) * 1.1 + rings + uFlash * exp(-d * 2.6) * 2.5;
            gl_FragColor = vec4(uColor * (1.3 + uFlash * 2.), clamp(glow, 0., 1.) * uAmount * smoothstep(1., .8, d));
          }`,
      }),
    );
    this.renderOrder = 2;
    this.visible = false;
  }
}
