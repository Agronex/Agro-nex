import {useState} from 'react'
import {ChevronDown,CloudSun,Droplets,ArrowUpRight,CloudRain,Sun,ScanLine,MessagesSquare,Wind,ShieldCheck} from 'lucide-react'
import {crops,topics,weather} from '../data'

export function Forecast({sky}:{sky:number}){
  const today=weather[sky]
  return <div>
    <div className="reading"><today.icon size={36}/><b>{today.temp}°C</b> {today.name}</div>
    <div className="facts"><span><Droplets/>{today.rh}% humidity</span><span><Wind/>{today.wind} km/h</span><span><CloudRain/>{today.rain}% rain</span></div>
    <div className="week">{['Today','Tue','Wed','Thu','Fri'].map((day,i)=>{
      const Icon=[today.icon,CloudRain,CloudRain,CloudSun,Sun][i]
      return <div key={day}>{day}<Icon/>{[today.temp,24,25,27,29][i]}°</div>
    })}</div>
  </div>
}

export function Irrigation({sky}:{sky:number}){
  const [evening,set]=useState(false)
  return <>
    <div className="reading"><Droplets/><b>{evening?53:68}%</b> soil moisture</div>
    <div className="meter"><div style={{width:evening?'53%':'68%'}}/></div>
    <p>{sky===2?'Rain is falling. Pause watering and check drainage after the shower.':evening?'Moisture has fallen since morning. Check the root zone before the scheduled watering.':'The soil is still moist. Check again at 18:00 before watering.'}</p>
    <button className="text-action" onClick={()=>set(!evening)}>{evening?'See morning reading':'Simulate evening check'} <ArrowUpRight/></button>
  </>
}

export function Diagnosis({crop,setCrop}:{crop:number,setCrop:(v:number)=>void}){
  const [,result,score,next]=crops[crop]
  return <>
    <div className="choices">{crops.map(([name],i)=><button key={name} aria-pressed={crop===i} onClick={()=>setCrop(i)}>{name}</button>)}</div>
    <h3><ScanLine/>{result}</h3><div className="mono">{score}% confidence · Sample scan</div>
    <p>{next} Confirm with a local crop adviser before treating.</p>
  </>
}

export function Yield(){
  return <>
    <div className="reading"><b>5.8</b> tonnes / hectare</div>
    <svg className="trend" viewBox="0 0 400 80" aria-label="Rice yield increased from 4.7 to 5.3, dipped to 5.1 and is forecast to reach 5.8 tonnes per hectare" role="img">
      <path d="M7 68 138 38 260 48 393 9V80H7Z" fill="#e2f0cf"/>
      <path d="M7 68 138 38 260 48" stroke="#24754a" fill="none" strokeWidth="3"/>
      <path d="M260 48 393 9" stroke="#24754a" strokeDasharray="6 5" strokeWidth="3"/>
      {[[7,68],[138,38],[260,48],[393,9]].map(([x,y])=><circle key={x} cx={x} cy={y} r="5" fill="#24754a"/>)}
    </svg>
    <div className="mono flex justify-between"><span>2023 · 4.7</span><span>2024 · 5.3</span><span>2025 · 5.1</span><span>Est. · 5.8</span></div>
  </>
}

export function Prices(){
  const [near,set]=useState(0)
  return <>
    <div className="choices">{['Thanjavur','Madurai'].map((v,i)=><button key={v} aria-pressed={i===near} onClick={()=>set(i)}>{v}</button>)}</div>
    <div className="mono my-4">Market · ₹ / quintal</div>
    {['Paddy','Cotton','Sugarcane'].map((v,i)=><div className="price" key={v}><strong>{v}</strong><span>₹{(near?[2320,7110,355]:[2375,7020,350])[i].toLocaleString('en-IN')}</span><span className={near===i?'down':''}>{(near?['+0.7%','−1.1%','+0.3%']:['−0.5%','+1.2%','+0.6%'])[i]}</span></div>)}
  </>
}

export function Assistant(){
  const [active,set]=useState(0)
  return <><div className="question">{topics[active][0]}</div>
    <div className="reply" aria-live="polite"><MessagesSquare size={22}/>{topics[active][1]}</div>
    {topics.map(([q],i)=>i!==active&&<button key={q} className="query" onClick={()=>set(i)}>{q}<ArrowUpRight/></button>)}</>
}

export function Community(){
  return <>{[
    ['Paddy · Water management','How do you check a field after heavy rain?','I walk the bunds first, then mark where water is standing so I can inspect the outlets.'],
    ['Cotton · Scouting','What goes in your crop log?','I take a picture of the same row each week and note when new spots appear.'],
    ['Cane · Harvest','How do you plan transport?','We compare cutting dates with neighbouring farms before booking a truck.']
  ].map(([category,q,a],i)=><details key={q} open={i===0}><summary><small className="mono">{category}</small>{q}<ChevronDown/></summary><p>{a}</p></details>)}</>
}

export function Health({index}:{index:number}){
  const [crop,health,volume]=index===8?['Sugarcane',91,79]:index===7?['Cotton',88,1.9]:['Rice',94,5.8]
  return <><h3><ShieldCheck/>{crop} · {health}% crop health</h3><p>Estimated yield: {volume} tonnes per hectare. Compare this plot with the previous season in the farm overview.</p></>
}
