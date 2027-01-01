import {useState} from 'react'
import {ArrowUpRight, Bell, CloudSun, Droplets, Sprout, Gauge, Camera, Check, ChevronRight} from 'lucide-react'
import {features,ids} from '../data'
import {Assistant,Community,Diagnosis,Forecast,Irrigation,Prices,Yield} from './FieldNotes'

const destinations=['weather','weather','disease-detection','yield-prediction','market-prices','assistant','community']
export function Stories({chapter,crop,setCrop,signIn}:{chapter:number,crop:number,setCrop:(v:number)=>void,signIn:(view:string)=>void}){
  const panels=[<Forecast sky={2}/>,<Irrigation sky={0}/>,<Diagnosis crop={crop} setCrop={setCrop}/>,<Yield/>,<Prices/>,<Assistant/>,<Community/>]
  return <section id="features" aria-label="Explore features" className="story wrap">
    <div className="sticky-view">
      <div id="story-view" className="slot"/>
      <nav className="chapters" aria-label="Farm chapters">{ids.map((id,i)=><a href={'#'+id} key={id} aria-label={features[i][0]} aria-current={i===chapter?'step':undefined}>0{i+1}</a>)}</nav>
    </div>
    <div className="pages">{ids.map((id,i)=>{
      const [name,title,body,Icon]=features[i]
      return <article id={id} key={id}>
        <div className="kicker"><Icon/> 0{i+1} / {name}</div>
        <h2>{title}</h2><p>{body}</p>
        <div className="paper"><div className="mono sample">Demo data</div>{panels[i]}</div>
        <button className="text-action mt-3 self-start" onClick={()=>signIn(destinations[i])}>Sign in to use {name} <ArrowUpRight/></button>
      </article>
    })}</div>
  </section>
}

export function Dashboard({signIn}:{signIn:(view:string)=>void}){
  const [tab,set]=useState(0)
  return <section id="dashboard">
    <div className="wrap">
      <h2>Your entire farm.<br/><span>One intelligent dashboard.</span></h2>
      <div className="console">
        <div className="console-head"><strong className="flex items-center gap-2"><img loading="lazy" width="24" height="24" src="/mark.svg" alt=""/>AgroNex</strong><div className="mono">Demo data</div></div>
        <div className="tabs">{['Overview','Weather','Market','Assistant'].map((name,i)=><button key={name} aria-pressed={tab===i} onClick={()=>set(i)}>{name}</button>)}</div>
        {tab===0?<div className="overview">
          <div className="metrics">
            {([[CloudSun,'Temperature','28°C'],[Droplets,'Humidity','64%'],[Sprout,'Active crops','3'],[Gauge,'Crop health','94%']] as const).map(([Icon,name,value])=><div key={name}><Icon/>{name}<b data-counter={value}>{value}</b></div>)}
          </div>
          <div className="dash-grid">
            <div><h3>Rice yield forecast</h3><Yield/></div>
            <div><h3>Today’s recommendations</h3>
              <p><Droplets/>Check soil moisture at 18:00.</p><p><Camera/>Review the rice scan for possible blast.</p>
              <button className="text-action" onClick={()=>set(3)}>Ask the assistant <ChevronRight/></button>
            </div>
          </div>
          <div className="notice"><Bell size={18}/> Recent activity · Paddy fell 0.5% to ₹2,375 per quintal.<button onClick={()=>set(2)}>View market <ArrowUpRight/></button></div>
        </div>:<div className="tab-content">{[null,<Forecast sky={0}/>,<Prices/>,<Assistant/>][tab]}</div>}
        <button className="text-action mx-auto" onClick={()=>signIn(['dashboard','weather','market-prices','assistant'][tab])}>Sign in to open {['your dashboard','weather','market prices','the assistant'][tab]} <ArrowUpRight/></button>
      </div>
    </div>
  </section>
}

export function How(){
  return <section id="how" className="wrap">
    <div className="kicker"><Check/>How it works</div><h2>From setup to your next field visit.</h2>
    <div className="steps">
      <svg viewBox="0 0 1000 150" preserveAspectRatio="none" aria-hidden="true"><path d="M135 85 C270 -35 380 163 500 85 S741 2 860 85" stroke="currentColor" fill="none" strokeDasharray="5 7" strokeWidth="2"/></svg>
      {[
        ['Set up your farm','Add your location and crop details.'],
        ['Receive intelligent insights','Understand weather, irrigation and crop conditions.'],
        ['Make informed decisions','Plan your farming activities using personalized insights.']
      ].map(([title,body],i)=><div key={title}><img loading="lazy" src={`/step${i}.webp`} alt="" width="360" height="256"/><div className="mono">0{i+1}</div><h3>{title}</h3><p>{body}</p></div>)}
    </div>
  </section>
}
