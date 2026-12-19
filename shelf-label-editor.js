import * as T from './shelf-assets-three.module.js';

const STORAGE_KEY='day-by-slice:shelf-notes:v1';
const FONT='"Shelf Script", "PingFang SC", "Microsoft YaHei", sans-serif';
const LIMIT=300;

export function createLabelEditor({host,scene,camera,labels,workbench,render,isDragging,hasCollectedCake,cloudNotes,saveCloudLabel}){
  let notes={},active=null,storageAvailable=true,returnFocus=null;
  if (saveCloudLabel) notes=cloudNotes;
  else try{const saved=JSON.parse(localStorage.getItem(STORAGE_KEY)||'{}');if(saved&&typeof saved==='object'&&!Array.isArray(saved))notes=saved;}catch{}
  const targets=document.createElement('div');targets.id='label-targets';host.appendChild(targets);
  const dialog=document.createElement('dialog');dialog.id='label-editor';dialog.setAttribute('aria-labelledby','label-heading');
  dialog.innerHTML=`<section class="note-sheet">
    <h1 id="label-heading" class="sr-only">编辑托盘纸条</h1>
    <textarea id="label-text" aria-label="纸条内容" aria-describedby="label-save-state" maxlength="300" spellcheck="false" placeholder="写下日期，或今天的心情…"></textarea>
    <span id="label-save-state" class="note-save-state">自动保存到当前浏览器</span>
    <button class="note-close" type="button" aria-label="关闭纸条编辑"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6 18 18M18 6 6 18"/></svg></button>
  </section>`;
  document.body.appendChild(dialog);
  const input=dialog.querySelector('textarea'),saveState=dialog.querySelector('#label-save-state');
  const closeButton=dialog.querySelector('.note-close');
  const raycaster=new T.Raycaster(),pointer=new T.Vector2(),bounds=new T.Box3();

  function descriptor(label){return `第${label.rack+1}组架子 · 第${5-label.level}层 · ${label.side===0?'左':'右'}侧`;}
  function setAccessibleName(label){
    label.button.setAttribute('aria-label',`${descriptor(label)}，编辑纸条${label.text?'：'+label.text:''}`);
    label.button.dataset.note=label.text;
    label.button.dataset.hoverNote=label.text||'点击写下日期或心情';
  }
  function linesFor(ctx,text,maxWidth){
    const lines=[];let line='';
    for(const character of Array.from(text)){
      if(character==='\n'){lines.push(line);line='';continue;}
      if(ctx.measureText(line+character).width>maxWidth&&line){lines.push(line);line=character;}else line+=character;
    }
    lines.push(line);return lines;
  }
  function draw(label){
    label.mesh.visible=!!label.text;
    setAccessibleName(label);
    if(!label.text)return;
    if(!label.canvas){label.canvas=document.createElement('canvas');label.canvas.width=1024;label.canvas.height=128;label.texture=new T.CanvasTexture(label.canvas);label.texture.colorSpace=T.SRGBColorSpace;label.mesh.material.map=label.texture;label.mesh.material.needsUpdate=true;}
    const ctx=label.canvas.getContext('2d');ctx.clearRect(0,0,1024,128);
    ctx.fillStyle='#4b4d43';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.font=`300 44px ${FONT}`;
    let lines=linesFor(ctx,label.text,948);
    if(lines.length>2){ctx.font=`300 36px ${FONT}`;lines=linesFor(ctx,label.text,948);}
    if(lines.length>2){lines=lines.slice(0,2);let last=lines[1];while(ctx.measureText(last+'…').width>948)last=last.slice(0,-1);lines[1]=last+'…';}
    lines.forEach((line,index)=>ctx.fillText(line,512,64+(index-(lines.length-1)/2)*50));
    label.texture.needsUpdate=true;
  }
  function save(){
    if(!active||saveCloudLabel)return;
    active.text=input.value.slice(0,LIMIT);notes[active.id]=active.text;
    if(!active.text)delete notes[active.id];
    try{localStorage.setItem(STORAGE_KEY,JSON.stringify(notes));storageAvailable=true;}catch{storageAvailable=false;}
    saveState.textContent=storageAvailable?'已保存到当前浏览器':'本次打开期间保留';
    draw(active);render();
  }
  function open(label){
    if(isDragging()||dialog.open)return;
    active=label;returnFocus=label.button;
    input.value=label.text;
    saveState.textContent=saveCloudLabel?'关闭时同步到云端':storageAvailable?'自动保存到当前浏览器':'本次打开期间保留';
    dialog.showModal();document.body.classList.add('editing-note');input.focus();input.setSelectionRange(input.value.length,input.value.length);
    render();
  }
  input.addEventListener('input',save);
  input.addEventListener('compositionend',save);
  async function close() {
    if (closeButton.disabled) return;
    if (saveCloudLabel && active && input.value !== active.text) {
      closeButton.disabled = true;
      input.readOnly = true;
      saveState.textContent='正在同步…';
      try {
        await saveCloudLabel(active.id,input.value);
        active.text=input.value;
        draw(active);
      } catch {
        saveState.textContent='同步失败，纸条还在编辑框里。请重试。';
        return;
      } finally {
        closeButton.disabled = false;
        input.readOnly = false;
      }
    }
    dialog.close();
  }
  closeButton.addEventListener('click',close);
  if (saveCloudLabel) dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  dialog.addEventListener('close',()=>{
    save();active=null;document.body.classList.remove('editing-note');
    document.querySelector('#scene-status').textContent=(saveCloudLabel||storageAvailable)?'纸条已保存。':'纸条在本次打开期间保留。';
    returnFocus?.focus({preventScroll:true});
    render();
  });
  for(const label of labels){
    label.text=typeof notes[label.id]==='string'?notes[label.id].slice(0,LIMIT):'';
    label.mesh=new T.Mesh(new T.PlaneGeometry(label.width*.94,label.height*.91),new T.MeshBasicMaterial({transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,toneMapped:false}));
    label.mesh.name=`Tray note ${label.id}`;label.mesh.position.copy(label.position);label.mesh.visible=false;scene.add(label.mesh);
    label.button=document.createElement('button');label.button.type='button';label.button.className='label-target';label.button.dataset.slot=label.id;
    label.hint = document.createElement('span');
    label.hint.className = 'shelf-hint shelf-note-hint';
    label.hint.textContent = '点击写点什么';
    label.hint.setAttribute('aria-hidden', 'true');
    label.button.appendChild(label.hint);
    label.button.addEventListener('pointerdown',event=>event.stopPropagation());
    label.button.addEventListener('click',event=>{event.stopPropagation();open(label);});
    targets.appendChild(label.button);draw(label);
  }
  function update(){
    targets.classList.toggle('cake-dragging',isDragging());
    const width=host.clientWidth,height=host.clientHeight;
    bounds.setFromObject(workbench.group);
    for(const label of labels){
      const point=label.position.clone().project(camera);
      const edge=label.position.clone().add(new T.Vector3(label.width/2,0,0)).project(camera);
      const upper=label.position.clone().add(new T.Vector3(0,label.height/2,0)).project(camera);
      const pixelWidth=Math.abs(edge.x-point.x)*width,pixelHeight=Math.abs(upper.y-point.y)*height;
      let visible=point.x>-1.15&&point.x<1.15&&point.y>-1&&point.y<1;
      if(visible){
        pointer.set(point.x,point.y);raycaster.setFromCamera(pointer,camera);
        if(raycaster.ray.intersectsBox(bounds)){
          const hit=raycaster.intersectObject(workbench.group,true)[0];
          if(hit&&hit.distance<camera.position.distanceTo(label.position))visible=false;
        }
      }
      label.button.hidden=!visible;
      label.hint.hidden=!!label.text||!hasCollectedCake(label.id);
      if(visible){label.button.style.left=`${(point.x+1)*width/2}px`;label.button.style.top=`${(1-point.y)*height/2}px`;label.button.style.width=`${pixelWidth}px`;label.button.style.height=`${Math.max(26,pixelHeight)}px`;}
    }
  }
  document.fonts.load(`400 44px "Shelf Script"`).then(()=>{for(const label of labels)draw(label);render();}).catch(()=>{});
  function replaceNotes(incoming) {
    notes=incoming;
    for(const label of labels)if(label!==active){
      const text=typeof incoming[label.id]==='string'?incoming[label.id].slice(0,LIMIT):'';
      if(text!==label.text){label.text=text;draw(label);}
    }
    render();
  }
  if (!saveCloudLabel) window.addEventListener('storage',event=>{
    if(event.key!==STORAGE_KEY)return;
    let incoming={};try{incoming=JSON.parse(event.newValue||'{}')||{};}catch{return;}
    replaceNotes(incoming);
  });
  update();return {update,replaceNotes,isOpen:()=>dialog.open};
}
