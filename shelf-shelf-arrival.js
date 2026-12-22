import { createCakeSliceShape } from './shelf-arrival-cake-slice-shape.js';
import { createPresentedSector } from './shelf-arrival-cake-composition.js';
import { applyHomeStyle } from './shelf-arrival-replacement-style.js';
import { arrivalAssets } from './shelf-arrival-arrival-assets.js';

export async function receiveCakePresentation() {
  try {
    const match = /^#cake-v1=(-?[\d.]+)\.([uz])([a-zA-Z0-9_-]+)$/.exec(location.hash);
    const stored = history.state?.cakePresentation;
    let presentation = stored;
    if (match) {
      const [, angle, format, encoded] = match;
      const binary = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'));
      const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
      const reader = format === 'z'
        ? new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')))
        : new Response(bytes);
      presentation = { ...JSON.parse(await reader.text()), angle: Number(angle) };
    }
    if (!presentation) return null;
    validatePresentation(presentation);
    if (!presentation.id) {
      presentation = { ...presentation, id: 'arrival:' + crypto.randomUUID() };
    }
    if (match || stored !== presentation) {
      // Keep the same cake identity on reload and remove the model data from the address bar.
      const url = new URL(location.href);
      url.hash = '';
      history.replaceState({ ...history.state, cakePresentation: presentation }, '', url);
    }
    return presentation;
  } catch (error) {
    console.warn('The transferred cake could not be read.', error);
    return null;
  }
}

function validatePresentation({ id, angle, sectors, details }) {
  const turn = Math.PI * 2;
  if ((id !== undefined && (typeof id !== 'string' || !/^(assembly:|arrival:)/.test(id) || id.length > 512))
      || !Number.isFinite(angle) || Math.abs(angle) > turn + 1 || !Array.isArray(sectors)
      || !sectors.length || !Array.isArray(details)) throw new Error('Invalid cake presentation');
  let previous = 0;
  for (const [flavor, start, end, sliceId] of sectors) {
    if (!arrivalAssets.cakes.includes(flavor) || start !== previous
        || !Number.isFinite(end) || end <= start || end > turn
        || (sliceId !== undefined && (typeof sliceId !== 'string' || !sliceId || sliceId.length > 512))) {
      throw new Error('Invalid slice sector');
    }
    previous = end;
  }
  if (previous !== turn) throw new Error('Incomplete circle');
  for (const [asset, index, matrix, sectorIndex] of details) {
    if (!arrivalAssets.toppings.includes(asset) || !Number.isSafeInteger(index) || index < 0
        || !Array.isArray(matrix) || matrix.length !== 16 || !matrix.every(Number.isFinite)
        || (sectorIndex !== undefined && (!Number.isInteger(sectorIndex) || sectorIndex < 0 || sectorIndex >= sectors.length))) {
      throw new Error('Invalid decoration');
    }
  }
}

function earlierSliceIds({ id, sectors }) {
  if (!id?.startsWith('assembly:') || sectors.every(sector => sector[3])) return [];
  try {
    const ids = new Set(JSON.parse(id.slice('assembly:'.length)));
    const recorded = JSON.parse(localStorage.getItem('day-by-slice:completed-slices:v1') || '[]');
    // Older cakes only stored an unordered set of IDs. The worktop records
    // retain the original assembly order, including repeated flavors.
    const matches = recorded.filter(slice => ids.has(slice.id));
    if (matches.length === sectors.length && matches.every((slice, i) => slice.slug === sectors[i][0])) {
      return matches.map(slice => slice.id);
    }
  } catch {}
  return [];
}

export function createShelfCakeLoader(T, loader) {
  const load = (directory, name) => loader.loadAsync('./shelf-arrival-' + directory + '-' + encodeURIComponent(name) + '.glb')
    .then(gltf => {
      applyHomeStyle(gltf.scene);
      return gltf.scene;
    });
  const cakeModels = new Map(), decorationMeshes = new Map();
  let plateModel;
  function cached(cache, name, build) {
    if (!cache.has(name)) cache.set(name, build(name));
    return cache.get(name);
  }
  const loadCake = flavor => cached(cakeModels, flavor, async name => {
    const model = await load('cakes', name);
    return { model, shape: createCakeSliceShape(T, model) };
  });
  const loadDecoration = asset => cached(decorationMeshes, asset, async name => {
    const root = await load('toppings', name);
    const meshes = [];
    root.traverse(object => { if (object.isMesh) meshes.push(object); });
    return meshes;
  });
  const loadPlate = () => plateModel ??= loader.loadAsync('./shelf-arrival-ivory-scalloped-plate.glb')
    .then(gltf => gltf.scene);
  return presentation => buildShelfCake(T, presentation, { loadPlate, loadCake, loadDecoration });
}

async function buildShelfCake(T, presentation, { loadPlate, loadCake, loadDecoration }) {
  validatePresentation(presentation);
  const unique = values => [...new Set(values)];
  const [plateModel, models, toppings] = await Promise.all([
    loadPlate(),
    Promise.all(unique(presentation.sectors.map(([flavor]) => flavor))
      .map(async flavor => [flavor, await loadCake(flavor)])).then(entries => new Map(entries)),
    Promise.all(unique(presentation.details.map(([asset]) => asset))
      .map(async asset => [asset, await loadDecoration(asset)])).then(entries => new Map(entries)),
  ]);
  const plate = plateModel.clone(true);

  const cake = new T.Group();
  cake.name = 'Transferred cake';
  const storedIds = earlierSliceIds(presentation);
  const slices = presentation.sectors.map(([flavor, start, end, sliceId], i) => {
    const { model, shape } = models.get(flavor);
    const sector = createPresentedSector(T, model, shape, { start, end });
    sector.userData.shelfSector = true;
    const slice = new T.Group();
    slice.name = flavor;
    slice.userData.shelfSlice = { middle: (start + end) / 2, sliceId: sliceId ?? storedIds[i], index: i };
    slice.add(sector);
    cake.add(slice);
    return slice;
  });
  for (const [asset, index, matrix, sectorIndex] of presentation.details) {
    const source = toppings.get(asset)[index];
    if (!source) throw new Error('Missing decoration geometry');
    const mesh = new T.Mesh(source.geometry, source.material);
    mesh.name = source.name;
    mesh.matrix.fromArray(matrix);
    mesh.matrixAutoUpdate = false;
    // Existing cakes and the built-in examples place decorations in cake space.
    const angle = T.MathUtils.euclideanModulo(Math.atan2(matrix[14], matrix[12]), Math.PI * 2);
    const slice = slices[sectorIndex ?? presentation.sectors.findIndex(([, start, end]) => angle >= start && angle < end)];
    (slice ?? cake).add(mesh);
  }

  const serving = new T.Group();
  plate.scale.set(5.65, 4.3, 5.65);
  cake.position.y = .029;
  serving.add(plate, cake);
  serving.rotation.y = presentation.angle;
  const span = new T.Box3().setFromObject(plate, true).getSize(new T.Vector3());
  serving.scale.setScalar(.60 / Math.max(span.x, span.z));
  serving.traverse(object => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    object.castShadow = !materials.some(material => material.transmission > 0);
    object.receiveShadow = true;
  });
  return serving;
}

export function slideCakeOntoCounter({ cake, camera, home, render }) {
  const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 670;
  return new Promise(resolve => {
    let start;
    function move(time) {
      start ??= time;
      const progress = duration ? Math.min(1, (time - start) / duration) : 1;
      const target = home();
      const left = camera.position.x + camera.left - .48;
      cake.position.copy(target);
      cake.position.x = left + (target.x - left) * (1 - (1 - progress) ** 3);
      render();
      if (progress < 1) requestAnimationFrame(move);
      else resolve();
    }
    requestAnimationFrame(move);
  });
}
