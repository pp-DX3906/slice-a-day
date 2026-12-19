import * as T from './shelf-assets-three.module.js';

export function createCakePreview({ host, deleteCake }) {
  const dialog = document.querySelector('#cake-preview');
  const stage = dialog.querySelector('.cake-preview-stage');
  const sliceHint = stage.querySelector('.cake-slice-hint');
  const sliceNote = stage.querySelector('.cake-slice-note');
  const noteText = sliceNote.querySelector('p');
  const rotate = dialog.querySelector('.cake-preview-rotate');
  const remove = dialog.querySelector('#delete-shelf-cake');
  const close = dialog.querySelector('.cake-preview-close');
  const notice = dialog.querySelector('.cake-preview-notice');
  const scene = new T.Scene();
  const turntable = new T.Group();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 15);
  const ray = new T.Raycaster();
  const mouse = new T.Vector2();
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const elevation = T.MathUtils.degToRad(24);
  camera.position.set(0, Math.sin(elevation) * 4, Math.cos(elevation) * 4);
  camera.lookAt(0, 0, 0);
  scene.add(turntable, new T.HemisphereLight(0xf5eee0, 0x6e7c90, 1.45));
  const sun = new T.DirectionalLight(0xffedcd, 2.9);
  sun.position.set(-3, 7, 7);
  const fill = new T.DirectionalLight(0xd6e6ed, .30);
  fill.position.set(4, 2, 3);
  scene.add(sun, fill);

  let renderer, active, size, pointer, frame = 0;
  let pressedBackdrop = false;
  let slices = [], selectedSlice = null, motion = null;

  function draw(now) {
    frame = 0;
    if (!dialog.open) return;
    if (motion) {
      const progress = T.MathUtils.clamp((now - motion.start) / 235, 0, 1);
      for (const { slice, from, to } of motion.moves) {
        slice.position.lerpVectors(from, to, 1 - (1 - progress) ** 3);
      }
      if (progress < 1) scheduleDraw();
      else motion = null;
    }
    renderer.render(scene, camera);
  }

  function scheduleDraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function resize() {
    if (!dialog.open || !size) return;
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height) return;
    const aspect = width / height;
    const paperWidth = Math.min(220, height * .49, width * .35);
    const paperSpace = selectedSlice ? paperWidth + 30 : 0;
    const cakeArea = (width - paperSpace) / height;
    const diameter = Math.max(size.x, size.z);
    const clearance = selectedSlice && slices.length > 1 ? 1.19 : 1;
    const viewHeight = 1.12 * Math.max(diameter * clearance / cakeArea, size.y + diameter * Math.sin(elevation));
    camera.top = viewHeight / 2;
    camera.bottom = -camera.top;
    camera.right = camera.top * aspect;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    const offset = paperSpace / 2 * (sliceNote.dataset.side === 'left' ? 1 : -1);
    turntable.position.x = offset * (camera.right - camera.left) / width;
    rotate.style.setProperty('--cake-detail-offset', offset + 'px');
    sliceNote.style.width = paperWidth + 'px';
    scheduleDraw();
  }

  function hitSlice(event) {
    if (!active || event.target !== renderer.domElement) return null;
    const { left, top, width, height } = renderer.domElement.getBoundingClientRect();
    mouse.set((event.clientX - left) / width * 2 - 1, 1 - (event.clientY - top) / height * 2);
    scene.updateMatrixWorld(true);
    ray.setFromCamera(mouse, camera);
    let hit = ray.intersectObject(turntable, true)[0]?.object;
    while (hit && !hit.userData.shelfSlice) hit = hit.parent;
    return hit ?? null;
  }

  function noteFor(slice) {
    const id = slice.userData.shelfSlice.sliceId;
    if (!id) return '';
    if (active?.notes) return Object.hasOwn(active.notes, id) ? active.notes[id] : '';
    try { return localStorage.getItem('day-by-slice:slice-note:v1:' + id) ?? ''; }
    catch { return ''; }
  }

  function selectSlice(slice, clientX) {
    if (!slice && !selectedSlice) return;
    selectedSlice = selectedSlice === slice ? null : slice;
    if (slices.length > 1) {
      const moves = slices.map(piece => {
        const to = new T.Vector3();
        if (piece === selectedSlice) {
          const { middle } = piece.userData.shelfSlice;
          to.set(.17 * Math.cos(middle), .016, .17 * Math.sin(middle));
        }
        return { slice: piece, from: piece.position.clone(), to };
      });
      if (reducedMotion.matches) {
        motion = null;
        for (const move of moves) move.slice.position.copy(move.to);
      } else motion = { start: performance.now(), moves };
    }

    dialog.toggleAttribute('data-slice-selected', !!selectedSlice);
    sliceNote.hidden = !selectedSlice;
    sliceHint.hidden = true;
    if (selectedSlice) {
      const bounds = stage.getBoundingClientRect();
      sliceNote.dataset.side = clientX < bounds.left + bounds.width / 2 ? 'left' : 'right';
      const text = noteFor(selectedSlice);
      sliceNote.classList.toggle('is-blank', !text.trim());
      noteText.textContent = text.trim() ? text : '这片还没有记录';
      noteText.scrollTop = 0;
    }
    resize();
  }

  function open(cake) {
    if (dialog.open) return;
    // A new click can arrive before the previous dialog's close event.
    if (active) reset();
    if (!renderer) {
      try {
        renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
      } catch {
        document.querySelector('#scene-status').textContent = '暂时无法打开放大预览。';
        return;
      }
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
      renderer.toneMapping = T.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.04;
      renderer.domElement.setAttribute('aria-hidden', 'true');
      stage.appendChild(renderer.domElement);
    }
    const model = cake.group.clone(true);
    model.traverse(object => { if (object.userData.shelfSlice) slices.push(object); });
    model.position.set(0, 0, 0);
    const bounds = new T.Box3().setFromObject(model);
    model.position.sub(bounds.getCenter(new T.Vector3()));
    size = bounds.getSize(new T.Vector3());
    turntable.rotation.y = 0;
    turntable.add(model);
    active = cake;
    remove.hidden = !cake.presentation || !cake.slot;
    remove.disabled = false;
    notice.textContent = '';
    dialog.showModal();
    resize();
  }

  function spin(delta) {
    turntable.rotation.y = (turntable.rotation.y + delta) % (2 * Math.PI);
    sliceHint.hidden = true;
    scheduleDraw();
  }

  stage.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse') return;
    const slice = hitSlice(event);
    renderer.domElement.classList.toggle('over-slice', !!slice);
    sliceHint.hidden = !slice;
    if (!slice) return;
    const bounds = stage.getBoundingClientRect();
    sliceHint.style.left = T.MathUtils.clamp(event.clientX - bounds.left + 14, 6, bounds.width - sliceHint.offsetWidth - 6) + 'px';
    sliceHint.style.top = T.MathUtils.clamp(event.clientY - bounds.top + 16, 6, bounds.height - sliceHint.offsetHeight - 6) + 'px';
  });
  stage.addEventListener('pointerleave', () => { sliceHint.hidden = true; });
  stage.addEventListener('click', event => {
    if (event.target === renderer.domElement) selectSlice(hitSlice(event), event.clientX);
  });

  rotate.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointer) return;
    pointer = { id: event.pointerId, x: event.clientX };
    rotate.setPointerCapture(pointer.id);
  });
  rotate.addEventListener('pointermove', event => {
    if (pointer?.id !== event.pointerId) return;
    spin((event.clientX - pointer.x) * .015);
    pointer.x = event.clientX;
  });
  rotate.addEventListener('lostpointercapture', event => {
    if (pointer?.id === event.pointerId) pointer = null;
  });
  rotate.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    spin(event.key === 'ArrowLeft' ? -.16 : .16);
  });

  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('pointerdown', event => { pressedBackdrop = event.target === dialog; });
  dialog.addEventListener('click', event => {
    if (pressedBackdrop && event.target === dialog) dialog.close();
    pressedBackdrop = false;
  });
  function reset() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    pointer = null;
    pressedBackdrop = false;
    active = null;
    selectedSlice = null;
    motion = null;
    slices = [];
    sliceHint.hidden = sliceNote.hidden = true;
    noteText.textContent = '';
    dialog.removeAttribute('data-slice-selected');
    turntable.clear();
    renderer.renderLists.dispose();
  }
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    reset();
    host.focus({ preventScroll: true });
  });
  remove.addEventListener('click', async () => {
    const cake = active;
    remove.disabled = true;
    const removed = await deleteCake(cake);
    if (active !== cake) return;
    if (removed) dialog.close();
    else {
      notice.textContent = '暂时无法删除，请再试一次。';
      remove.disabled = false;
    }
  });
  addEventListener('resize', resize);
  return { open, isOpen: () => dialog.open };
}
