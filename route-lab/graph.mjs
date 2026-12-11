export const stations = [
  ['cedar','Cedar Hall',82,126,-10,-15,'end'],
  ['garden','Botanic Garden',203,86,0,-15,'middle'],
  ['observatory','Observatory',350,63,0,-15,'middle'],
  ['ridge','Ridge Labs',503,84,0,-15,'middle'],
  ['stadium','Stadium',648,126,11,-15,'start'],
  ['west','West Gate',70,235,0,-16,'middle'],
  ['union','Student Union',212,212,0,-16,'middle'],
  ['library','Central Library',352,198,0,-16,'middle'],
  ['science','Science Quad',500,218,0,-16,'middle'],
  ['east','East Gate',645,221,10,-15,'start'],
  ['art','Arts Arcade',119,344,-10,25,'end'],
  ['market','Market Walk',247,329,0,25,'middle'],
  ['cross','Crossroads',380,312,0,25,'middle'],
  ['foundry','Innovation Hub',538,333,0,25,'middle'],
  ['tech','Tech Park',673,340,0,25,'middle'],
  ['lake','Lake Steps',197,448,0,25,'middle'],
  ['field','South Fields',352,441,0,25,'middle'],
  ['green','Green Residence',505,448,0,25,'middle'],
  ['depot','Shuttle Depot',665,446,0,25,'middle'],
].map(([id,name,x,y,dx,dy,anchor])=>({id,name,x,y,dx,dy,anchor}));
const rawEdges = [
  ['cedar','garden','north',5],['garden','observatory','north',6],['observatory','ridge','north',6],['ridge','stadium','north',6],
  ['west','union','main',6],['union','library','main',6],['library','science','main',6],['science','east','main',6],
  ['art','market','south',5],['market','cross','south',5],['cross','foundry','south',6],['foundry','tech','south',5],
  ['lake','field','green',6],['field','green','green',6],['green','depot','green',6],
  ['cedar','west','link',5],['west','art','link',5],['garden','union','link',5],['union','market','link',5],
  ['observatory','library','link',6],['library','cross','link',5],['ridge','science','link',6],['science','foundry','link',5],
  ['stadium','east','link',4],['east','tech','link',6],['art','lake','link',6],['market','lake','link',5],
  ['cross','field','link',6],['foundry','green','link',5],['tech','depot','link',5],
  ['union','cross','express',7],['library','foundry','express',9],['science','tech','express',9],['cross','green','express',7],
];
export const edges=rawEdges.map(([a,b,line,minutes],i)=>({id:'e'+i,a,b,line,minutes}));
export const graph = {stations,edges};

export function search({stations,edges}, start, goal, {algorithm='astar',closed=new Set()}={}) {
  if (!['astar','dijkstra'].includes(algorithm)) throw new Error('Unknown algorithm');
  const points=new Map(stations.map(s=>[s.id,s]));
  if (!points.has(start)||!points.has(goal)) throw new Error('Unknown station');
  const dist=(a,b)=>Math.hypot(points.get(a).x-points.get(b).x,points.get(a).y-points.get(b).y);
  const adj=new Map(stations.map(s=>[s.id,[]]));
  let scale=Infinity;
  for (const e of edges) {
    if (!points.has(e.a)||!points.has(e.b)||!Number.isFinite(e.minutes)||e.minutes<=0) throw new Error('Invalid graph edge');
    const span=dist(e.a,e.b);
    if(span) scale=Math.min(scale,e.minutes/span);
    if (closed.has(e.id)) continue;
    adj.get(e.a).push([e.b,e]);adj.get(e.b).push([e.a,e]);
  }
  const h = p => algorithm==='astar'&&Number.isFinite(scale)?scale*dist(p,goal):0;
  const g=new Map([[start,0]]), previous=new Map();
  const queue=new Set([start]), settled=new Set(), frames=[];
  while(queue.size){
    const u=[...queue].sort((a,b)=>(g.get(a)+h(a))-(g.get(b)+h(b))||h(a)-h(b)||a.localeCompare(b))[0];
    queue.delete(u);settled.add(u);
    if(u!==goal) for(const [v,e] of adj.get(u)){
      if(settled.has(v)) continue;
      const cost=g.get(u)+e.minutes;
      if(cost < (g.get(v)??Infinity)){g.set(v,cost);previous.set(v,[u,e.id]);queue.add(v);}
    }
    frames.push({current:u,cost:g.get(u),settled:[...settled],frontier:[...queue]});
    if(u===goal) break;
  }
  if(!settled.has(goal)) return {path:[],links:[],minutes:null,visited:settled.size,frames};
  const path=[goal],links=[];
  while(path[0]!==start){
    const [prev,e]=previous.get(path[0]);
    path.unshift(prev);links.unshift(e);
  }
  return {path,links,minutes:g.get(goal),visited:settled.size,frames};
}
