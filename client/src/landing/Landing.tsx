import {useEffect,useLayoutEffect,useState} from 'react'
import Brand from '../components/Brand'
import './styles.css'
import {motion,useReducedMotion} from 'framer-motion'
import {gsap} from 'gsap'
import {ScrollTrigger} from 'gsap/ScrollTrigger'
import {ArrowDown,ArrowUp,ArrowUpRight,Menu,Pause,Play,X} from 'lucide-react'
import {features,ids,weather} from './data'
import {FarmView} from './components/FarmView'
import {Dashboard,How,Stories} from './components/Sections'

gsap.registerPlugin(ScrollTrigger)
const links=[['home','Home'],['features','Features'],['how','How It Works'],['assistant','AI Assistant'],['about','About']]
function Logo(){return <a className="brand" href="#home"><Brand/></a>}
function LinkList({active='',close}:{active?:string,close?:()=>void}){
  return links.map(([id,label])=><a key={id} href={'#'+id} aria-current={id===active?'location':undefined} onClick={close}>{label}
    {id===active&&<motion.span layoutId="indicator" transition={{duration:.24}}/>}</a>)
}
export default function Landing({signIn,register}:{signIn:(view?:string)=>void,register:()=>void}){
  const [sky,setSky]=useState(0),[focus,setFocus]=useState(-1),[chapter,setChapter]=useState(0),[crop,setCrop]=useState(0)
  const [active,setActive]=useState('home'),[menu,setMenu]=useState(false)
  const [paused,pause]=useState(false),reduce=useReducedMotion(),still=paused||!!reduce
  useLayoutEffect(()=>{
    const ctx=gsap.context(()=>{
      if(!reduce){
        gsap.from('.headline span',{yPercent:106,duration:.86,stagger:.11,ease:'power4.out'})
        gsap.from('.underline path',{strokeDashoffset:1,duration:.85,delay:.66,ease:'power2.out'})
        gsap.from('.console',{rotationX:13,scale:.92,transformPerspective:1100,scrollTrigger:{trigger:'#dashboard',start:'top 85%',end:'top 12%',scrub:.4}})
        gsap.from('.steps path',{strokeDashoffset:240,scrollTrigger:{trigger:'#how',start:'top 85%',end:'center center',scrub:true}})
        gsap.utils.toArray<HTMLElement>('[data-counter]').forEach(el=>{
          const val=el.dataset.counter!,n=parseInt(val)
          const obj={value:n*.68}
          gsap.to(obj,{value:n,duration:1,onUpdate(){el.textContent=Math.round(obj.value)+val.slice(String(n).length)},scrollTrigger:{trigger:el,start:'top 93%',once:true}})
        })
      }
    })
    const header=document.querySelector('header')!,progress=document.querySelector<HTMLElement>('.progress')!
    const sections=['home','features','dashboard','how','about'].map(id=>document.getElementById(id)!)
    const pages=ids.map(id=>document.getElementById(id)!)
    function update(){
      let id='home',i=0
      sections.forEach(s=>{if(s.getBoundingClientRect().top<innerHeight*.45)id=s.id})
      pages.forEach((p,j)=>{if(p.getBoundingClientRect().top<innerHeight*(innerWidth<900?.64:.48))i=j})
      setActive(id==='dashboard'?'features':id==='features'&&i===5?'assistant':id)
      setChapter(i)
      header.classList.toggle('raised',scrollY>20)
      progress.style.transform=`scaleX(${scrollY/Math.max(1,document.body.scrollHeight-innerHeight)})`
    }
    update()
    addEventListener('scroll',update,{passive:true})
    addEventListener('resize',update)
    return ()=>{ctx.revert();removeEventListener('scroll',update);removeEventListener('resize',update)}
  },[reduce])
  useEffect(()=>{
    function key(e:KeyboardEvent){
      if(e.key==='Escape'){
        if(menu) document.querySelector<HTMLButtonElement>('.bar .menu')?.focus()
        setMenu(false);setFocus(-1)
      }
    }
    function magnet(e:PointerEvent){
      const button=(e.target as HTMLElement).closest<HTMLElement>('.primary')
      if(!button||e.pointerType!=='mouse'||reduce)return
      const r=button.getBoundingClientRect()
      button.style.translate=`${(e.clientX-r.left-r.width/2)*.044}px ${(e.clientY-r.top-r.height/2)*.1}px`
      button.onpointerleave=()=>{button.style.translate=''}
    }
    addEventListener('keydown',key);addEventListener('pointermove',magnet)
    return ()=>{removeEventListener('keydown',key);removeEventListener('pointermove',magnet)}
  },[reduce,menu])
  return <div className={`landing ${still?'rest':''}`}>
    <a href="#main" className="skip">Skip to content</a>
    <header>
      <div className="wrap bar"><Logo/>
        <nav className={menu?'open':''} id="navigation" aria-label="Main"><LinkList active={active} close={()=>setMenu(false)}/><button onClick={()=>signIn()}>Sign In</button></nav>
        <div className="flex items-center"><button className="login" onClick={()=>signIn()}>Sign In</button>
          <button className="primary" onClick={register}>Get Started <ArrowUpRight/></button>
          <button className="menu" aria-expanded={menu} aria-controls="navigation" aria-label={menu?'Close menu':'Open menu'} onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button>
        </div>
      </div>
      <div className="progress"/>
    </header>
    <main id="main">
      <section id="home" data-enter className="hero">
        <div className="wrap hero-grid">
          <div className="intro">
            <div className="kicker"><i/> AI-powered smart agriculture</div>
            <h1>{['Smarter farming.','Healthier crops.','Better harvests.'].map(line=><span className="headline" key={line}><span>{line} </span></span>)}
              <svg className="underline" viewBox="0 0 520 28" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" strokeDasharray="1" d="M5 21Q192 -5 510 13Q445 10 367 16" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round"/></svg>
            </h1>
            <p>From weather forecasts to crop disease detection, AgroNex brings your farm's essential insights together in one place.</p>
            <div className="actions"><a className="primary" href="#features">Explore AgroNex <ArrowUpRight/></a>
              <button className="secondary" onClick={()=>{setFocus(2);if(innerWidth<900)document.getElementById('hero-view')?.scrollIntoView({block:'center'})}}><Play size={15} fill="currentColor"/>View Interactive Demo</button>
            </div>
          </div>
          <div className="model">
            <div id="hero-view" className={'slot'+(focus>=0?' zoom':'')}/>
            <div className="weather-controls">
              <div className="weather" role="group" aria-label="Demo weather">{weather.map(({icon:Icon,name},i)=>
                <button aria-label={name} key={name} title={name} onClick={()=>setSky(i)} aria-pressed={sky===i}><Icon/>{sky===i&&<span>{name}</span>}</button>)}</div>
              {!reduce&&<button className="pause" aria-label={paused?'Resume animations':'Pause animations'} onClick={()=>pause(!paused)}>{paused?<Play/>:<Pause/>}</button>}
            </div>
          </div>
          <div className="hero-bottom mono"><a href="#features"><ArrowDown/>Scroll to explore</a><span>Interactive farm <em>/</em> Demo data</span></div>
        </div>
        <FarmView {...{sky,chapter,focus,setFocus,crop,setCrop,still}}/>
      </section>
      <div className="ticker"><div>{[0,1].map(k=><div key={k} aria-hidden={k===1}>{features.map(([name,,,Icon])=><span key={name}><Icon/>{name}</span>)}</div>)}</div></div>
      <Stories {...{chapter,crop,setCrop,signIn}}/>
      <Dashboard signIn={signIn}/>
      <How/>
      <section id="about">
        <svg className="hills" aria-hidden="true" viewBox="0 0 1440 480" preserveAspectRatio="none">
          <path fill="#efa55a" d="M0 331Q240 321 420 257T841 252Q1023 278 1188 162T1440 90V480H0Z"/>
          <path fill="#c57b44" d="M0 345Q125 294 322 308T820 319Q1100 298 1220 231T1440 189V480H0Z"/>
          <path fill="#9b6336" d="M0 382Q224 301 564 377T1068 367Q1230 300 1440 306V480H0Z"/>
        </svg>
        <div className="wrap end"><div><h2>The future of farming<br/> starts with you.</h2><p>Discover how AgroNex can help you make more informed decisions throughout every growing season.</p><button className="primary" onClick={register}>Get Started with AgroNex <ArrowUpRight/></button></div>
          <div className="slot" id="sunset-view"/>
        </div>
      </section>
    </main>
    <footer>
      <div className="wrap">
        <div className="foot"><div><Logo/><p>AI-powered farm tools for checking crop health, planning irrigation and tracking harvests.</p></div>
          <nav aria-label="Product"><strong>Product</strong><LinkList/></nav>
          <nav aria-label="Feature links"><strong>Features</strong>{ids.map((id,i)=><a href={'#'+id} key={id}>{features[i][0]}</a>)}</nav>
        </div>
        <div className="legal"><span>© {new Date().getFullYear()} AgroNex</span><a href="#home">Back to top <ArrowUp/></a></div>
      </div>
    </footer>
  </div>
}
