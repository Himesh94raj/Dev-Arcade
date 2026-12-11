import test from 'node:test';
import assert from 'node:assert/strict';
import {graph,search} from './graph.mjs';
const valid=(result,from,to,closed)=>{
  assert.equal(result.frames.length,result.visited);
  assert.equal(new Set(result.frames.map(f=>f.current)).size,result.visited);
  if(result.minutes===null){assert.deepEqual(result.path,[]);return;}
  assert.equal(result.path[0],from); assert.equal(result.path.at(-1),to);
  assert.equal(result.links.length,result.path.length-1);
  let cost=0;
  result.links.forEach((id,i)=>{
    assert.ok(!closed.has(id));
    const e=graph.edges.find(edge=>edge.id===id);
    assert.deepEqual(new Set([e.a,e.b]),new Set(result.path.slice(i,i+2)));
    cost+=e.minutes;
  });
  assert.equal(cost,result.minutes);
};
test('A* and Dijkstra agree on all ordered station pairs across three closure scenarios',()=>{
  for(const closed of [new Set(),new Set(['e4','e5','e6']),new Set(['e9','e17','e32'])]){
    for(const {id:from} of graph.stations) for(const {id:to} of graph.stations){
      const a=search(graph,from,to,{closed,algorithm:'astar'});
      const b=search(graph,from,to,{closed,algorithm:'dijkstra'});
      assert.equal(a.minutes,b.minutes);valid(a,from,to,closed);valid(b,from,to,closed);
    }
  }
});
test('blocked links can disconnect a station',()=>{
  const closed=new Set(graph.edges.filter(e=>e.a==='west'||e.b==='west').map(e=>e.id));
  for(const algorithm of ['astar','dijkstra']){
    const r=search(graph,'west','east',{algorithm,closed});
    assert.equal(r.minutes,null);assert.equal(r.visited,1);assert.deepEqual(r.path,[]);
  }
});
test('common route, start=destination, and invalid inputs',()=>{
  for(const algorithm of ['astar','dijkstra']){
    assert.equal(search(graph,'west','east',{algorithm}).minutes,24);
    const r=search(graph,'west','west',{algorithm});
    assert.equal(r.minutes,0);assert.deepEqual(r.path,['west']);
  }
  assert.throws(()=>search(graph,'absent','east'));assert.throws(()=>search(graph,'west','east',{algorithm:'greedy'}));
});
