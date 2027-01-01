import {Sun, Cloud, CloudRain, Sunset, Moon, CloudSun, ScanLine, Droplets, Wheat, TrendingUp, MessagesSquare, Sprout, Users} from 'lucide-react'

export const weather = [
  {name:'Sunny',icon:Sun,temp:28,rh:64,wind:12,rain:10,sky:'#e4f1db',sun:'#fff2d3',power:2.25,ambient:1.85,water:'#55baba'},
  {name:'Cloudy',icon:Cloud,temp:26,rh:74,wind:16,rain:45,sky:'#cddce3',sun:'#e8f2ff',power:.9,ambient:2.1,water:'#609baf'},
  {name:'Rainy',icon:CloudRain,temp:24,rh:91,wind:19,rain:90,sky:'#a7c0ca',sun:'#c9def7',power:.58,ambient:1.8,water:'#41778b'},
  {name:'Sunset',icon:Sunset,temp:25,rh:69,wind:9,rain:10,sky:'#ffc583',sun:'#ffad59',power:3.2,ambient:1.15,water:'#d99b72'},
  {name:'Night',icon:Moon,temp:21,rh:80,wind:5,rain:20,sky:'#466280',sun:'#a9caff',power:.85,ambient:.42,water:'#23476a'},
]
export const features = [
  ['Weather Intelligence','Know what tomorrow brings.','A shower can change the day’s work. Check the five-day outlook before sending a crew into the field.',CloudSun],
  ['Smart Irrigation','Every drop counts.','A dry surface can hide damp roots. Compare soil moisture with the forecast before starting the pump.',Droplets],
  ['AI Crop Diagnosis','Detect early. Protect your harvest.','Choose a crop to see how a leaf scan flags possible disease and suggests what to check next.',ScanLine],
  ['Yield Prediction','Plan your harvest with confidence.','Compare this season’s rice estimate with earlier harvests to plan storage and transport.',Wheat],
  ['Market Prices','Make informed selling decisions.','Compare reported crop prices at markets across Tamil Nadu before you arrange transport.',TrendingUp],
  ['AI Farming Assistant','Your farming questions, answered.','Try a sample question, or sign in to ask about your own growing conditions.',MessagesSquare],
  ['Farmer Community','Grow together.','Compare field notes with growers facing similar conditions. Open a discussion to read their replies.',Users],
  ['Crop Monitoring','','',Sprout],
] as const
export const ids = ['weather','irrigation','diagnosis','yield','market','assistant','community']
export const crops = [
  ['Rice','Possible leaf blast',92,'Look for pale centres and brown margins on nearby leaves.'],
  ['Sugarcane','Possible rust',86,'Check the underside of older leaves for raised orange spots.'],
  ['Cotton','Possible leaf spot',88,'Photograph several leaves and check whether the spots are spreading.']
] as const
export const topics = [
  ['Should I irrigate today?', 'Soil moisture is at 68%. Check the root zone again this evening before running the pump.'],
  ['Why are the leaves spotted?', 'The rice scan flagged possible blast. Compare the marks on fresh leaves with a local crop adviser.'],
  ['How much storage will I need?', 'At 5.8 tonnes per hectare, a two-hectare rice field would need space for about 11.6 tonnes.']
]
