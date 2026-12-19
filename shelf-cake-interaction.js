import * as T from './shelf-assets-three.module.js';

export function freeCakeGeometry(group) {
  group.traverse(part => {
    if (part.userData.shelfSector) part.traverse(mesh => { if (mesh.isMesh) mesh.geometry.dispose(); });
  });
}

export function createCakeInteraction({
  host,scene,camera,cakes,slots,workbench,render,panTo,getPan,getViewWidth,ensureAnimation,isReady,
  setTablePosition,saveShelfPlacement,deleteShelfCake,openCakePreview,
}){
  const raycaster=new T.Raycaster(),pointer=new T.Vector2();
  const trayPlane=new T.Plane(new T.Vector3(0,0,1),0);
  const dragPlane=new T.Plane(new T.Vector3(0,0,1),-1.99);
  const intersection=new T.Vector3(),occupants=new Map();
  const status=document.querySelector('#scene-status');
  const actions=host.querySelector('.shelf-cake-actions');
  const hoverHint=actions.querySelector('.shelf-cake-hover');
  const tableHints=new Map(),actionAnchor=new T.Vector3();
  let action=null,hoveredSlot=null,pendingCake=null;
  const highlight=new T.Group();highlight.name='Available tray drop indicator';highlight.visible=false;
  const fillMaterial=new T.MeshBasicMaterial({color:0x91b4a0,transparent:true,opacity:.20,depthWrite:false});
  const fill=new T.Mesh(new T.PlaneGeometry(.522,.433),fillMaterial);fill.rotation.x=-Math.PI/2;highlight.add(fill);
  const borderMaterial=new T.LineBasicMaterial({color:0x6e9484,transparent:true,opacity:.95,depthTest:false});
  const borderGeometry=new T.BufferGeometry().setFromPoints([new T.Vector3(-.261,0,-.2165),new T.Vector3(.261,0,-.2165),new T.Vector3(.261,0,.2165),new T.Vector3(-.261,0,.2165)]);
  const border=new T.LineLoop(borderGeometry,borderMaterial);border.renderOrder=3;highlight.add(border);scene.add(highlight);

  function coordinates(event){
    const bounds=host.getBoundingClientRect();
    pointer.set((event.clientX-bounds.left)/bounds.width*2-1,-(event.clientY-bounds.top)/bounds.height*2+1);
    return pointer;
  }
  function publishState(){
    host.dataset.placements=JSON.stringify(cakes.map(cake=>({id:cake.id,slot:cake.slot?.id??null})));
  }
  function place(cake,slot){
    cake.slot=slot;
    cake.initialSlotId=slot?.id??null;
    if(cake.rackScale)cake.group.scale.setScalar(slot ? cake.rackScale : 1);
    if(slot){cake.group.position.set(slot.x,slot.y+.0007,0);occupants.set(slot.id,cake.id);}
    else cake.group.position.copy(workbench.homePosition(cake.homeIndex));
    cake.group.updateMatrixWorld(true);
  }
  function restoreSlots(){
    occupants.clear();
    for(const cake of cakes)place(cake,slots.find(slot=>slot.id===cake.initialSlotId)??null);
    publishState();
  }
  function positionAction(element,cake){
    const {clientWidth:width,clientHeight:height}=host;
    const scale=cake.group.scale.x;
    const center=actionAnchor.copy(cake.group.position);
    center.y+=.14*scale;
    const point=center.project(camera);
    element.hidden=point.x<=-1||point.x>=1||point.y<=-1||point.y>=1;
    if(element.hidden)return;
    const anchor=actionAnchor.copy(cake.group.position);
    anchor.x+=.30*scale;anchor.y+=.14*scale;
    anchor.project(camera);
    const x=(anchor.x+1)*width/2+8;
    const y=(1-anchor.y)*height/2;
    element.style.left=`${T.MathUtils.clamp(x, 8, Math.max(8,width-element.offsetWidth-8))}px`;
    element.style.top=`${y}px`;
  }
  function updateActions(){
    const showActions=!document.body.classList.contains('editing-note')&&action?.kind!=='cake'&&!pendingCake;
    for(const [cake,hint] of tableHints){
      if(cake.slot){hint.remove();tableHints.delete(cake);}
      else hint.hidden=!showActions;
    }
    if(showActions){
      for(const cake of cakes){
        if(!cake.presentation||cake.slot)continue;
        if(!tableHints.has(cake)){
          const hint=document.createElement('span');
          hint.className='shelf-hint shelf-drag-hint';
          hint.textContent='拖拽到展示架';
          actions.appendChild(hint);tableHints.set(cake,hint);
        }
        positionAction(tableHints.get(cake),cake);
      }
    }
    if(!showActions)hoverHint.hidden=true;
  }

  function removeModel(cake) {
    if (cake.slot) occupants.delete(cake.slot.id);
    cakes.splice(cakes.indexOf(cake),1);
    tableHints.get(cake)?.remove();
    tableHints.delete(cake);
    scene.remove(cake.group);
    freeCakeGeometry(cake.group);
  }

  async function deleteCake(cake){
    if(!cake?.presentation||!cake.slot||pendingCake)return false;
    pendingCake=cake;
    updateActions();
    const removed=await deleteShelfCake(cake);
    pendingCake=null;
    if(removed){
      removeModel(cake);
      publishState();status.textContent='已删除这块蛋糕，托盘可以重新使用。';
    }
    render();
    return removed;
  }

  function updateHover(event){
    const cake=!pendingCake&&!event.target.closest('.label-target')&&pickCake(event);
    host.classList.toggle('over-cake',!!cake);
    hoverHint.hidden=!cake;
    if(!cake)return;
    const bounds=host.getBoundingClientRect();
    const x=event.clientX-bounds.left+15;
    const y=event.clientY-bounds.top+19;
    hoverHint.style.left=`${T.MathUtils.clamp(x,8,bounds.width-hoverHint.offsetWidth-8)}px`;
    hoverHint.style.top=`${T.MathUtils.clamp(y,8,bounds.height-hoverHint.offsetHeight-8)}px`;
  }
  function pickCake(event){
    scene.updateMatrixWorld(true);raycaster.setFromCamera(coordinates(event),camera);
    const hit=raycaster.intersectObjects(cakes.map(cake=>cake.group),true)[0];
    if(!hit)return null;
    let object=hit.object;
    while(object&&object.userData.cakeId===undefined)object=object.parent;
    return cakes.find(cake=>cake.id===object?.userData.cakeId)||null;
  }
  function targetAt(event){
    raycaster.setFromCamera(coordinates(event),camera);
    if(!raycaster.ray.intersectPlane(trayPlane,intersection))return null;
    return slots.find(slot=>Math.abs(intersection.x-slot.x)<.278&&intersection.y>slot.y-.028&&intersection.y<slot.y+.34)||null;
  }
  function updateCakeDrag(){
    if(action?.kind!=='cake')return;
    const p=coordinates(action.lastEvent).clone().add(action.offset);
    raycaster.setFromCamera(p,camera);
    if(raycaster.ray.intersectPlane(dragPlane,intersection))action.cake.group.position.copy(intersection);
    hoveredSlot=targetAt(action.lastEvent);
    highlight.visible=!!hoveredSlot;
    if(hoveredSlot){
      const available=!occupants.has(hoveredSlot.id)||occupants.get(hoveredSlot.id)===action.cake.id;
      fillMaterial.color.setHex(available?0x91b4a0:0xc28c7e);borderMaterial.color.setHex(available?0x6e9484:0xb47768);
      highlight.position.set(hoveredSlot.x,hoveredSlot.y+.004,0);
    }
  }
  function sync(){
    for(const cake of cakes)if(!cake.slot&&action?.cake!==cake&&pendingCake!==cake){
      cake.group.position.copy(workbench.homePosition(cake.homeIndex));
    }
    updateCakeDrag();
  }
  function edgeVelocity(){
    if(action?.kind!=='cake')return 0;
    const bounds=host.getBoundingClientRect(),x=action.lastEvent.clientX-bounds.left,margin=Math.min(65,bounds.width*.13);
    if(x<margin)return -1.7*(1-Math.max(0,x)/margin);
    if(x>bounds.width-margin)return 1.7*(1-Math.max(0,bounds.width-x)/margin);
    return 0;
  }
  async function finish(accept=true){
    if(!action)return;
    const previous=action;action=null;host.classList.remove('dragging','carrying');
    hoveredSlot=null;highlight.visible=false;
    try{if(host.hasPointerCapture(previous.id))host.releasePointerCapture(previous.id);}catch{}
    if(accept&&previous.kind==='cake-press'){
      openCakePreview(previous.cake);
    }
    if(previous.kind==='cake'){
      const cake=previous.cake,slot=accept?targetAt(previous.lastEvent):null;
      const canDrop=slot&&(!occupants.has(slot.id)||occupants.get(slot.id)===cake.id);
      const pointOnTable=new T.Vector3();raycaster.setFromCamera(coordinates(previous.lastEvent),camera);
      const tablePlane=new T.Plane(new T.Vector3(0,1,0),-.704);
      const onTable=accept&&raycaster.ray.intersectPlane(tablePlane,pointOnTable)&&workbench.group.worldToLocal(pointOnTable.clone()).x<0&&workbench.group.worldToLocal(pointOnTable.clone()).x>-2.7&&Math.abs(workbench.group.worldToLocal(pointOnTable.clone()).z)<.46;
      if(canDrop||(onTable&&cake.slot&&setTablePosition(cake))){
        const destination=canDrop?slot:null;
        pendingCake=cake;
        const saved=await saveShelfPlacement(cake,destination);
        pendingCake=null;
        if(saved==='occupied'||saved==='rejected'){
          place(cake,cake.slot);status.textContent=saved==='occupied'?'这个托盘已经存有蛋糕，已返回原位。':'移动未保存，已返回原位。';render();return;
        }
        if(cake.slot)occupants.delete(cake.slot.id);
        place(cake,destination);publishState();
        status.textContent=destination
          ? `${cake.label}已${saved==='saved'?'保存':'放入'}第${slot.rack+1}个架子、从上往下第${5-slot.level}层的${slot.side===0?'左':'右'}侧托盘。`
          : `${cake.label}已放回桌面。`;
      }else{
        place(cake,cake.slot);
        status.textContent=slot?'这个托盘已有蛋糕，已返回原位。':
          onTable&&cake.slot?'桌面已满，蛋糕已返回原位。':'已返回原位，请放到一个空托盘中。';
      }
    }
    render();
  }
  host.addEventListener('pointerdown',event=>{
    if(event.button!==0||!isReady()||action||pendingCake)return;
    hoverHint.hidden=true;
    const cake=pickCake(event);
    if(cake){
      const projected=cake.group.position.clone().project(camera);
      const offset=new T.Vector2(projected.x,projected.y).sub(coordinates(event));
      const point={clientX:event.clientX,clientY:event.clientY};
      action={kind:'cake-press',id:event.pointerId,cake,offset,start:point,lastEvent:point,
        threshold:event.pointerType==='touch'?8:4};
    }else{
      action={kind:'pan',id:event.pointerId,x:event.clientX,pan:getPan()};host.classList.add('dragging');
    }
    host.setPointerCapture(event.pointerId);event.preventDefault();
  });
  host.addEventListener('pointermove',event=>{
    if(action?.id===event.pointerId){
      if(action.kind==='cake-press'){
        const distance=Math.hypot(event.clientX-action.start.clientX,event.clientY-action.start.clientY);
        if(distance<action.threshold)return;
        action.kind='cake';
        host.classList.add('carrying');status.textContent=`正在拖动${action.cake.label}，松手放入空托盘。`;
      }
      if(action.kind==='cake'){
        action.lastEvent={clientX:event.clientX,clientY:event.clientY};updateCakeDrag();render();
        if(edgeVelocity())ensureAnimation();
      }else panTo(action.pan+(action.x-event.clientX)*getViewWidth()/host.clientWidth);
    }else if(!action&&event.pointerType==='mouse'&&isReady()){
      updateHover(event);
    }
  });
  host.addEventListener('wheel',()=>{hoverHint.hidden=true;});
  host.addEventListener('pointerup',event=>{if(action?.id===event.pointerId){if(action.kind==='cake')action.lastEvent={clientX:event.clientX,clientY:event.clientY};finish();}});
  host.addEventListener('pointercancel',event=>{if(action?.id===event.pointerId)finish(false);});
  host.addEventListener('lostpointercapture',event=>{if(action?.id===event.pointerId)finish(false);});
  host.addEventListener('pointerleave',()=>{
    hoverHint.hidden=true;
    if(!action)host.classList.remove('over-cake');
  });
  window.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    if(action){event.preventDefault();finish(false);}
  });
  restoreSlots();
  return {
    sync,edgeVelocity,publishState,updateActions,deleteCake,restoreSlots,removeModel,busy:()=>!!action||!!pendingCake,draggingCake:()=>action?.kind==='cake'||!!pendingCake,
    hasCollectedCake:slotId=>cakes.some(cake=>cake.presentation&&cake.slot?.id===slotId),
  };
}
