import * as THREE from "three";

// A soft seamless backdrop, with an anti-aliased world-space floor at the PMX sole height.
export function studioStage(scene: THREE.Scene) {
  const sky = document.createElement("canvas");
  sky.width = sky.height = 1024;
  const ctx = sky.getContext("2d")!;
  const glow = ctx.createRadialGradient(515, 570, 10, 515, 570, 735);
  glow.addColorStop(0, "#66618d");
  glow.addColorStop(0.48, "#3a3856");
  glow.addColorStop(1, "#222232");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1024, 1024);
  const texture = new THREE.CanvasTexture(sky);
  texture.colorSpace = THREE.SRGBColorSpace;
  scene.background = texture;

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { showGrid: { value: true } },
    vertexShader: `
      varying vec2 point;
      void main(){
        point = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 point;
      uniform bool showGrid;
      float ring(float d) {
        return 1. - smoothstep(.015, .015 + fwidth(d), abs(d));
      }
      void main(){
        float radius = length(point);
        float fade = 1. - smoothstep(12.,65.,radius);
        vec2 uv = point / 2.;
        vec2 line = abs(fract(uv-.5)-.5) / fwidth(uv);
        float grid = 1.-min(min(line.x,line.y),1.);
        float disc = 1.-smoothstep(5.8,5.9,radius);
        float edge = ring(radius-5.9)*.72 + ring(radius-6.3)*.23;
        float shadow = exp(-dot(point*vec2(.4,.8),point*vec2(.4,.8)));
        vec3 color = mix(vec3(.19,.18,.3),vec3(.29,.27,.43),disc);
        if(showGrid) color += vec3(.19,.18,.22)*grid + vec3(.62,.57,.9)*edge;
        gl_FragColor = vec4(color*(1.-shadow*.74),fade*.86);
      }`,
  });
  Object.assign(material.extensions, { derivatives: true });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), material);
  // Draw the grid before transparent PMX hair, fabric and accessories.
  floor.renderOrder = -1;
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -10;
  scene.add(floor);
  return {
    setGrid(visible: boolean) { material.uniforms.showGrid.value = visible; },
    dispose() { texture.dispose(); floor.geometry.dispose(); material.dispose(); },
  };
}
