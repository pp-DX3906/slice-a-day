import * as T from './shelf-assets-three.module.js';
import { GLTFLoader } from './shelf-assets-GLTFLoader.js';
import { CAKE_HOME_X, createWorkbench } from './shelf-workbench.js?v=shelf-storage-1';
import { createCakeInteraction, freeCakeGeometry } from './shelf-cake-interaction.js?v=cloud-shelf-1';
import { createLabelEditor } from './shelf-label-editor.js?v=cloud-shelf-1';
import { createCakePreview } from './shelf-cake-preview.js?v=napkin-3';
import { sliceSectors } from './shelf-arrival-cake-composition.js?v=shelf-examples-1';

import { receiveCakePresentation, createShelfCakeLoader, slideCakeOntoCounter } from './shelf-shelf-arrival.js?v=napkin-1';
import { openShelfStorage } from './shelf-shelf-storage.js';
import { openCloudShelf, collectSliceNotes, sliceNoteKey, localSliceNoteKey } from './shelf-cloud-shelf.js?v=napkin-1';

if (location.hash.startsWith('#cake-v1=')) document.documentElement.classList.add('cake-arrival');
const incomingPresentation = receiveCakePresentation();
const loadShelfCake = createShelfCakeLoader(T, new GLTFLoader());
const storedShelf = (async () => {
  const cloud = await openCloudShelf();
  const storage = cloud ?? await openShelfStorage();
  let entries = [], labels = {};
  try {
    [entries, labels] = await Promise.all([storage.read(), cloud?.readLabels() ?? {}]);
    return { cloud, storage, entries, labels };
  } catch (error) {
    console.warn('Could not read the cake shelf.', error);
    return { cloud, storage, entries, labels, unavailable: true };
  }
})().catch(error => {
  console.warn('Could not open the cake shelf.', error);
  return { storage: null, entries: [], labels: {}, unavailable: true };
});

const host=document.querySelector('#scene');
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.04;
renderer.setClearColor(0xece3d0);host.appendChild(renderer.domElement);
const scene=new T.Scene(),camera=new T.OrthographicCamera();
const rack=new T.Group();rack.name='Cake display rack';scene.add(rack);
const RACK_COUNT=5,RACK_SPACING=1.72,DEFAULT_ELEVATION=20;
const state={elevation:DEFAULT_ELEVATION,shadow:.78,paint:true,pan:0,panTarget:0};
let maxPan=0,viewWidth=4.8,animationFrame=0,previousFrame=0;
let ready=false;
const cakes=[];
let placementInteraction=null,labelEditor=null;
const cakePreview=createCakePreview({
  host,deleteCake:cake=>placementInteraction.deleteCake(cake),readNote:readCakeNote,saveNote:saveCakeNote,
});
const paperLabels=[];
let shelfStorage, cloudShelf, pendingPlacement, noticeTimer, shelfWriteRevision = 0;
const storageNotice = document.querySelector('#shelf-storage-notice');

function showShelfNotice(message) {
  clearTimeout(noticeTimer);
  storageNotice.textContent = message;
  storageNotice.hidden = false;
  noticeTimer = setTimeout(() => { storageNotice.hidden = true; }, 4500);
}

async function restoreShelfModel(presentation) {
  try {
    return await loadShelfCake(presentation);
  } catch (error) {
    console.warn('The cake display could not load a cake model.', error);
    return null;
  }
}

function setTablePosition(cake) {
  const occupied = new Set(cakes.filter(item => item !== cake && !item.slot).map(item => item.homeIndex));
  const index = CAKE_HOME_X.findIndex((_, position) => !occupied.has(position));
  if (index < 0) return false;
  cake.homeIndex = index;
  return true;
}

function createCustomCake(presentation, model, slotId, notes) {
  const group = new T.Group();
  group.name = 'Cake from the assembly worktop';
  group.userData.cakeId = presentation.id;
  group.add(model);
  scene.add(group);
  const cake = {
    id: presentation.id, storageId: presentation.id, label: '蛋糕', presentation,
    group, slot: null, initialSlotId: slotId, rackScale: .70, homeIndex: 0, notes,
  };
  cake.home = () => workbench.homePosition(cake.homeIndex);
  return cake;
}

function readCakeNote(cake, slice) {
  const key = sliceNoteKey(slice);
  if (cake.notes) return Object.hasOwn(cake.notes, key) ? cake.notes[key] : '';
  if (cloudShelf && !cake.presentation) return '';
  try { return localStorage.getItem(localSliceNoteKey(cake, slice)) ?? ''; }
  catch { return ''; }
}

async function saveCakeNote(cake, slice, text) {
  if (cloudShelf && (cake.slot || cake.notes)) {
    const key = sliceNoteKey(slice);
    await trackShelfWrite(cloudShelf.saveSliceNote(cake.storageId, key, text, cake.presentation ? null : cake.slot?.id));
    cake.notes = { ...cake.notes, [key]: text };
  } else {
    const key = localSliceNoteKey(cake, slice);
    if (text) localStorage.setItem(key, text);
    else localStorage.removeItem(key);
  }
}

function saveShelfPlacement(cake, slot) {
  const store = async () => {
    try {
      if (!shelfStorage) throw new Error('Local shelf storage is unavailable');
      if (cake.presentation && !slot) {
        await shelfStorage.remove(cake.storageId);
      } else {
        const notes = cloudShelf ? (cake.notes ?? collectSliceNotes(cake)) : undefined;
        await shelfStorage.save({
          id: cake.storageId, slotId: slot?.id ?? null, presentation: cake.presentation, notes,
        });
        cake.notes = notes;
      }
      return 'saved';
    } catch (error) {
      if (error?.name === 'ConstraintError') {
        showShelfNotice('这个托盘已经存有蛋糕，请选择另一个。');
        return 'occupied';
      }
      if (cloudShelf || !shelfStorage) {
        showShelfNotice('暂时无法保存到展示架，请重试。');
        return 'rejected';
      }
      showShelfNotice('浏览器暂时无法保存，移动只会保留在当前页面。');
      return 'temporary';
    }
  };
  return trackShelfWrite(store());
}

function trackShelfWrite(write) {
  shelfWriteRevision++;
  pendingPlacement = write;
  return write.finally(() => { if (pendingPlacement === write) pendingPlacement = null; });
}

function deleteShelfCake(cake) {
  const remove = async () => {
    try {
      await shelfStorage.save({ id: cake.storageId, slotId: null, deleted: true });
      return true;
    } catch {
      showShelfNotice('暂时无法删除这块蛋糕，请再试一次。');
      return false;
    }
  };
  return trackShelfWrite(remove());
}

document.querySelector('.shelf-home').addEventListener('click', event => {
  if (!pendingPlacement || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  const destination = event.currentTarget.href;
  pendingPlacement.then(() => location.assign(destination));
});

// A small, deterministic pigment function shared by the clay and glaze materials.
const noiseGLSL=`
float pHash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float pNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(pHash(i),pHash(i+vec3(1,0,0)),f.x),mix(pHash(i+vec3(0,1,0)),pHash(i+vec3(1,1,0)),f.x),f.y),mix(mix(pHash(i+vec3(0,0,1)),pHash(i+vec3(1,0,1)),f.x),mix(pHash(i+vec3(0,1,1)),pHash(i+vec3(1,1,1)),f.x),f.y),f.z);}`;

function paintedMaterial(color,kind){
  const mat=new T.MeshStandardMaterial({color,roughness:kind==='tile'?.55:kind==='metal'?.61:.94,metalness:kind==='metal'?.12:0,flatShading:kind!=='paper',side:kind==='paper'?T.DoubleSide:T.FrontSide});
  mat.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vPaintPosition;').replace('#include <begin_vertex>','#include <begin_vertex>\nvPaintPosition=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vPaintPosition;\n'+noiseGLSL);
    let colorCode='';
    if(kind==='tile')colorCode=`float pigment=(pNoise(vPaintPosition*100.)-.5)*.075+(pNoise(vPaintPosition*31.+3.)-.5)*.045;diffuseColor.rgb*=1.+pigment;`;
    if(kind==='wood')colorCode=`float fiber=pNoise(vPaintPosition*vec3(12.,210.,180.));float wash=pNoise(vPaintPosition*24.);diffuseColor.rgb*=1.+(fiber-.5)*.075+(wash-.5)*.055;`;
    if(kind==='floor')colorCode=`float mottling=(pNoise(vPaintPosition*10.)-.5)*.075+(pNoise(vPaintPosition*38.+4.)-.5)*.035;diffuseColor.rgb*=1.+mottling;`;
    if(kind==='metal')colorCode=`diffuseColor.rgb*=1.+(pNoise(vPaintPosition*140.)-.5)*.04;`;
    if(kind==='stone')colorCode=`float stoneWash=pNoise(vPaintPosition*13.);float vein=pow(.5+.5*sin(vPaintPosition.x*16.+vPaintPosition.z*11.+pNoise(vPaintPosition*6.)*5.),14.);diffuseColor.rgb*=1.+(stoneWash-.5)*.045;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.53,.56,.53),vein*.14);`;
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+colorCode);
    if(kind==='tile'||kind==='wood'||kind==='floor')shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_begin>',`#include <normal_fragment_begin>
      vec3 pn=vec3(pNoise(vPaintPosition*${kind==='tile'?'160.':'90.'}),pNoise(vPaintPosition*95.+21.),pNoise(vPaintPosition*120.-11.))-.5;
      normal=normalize(normal+pn*${kind==='tile'?'.065':'.09'});`);
  };
  mat.customProgramCacheKey=()=>kind;
  return mat;
}
const materials={
  metal:paintedMaterial(0x9aadb8,'metal'),collar:paintedMaterial(0xa7bbc2,'metal'),
  wood:paintedMaterial(0xe4b479,'wood'),paper:paintedMaterial(0xf4ebd3,'paper'),
  rubber:paintedMaterial(0x4c5c65,'rubber')
};
const workbench=createWorkbench(paintedMaterial);scene.add(workbench.group);
const traySlots=[];
for(let r=0;r<RACK_COUNT;r++)for(let level=0;level<5;level++)for(let side=0;side<2;side++){
  const shelfHeight=[.18,.58,.98,1.38,1.78][level];
  traySlots.push({id:`${r}-${level}-${side}`,rack:r,level,side,x:r*RACK_SPACING+(side===0?-.311:.311)*.94,y:shelfHeight*1.14+.009+(.023-.009)*.72});
}

const sky=new T.HemisphereLight(0xf5eee0,0x6e7c90,1.45);scene.add(sky);
const sun=new T.DirectionalLight(0xffedcd,2.9);sun.position.set(-3.0,7.0,7.0);sun.target.position.set(-.9,1.0,-.2);scene.add(sun,sun.target);
sun.castShadow=true;sun.shadow.mapSize.set(4096,4096);
Object.assign(sun.shadow.camera,{left:-3.3,right:3.3,top:3.2,bottom:-3.0,near:.5,far:18});
sun.shadow.bias=-.000025;sun.shadow.normalBias=.0018;sun.shadow.radius=3;
const fill=new T.DirectionalLight(0xd6e6ed,.30);fill.position.set(4,2,3);scene.add(fill);

// Individual shallow, slightly pillowed ceramic squares, with thin recessed grout.
const wallZ=-.425;
const grout=new T.Mesh(new T.PlaneGeometry(28,6),paintedMaterial(0xd7d0bc,'grout'));
grout.position.set(6.5,3,wallZ-.013);grout.receiveShadow=true;scene.add(grout);
const step=.121,half=.0587;
function ceramicGeometry(){
  const shape=new T.Shape();shape.moveTo(-half,-half);shape.lineTo(half,-half);shape.lineTo(half,half);shape.lineTo(-half,half);shape.closePath();
  const g=new T.ExtrudeGeometry(shape,{depth:.004,bevelEnabled:true,bevelSize:.0012,bevelThickness:.0010,bevelSegments:1,curveSegments:1,steps:1});
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i);if(p.getZ(i)>.001)p.setZ(i,p.getZ(i)+.0013*Math.cos(x/half*Math.PI/2)*Math.cos(y/half*Math.PI/2));}
  g.computeVertexNormals();return g;
}
const columns=240,rows=38,tiles=new T.InstancedMesh(ceramicGeometry(),paintedMaterial(0xffffff,'tile'),columns*rows);
const dummy=new T.Object3D();let tileIndex=0;
for(let row=0;row<rows;row++)for(let col=0;col<columns;col++){
  const seed=Math.sin(col*18.52+row*53.13)*43758.54,random=seed-Math.floor(seed);
  dummy.position.set(6.5+(col-columns/2+.5)*step,(row+.5)*step,wallZ+(random-.5)*.0007);
  dummy.rotation.set(0,0,(random-.5)*.004);dummy.updateMatrix();tiles.setMatrixAt(tileIndex,dummy.matrix);
  const color=new T.Color((col+row)%2?0xe4b49f:0xeee6d3);color.multiplyScalar(.974+random*.052);tiles.setColorAt(tileIndex++,color);
}
tiles.instanceMatrix.needsUpdate=true;tiles.instanceColor.needsUpdate=true;tiles.receiveShadow=true;tiles.name='Small handmade pink and cream tiles';scene.add(tiles);

const floor=new T.Mesh(new T.PlaneGeometry(28,20),paintedMaterial(0xa7b5a7,'floor'));
floor.rotation.x=-Math.PI/2;floor.position.set(6.5,-.002,3);floor.receiveShadow=true;floor.name='Continuous sage gray cement';scene.add(floor);

// A contact wash only supplements real-time shadows at the four feet.
function contactTexture(){
  const c=document.createElement('canvas');c.width=c.height=128;const x=c.getContext('2d');
  const g=x.createRadialGradient(64,64,3,64,64,62);g.addColorStop(0,'rgba(42,61,72,.50)');g.addColorStop(.35,'rgba(42,61,72,.20)');g.addColorStop(1,'rgba(42,61,72,0)');x.fillStyle=g;x.fillRect(0,0,128,128);return new T.CanvasTexture(c);
}
const contactMap=contactTexture();
for(const x of [-.6204,.6204])for(const z of [-.27,.27]){
  const o=new T.Mesh(new T.PlaneGeometry(.15,.12),new T.MeshBasicMaterial({map:contactMap,transparent:true,depthWrite:false,opacity:.7}));
  o.rotation.x=-Math.PI/2;o.position.set(x,.001,z);rack.add(o);
}

// glTF reader for this local, uncompressed, static Blender asset.
async function readRack(){
  const response=await fetch('./shelf-assets-rack-model.glb');if(!response.ok)throw Error('架子模型加载失败');
  const buffer=await response.arrayBuffer(),dv=new DataView(buffer);if(dv.getUint32(0,true)!==0x46546c67)throw Error('模型文件格式不正确');
  let doc,bin;for(let offset=12;offset<buffer.byteLength;){const n=dv.getUint32(offset,true),type=dv.getUint32(offset+4,true);if(type===0x4e4f534a)doc=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,offset+8,n)));if(type===0x004e4942)bin=buffer.slice(offset+8,offset+8+n);offset+=n+8;}
  const types={5126:Float32Array,5125:Uint32Array,5123:Uint16Array,5121:Uint8Array,5122:Int16Array,5120:Int8Array},sizes={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16};
  function attribute(index){const a=doc.accessors[index],b=doc.bufferViews[a.bufferView],C=types[a.componentType],k=sizes[a.type],off=(b.byteOffset||0)+(a.byteOffset||0),stride=b.byteStride||C.BYTES_PER_ELEMENT*k;let data;
    if(stride===C.BYTES_PER_ELEMENT*k)data=new C(bin,off,a.count*k).slice();else{data=new C(a.count*k);for(let i=0;i<a.count;i++)data.set(new C(bin,off+i*stride,k),i*k);}return new T.BufferAttribute(data,k,!!a.normalized);}
  let meshCount=0;
  const nodes=doc.nodes.map(n=>{const group=new T.Group();group.name=n.name||'';
    if(n.mesh!==undefined)for(const p of doc.meshes[n.mesh].primitives){const g=new T.BufferGeometry();g.setAttribute('position',attribute(p.attributes.POSITION));if(p.attributes.NORMAL!==undefined)g.setAttribute('normal',attribute(p.attributes.NORMAL));else g.computeVertexNormals();if(p.attributes.TEXCOORD_0!==undefined)g.setAttribute('uv',attribute(p.attributes.TEXCOORD_0));if(p.indices!==undefined)g.setIndex(attribute(p.indices));
      const materialName=doc.materials?.[p.material]?.name||'',kind=/oak/i.test(materialName)?'wood':/paper/i.test(materialName)?'paper':/rubber/i.test(materialName)?'rubber':/collar/i.test(materialName)?'collar':'metal';
      if(kind==='paper'){
        g.computeBoundingBox();const center=g.boundingBox.getCenter(new T.Vector3()),pos=g.attributes.position;
        for(let i=0;i<pos.count;i++){pos.setX(i,center.x+(pos.getX(i)-center.x)*1.20);pos.setY(i,center.y+(pos.getY(i)-center.y)*2.10+.005);}
        pos.needsUpdate=true;g.computeBoundingBox();g.computeBoundingSphere();
      }
      const obj=new T.Mesh(g,materials[kind]);obj.name=n.name;obj.castShadow=kind!=='paper';obj.receiveShadow=true;obj.userData.kind=kind;group.add(obj);meshCount++;
    }
    if(n.matrix)group.applyMatrix4(new T.Matrix4().fromArray(n.matrix));else{if(n.translation)group.position.fromArray(n.translation);if(n.rotation)group.quaternion.fromArray(n.rotation);if(n.scale)group.scale.fromArray(n.scale);}return group;});
  doc.nodes.forEach((n,i)=>(n.children||[]).forEach(child=>nodes[i].add(nodes[child])));
  (doc.scenes[doc.scene||0].nodes).forEach(i=>rack.add(nodes[i]));
  rack.updateMatrixWorld(true);const bounds=new T.Box3().setFromObject(rack);window.sceneModelCount=meshCount;window.rackDimensions=bounds.getSize(new T.Vector3()).toArray();
  if(meshCount!==73)throw Error('模型组成检查未通过');
}

// All five racks share one copy of every geometry and material on the GPU.
function repeatRacks(){
  const gallery=new T.Group();gallery.name='Five continuous display racks';
  rack.updateMatrixWorld(true);
  rack.traverse(object=>{
    if(!object.isMesh)return;
    const instances=new T.InstancedMesh(object.geometry,object.material,RACK_COUNT);
    instances.name=object.name;instances.castShadow=object.castShadow;instances.receiveShadow=object.receiveShadow;
    for(let i=0;i<RACK_COUNT;i++){
      const matrix=new T.Matrix4().makeTranslation(i*RACK_SPACING,0,0).multiply(object.matrixWorld);
      instances.setMatrixAt(i,matrix);
      if(object.userData.kind==='paper'){
        const bounds=new T.Box3().setFromBufferAttribute(object.geometry.attributes.position).applyMatrix4(matrix);
        const center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3());
        const match=object.name.match(/Tray_(\d+)_(L|R)/);
        const level=Number(match[1])-1,side=match[2]==='L'?0:1;
        paperLabels.push({id:`${i}-${level}-${side}`,rack:i,level,side,position:new T.Vector3(center.x,center.y,bounds.max.z+.0012),width:size.x,height:size.y});
      }
    }
    instances.instanceMatrix.needsUpdate=true;instances.computeBoundingSphere();gallery.add(instances);
  });
  scene.remove(rack);scene.add(gallery);
}

async function placeFinishedCakes(){
  const decoration = (asset, x, y, z, scale, mesh = 0) => [
    asset, mesh, new T.Matrix4().makeScale(scale, scale, scale).setPosition(x, y, z).toArray(),
  ];
  const recipes = [
    {
      angle: .17,
      slices: [['blueberry', 140], ['matcha', 115], ['chocolate', 105]],
      details: [
        // Blueberry
        decoration('fruit-blueberries-v2', .11, .483, .19, 4.1),
        decoration('fruit-blueberries-v2', .16, .483, .18, 3.8, 1),
        decoration('fruit-blueberries-v2', .144, .483, .23, 3.5, 2),
        decoration('cream-rosette-lite', .015, .485, .265, 1.9),
        // Matcha
        decoration('cream-rosette-lite', -.25, .405, .025, 2.4),
        decoration('fruit-kiwi-three-slices-v2', -.285, .403, .124, 2.8, 1),
        decoration('fruit-kiwi-three-slices-v2', -.328, .405, .16, 2.4, 2),
        // Chocolate
        decoration('candle-star-stick', .14, .471, -.20, 2.25),
        decoration('chocolate-white-dice-v2', .27, .470, -.165, 2.8),
      ],
    },
    {
      angle: .45,
      slices: [['lemon', 105], ['basque', 95], ['red-velvet', 85], ['taro', 75]],
      details: [
        // Lemon
        decoration('fruit-orange-wedge-v3', .19, .405, .15, 4.2),
        decoration('cream-rosette-lite', .31, .399, .055, 1.9),
        // Basque
        decoration('coconut-milk-jelly-fluffy-v2', -.18, .171, .19, 3.4),
        decoration('butter-curved-sides-v3', -.29, .176, .11, 2.7),
        // Red velvet
        decoration('cream-rosette-lite', -.16, .483, -.19, 2.45),
        decoration('gummy-red-white-sour-heart-v4', -.20, .470, -.29, 2.5),
        // Taro
        decoration('cereal-star-v2', .20, .434, -.17, 4.3),
        decoration('gummy-peach-pink-paw-v5', .31, .434, -.10, 2.8),
        decoration('gummy-peach-pink-paw-v5', .31, .434, -.10, 2.8, 1),
      ],
    },
  ];
  const models = await Promise.all(recipes.map(({ angle, slices, details }) => {
    const portions = sliceSectors(slices.map(([, minutes]) => ({ minutes })));
    const sectors = portions.map(({ start, end }, index) => [slices[index][0], start, end]);
    return restoreShelfModel({ angle, sectors, details });
  }));
  // Keep the example identities and their saved tray positions.
  models.forEach((model,index)=>{
    if(!model)return;
    model.scale.multiplyScalar(.70);
    const bounds=new T.Box3().setFromObject(model),center=bounds.getCenter(new T.Vector3());
    model.position.set(-center.x,-bounds.min.y,-center.z);
    const placement=new T.Group();placement.name=`Finished cake style ${index+1}`;
    placement.userData.cakeId=index;
    placement.add(model);scene.add(placement);
    cakes.push({
      id:index,storageId:`example:${index}`,label:`款式${index+1}`,group:placement,
      slot:null,homeIndex:index,
    });
  });
}

// The same paper-grain, pigment-pooling watercolor pipeline as the user's homepage.
const paintTarget=new T.WebGLRenderTarget(1,1,{depthBuffer:true});
const postScene=new T.Scene(),postCamera=new T.OrthographicCamera(-1,1,1,-1,0,1);
const paintPass=new T.ShaderMaterial({depthTest:false,depthWrite:false,toneMapped:false,uniforms:{uScene:{value:paintTarget.texture},uResolution:{value:new T.Vector2(1,1)},uStrength:{value:.88}},vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,fragmentShader:`precision highp float;
varying vec2 vUv;uniform sampler2D uScene;uniform vec2 uResolution;uniform float uStrength;
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);}
float lum(vec3 c){return dot(c,vec3(.299,.587,.114));}
void main(){vec2 px=1./uResolution;vec2 paper=vUv*uResolution;
float n=noise(paper/23.),wash=noise(paper/91.);vec2 displacement=vec2(noise(paper/17.),noise(paper/17.+61.))-.5;
vec3 c=texture2D(uScene,vUv+displacement*px*1.2*uStrength).rgb;
vec3 cx=texture2D(uScene,vUv+px*vec2(2.,0.)).rgb-texture2D(uScene,vUv-px*vec2(2.,0.)).rgb;
vec3 cy=texture2D(uScene,vUv+px*vec2(0.,2.)).rgb-texture2D(uScene,vUv-px*vec2(0.,2.)).rgb;
vec2 grad=vec2(lum(cx),lum(cy));float edge=length(grad);vec2 tangent=normalize(vec2(-grad.y,grad.x)+vec2(.0001));
float strokes=noise(vec2(dot(paper,tangent)/19.,dot(paper,vec2(-tangent.y,tangent.x))/3.7));
float granule=hash(floor(paper));float fiber=noise(vec2(paper.x*.85,paper.y*.12));
float pigment=(n-.5)*.065+(strokes-.5)*.027+(wash-.5)*.043;
vec3 original=c;c*=1.+pigment*uStrength;c*=1.-min(edge,.7)*.12*uStrength;
float grain=(granule-.5)*.048+(fiber-.5)*.014;c+=grain*uStrength*(.55+1.-lum(c));
c=mix(c,vec3(.94,.914,.835),(.018+max(n-.7,0.)*.07)*uStrength);c=mix(original,c,uStrength);
gl_FragColor=vec4(c,1.);#include <colorspace_fragment>
}`.replace(';#include',';\n#include')});
postScene.add(new T.Mesh(new T.PlaneGeometry(2,2),paintPass));

function updateCamera(){
  const aspect=innerWidth/innerHeight,h=aspect<1.1?Math.max(3.05,1.58/aspect):2.70,w=h*aspect;
  viewWidth=w;
  camera.left=-w/2;camera.right=w/2;camera.top=h/2;camera.bottom=-h/2;camera.near=.1;camera.far=50;
  const startX=aspect<1.1?0:w*.205;
  const lastX=(RACK_COUNT-1)*RACK_SPACING;
  const endX=aspect<1.1?lastX:Math.max(startX,lastX+.632-w*.37);
  maxPan=Math.max(0,endX-startX);
  state.pan=T.MathUtils.clamp(state.pan,0,maxPan);state.panTarget=T.MathUtils.clamp(state.panTarget,0,maxPan);
  const target=new T.Vector3(startX+state.pan,1.055,0),e=state.elevation*Math.PI/180;
  camera.position.set(target.x,target.y+12*Math.sin(e),12*Math.cos(e));camera.lookAt(target);camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  // A docked foreground workstation remains available while the wall scrolls.
  const counterRight=Math.max(-w*.08,1.5-w/2);
  workbench.group.position.set(target.x+counterRight,0,1.78);workbench.group.updateMatrixWorld(true);
  // Follow the viewed section while retaining one constant light direction.
  sun.position.set(-2.05+state.pan,7,7);sun.target.position.set(.05+state.pan,1,-.2);
  placementInteraction?.sync();
  labelEditor?.update();
}
function render(){if(!ready)return;renderer.setRenderTarget(paintTarget);renderer.render(scene,camera);renderer.setRenderTarget(null);renderer.render(postScene,postCamera);labelEditor?.update();placementInteraction?.updateActions();}
function resize(){renderer.setSize(innerWidth,innerHeight);const size=renderer.getDrawingBufferSize(new T.Vector2());paintTarget.setSize(size.x,size.y);paintPass.uniforms.uResolution.value.copy(size);updateCamera();render();}
function updateShadow(){sun.intensity=2.1+state.shadow*.95;sky.intensity=2.10-state.shadow*.70;fill.intensity=.38-state.shadow*.10;render();}
function animatePan(time){
  const dt=Math.min((time-previousFrame)/1000,.05)||.016;previousFrame=time;
  const edge=placementInteraction?.edgeVelocity()||0;
  if(edge)state.panTarget=T.MathUtils.clamp(state.panTarget+edge*dt,0,maxPan);
  state.pan+=(state.panTarget-state.pan)*(1-Math.exp(-13*dt));
  if(Math.abs(state.panTarget-state.pan)<.0005)state.pan=state.panTarget;
  updateCamera();render();
  const atMovingEdge=(edge<0&&state.panTarget>0)||(edge>0&&state.panTarget<maxPan);
  if(state.pan!==state.panTarget||atMovingEdge)animationFrame=requestAnimationFrame(animatePan);else animationFrame=0;
}
function ensureAnimation(){if(ready&&!animationFrame){previousFrame=performance.now();animationFrame=requestAnimationFrame(animatePan);}}
function panTo(value){
  state.panTarget=T.MathUtils.clamp(value,0,maxPan);
  if(state.pan!==state.panTarget)ensureAnimation();
}
host.addEventListener('wheel',event=>{
  if(!ready||event.ctrlKey)return;
  event.preventDefault();
  const factor=event.deltaMode===1?16:event.deltaMode===2?innerHeight:1;
  const delta=Math.abs(event.deltaX)>Math.abs(event.deltaY)?event.deltaX:event.deltaY;
  panTo(state.panTarget+delta*factor*viewWidth/innerWidth*.85);
},{passive:false});
document.querySelector('#retry').onclick=()=>location.reload();
addEventListener('resize',resize);
window.addEventListener('keydown',e=>{
  if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||labelEditor?.isOpen()||cakePreview.isOpen()||document.querySelector('#cloud-shelf-dialog').open||!ready)return;
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();panTo(state.panTarget+(e.key==='ArrowRight'?1:-1)*RACK_SPACING*.5);}
  if(e.key==='Home'){e.preventDefault();panTo(0);}if(e.key==='End'){e.preventDefault();panTo(maxPan);}
});
try{
  await readRack();repeatRacks();
  const [saved, presentation] = await Promise.all([storedShelf, incomingPresentation, placeFinishedCakes()]);
  shelfStorage = saved.storage;
  cloudShelf = saved.cloud;
  if (saved.unavailable) showShelfNotice('暂时无法读取展示架，请检查网络后再试。');
  const slotsById = new Map(traySlots.map(slot => [slot.id, slot]));
  const examples = cakes.slice();
  const entries = new Map(saved.entries.map(entry => [entry.id, entry]));

  const visibleEntries = records => records.filter(entry => !entry.deleted
    && entry.presentation?.id === entry.id && slotsById.has(entry.slotId));

  function setExampleSlots(records, occupied) {
    for (const cake of examples) {
      const slotId = records.has(cake.storageId) ? records.get(cake.storageId).slotId : `0-4-${cake.id}`;
      cake.notes = records.get(cake.storageId)?.notes;
      cake.initialSlotId = slotsById.has(slotId) && !occupied.has(slotId) ? slotId : null;
      if (cake.initialSlotId) occupied.add(cake.initialSlotId);
    }
  }

  const restored = await Promise.all(visibleEntries(saved.entries).map(async entry => {
    const model = await restoreShelfModel(entry.presentation);
    return model ? createCustomCake(entry.presentation, model, entry.slotId, entry.notes) : null;
  }));
  const collected = restored.filter(Boolean);
  setExampleSlots(entries, new Set(collected.map(cake => cake.initialSlotId)));
  cakes.push(...collected);
  placementInteraction=createCakeInteraction({
    host,scene,camera,cakes,slots:traySlots,workbench,render,panTo,getPan:()=>state.panTarget,
    getViewWidth:()=>viewWidth,ensureAnimation,isReady:()=>window.sceneReady===true,
    setTablePosition,saveShelfPlacement,deleteShelfCake,openCakePreview:cakePreview.open,
  });
  const arrivingCake = presentation && !entries.get(presentation.id)?.deleted
    && !collected.some(cake => cake.id === presentation.id)
    ? await restoreShelfModel(presentation) : null;
  ready=true;resize();updateShadow();
  if (arrivingCake) {
    const cake = createCustomCake(presentation, arrivingCake, null);
    setTablePosition(cake);
    const loading = document.querySelector('#loading');
    loading.style.opacity = '0';
    await slideCakeOntoCounter({ cake: cake.group, camera, home: cake.home, render });
    cakes.push(cake);
    document.querySelector('#scene-status').textContent = '刚拼好的蛋糕已放到桌面上。';
  }
  placementInteraction.publishState();
  placementInteraction.sync();
  labelEditor=createLabelEditor({
    host,scene,camera,labels:paperLabels,workbench,render,isDragging:()=>placementInteraction.draggingCake(),
    hasCollectedCake:placementInteraction.hasCollectedCake, cloudNotes:saved.labels,
    saveCloudLabel:cloudShelf ? (slot, note) => trackShelfWrite(cloudShelf.saveLabel(slot, note)) : null,
  });
  if (cloudShelf) {
    let syncing = false;
    let lastSnapshot = saved.unavailable ? '' : JSON.stringify([saved.entries, saved.labels]);
    const busy = () => placementInteraction.busy() || cakePreview.isOpen() || labelEditor.isOpen();
    async function syncCloudShelf() {
      if (document.hidden || syncing || busy()) return;
      syncing = true;
      const revision = shelfWriteRevision;
      const changedLocally = () => revision !== shelfWriteRevision || busy();
      try {
        const [rows, labels] = await Promise.all([cloudShelf.read(), cloudShelf.readLabels()]);
        const snapshot = JSON.stringify([rows, labels]);
        syncFailed = false;
        // Reconcile again after any local write, even if the server snapshot is unchanged.
        if (changedLocally() || (snapshot === lastSnapshot && revision === lastSyncedRevision)) return;
        const desired = visibleEntries(rows);
        const known = new Map(cakes.map(cake => [cake.storageId, cake]));
        const loaded = await Promise.all(desired.filter(entry => !known.has(entry.id)).map(async entry =>
          [entry.id, await restoreShelfModel(entry.presentation)]));
        if (changedLocally()) {
          for (const [, model] of loaded) if (model) freeCakeGeometry(model);
          return;
        }
        const rowById = new Map(rows.map(entry => [entry.id, entry]));
        const desiredIds = new Set(desired.map(entry => entry.id));
        for (const cake of cakes.slice()) {
          if (cake.presentation && !desiredIds.has(cake.storageId)
              && (cake.slot || rowById.get(cake.storageId)?.deleted)) {
            placementInteraction.removeModel(cake);
          }
        }
        const models = new Map(loaded);
        for (const entry of desired) {
          const cake = known.get(entry.id);
          if (cake) {
            cake.initialSlotId = entry.slotId;
            cake.notes = entry.notes;
          } else if (models.get(entry.id)) {
            cakes.push(createCustomCake(entry.presentation, models.get(entry.id), entry.slotId, entry.notes));
          }
        }
        setExampleSlots(rowById, new Set(desired.map(entry => entry.slotId)));
        placementInteraction.restoreSlots();
        labelEditor.replaceNotes(labels);
        render();
        if (loaded.every(([, model]) => model)) {
          lastSnapshot = snapshot;
          lastSyncedRevision = revision;
        }
      } catch (error) {
        if (!syncFailed) showShelfNotice('暂时无法同步云端展示架，恢复连接后将自动重试。');
        syncFailed = true;
      } finally {
        syncing = false;
      }
    }
    let syncFailed = false, lastSyncedRevision = 0;
    setInterval(syncCloudShelf, 5000);
    document.addEventListener('visibilitychange', syncCloudShelf);
  }
  render();
  const loading=document.querySelector('#loading');loading.style.opacity='0';setTimeout(()=>loading.remove(),450);
  window.sceneReady=true;window.sceneVersion='cake-shelf-single-slice-1';
}catch(error){console.error(error);document.querySelector('#loading')?.remove();document.querySelector('#error').hidden=false;document.querySelector('#error-detail').textContent=error.message;}
