import * as T from './shelf-assets-three.module.js';

export function createCakePreview({ host, deleteCake }) {
  const dialog = document.querySelector('#cake-preview');
  const stage = dialog.querySelector('.cake-preview-stage');
  const rotate = dialog.querySelector('.cake-preview-rotate');
  const remove = dialog.querySelector('#delete-shelf-cake');
  const close = dialog.querySelector('.cake-preview-close');
  const notice = dialog.querySelector('.cake-preview-notice');
  const scene = new T.Scene();
  const turntable = new T.Group();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 15);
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

  function draw() {
    frame = 0;
    if (dialog.open) renderer.render(scene, camera);
  }

  function scheduleDraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function resize() {
    if (!dialog.open || !size) return;
    const { clientWidth: width, clientHeight: height } = stage;
    if (!width || !height) return;
    const aspect = width / height;
    const diameter = Math.max(size.x, size.z);
    const viewHeight = 1.12 * Math.max(diameter / aspect, size.y + diameter * Math.sin(elevation));
    camera.top = viewHeight / 2;
    camera.bottom = -camera.top;
    camera.right = camera.top * aspect;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    scheduleDraw();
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
    scheduleDraw();
  }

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
