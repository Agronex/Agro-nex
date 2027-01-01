import * as T from 'three'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

export const pi=Math.PI
export type Point=[number,number,number]
export function randomSource(seed:number) {
  return () => ((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
}

// Each shape/material pair is one draw call, including all its colour variants.
export class Batch {
  shapes=new Map<T.BufferGeometry,{matrix:T.Matrix4,color:T.Color}[]>()
  cube=new T.BoxGeometry()
  soft=new RoundedBoxGeometry(1,1,1,1,.13)
  tube=new T.CylinderGeometry(.5,.5,1,14)
  cone=new T.CylinderGeometry(.22,.5,1,12)
  ball=new T.IcosahedronGeometry(.5,1)
  pebble=new T.IcosahedronGeometry(.5,0)
  mat=new T.MeshStandardMaterial({roughness:.84})
  add(g:T.BufferGeometry,c:string,x:number,y:number,z:number,w:number,h:number,d:number,rx=0,ry=0,rz=0) {
    const matrix=new T.Matrix4().compose(new T.Vector3(x,y,z),new T.Quaternion().setFromEuler(new T.Euler(rx,ry,rz,'YXZ')),new T.Vector3(w,h,d))
    if(!this.shapes.has(g)) this.shapes.set(g,[])
    this.shapes.get(g)!.push({matrix,color:new T.Color(c)})
  }
  box=(...a:Parameters<Batch['part']>)=>this.add(this.cube,...a)
  part=(c:string,x:number,y:number,z:number,w:number,h:number,d:number,rx=0,ry=0,rz=0)=>this.add(this.soft,c,x,y,z,w,h,d,rx,ry,rz)
  rod(c:string,a:Point,b:Point,r:number) {
    const v=new T.Vector3(...b).sub(new T.Vector3(...a))
    const rot=new T.Euler().setFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v.clone().normalize()))
    this.add(this.tube,c,(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,r,v.length(),r,rot.x,rot.y,rot.z)
  }
  finish(parent:T.Object3D,cast=true,material:T.Material=this.mat) {
    for(const [g,list] of this.shapes) {
      const mesh=new T.InstancedMesh(g,material,list.length)
      list.forEach(({matrix,color},i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color)})
      mesh.castShadow=cast
      mesh.receiveShadow=true
      parent.add(mesh)
    }
  }
}

// Rounded plan, uneven strata and a small bevel along the exposed lower edge.
export function land(parent:T.Group,rand:()=>number) {
  const outline=new T.Shape()
  outline.moveTo(-4.65,-4)
  outline.lineTo(4.65,-4);outline.quadraticCurveTo(5,-4,5,-3.65)
  outline.lineTo(5,3.65);outline.quadraticCurveTo(5,4,4.65,4)
  outline.lineTo(-4.65,4);outline.quadraticCurveTo(-5,4,-5,3.65)
  outline.lineTo(-5,-3.65);outline.quadraticCurveTo(-5,-4,-4.65,-4)
  const points=outline.getSpacedPoints(320)
  const heights=[-1.14,-1.08,-.86,-.68,-.61,-.44,-.27,-.12,-.06,-.02]
  const palette=['#60432f','#795337','#886043','#ae7850','#a3704a','#8d5836','#66412b','#689237','#9dbb42']
  const noise=points.map(()=>rand()*.026)
  const verts:number[]=[],colors:number[]=[]
  function vertex(i:number,j:number) {
    const {x,y:z}=points[i]
    const scale=j===0?.98:j===9?.997:1+noise[i]*.18
    const wave=.042*Math.sin(1.6*x+z)+.022*Math.sin(5*z+3*x)+noise[i]
    return [x*scale,heights[j]+(j===9||j<2?0:wave),z*scale]
  }
  palette.forEach((color,j)=>{
    for(let i=0;i<points.length-1;i++){
      const tint=new T.Color(color).multiplyScalar(.84+rand()*.27)
      for(const [k,l] of [[0,0],[0,1],[1,0],[1,0],[0,1],[1,1]]){
        verts.push(...vertex(i+k,j+l));colors.push(...tint.toArray())
      }
    }
  })
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(verts,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.computeVertexNormals()
  const m=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide})
  m.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec3 p=floor(vViewPosition*110.);
      diffuseColor.rgb*=.80+.40*fract(sin(dot(p,vec3(12.9898,78.233,34.15)))*43758.5453);`)
  }
  parent.add(new T.Mesh(g,m))
  const top=new T.Mesh(new T.ExtrudeGeometry(outline,{depth:.06,bevelEnabled:false}).rotateX(-pi/2).translate(0,-.06,0),new T.MeshStandardMaterial({color:'#96b94a'}))
  top.receiveShadow=true;parent.add(top)
}

function blades(count:number) {
  const p:number[]=[], c:number[]=[]
  for(let i=0;i<count;i++){
    const a=i*2.4,h=1-i*.055,b=.21+i*.065
    const v=(u:number,side:number)=>{
      const s=side*(1-u*u)*.115
      p.push(Math.cos(a)*b*u*u+Math.sin(a)*s,h*(1.6*u-.6*u*u),Math.sin(a)*b*u*u-Math.cos(a)*s)
      c.push(.32+u*.9,.39+u*.81,.2+u*.6)
    }
    for(let j=0;j<3;j++){
      const u=j/3,t=(j+1)/3
      v(u,-1);v(u,1);v(t,1);v(u,-1);v(t,1);v(t,-1)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('color',new T.Float32BufferAttribute(c,3))
  g.computeVertexNormals()
  return g
}

export function planting(parent:T.Group,b:Batch,rand:()=>number,small:boolean,time:{value:number}) {
  const field=new Batch(),blade=blades(small?5:8)
  const breeze=new T.MeshLambertMaterial({side:T.DoubleSide,vertexColors:true})
  breeze.onBeforeCompile=s=>{
    s.uniforms.uTime=time
    s.vertexShader='uniform float uTime;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    transformed.x+=.15*position.y*position.y*sin(uTime*2.+instanceMatrix[3].x*2.+instanceMatrix[3].z);`)
  }
  // Rice and cane are planted at different densities, with a wet understorey on plot one.
  function plot(x:number,z:number,w:number,d:number,kind:number){
    const rows=[10,7,6,9][kind], n=small?11:18
    const tones=[['#a4c838','#d5db51','#b6cb2a'],['#77aa2b','#50872a','#8ab83b'],['#56892f','#6d9b38','#59943f'],['#e8b337','#f2cd4a','#d9a22c']][kind]
    b.part(['#72a795','#886038','#855534','#b68a36'][kind],x,.024,z,w,.065,d)
    for(let i=0;i<rows;i++){
      const px=x-w/2+(i+.5)*w/rows
      if(kind) b.part(kind===3?'#bea040':'#68472c',px,.067,z,w/rows*.72,.075,d*.98)
      for(let j=0;j<n;j++){
        const pz=z-d/2+(j+.5)*d/n
        const h=(.8+rand()*.38)*[.32,.7,.34,.44][kind]
        const tone=tones[Math.floor(rand()*3)]
        field.add(blade,tone,px,.08,pz,kind===1?.37:.26,h,.3,0,rand()*6)
        if(kind===2){
          b.add(b.pebble,tone,px,h*.6,pz,.33,h,.31,0,rand()*4)
          for(let k=0;k<2;k++) b.add(b.pebble,'#fff8dc',px+rand()*.21-.1,h+.03+rand()*.11,pz,.119,.115,.12)
        }
        if(kind===3||kind===0) b.add(b.pebble,kind?'#ffdb58':'#c4d749',px,h+.04,pz,.066,.17,.08,.45)
      }
    }
  }
  plot(-2.7,2.13,3.86,2.87,0)
  plot(-3.36,-1.39,2.56,1.69,1)
  plot(1.15,2.12,2.66,2.9,2)
  plot(3.37,-1.58,2.32,2.01,3)
  for(let i=0;i<(small?460:900);i++){
    const side=i%4
    const x=side<2?rand()*9.43-4.715:(side===2?-1:1)*(4.77+rand()*.2)
    const z=side<2?(side?-1:1)*(3.74+rand()*.23):rand()*7.52-3.76
    if(Math.abs(z)<.5||Math.abs(x+.46)<.35)continue
    field.add(blade,['#8cb63a','#609332','#aac740'][i%3],x,0,z,.16,.07+rand()*.19,.15,0,rand()*6)
  }
  field.finish(parent,false,breeze)
}

export function trees(b:Batch,rand:()=>number,small:boolean){
  function tree(x:number,z:number,s:number){
    b.add(b.cone,'#674628',x,.55*s,z,.17*s,1.1*s,.17*s)
    for(let i=0;i<5;i++){
      const a=i*2.4,dx=Math.sin(a)*.31*s,dz=Math.cos(a)*.31*s,y=(1.02+i*.115)*s
      b.rod('#735231',[x,.48*s,z],[x+dx,y,z+dz],.065*s)
      const green=['#3b712c','#53852d','#65972f','#80aa36','#9abb41'][i]
      b.add(b.ball,green,x+dx,y,z+dz,.82*s,.91*s,.86*s)
      for(let j=0;j<(small?4:10);j++){
        const phi=rand()*6.28,dy=rand()-.5
        b.add(b.pebble,green,x+dx+Math.sin(phi)*.32*s,y+dy*.61*s,z+dz+Math.cos(phi)*.32*s,.4*s,.42*s,.45*s,0,phi)
      }
    }
  }
  ;[[-4.31,-3.22,1.07],[-3.17,-3.51,.79],[-1.64,-3.38,.93],[.26,-3.47,1.27],[2,-3.4,.7],[4.25,-3.31,.91],[-4.48,.83,.76],[4.57,.84,.5],[4.57,3.35,.62],[2.91,3.51,.48],[-4.43,3.37,.48]].forEach(([x,z,s])=>tree(x,z,s))
  for(let i=0;i<150;i++){
    const x=rand()*9.5-4.75,z=i%2?-3.63:3.73
    if(z>0&&rand()<.77)continue
    const r=.13+rand()*.34
    b.add(b.ball,i%3?'#669731':'#40732a',x,r*.32,z,r*1.24,r,r)
  }
}
