// Split VMD JSON preserves MMD's left-handed coordinates. The viewer's PMX
// skeleton is parsed in right-handed coordinates by mmdparser/Three.js.
export function vmdRotationToViewer([x, y, z, w]) {
  return [-x, -y, z, w];
}

export function vmdPositionToViewer([x, y, z]) {
  return [x, y, -z];
}
