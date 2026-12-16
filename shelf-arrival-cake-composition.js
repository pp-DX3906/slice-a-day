const assemblyTurn = Math.PI * 2;
const assemblyRadius = .47;

export function sliceSectors(slices) {
  const total = slices.reduce((minutes, slice) => minutes + slice.minutes, 0);
  let elapsed = 0;
  return slices.map((slice, index) => {
    const start = assemblyTurn * (elapsed / total);
    elapsed += slice.minutes;
    const end = index === slices.length - 1 ? assemblyTurn : assemblyTurn * (elapsed / total);
    return { start, end };
  });
}

function clipPastryPolygon(vertices, nx, nz, side) {
  if (!vertices.length) return vertices;
  const result = [];
  let previous = vertices.at(-1);
  let previousDistance = side * (nx * previous[0] + nz * previous[2]);
  for (const vertex of vertices) {
    const distance = side * (nx * vertex[0] + nz * vertex[2]);
    if ((distance < 0) !== (previousDistance < 0)) {
      const fraction = previousDistance / (previousDistance - distance);
      result.push(previous.map((component, i) => component + (vertex[i] - component) * fraction));
    }
    if (distance >= 0) result.push(vertex);
    previous = vertex;
    previousDistance = distance;
  }
  return result;
}

function createAssemblySector(T, source, frame, { start, end }, scale) {
  const width = end - start;
  const base = new T.Box3().setFromObject(source, true).min.y;
  const angleScale = width / frame.width;
  const from = frame.middle - frame.width / 2;
  const divisions = Math.max(Math.ceil(width / (Math.PI / 12)), Math.ceil(frame.width / (Math.PI / 3)));
  const margin = Math.min(.35, (assemblyTurn - frame.width) / 4);
  const cuts = Array.from({ length: divisions + 1 }, (_, i) => {
    const angle = from + frame.width * (i / divisions);
    const padded = angle + (i === 0 ? -margin : i === divisions ? margin : 0);
    return [-Math.sin(padded), Math.cos(padded)];
  });

  function reshape(vertex) {
    const [x, y, z, nx, ny, nz] = vertex;
    const radius = Math.hypot(x, z);
    const sourceAngle = Math.atan2(z, x);
    const relative = sourceAngle - frame.middle;
    const phase = Math.atan2(Math.sin(relative), Math.cos(relative));
    // Align the slightly uneven cut edges to the same plane as their neighbors.
    const edge = .04;
    const fraction = T.MathUtils.clamp((phase + frame.width / 2 - edge) / (frame.width - 2 * edge), 0, 1);
    const angle = fraction === 1 ? end : start + fraction * width;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const radial = nx * Math.cos(sourceAngle) + nz * Math.sin(sourceAngle);
    const tangential = (-nx * Math.sin(sourceAngle) + nz * Math.cos(sourceAngle)) / angleScale;
    const normal = new T.Vector3(radial * cos - tangential * sin, ny, radial * sin + tangential * cos).normalize();
    return [radius * cos * scale, (y - base) * scale, radius * sin * scale, ...normal.toArray(), ...vertex.slice(6)];
  }

  const body = source.clone(true);
  body.traverse(mesh => {
    if (!mesh.isMesh) return;
    const original = mesh.geometry;
    const names = ['position', 'normal', ...Object.keys(original.attributes).filter(name => name !== 'position' && name !== 'normal')];
    const attributes = names.map(name => original.getAttribute(name));
    const data = attributes.map(() => []);
    const geometry = new T.BufferGeometry();
    const index = original.getIndex();
    const count = index?.count ?? attributes[0].count;
    const groups = original.groups.length ? original.groups : [{ start: 0, count, materialIndex: 0 }];
    const vertices = Array.from({ length: attributes[0].count }, (_, i) => {
      const vertex = attributes.flatMap(attribute =>
        Array.from({ length: attribute.itemSize }, (_, j) => attribute.getComponent(i, j)));
      vertex[0] -= frame.x;
      vertex[2] -= frame.z;
      return vertex;
    });
    const corner = new T.Vector3(), sideA = new T.Vector3(), sideB = new T.Vector3();
    for (const group of groups) {
      const groupStart = data[0].length / 3;
      for (let i = group.start; i < group.start + group.count; i += 3) {
        const triangle = [0, 1, 2].map(j => vertices[index ? index.getX(i + j) : i + j]);
        // Split through the original faces before changing their angles. With
        // wide slices, this prevents triangles spanning across the center.
        for (let band = 0; band < divisions; band++) {
          const lower = clipPastryPolygon(triangle, ...cuts[band], 1);
          const polygon = clipPastryPolygon(lower, ...cuts[band + 1], -1);
          if (polygon.length < 3) continue;
          const mapped = polygon.map(reshape);
          corner.fromArray(mapped[0]);
          for (let j = 1; j < mapped.length - 1; j++) {
            sideA.fromArray(mapped[j]).sub(corner);
            sideB.fromArray(mapped[j + 1]).sub(corner);
            if (sideA.cross(sideB).lengthSq() < 1e-22) continue;
            for (const vertex of [mapped[0], mapped[j], mapped[j + 1]]) {
              let offset = 0;
              attributes.forEach((attribute, k) => {
                const size = attribute.itemSize;
                data[k].push(...vertex.slice(offset, offset + size));
                offset += size;
              });
            }
          }
        }
      }
      if (Array.isArray(mesh.material)) geometry.addGroup(groupStart, data[0].length / 3 - groupStart, group.materialIndex);
    }
    for (let i = 0; i < attributes.length; i++) {
      geometry.setAttribute(names[i], new T.Float32BufferAttribute(data[i], attributes[i].itemSize));
    }
    mesh.geometry = geometry;
    // The finished cake uses the resting pose of the supplied gelatin meshes.
    mesh.morphTargetDictionary = undefined;
    mesh.morphTargetInfluences = undefined;
  });
  return body;
}

export function createPresentedSector(T, model, shape, sector) {
  const wedge = shape.footprint();
  // Wide servings keep the authored main body's larger surface pattern.
  const useMainBody = sector.end - sector.start > wedge.width * 1.8;
  const source = model.getObjectByName(useMainBody ? 'WholeCake' : 'SliceCake');
  const frame = useMainBody ? shape.footprint(true) : wedge;
  return createAssemblySector(T, source, frame, sector, assemblyRadius / frame.radius);
}
