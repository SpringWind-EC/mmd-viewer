// The train and skirt extend past their last collision shapes. Bend the
// skinned tips onto the same floor as Bullet. The curve meets the untouched
// fabric with a continuous tangent, even as a tip lifts off during a turn.
export const floorY = -0.3;
export const isHem = name => /^(衣|衣後紗|裙\d*)\+*$/.test(name);

export function settleHem(point) {
  if (point.y < 0) {
    const y = floorY * (1 - Math.exp(point.y / -floorY));
    point.z += point.y - y;
    point.y = y;
  }
  return point;
}

// Match the framing calculation above after skinning, in PMX model space.
export function hemShader(shader) {
  const skin = "#include <skinning_vertex>";
  if (!shader.vertexShader.includes(skin)) throw Error("Missing PMX skinning stage");
  shader.vertexShader = shader.vertexShader.replace(skin, `${skin}
    if (transformed.y < 0.0) {
      float y = ${floorY} * (1.0 - exp(transformed.y / ${-floorY}));
      transformed.z += transformed.y - y;
      transformed.y = y;
    }
  `);
}
