import * as T from 'three'
import {Batch,land,pi,planting,randomSource,trees,type Point} from './geometry'

const white='#f7f4e4',dark='#213634',steel='#a7b8b5',wood='#b58047',red='#bf4725'
function group(parent:T.Group,x=0,y=0,z=0){
  const g=new T.Group();g.position.set(x,y,z);parent.add(g);return g
}

function groundShading(parent:T.Group){
  // Bake soft occlusion underneath buildings, tree canopies, pipes and fence posts.
  const canvas=document.createElement('canvas')
  canvas.width=800;canvas.height=640
  const c=canvas.getContext('2d')!
  c.scale(80,80);c.translate(5,4)
  const spot=(x:number,z:number,rx:number,rz:number,alpha:number)=>{
    c.save();c.translate(x,z);c.scale(rx,rz)
    const shade=c.createRadialGradient(0,0,0,0,0,1)
    shade.addColorStop(0,`rgba(25,27,7,${alpha})`);shade.addColorStop(1,'rgba(27,32,10,0)')
    c.fillStyle=shade;c.fillRect(-1,-1,2,2);c.restore()
  }
  spot(-.97,-2.13,1.84,1.51,.89);spot(.44,-1.36,.84,.87,.7);spot(1.37,-2.35,1.34,1.78,.9)
  spot(-2.66,-2.72,.6,.6,.62);spot(3.91,-.5,.37,.43,.68)
  spot(3,1.68,.97,.57,.49);spot(3.5,3.54,.84,.42,.54)
  for(const x of [-4.4,4.5])for(const z of [-3.22,.84,3.36])spot(x,z,.72,.72,.73)
  for(let i=0;i<9;i++){spot(i-4,-3.54,1,.67,.59);spot(i-4,3.68,.85,.16,.45)}
  const ao=new T.Mesh(new T.PlaneGeometry(9.95,7.95),new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true,depthWrite:false}))
  ao.rotation.x=-pi/2;ao.position.y=.069;parent.add(ao)
  const moving=new Batch()
  moving.add(moving.ball,'#28391e',0,0,0,1,.01,1)
  const shadow=group(parent,0,.072,0)
  moving.finish(shadow,false,new T.MeshBasicMaterial({transparent:true,opacity:.21,depthWrite:false}))
  return shadow
}

function buildings(b:Batch,parent:T.Group){
  const windows=new Batch()
  function house(x:number,z:number,w:number,h:number,d:number,shed=false){
    b.part(shed?'#a83721':'#f4e8c9',x,h/2,z,w,h,d)
    const front=z+d/2
    b.box('#816750',x,.06,z,w+.08,.12,d+.08)
    for(let i=0;i<10;i++){
      b.box(shed?'#ac412a':'#f9edd3',x,h+i*.044,z,w*(1-i/10),.054,d)
      if(shed) b.box('#822e1d',x+w/2,.48,z-d/2+i*d/10,.035,.9,.035)
    }
    const angle=Math.atan(.48/(w/2))
    for(const sign of [-1,1]){
      const cx=x+sign*w/4
      b.box(shed?'#465b5b':red,cx,h+.22,z,w/2+.27,.09,d+.26,0,0,-sign*angle)
      for(let i=0;i<16;i++)b.box(shed?'#668184':i%2?'#d9562c':'#e07340',cx,h+.28,z-d/2-.09+i*(d+.18)/15,w/2+.25,.037,.046,0,0,-sign*angle)
      b.box(white,cx,h+.22,front+.14,w/2+.31,.081,.053,0,0,-sign*angle)
      b.box(white,x+sign*(w/2-.04),h/2,front,.09,h,.077)
    }
    b.box(shed?steel:'#b03f24',x,h+.51,z,.11,.09,d+.31)
    b.box(white,x,h,front+.03,w,.08,.08)
    b.box(white,x,.34,front+.026,shed?.92:.46,.71,.08)
    b.box(shed?'#74341e':'#265649',x,.31,front+.08,shed?.81:.36,.62,.06)
    if(shed)for(const s of [-1,1]) b.box(white,x,.32,front+.12,.94,.035,.04,0,0,s*.65)
    else {
      b.box('#915438',x+.52,h+.36,z-.22,.21,.71,.21)
      b.box('#673f29',x+.52,h+.72,z-.22,.28,.08,.28)
      b.box('#ae4325',x,.81,front+.16,.84,.07,.52,.18)
      for(const s of [-1,1]) {
        b.box(white,x+s*.36,.39,front+.34,.05,.78,.05)
        for(const side of [false,true]){
          const wx=side?x+w/2+.012:x+s*.57,wz=side?z+s*.36:front+.04
          windows.box('#ffffff',wx,.52,wz,side?.04:.32,.369,side?.32:.04)
          b.box(white,wx+.024,.52,wz+.025,side?.04:.026,.37,side?.026:.04)
          b.box(white,wx,.35,wz,side?.11:.42,.05,side?.42:.11)
        }
      }
    }
    b.add(b.tube,dark,x,h+.18,front+.038,.19,.07,.19,pi/2)
  }
  house(-.97,-2.13,1.82,1.05,1.62)
  house(1.37,-2.52,1.38,.82,1.45,true)
  const glass=new T.MeshStandardMaterial({color:'#49727a'})
  windows.finish(parent,false,glass)
  // Ribbed tank on a braced steel platform.
  for(const s of [-1,1]){
    for(const t of [-1,1]) b.box(dark,.44+s*.245,.41,-1.36+t*.245,.049,.82,.049)
    b.box(steel,.44,.39,-1.1,.039,.92,.04,0,0,s*.54)
  }
  b.add(b.tube,'#c2d5d1',.44,1.19,-1.36,.78,.79,.78)
  for(let i=0;i<6;i++)b.add(b.tube,'#789597',.44,.82+i*.15,-1.36,.8,.028,.8)
  b.add(b.cone,steel,.44,1.67,-1.36,.81,.18,.81)
  for(let i=0;i<3;i++){
    const x=1.15+i*.39
    b.box(wood,x,.14,-1.22,.35,.28,.39)
    for(let k=0;k<3;k++) b.box('#e6b16c',x,.05+k*.097,-1.01,.37,.06,.04)
    for(let k=0;k<9;k++) b.add(b.ball,k%3?'#ed9827':'#db5526',x-.115+k%3*.11,.29,-1.32+Math.floor(k/3)*.11,.126,.115,.125)
  }
  for(let i=0;i<3;i++){
    const x=2.45+i*.59
    b.box(steel,x,.24,-3.21,.06,.48,.07)
    b.box(white,x,.52,-3.21,.58,.054,.76,.36)
    for(let k=0;k<4;k++)b.box('#27496a',x,.54+.121-k*.064,-3.19-.26+k*.17,.55,.034,.167,.36)
  }
  return glass
}

function equipment(parent:T.Group,b:Batch){
  // Wind turbine with swept blades and a separate hub.
  b.add(b.cone,white,-2.66,1.48,-2.72,.245,2.96,.245)
  b.part(white,-2.66,2.99,-2.74,.29,.32,.6)
  const hub=group(parent,-2.66,2.99,-2.42),rotor=new Batch()
  rotor.add(rotor.ball,white,0,0,0,.31,.31,.32)
  const profile=new T.Shape()
  profile.moveTo(-.036,0);profile.lineTo(-.095,.37);profile.quadraticCurveTo(-.1,.55,.015,1.39)
  profile.quadraticCurveTo(.09,1.45,.084,1.27);profile.lineTo(.086,.39);profile.lineTo(.04,0)
  const blade=new T.ExtrudeGeometry(profile,{depth:.035,bevelEnabled:false})
  for(let i=0;i<3;i++)rotor.add(blade,white,0,0,0,1,1,1,0,0,i*pi*2/3)
  rotor.finish(hub)
  // A weather mast with radiation shield, rain gauge and cup anemometer.
  const x=3.91,z=-.5
  b.add(b.tube,steel,x,1,z,.071,2,.071)
  for(let i=0;i<5;i++)b.add(b.tube,white,x,1+i*.052,z,.24,.031,.24)
  b.box(dark,x,1.61,z,.86,.05,.07)
  b.add(b.tube,white,x-.39,1.72,z,.21,.23,.21)
  b.part('#384c51',x+.34,1.69,z,.31,.055,.29,.3)
  const cups=group(parent,x,2,z),an=new Batch()
  for(let i=0;i<3;i++){
    const a=i*2*pi/3,dx=.25*Math.cos(a),dz=.25*Math.sin(a)
    an.rod(dark,[0,0,0],[dx,0,dz],.03)
    an.add(an.ball,white,dx,0,dz,.14,.14,.14)
  }
  an.finish(cups)
  const drone=group(parent),u=new Batch(),propellers:T.Group[]=[]
  u.part(white,0,0,0,.48,.22,.36)
  u.part(dark,0,-.09,0,.43,.12,.33)
  u.add(u.ball,dark,0,-.21,.08,.19,.2,.19)
  u.add(u.tube,'#5fcce2',0,-.21,.17,.1,.05,.1,pi/2)
  for(const s of [-1,1]){
    u.rod(dark,[s*.14,0,0],[s*.22,-.29,0],.037)
    u.box(dark,s*.22,-.29,0,.05,.033,.35)
    for(const k of [-1,1]){
      const px=.42*s,pz=.31*k
      u.rod(dark,[0,0,0],[px,.04,pz],.077)
      u.add(u.tube,white,px,.067,pz,.125,.14,.125)
      const prop=group(drone,px,.16,pz),p=new Batch()
      p.add(p.ball,dark,0,0,0,.56,.029,.073);p.finish(prop,false);propellers.push(prop)
    }
  }
  u.finish(drone)
  const scan=new T.Mesh(new T.ConeGeometry(.86,1,22,1,true),new T.MeshBasicMaterial({transparent:true,opacity:.09,color:'#96ffd6',depthWrite:false,side:T.DoubleSide}))
  drone.add(scan)
  return {drone,propellers,cups,hub,scan}
}

function tractor(parent:T.Group){
  const car=group(parent),b=new Batch(),wheels:{wheel:T.Group,r:number}[]=[]
  b.part(dark,0,.24,0,1.01,.17,.43)
  b.part('#e65024',.24,.45,0,.67,.34,.49)
  b.box(dark,.574,.43,0,.032,.25,.37)
  for(let i=0;i<5;i++)b.box(steel,.595,.34+i*.038,0,.016,.012,.35)
  b.part('#466b71',-.22,.68,0,.46,.55,.43)
  b.part('#ed5926',-.22,.984,0,.59,.083,.6)
  b.add(b.tube,dark,.23,.75,-.17,.055,.39,.055)
  for(const s of [-1,1]){
    b.box('#e74921',-.31,.632,.29*s,.58,.065,.225)
    b.box(white,.583,.54,s*.184,.056,.068,.075)
    for(const a of [-1,1]){
      b.box(dark,-.22+.223*a,.69,s*.225,.04,.58,.046)
      const r=a<0?.303:.207,wheel=group(car,a<0?-.314:.396,r+.063,.318*s),w=new Batch()
      w.add(w.tube,'#212626',0,0,0,r*1.92,.178,r*1.92,pi/2)
      w.add(w.tube,'#f4cb71',0,0,0,r*1.07,.198,r*1.07,pi/2)
      w.add(w.tube,'#b84323',0,0,0,r*.64,.205,r*.64,pi/2)
      for(let i=0;i<15;i++){
        const o=i*2*pi/15
        w.box('#303534',Math.sin(o)*r*.95,Math.cos(o)*r*.95,0,r*.25,.046,.196,0,0,-o)
      }
      w.finish(wheel);wheels.push({wheel,r})
    }
  }
  b.finish(car)
  return {car,wheels}
}

export function buildFarm(small:boolean){
  const farm=new T.Group(),b=new Batch(),rand=randomSource(364),time={value:0}
  land(farm,rand);planting(farm,b,rand,small,time);trees(b,rand,small)
  const shade=groundShading(farm),glass=buildings(b,farm),machine=equipment(farm,b),vehicle=tractor(farm)
  b.box('#deb877',0,.025,0,10,.055,.96)
  b.box('#e1bb7b',-.48,.03,1.42,.52,.065,5.14)
  b.box('#cfab70',.14,.02,-1,3.94,.05,1.18)
  for(const s of [-1,1])b.box('#c79f63',0,.055,.29*s,9.96,.006,.118)
  for(let i=0;i<(small?270:650);i++){
    const a=rand(),face=rand()>.5,stone=.022+rand()**3*.11
    const pos:Point=a<.36?[rand()*9.9-4.95,.056,rand()*.94-.47]:face?[rand()*9.36-4.68,-.14-rand()*.9,4.02]:[5.025,-.14-rand()*.9,rand()*7.3-3.65]
    b.add(b.pebble,a<.36?'#c29963':['#64402b','#c09467','#a57851'][i%3],...pos,stone*1.5,stone*.7,stone,0,rand()*pi)
  }
  for(const [x,z,n] of [[-4.58,3.67,7],[-.03,3.67,5],[2.1,-.51,4],[-4.66,-.51,5]]){
    for(let i=0;i<=n;i++) b.box(wood,x+i*.53,.204,z,.078,.41,.078)
    for(const y of [.15,.31])b.box('#e5bc80',x+n*.265,y,z+.05,n*.54,.067,.047)
  }
  // Pond, recirculation pipe and two sprinkler heads.
  const waterMat=new T.MeshStandardMaterial({roughness:.2,color:'#55baba'})
  waterMat.onBeforeCompile=s=>{
    s.uniforms.uTime=time
    s.fragmentShader='uniform float uTime;\n'+s.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    vec2 ripple=vViewPosition.xy;
    float waves=sin(43.*ripple.y+uTime*2.+sin(ripple.x*12.+uTime))*.5+.5;
    diffuseColor.rgb+=vec3(.13,.19,.18)*pow(waves,9.)*(.6+.4*sin(ripple.x*23.+uTime));`)
  }
  const pond=new Batch()
  pond.part(white,3.65,.056,2.16,1.87,.08,2.48)
  pond.box(white,3.63,.05,3.63,.43,.07,.73)
  pond.finish(farm,false,waterMat)
  for(let i=0;i<48;i++){
    const a=rand()*pi*2
    b.add(b.pebble,['#a7a178','#787960','#c2bb8e'][i%3],3.65+Math.sin(a)*.96,.103,2.16+Math.cos(a)*1.27,.14+rand()*.25,.24,.28,0,a)
  }
  const glints=group(farm,3.65,.101,2.14),light=new Batch()
  for(let i=0;i<21;i++) light.box('#b9f5ef',rand()*1.2-.6,0,rand()*1.92-.96,.08+rand()*.29,.008,.025)
  light.finish(glints,false)
  b.rod(steel,[-3.1,.12,.6],[3.73,.12,.6],.092)
  b.rod(steel,[3.72,.12,.6],[3.72,.12,1.31],.092)
  const drops=new Float32Array((small?90:250)*3)
  const spray=new T.Points(new T.BufferGeometry(),new T.PointsMaterial({color:'#c5f8ff',size:small?1.7:2.3,sizeAttenuation:false,transparent:true,opacity:.82}))
  spray.geometry.setAttribute('position',new T.BufferAttribute(drops,3));spray.frustumCulled=false;farm.add(spray)
  for(const x of [2.59,-3.1]){
    b.rod(steel,[x,.12,.6],[x,.12,1.68],.083)
    b.add(b.tube,dark,x,.448,1.68,.063,.78,.063)
    b.add(b.tube,'#ebba3f',x,.84,1.68,.17,.115,.17)
  }
  b.box(dark,-1.44,.39,2.83,.043,.78,.043)
  b.part(white,-1.44,.78,2.83,.26,.23,.14)
  b.box('#289e67',-1.44,.79,2.91,.14,.075,.026)
  b.finish(farm)
  const clouds=Array.from({length:5},()=>{
    const g=group(farm),c=new Batch()
    for(let j=0;j<8;j++)c.add(c.ball,'#ffffff',rand()*1.46-.73,rand()*.25,rand()*.41,.65+rand()*.5,.42+rand()*.54,.84)
    const mat=new T.MeshLambertMaterial({transparent:true,depthWrite:false})
    c.finish(g,false,mat)
    return {g,mat}
  })
  const rainPos=new Float32Array((small?200:550)*6)
  for(let i=0;i<rainPos.length;i+=6){
    rainPos[i]=rand()*9.9-4.95;rainPos[i+3]=rainPos[i]-.026
    rainPos[i+2]=rainPos[i+5]=rand()*7.9-3.95
    rainPos[i+1]=rand()*4
  }
  const rain=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({transparent:true,opacity:0,color:'#e6faff',depthWrite:false}))
  rain.geometry.setAttribute('position',new T.BufferAttribute(rainPos,3));rain.frustumCulled=false;farm.add(rain)
  const flow=group(farm,0,.17,.61),streams=new Batch()
  for(let i=0;i<14;i++) streams.box('#80e4fa',i*.43,.004,0,.19,.025,.042)
  streams.finish(flow,false)
  return {farm,shade,flow,glass,time,waterMat,glints,clouds,rain,rainPos,drops,spray,...machine,...vehicle}
}

export function dispose(root:T.Object3D){
  const resources=new Set<{dispose:()=>void}>()
  root.traverse(o=>{
    if(o instanceof T.Mesh||o instanceof T.Line||o instanceof T.Points){
      resources.add(o.geometry);resources.add(o.material)
      if(o.material.map)resources.add(o.material.map)
      if(o instanceof T.InstancedMesh) resources.add(o)
    }
  })
  resources.forEach(r=>r.dispose())
}
