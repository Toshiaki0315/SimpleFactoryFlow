const C=require('../src/core.js');
const T=C.NODE_TYPES,cap=n=>1/(n.spawnInterval||n.processInterval);
// 毎interval秒に1手だけ打つ機械的プレイヤー
function run(stageId,seed,think,style){const s=C.createInitialState({stageId,seed});let k=0;
 while((s.phase==='PLAYING'||s.phase==='UPGRADE')&&s.elapsedSeconds<3600){
  if(s.phase==='UPGRADE'){const ids=s.pendingUpgrades.map(u=>u.id);const pr=style==='conv'?['conveyor_stock']:['process_boost','conveyor_stock'];
    C.applyUpgrade(s,s.conveyorStock<35?'conveyor_stock':pr.find(p=>ids.includes(p)));continue;}
  C.step(s,1/30);k-=1/30;if(think===Infinity||k>0)continue;k=think;
  const act=s.connections.filter(c=>!c.draining);
  const o=id=>act.filter(c=>c.fromId===id),i=id=>act.filter(c=>c.toId===id);
  let best=null;
  for(const a of s.nodes)for(const b of s.nodes){const v=C.validateConnection(s,a.id,b.id);if(!v.ok||v.resume)continue;
   const oa=o(a.id).length,ib=i(b.id).length,q=a.outputQueue.length;let sc;
   if(oa===0)sc=1000-(b.maxCap?C.getNodeInventoryCount(b)*20:0); else if(q>=3&&C.getNodeInventoryCount(b)<b.maxCap-2)sc=500+q*10-ib*60; else if(ib===0&&q>=1)sc=300; else continue;
   sc-=v.cost*4;if(!best||sc>best.sc)best={sc,a,b};}
  if(best){C.addConnection(s,best.a.id,best.b.id);continue;}
  // 資源不足で未接続ノードがあれば、送り元の分岐が最多の長いラインを外す
  const orphan=s.nodes.some(n=>n.type!==T.SHIPPING&&!o(n.id).length&&n.outputQueue.length>0);
  if(orphan){const c=act.filter(c=>o(c.fromId).length>1).sort((x,y)=>y.cost-x.cost)[0];if(c)C.removeConnection(s,c.id);}
 }
 return s;}
const med=a=>a.sort((x,y)=>x-y)[a.length>>1];
const N=+process.argv[2]||60;
for(const st of C.STAGES)for(const [name,th,sty] of [['放置',Infinity,'conv'],['6秒1手',6,'conv'],['3秒1手',3,'mix'],['1.5秒1手',1.5,'mix']]){
 const R=[];for(let i=0;i<N;i++)R.push(run(st.id,1000+i*7331,th,sty));const cl=R.filter(s=>s.phase==='CLEAR');
 console.log(st.id,name,'クリア率',Math.round(cl.length/N*100)+'%','中央クリア秒',cl.length?Math.round(med(cl.map(s=>s.elapsedSeconds))):'-','最大クリア秒',cl.length?Math.round(Math.max(...cl.map(s=>s.elapsedSeconds))):'-','失敗時出荷中央',R.length>cl.length?med(R.filter(s=>s.phase!=='CLEAR').map(s=>s.shippedCount)):'-','未決着',R.filter(s=>s.phase==='PLAYING').length,'出現順の種類',new Set(R.map(s=>s.nodes.slice(5).map(n=>n.type[0]+n.type[1]).join(''))).size);}
