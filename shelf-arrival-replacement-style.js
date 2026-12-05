import * as THREE from './shelf-assets-three.module.js';

// Object-space height keeps the platter solid while its stem softly vanishes.
// Color uses real alpha; depth and protection masks use matching coverage.
export function applyPedestalFade(material,settings,dither=false){
 const previous=material.onBeforeCompile,previousKey=material.customProgramCacheKey.bind(material);
 material.userData.pedestalFade=settings;
 material.onBeforeCompile=(shader,renderer)=>{
  previous.call(material,shader,renderer);
  shader.uniforms.uPedestalFade=settings.amount;shader.uniforms.uPedestalRange=settings.range;
  shader.vertexShader='varying float vPedestalHeight;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvPedestalHeight=position.y;');
  shader.fragmentShader='varying float vPedestalHeight;\nuniform float uPedestalFade;\nuniform vec2 uPedestalRange;\n'+shader.fragmentShader;
  const alpha='mix(1.,smoothstep(uPedestalRange.x,uPedestalRange.y,vPedestalHeight),uPedestalFade)';
  if(dither)shader.fragmentShader=shader.fragmentShader.replace('#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
   float pedestalCoverage=${alpha};
   float pedestalNoise=fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*43758.5453);
   if(pedestalCoverage<=pedestalNoise)discard;
  `);
  else shader.fragmentShader=shader.fragmentShader.replace('#include <alphatest_fragment>',`diffuseColor.a*=${alpha};
   if(diffuseColor.a<.002)discard;
   #include <alphatest_fragment>`);
 };
 material.customProgramCacheKey=()=>previousKey()+'-pedestal-height-fade-'+dither;material.needsUpdate=true;
 return material;
}

// Complementary screen-door coverage: two models never blend into a double image.
// The same uniform is also used by their depth and watercolor-mask materials.
export function applyDissolve(material,uniform,incoming=true){
 const previous=material.onBeforeCompile,previousKey=material.customProgramCacheKey.bind(material);
 material.userData.transitionDissolve={uniform,incoming};
 material.onBeforeCompile=(shader,renderer)=>{previous.call(material,shader,renderer);shader.uniforms.uTransitionReveal=uniform;shader.fragmentShader='uniform float uTransitionReveal;\n'+shader.fragmentShader;shader.fragmentShader=shader.fragmentShader.replace('#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
  float transitionDither=fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*43758.5453);
  if(${incoming?'transitionDither>uTransitionReveal':'transitionDither<=uTransitionReveal'})discard;
 `);};
 material.customProgramCacheKey=()=>previousKey()+'-complementary-dissolve-'+incoming;material.needsUpdate=true;
 return material;
}

// Explicit escape hatch also protects reflective opaque cheese/glazes.
export function isSpecialMaterial(material, object) {
  if (object?.userData.watercolor === 'opaque') return false;
  return object?.userData.watercolor === 'preserve' || material.userData?.watercolor === 'preserve'
    || material.transmission > 0 || material.transparent || material.opacity < 1;
}

export function applyPaintedNormals(material) {
  if (isSpecialMaterial(material) || material.userData.homeWatercolor) return;
  material.userData.homeWatercolor = true;
  material.roughness = 1; material.metalness = 0; material.flatShading = true;
  if ('specularIntensity' in material) material.specularIntensity = .08;
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.vertexShader = 'varying vec3 vPigmentPosition;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPigmentPosition=position;');
    shader.fragmentShader = `varying vec3 vPigmentPosition;
      float ph(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
      float pn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(ph(i),ph(i+vec3(1,0,0)),f.x),mix(ph(i+vec3(0,1,0)),ph(i+vec3(1,1,0)),f.x),f.y),mix(mix(ph(i+vec3(0,0,1)),ph(i+vec3(1,0,1)),f.x),mix(ph(i+vec3(0,1,1)),ph(i+vec3(1,1,1)),f.x),f.y),f.z);}
    ` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 wp=vPigmentPosition*42.;float a=pn(wp+7.);float b=pn(wp*.7-3.);
      float cream=smoothstep(.34,.60,dot(diffuseColor.rgb,vec3(.299,.587,.114)));
      diffuseColor.rgb*=1.+(pn(wp*2.)-.5)*.12;
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.47,.63,.65),smoothstep(.48,.85,a)*cream*.19);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.82,.52,.50),smoothstep(.59,.88,b)*cream*.10);
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      vec3 p=vPigmentPosition*160.;vec3 brush=vec3(pn(p),pn(p+17.3),pn(p-8.1))-.5;
      normal=normalize(normal+brush*.16);
    `);
  };
  material.customProgramCacheKey=()=> 'homepage-watercolor-v2';
  material.needsUpdate=true;
}

// Works on a standard GLTFLoader scene. Never edits geometry, morph weights or clips.
export function applyHomeStyle(root) {
  const done=new Set(),protectedMaterials=new Set(),clones=new Map();
  root.traverse(obj=>{if(!obj.isMesh)return;for(const mat of Array.isArray(obj.material)?obj.material:[obj.material])if(isSpecialMaterial(mat,obj))protectedMaterials.add(mat);});
  root.traverse(obj=>{ if (!obj.isMesh) return;
    function style(source){
      if(isSpecialMaterial(source,obj))return source;
      let mat=source;
      if(protectedMaterials.has(source)){
        if(!clones.has(source))clones.set(source,source.clone());
        mat=clones.get(source);
      }
      if(!done.has(mat)){applyPaintedNormals(mat);done.add(mat);}
      return mat;
    }
    obj.material=Array.isArray(obj.material)?obj.material.map(style):style(obj.material);
  });
}

