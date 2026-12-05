const fullTurn = Math.PI * 2;
export const minSliceAngle = 3.75;
export const maxSliceAngle = 180;
export const minutesPerDegree = 4;

function firstPositions(group) {
  let positions;
  group.traverse(object => {
    if (object.isMesh && !positions) positions = object.geometry.attributes.position;
  });
  return positions;
}

function nearestVertex(positions, x, z) {
  let nearest, distance = Infinity;
  for (let i = 0; i < positions.count; i++) {
    const px = positions.getX(i), pz = positions.getZ(i);
    const candidate = Math.hypot(px - x, pz - z);
    if (candidate < distance) {
      distance = candidate;
      nearest = [px, pz];
    }
  }
  return nearest;
}

function largestGap(positions, [x, z], outerRadius) {
  const angles = [];
  for (let i = 0; i < positions.count; i++) {
    const dx = positions.getX(i) - x, dz = positions.getZ(i) - z;
    if (Math.hypot(dx, dz) >= outerRadius) angles.push(Math.atan2(dz, dx));
  }
  angles.sort((a, b) => a - b);
  let width = 0, middle = 0;
  for (let i = 0; i < angles.length; i++) {
    const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + fullTurn;
    const gap = next - angles[i];
    if (gap > width) {
      width = gap;
      middle = angles[i] + gap / 2;
    }
  }
  return { width, middle };
}

function wrap(angle) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function reshape(part, radians, alignment) {
  const { center: [cx, cz], middle, authoredHalf, remainder, meshes } = part;
  const half = radians / 2;
  const targetMiddle = middle + alignment;
  function warp(x, z) {
    const radius = Math.hypot(x - cx, z - cz);
    const phi = wrap(Math.atan2(z - cz, x - cx) - middle);
    const abs = Math.abs(phi);
    const mapped = remainder && abs > authoredHalf
      ? Math.sign(phi) * (half + (abs - authoredHalf) * (Math.PI - half) / (Math.PI - authoredHalf))
      : phi * half / authoredHalf;
    return [cx + radius * Math.cos(targetMiddle + mapped), cz + radius * Math.sin(targetMiddle + mapped)];
  }
  for (const { geometry, original, morphs } of meshes) {
    const position = geometry.attributes.position;
    for (let i = 0; i < original.length; i += 3) {
      const [x, z] = warp(original[i], original[i + 2]);
      position.array[i] = x;
      position.array[i + 2] = z;
      for (let targetIndex = 0; targetIndex < morphs.length; targetIndex++) {
        const morph = morphs[targetIndex];
        const target = geometry.morphAttributes.position[targetIndex].array;
        const relative = geometry.morphTargetsRelative;
        const [mx, mz] = warp(morph[i] + (relative ? original[i] : 0), morph[i + 2] + (relative ? original[i + 2] : 0));
        target[i] = mx - (relative ? x : 0);
        target[i + 2] = mz - (relative ? z : 0);
      }
    }
    position.needsUpdate = true;
    for (const morph of geometry.morphAttributes.position || []) morph.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
}

// The supplied models share one coordinate system for all layer meshes.
export function createCakeSliceShape(T, root, shapeRemainder = false) {
  const whole = root.getObjectByName('WholeCake'), slice = root.getObjectByName('SliceCake');
  const wholePositions = firstPositions(whole), slicePositions = firstPositions(slice);
  const bounds = new T.Box3().setFromObject(whole), center = bounds.getCenter(new T.Vector3());
  const size = bounds.getSize(new T.Vector3()), outerRadius = Math.max(size.x, size.z) * .32;
  const wholeCenter = nearestVertex(wholePositions, center.x, center.z);
  const sliceCenter = nearestVertex(slicePositions, ...wholeCenter);
  const gap = largestGap(wholePositions, wholeCenter, outerRadius);
  const outerSlice = largestGap(slicePositions, sliceCenter, outerRadius);
  function part(group, center, middle, authoredHalf, remainder) {
    const meshes = [];
    group.traverse(object => {
      if (!object.isMesh) return;
      const geometry = object.geometry;
      meshes.push({ geometry, original: geometry.attributes.position.array.slice(), morphs: (geometry.morphAttributes.position || []).map(m => m.array.slice()) });
    });
    return { center, middle, authoredHalf, remainder, meshes };
  }
  const wedge = part(slice, sliceCenter, outerSlice.middle + Math.PI, (fullTurn - outerSlice.width) / 2, false);
  const remainder = shapeRemainder ? part(whole, wholeCenter, gap.middle, gap.width / 2, true) : null;
  let angle, sliceMiddle = wedge.middle;
  return {
    footprint(wholePart = false) {
      const positions = wholePart ? wholePositions : slicePositions;
      const coreCenter = wholePart ? new T.Box3().setFromBufferAttribute(positions).getCenter(new T.Vector3()) : null;
      // Surface crumbs can move the overall bounds away from the cut's tip.
      const origin = coreCenter ? nearestVertex(positions, coreCenter.x, coreCenter.z) : wedge.center;
      const [x, z] = origin;
      let radius = 0;
      for (let i = 0; i < positions.count; i++) {
        radius = Math.max(radius, Math.hypot(positions.getX(i) - x, positions.getZ(i) - z));
      }
      if (wholePart) {
        const opening = largestGap(positions, origin, outerRadius);
        return { x, z, radius, middle: opening.middle + Math.PI, width: fullTurn - opening.width };
      }
      return { x, z, radius, middle: sliceMiddle, width: angle === undefined ? 2 * wedge.authoredHalf : T.MathUtils.degToRad(angle) };
    },
    outward(target) {
      return target.set(Math.cos(sliceMiddle), 0, Math.sin(sliceMiddle)).transformDirection(slice.matrixWorld);
    },
    setAngle(degrees) {
      if (degrees === angle) return;
      angle = degrees;
      const radians = degrees * Math.PI / 180;
      const align = remainder ? wrap(gap.middle - wedge.middle) * T.MathUtils.smoothstep(degrees, 65, 175) : 0;
      sliceMiddle = wedge.middle + align;
      reshape(wedge, radians, align);
      if (remainder) reshape(remainder, radians, 0);
    }
  };
}

export function createSlicePlate(T) {
  const profile = [[0,0],[.5,0],[1.45,0],[1.67,.018],[1.78,.045],[1.94,.085],[2.13,.13],[2.26,.16],[2.30,.155],[2.32,.13],[2.30,.095],[2.22,.065],[1.98,.026],[1.68,-.02],[.85,-.045],[.62,-.05],[.58,-.085],[.48,-.085],[.45,-.05],[0,-.045]];
  const geometry = new T.LatheGeometry(profile.reverse().map(point => new T.Vector2(...point)), 112);
  const material = new T.MeshPhysicalMaterial({color:'#f4f3e8',roughness:.31,metalness:0,ior:1.45,specularIntensity:.33,clearcoat:.23,clearcoatRoughness:.35});
  const plate = new T.Mesh(geometry, material);
  plate.name = '白色浅口陶瓷盘';
  plate.castShadow = plate.receiveShadow = true;
  return plate;
}

export function measureSliceFootprint(T, slice) {
  const bounds = new T.Box3().setFromObject(slice, true);
  const center = bounds.getCenter(new T.Vector3());
  const point = new T.Vector3();
  let radius = 0;
  slice.traverse(object => {
    if (!object.isMesh) return;
    for (let i = 0; i < object.geometry.attributes.position.count; i++) {
      object.getVertexPosition(i, point).applyMatrix4(object.matrixWorld);
      radius = Math.max(radius, Math.hypot(point.x - center.x, point.z - center.z));
    }
  });
  return { bounds, center, radius };
}
