import {Canvas,useFrame,useThree} from '@react-three/fiber'
import {useEffect,useMemo,useRef} from 'react'
import * as T from 'three'
import {buildFarm,dispose} from './farm'
import {type Point} from './geometry'
import {Leaf} from './Leaf'
import {weather} from '../data'

export type SceneProps={
  mode:'hero'|'story'|'sunset',chapter:number,focus:number,sky:number,still:boolean,crop:number,
  ready:()=>void,visible:boolean,onLoss:()=>void
}
const anchors:Point[]=[[3.91,2,-.5],[2.59,.85,1.68],[0,0,0],[-3.54,.34,2.6],[-1,1.33,-2],[-1.44,.8,2.83],[3.55,.5,-1.63],[1,.44,2.27],[-3.4,.66,-1.5]]
// Target, horizontal span, azimuth and elevation.
const overview=[0,.54,0,13.95,.61,.56]
const shots=[
  [3.81,1.23,-.52,5.4,1.14,.32],[2.5,.49,1.7,5.35,.34,.48],[0,2,0,5,0,.27],
  [0,.12,0,13.45,.15,1.28],[1.3,.65,-1.48,4.48,.4,.32],[-.72,1.11,-1.8,6.6,-.15,.34],
  [0,.47,0,13.7,-.55,.41]
]
const worldPoint=new T.Vector3(),target=new T.Vector3(),tint=new T.Color()
function Farm(props:SceneProps){
  const {mode,focus,chapter,sky,still,crop,onLoss}=props
  const {gl,camera,setDpr,invalidate}=useThree()
  const small=useRef(innerWidth<760).current
  const f=useMemo(()=>buildFarm(small),[small])
  const light=useRef<T.DirectionalLight>(null),hemi=useRef<T.HemisphereLight>(null)
  const pose=useRef([...overview])
  const pointer=useRef([0,0]),frames=useRef(0),slow=useRef(0)
  const offset=useRef(0)
  const story=mode==='story',leaf=story&&chapter===2
  const markers=useRef<HTMLElement[]>([])
  const bars=useRef<T.Group>(null)
  useEffect(()=>{
    const move=(e:PointerEvent)=>{if(e.pointerType==='mouse')pointer.current=[e.clientX/innerWidth-.5,e.clientY/innerHeight-.5]}
    window.addEventListener('pointermove',move)
    gl.domElement.addEventListener('webglcontextlost',onLoss)
    return ()=>{
      dispose(f.farm)
      window.removeEventListener('pointermove',move)
      gl.domElement.removeEventListener('webglcontextlost',onLoss)
    }
  },[f,gl,onLoss])
  useEffect(()=>{
    markers.current=Array.from(document.querySelectorAll<HTMLElement>('[data-pin]'))
    invalidate()
  },[mode,focus,still,props.visible,sky,chapter,invalidate])
  // A paused scene may get just one frame after resize, before React rerenders.
  useFrame(({size},delta)=>{
    const dt=Math.min(delta,.075),k=still||!frames.current?1:1-Math.exp(-dt*5.3)
    if(!still) f.time.value+=dt
    const t=f.time.value
    const preset=weather[sky],sun=light.current!,ambient=hemi.current!
    sun.intensity+=(preset.power-sun.intensity)*k
    sun.color.lerp(tint.set(preset.sun),k)
    sun.position.y+=((sky===3?4:10)-sun.position.y)*k
    ambient.intensity+=(preset.ambient-ambient.intensity)*k
    ambient.color.lerp(tint.set(sky===3?'#ffe0b3':sky===4?'#99b8ff':'#f4fbff'),k)
    f.waterMat.color.lerp(tint.set(preset.water),k)
    f.glass.emissive.lerp(tint.set(sky>=3?'#ffb442':'#000000'),k)
    f.hub.rotation.z=.21-t*.41;f.cups.rotation.y=t*2
    f.drone.position.set(-2.83+Math.sin(t*.39)*.87,2.55+.1*Math.cos(1.42*t),1.2+Math.cos(t*.39)*.35)
    f.drone.rotation.z=Math.cos(t*.39)*-.064
    f.propellers.forEach((p,i)=>p.rotation.y=t*(i%2?-33:33))
    f.scan.position.y=-1.14;f.scan.scale.set(.68+Math.sin(t*2)*.2,1.91,.65)
    f.glints.position.z=2.14+Math.sin(t*1.42)*.09
    f.car.position.x=3.88*Math.sin(t*.135+.27)
    f.shade.position.x=f.car.position.x;f.shade.scale.set(1.62,1,1.08)
    f.flow.position.x=-2.99-(t*.66)%.43;f.flow.visible=sky!==2
    f.wheels.forEach(({wheel,r})=>wheel.rotation.z=-f.car.position.x/r)
    f.clouds.forEach(({g,mat},i)=>{
      const alpha=i<2?.68:sky===1||sky===2?.86:0
      mat.opacity+=(alpha-mat.opacity)*k
      g.visible=mat.opacity>.01
      g.children[0].castShadow=mat.opacity>.36
      g.position.set([-4.75,2,3.6,-.2,-3.4][i]+Math.sin(t*.18+i)*.39,[2.78,2.68,3.16,3.46,3.6][i],[-2.6,-3.5,.8,-1.3,.6][i])
      g.scale.setScalar(i<2?.69:1.23)
    })
    f.rain.material.opacity+=((sky===2?.56:0)-f.rain.material.opacity)*k
    f.rain.visible=f.rain.material.opacity>.01
    if(f.rain.visible){
      for(let i=1;i<f.rainPos.length;i+=6){
        f.rainPos[i]=(f.rainPos[i]+4-(still?0:dt*3.6))%4
        f.rainPos[i+3]=f.rainPos[i]-.172
      }
      f.rain.geometry.attributes.position.needsUpdate=true
    }
    f.spray.visible=sky!==2
    for(let i=0;i<f.drops.length;i+=3){
      const v=(i*.013+t*.93)%1,a=i*1.619+t*.74
      f.drops[i]=(i%2?-3.1:2.59)+Math.cos(a)*v*1.12
      f.drops[i+1]=.87+1.37*v-2.02*v*v
      f.drops[i+2]=1.68+Math.sin(a)*v
    }
    f.spray.geometry.attributes.position.needsUpdate=true
    if(bars.current)bars.current.scale.y+=(1-bars.current.scale.y)*k
    const shot=story?shots[chapter]:mode==='sunset'?[0,.78,0,13.3,.35,.33]:focus<0?overview:
      focus===2?[...f.drone.position.toArray(),6,.63,.46]:[...anchors[focus],focus===4?6:5.7,.62,.48]
    const p=pose.current
    shot.forEach((v,i)=>{p[i]+=(v-p[i])*k})
    const [,y,,span,az,el]=p
    const a=az+(still||story?0:pointer.current[0]*.093+Math.sin(t*.2)*.021)
    const e=el+(still||story?0:pointer.current[1]*.05)
    const cam=camera as T.OrthographicCamera
    cam.zoom=Math.min(size.width/span,size.height/(span*(story&&chapter===3?.79:leaf?.9:.745)))
    target.set(p[0],y,p[2])
    // Leave space for the reading below the selected machine on compact screens.
    const inspecting=mode==='hero'&&focus>=0
    offset.current+=((inspecting?1:0)-offset.current)*k
    const dx=offset.current*(size.width>=600?.22:0)*size.width/cam.zoom
    const dy=offset.current*(size.width>=600?.17:.28)*size.height/cam.zoom
    target.x+=Math.cos(a)*dx+Math.sin(a)*Math.sin(e)*dy
    target.z+=-Math.sin(a)*dx+Math.cos(a)*Math.sin(e)*dy
    target.y-=Math.cos(e)*dy
    cam.position.set(Math.sin(a)*Math.cos(e),Math.sin(e),Math.cos(a)*Math.cos(e)).multiplyScalar(24).add(target)
    cam.lookAt(target);cam.updateProjectionMatrix();cam.updateMatrixWorld()
    if(mode==='hero'&&focus<0){
      const occupied:number[][]=[]
      for(const marker of markers.current){
        const id=Number(marker.dataset.pin)
        if(id===2)worldPoint.copy(f.drone.position)
        else worldPoint.set(...anchors[id])
        worldPoint.project(cam)
        const x=(worldPoint.x+1)*size.width*.5,y=(1-worldPoint.y)*size.height*.5
        marker.style.transform=`translate3d(${x}px,${y}px,0)`
        const label=marker.children.length===2?marker.firstElementChild as HTMLElement:null
        if(!label)continue
        const w=innerWidth<=510?116:151,h=innerWidth<=510?47:56
        const left=T.MathUtils.clamp(x+(id===0?8:-w*.92),4,size.width-w-4)
        const top=T.MathUtils.clamp(y+(id===5?size.height*.207:-h-size.height*.154),4,size.height-h-4)
        const clash=occupied.some(([l,t])=>Math.abs(left-l)<w+8&&Math.abs(top-t)<h+8)
        label.style.visibility=clash?'hidden':'visible'
        if(clash)continue
        occupied.push([left,top])
        label.style.transform=`translate(${left-x}px,${top-y}px)`
        const dx=left+w*.5-x,dy=top+h*.5-y
        marker.style.setProperty('--len',`${Math.hypot(dx,dy)}px`)
        marker.style.setProperty('--rot',`${Math.atan2(dy,dx)}rad`)
      }
    }
    if(++frames.current===1) props.ready()
    if(!still&&frames.current>18&&frames.current<110&&delta>.042&&++slow.current===17)setDpr(small?1:.9)
  })
  return <>
    <hemisphereLight ref={hemi} color="#f4fbff" groundColor="#dac5a5" intensity={1.85}/>
    <directionalLight ref={light} castShadow position={[-5,10,5]} intensity={2.25}
      shadow-mapSize-width={small?768:1536} shadow-mapSize-height={small?768:1536}
      shadow-camera-left={-7} shadow-camera-right={7} shadow-camera-bottom={-7} shadow-camera-top={7}
      shadow-normalBias={.023} shadow-bias={-.00023}/>
    <group visible={!leaf}>
      <primitive object={f.farm}/>
      <mesh rotation-x={-Math.PI/2} position={[.12,-1.36,.08]}>
        <planeGeometry args={[13.2,10.5]}/>
        <shaderMaterial transparent depthWrite={false}
          vertexShader="varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }"
          fragmentShader="varying vec2 vUv; void main(){ gl_FragColor=vec4(.15,.21,.1,.48*(1.-smoothstep(.03,.5,length(vUv-.5)))); }"/>
      </mesh>
      {story&&chapter===3&&<group ref={bars} scale-y={.01}>
        {[4.7,5.3,5.1,5.8].map((v,i)=><mesh key={i} position={[-2.5+i*1.45,v*.22,.32]}><boxGeometry args={[.65,v*.44,.61]}/><meshStandardMaterial color={i===3?'#f5dc73':'#d2ff94'}/></mesh>)}
      </group>}
    </group>
    {leaf&&<Leaf crop={crop} still={still}/>}
  </>
}

export default function Scene(props:SceneProps){
  return <Canvas orthographic shadows="soft" resize={{scroll:false,debounce:0}} camera={{near:.1,far:70,position:[8,10,13]}}
    dpr={[1,innerWidth<760?1.5:1.65]} gl={{antialias:true,alpha:true,powerPreference:'high-performance',toneMapping:T.NoToneMapping}}
    frameloop={!props.visible?'never':props.still?'demand':'always'}>
    <Farm {...props}/>
  </Canvas>
}
