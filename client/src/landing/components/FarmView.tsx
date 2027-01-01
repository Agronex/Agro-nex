import {Component,lazy,Suspense,useCallback,useLayoutEffect,useRef,useState,type ReactNode} from 'react'
import {RotateCcw,Sprout,ArrowUpRight} from 'lucide-react'
import {weather} from '../data'
import {Diagnosis,Forecast,Health,Irrigation} from './FieldNotes'

const Scene=lazy(()=>import('../scenes/Scene'))
const names=['Weather station','Irrigation','AI drone','Field 01 · Rice','Farmhouse','Soil sensor','Rice · Harvest','Cotton','Sugarcane']
class Boundary extends Component<{children:ReactNode,fail:()=>void},{lost:boolean}>{
  state={lost:false}
  static getDerivedStateFromError(){return {lost:true}}
  componentDidCatch(){this.props.fail()}
  render(){return this.state.lost?null:this.props.children}
}
type Props={sky:number,chapter:number,focus:number,setFocus:(n:number)=>void,still:boolean,crop:number,setCrop:(n:number)=>void}
export function FarmView({sky,chapter,focus,setFocus,still,crop,setCrop}:Props){
  const layer=useRef<HTMLDivElement>(null)
  const [mode,change]=useState<'hero'|'story'|'sunset'>('hero')
  const [visible,show]=useState(true)
  const [loaded,setLoaded]=useState(false)
  const [lost,setLost]=useState(false)
  const fail=useCallback(()=>setLost(true),[])
  const ready=useCallback(()=>setLoaded(true),[])
  useLayoutEffect(()=>{
    const slots=['hero','story','sunset'].map(v=>document.getElementById(v+'-view')!)
    const el=layer.current!
    function place(){
      const rects=slots.map(s=>s.getBoundingClientRect())
      const scores=rects.map(r=>Math.min(innerHeight,r.bottom)-Math.max(0,r.top))
      const index=scores.indexOf(Math.max(...scores))
      slots.forEach((s,i)=>{
        s.classList.toggle('standby',i!==index&&scores[i]>0)
      })
      show(scores[index]>0&&!document.hidden)
      if(scores[index]<=0)return
      const r=rects[index]
      change((['hero','story','sunset'] as const)[index])
      Object.assign(el.style,{width:r.width+'px',height:r.height+'px',transform:`translate3d(${r.left}px,${r.top+scrollY}px,0)`})
    }
    const ro=new ResizeObserver(place)
    slots.forEach(s=>ro.observe(s))
    ro.observe(document.body)
    place()
    window.addEventListener('scroll',place,{passive:true})
    document.addEventListener('visibilitychange',place)
    return ()=>{ro.disconnect();window.removeEventListener('scroll',place);document.removeEventListener('visibilitychange',place)}
  },[])
  const current=mode==='hero'?sky:mode==='sunset'?3:chapter===0?2:chapter===6?3:0
  const w=weather[current]
  const texts=[`${w.temp}°C · ${w.name}`,'Watering schedule','Scanning crops','Crop health: 94%','Open dashboard','Moisture: 68%']
  const pick=(i:number)=>{if(i===4)document.getElementById('dashboard')?.scrollIntoView();else setFocus(i)}
  return <div className={'farm-layer '+mode+(focus>=0&&mode==='hero'?' focused':'')+(lost?' fallback':'')} ref={layer}
    style={{visibility:visible?'visible':'hidden'}} data-ready={loaded||lost}>
    <div className="sky" style={{backgroundColor:w.sky}}/>
    {lost?<img src="/farm.webp" alt="Model farm with three crops, a farmhouse and monitoring equipment"/>:
      <Boundary fail={fail}><Suspense fallback={null}><Scene {...{mode,chapter,focus,still,crop,visible,ready,sky:current,onLoss:fail}}/></Suspense></Boundary>}
    {!loaded&&!lost&&<div role="status" className="loading"><Sprout/>Growing the demo farm…</div>}
    {mode==='hero'&&<div className="instruments" style={{visibility:loaded||lost?'inherit':'hidden'}}>
      {focus<0?<>{[0,2,5,1,3,4,6,7,8].map(i=><div key={i} className={'pin pin'+i} data-pin={i}>
        {[0,2,5].includes(i)?<button className="label" onClick={()=>pick(i)}><small>{names[i]}</small>{texts[i]}</button>:null}
        <button className="target" aria-label={'Inspect '+names[i]} title={names[i]} onClick={()=>pick(i)} />
      </div>)}</>:<div className="inspection" aria-live="polite">
        <div className="flex items-center justify-between gap-2"><strong>{names[focus]}</strong><button className="reset" onClick={()=>setFocus(-1)}><RotateCcw size={15}/> Reset view</button></div>
        <div className="mono mb-3">Demo data</div>
        {focus===0?<Forecast sky={sky}/>:focus===1||focus===5?<Irrigation sky={sky}/>:focus===2?<Diagnosis crop={crop} setCrop={setCrop}/>:<Health index={focus}/>}
        <a className="text-action" href={focus===2?'#diagnosis':focus===0?'#weather':[1,5].includes(focus)?'#irrigation':'#yield'} onClick={()=>setFocus(-1)}>Explore feature <ArrowUpRight/></a>
      </div>}
    </div>}
    {lost&&<small className="lost">Still preview · WebGL unavailable</small>}
  </div>
}
