import {useMemo,useEffect,useRef} from 'react'
import {useFrame} from '@react-three/fiber'
import * as T from 'three'
import {randomSource} from './geometry'

export function Leaf({crop,still}:{crop:number,still:boolean}){
  const line=useRef<T.Mesh>(null)
  const {map,geometry}=useMemo(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=512;canvas.height=1024
    const c=canvas.getContext('2d')!,rand=randomSource(99)
    const green=c.createLinearGradient(0,0,512,0)
    green.addColorStop(0,'#99bf43');green.addColorStop(.45,'#376b19')
    green.addColorStop(.51,'#9ab340');green.addColorStop(.55,'#558526');green.addColorStop(1,'#77a435')
    c.fillStyle=green;c.fillRect(0,0,512,1024)
    for(let i=0;i<12000;i++){
      c.fillStyle=i%2?'#0e3e1218':'#d5e95223'
      c.fillRect(rand()*512,rand()*1024,rand()*3,rand()*26)
    }
    c.strokeStyle='#e4f4925a'
    for(let i=0;i<90;i++){
      c.lineWidth=i%4?1:3
      c.beginPath();c.moveTo(256,i*13);c.quadraticCurveTo(256,i*13-13,i%2?0:512,i*13-152);c.stroke()
    }
    for(const [x,y] of [[153,318],[327,620],[350,642],[147,801]]){
      const r=22+crop*7
      c.fillStyle='#c6be49';c.beginPath();c.ellipse(x,y,r,r*1.52,.18,0,7);c.fill()
      c.fillStyle=['#813617','#b95512','#6b3024'][crop]
      c.beginPath();c.ellipse(x,y,r*.67,r*1.33,.18,0,7);c.fill()
      c.strokeStyle='#f3ffba';c.lineWidth=3;c.beginPath();c.arc(x,y,r*2,0,7);c.stroke()
    }
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace
    const geometry=new T.PlaneGeometry(1,1,32,60),p=geometry.attributes.position
    for(let i=0;i<p.count;i++){
      const x=p.getX(i)*2,y=p.getY(i),w=Math.pow(Math.max(0,Math.cos(y*Math.PI)),crop===2?.52:.8)
      p.setXYZ(i,x*w*(crop===2?1.19:.72)+y*y*.68,y*3.85,.16*Math.abs(x)*w-.97*y*y+.046*Math.sin(y*21)*x)
    }
    geometry.computeVertexNormals()
    return {map,geometry}
  },[crop])
  useEffect(()=>()=>{map.dispose();geometry.dispose()},[map,geometry])
  useFrame(({clock})=>{if(line.current)line.current.position.y=still?0:Math.sin(clock.elapsedTime*1.65)*1.58})
  return <group position={[0,2,0]} rotation={[-.28,0,-.47]}>
    <mesh geometry={geometry}><meshStandardMaterial map={map} side={T.DoubleSide}/></mesh>
    <mesh position={[0,0,.23]} ref={line}><planeGeometry args={[2.83,.025]}/><meshBasicMaterial color="#cbff8b"/></mesh>
  </group>
}
