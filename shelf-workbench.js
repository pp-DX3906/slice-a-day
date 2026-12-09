import * as T from './shelf-assets-three.module.js';

export const WORKTOP_Y=.704;
export const CAKE_HOME_X=[-1.09,-.55,-1.75];

export function createWorkbench(paintedMaterial){
  const group=new T.Group();group.name='Foreground oak counter and wrapping paper';
  const oak=paintedMaterial(0xb68a5c,'wood');
  const trim=paintedMaterial(0xc19766,'wood');
  const inset=paintedMaterial(0xa97c50,'wood');
  const marble=paintedMaterial(0xe9e9dd,'stone');
  const paper=paintedMaterial(0xf4efdf,'paper');
  function mesh(geometry,material,x,y,z){
    const object=new T.Mesh(geometry,material);object.position.set(x,y,z);
    object.castShadow=true;object.receiveShadow=true;group.add(object);return object;
  }
  function box(material,x,y,z,w,h,d){return mesh(new T.BoxGeometry(w,h,d),material,x,y,z);}
  function counterPlan(left,right,depth,radius){
    const s=new T.Shape(),d=depth/2,r=radius;
    s.moveTo(left,-d);s.lineTo(right-r,-d);s.quadraticCurveTo(right,-d,right,-d+r);
    s.lineTo(right,d-r);s.quadraticCurveTo(right,d,right-r,d);s.lineTo(left,d);s.closePath();return s;
  }
  function extrusion(shape,height,bevel){
    const g=new T.ExtrudeGeometry(shape,{depth:height,steps:1,bevelEnabled:true,bevelSegments:2,bevelSize:bevel,bevelThickness:bevel,curveSegments:6});
    g.rotateX(-Math.PI/2);return g;
  }
  mesh(extrusion(counterPlan(-2.65,-.035,.82,.18),.49,.003),oak,0,.115,0);
  mesh(extrusion(counterPlan(-2.69,-.014,.87,.20),.035,.006),trim,0,.095,0);
  mesh(extrusion(counterPlan(-2.70,0,.91,.22),.035,.005),marble,0,.66,0);
  box(trim,-1.43,.627,.422,2.53,.07,.036);
  box(trim,-1.43,.145,.422,2.53,.045,.04);
  // Recessed panels and slender fluted pilasters, like the reference counter.
  for(const x of [-.58,-1.27,-1.96,-2.65]){
    box(inset,x,.38,.414,.55,.36,.018);
    for(const dx of [-.29,.29])box(trim,x+dx,.38,.437,.023,.405,.025);
    for(const y of [.178,.582])box(trim,x,y,.437,.60,.025,.025);
  }
  for(const x of [-.25,-.925,-1.615,-2.305]){
    box(trim,x,.38,.44,.062,.46,.032);
    for(let i=-1;i<=1;i++)box(inset,x+i*.014,.385,.458,.004,.31,.005);
    box(trim,x,.61,.44,.086,.045,.047);box(trim,x,.155,.44,.084,.035,.048);
  }
  const footProfile=[new T.Vector2(.018,0),new T.Vector2(.022,.012),new T.Vector2(.030,.022),new T.Vector2(.026,.05),new T.Vector2(.035,.075),new T.Vector2(.035,.105)];
  for(const x of [-.22,-1.65])for(const z of [-.29,.29])mesh(new T.LatheGeometry(footProfile,12),trim,x,0,z);
  // The only counter prop: a small loose stack of blank wrapping paper.
  for(let sheet=0;sheet<3;sheet++){
    const g=new T.PlaneGeometry(.245,.325,10,14);g.rotateX(-Math.PI/2);
    const a=g.attributes.position;
    for(let i=0;i<a.count;i++){
      const x=a.getX(i),z=a.getZ(i);
      a.setY(i,.0006*Math.sin(x*42+z*21+sheet)+Math.pow(Math.max(0,z)/.163,5)*(.007+sheet*.003));
    }
    g.computeVertexNormals();const sheetMesh=mesh(g,paper,-.205+sheet*.004,WORKTOP_Y+sheet*.0011,.015-sheet*.003);
    sheetMesh.rotation.y=-.10+sheet*.035;sheetMesh.castShadow=sheet===2;
  }
  function homePosition(index){return group.localToWorld(new T.Vector3(CAKE_HOME_X[index],WORKTOP_Y+.0008,-.045));}
  return {group,homePosition};
}
