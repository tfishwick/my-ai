import{Edit}from'./edit.jsx';import{Glyph}from'./glyph.jsx';import{chanSize,chanFlow,chanFull}from'./chantext.js';import React,{useMemo,useRef,useState,useEffect}from'react'
export const key=s=>s.f+'|'+s.t;const pkg=f=>f.slice(0,f.lastIndexOf('/')),KW=/(\/\/.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)|\b(func|return|if|else|for|range|switch|case|default|select|go|defer|var|const|type|struct|chan|map|nil|true|false|import|export|private|this|new|void|undefined|break|continue)\b/g
export const paint=l=>{const o=[];let at=0;for(const m of l.matchAll(KW)){if(m.index>at)o.push(l.slice(at,m.index));o.push(<span key={m.index} className={m[1]?'cm':m[2]?'st':'kw'}>{m[0]}</span>);at=m.index+m[0].length}o.push(l.slice(at));return o}
// The steps to show inside a function, with steps of hidden kinds replaced by what they call.
export const former=on=>{
 const kept=(s,from)=>on[s.k]?[{s,enter:on.api&&from&&pkg(from)!==pkg(s.f)?pkg(s.f):''}]:forms(s)
 // The steps a function reaches, with those inside a loop grouped under it.
 const forms=s=>{const out=[];s.kids.forEach(c=>{let to=out;const ks=kept(c,s.f);if(!ks.length)return;if(on.loop)(s.loops||[]).forEach((l,n)=>{if(c.on<l.at||c.on>l.end)return;let g=to.find(x=>x.loop===l);if(!g)to.push(g={loop:l,n,fn:s,items:[]});to=g.items});to.push(...ks)});return out}
 return{kept,forms}}
// One line per call, indented by call depth. An open step shows its code, with each nested call under the line that makes it.
const lines=(p,on,shut,open,edit)=>{const R=[]
 const{kept,forms}=former(on)
 const shown=l=>l.flatMap(k=>k.loop?[k.loop,...shown(k.items)]:[])
 const step=(node,d,path)=>{if(node.loop){const{loop,fn,n,items}=node,id=key(fn)+'~'+n,closed=shut.has(id);R.push({type:'loop',id,key:key(fn),fn,loop,d,kids:items.length,closed,path});if(!closed)items.forEach(k=>step(k,d+1,[...path,id]));return}
  const{s,enter}=node,id=key(s),kids=forms(s),closed=shut.has(id),more=on.loop?(s.loops?.length||0)-shown(kids).length:0;R.push({type:'step',id,s,d,enter,more,kids:kids.length,closed,path});if(closed)return
  const pipe=(c,d,path)=>R.push({type:'chan',id:id+'^'+c.where,key:id,fn:s,c,d,path}),pipes=on.chan?s.chans||[]:[]
  const sub=[...path,id];if(!open.has(id)||edit.has(id))pipes.forEach(c=>pipe(c,d+1,sub));if(!open.has(id)){kids.forEach(k=>step(k,d+1,sub));return}
  if(edit.has(id)){R.push({type:'edit',id:id+'#edit',key:id,s,d:d+1,path:sub,at:edit.get(id)});kids.forEach(k=>step(k,d+1,sub));return}
  const L=s.src.split('\n'),at=new Map,rest=[];s.kids.forEach(c=>kept(c,s.f).forEach(k=>!(c.on>=0)?rest.push(k):at.set(c.on,[...(at.get(c.on)||[]),k])))
  L.forEach((l,i)=>{R.push({type:'code',at:s.kids.filter(c=>c.on===i),lp:on.loop&&(s.loops||[]).some(x=>i>=x.at&&i<=x.end),top:on.loop&&(s.loops||[]).some(x=>i===x.at),id:id+'#'+i,key:id,i,n:s.line+i,l,d:d+1,path:sub});pipes.filter(c=>c.at===i).forEach(c=>pipe(c,d+2,sub));(at.get(i)||[]).forEach(k=>step(k,d+2,sub))});pipes.filter(c=>c.at===null).forEach(c=>pipe(c,d+1,sub));rest.forEach(k=>step(k,d+1,sub))}
 p.items.forEach((i,n)=>{if(i.b){if(on[i.b])R.push({type:'wire',id:'w'+n,i,d:0,path:[]});return}
  const kids=i.steps.flatMap(s=>kept(s,''));if(!kids.length)return;const id='p'+n,closed=shut.has(id);R.push({type:'program',id,i,d:0,closed,kids:kids.length,path:[]});if(!closed)kids.forEach(k=>step(k,1,[id]))})
 return R}
export function Tree({clip,hot,light,onLine,path,on,mode,sel,pick,save,tab,ask,chat,help}){const[edit,setEdit]=useState(new Map),start=(k,i)=>setEdit(m=>new Map(m).set(k,i)),stop=k=>setEdit(m=>{const n=new Map(m);n.delete(k);return n});const[shut,setShut]=useState(new Set),[open,setOpen]=useState(new Set),[cur,setCur]=useState(null),box=useRef(),mine=useRef(false)
 const R=useMemo(()=>lines(path,on,shut,open,edit),[path,on,shut,open,edit]),flip=(set,id)=>R.some(r=>r.type==='edit'&&(r.key===id||r.path.includes(id)))||set(o=>{const n=new Set(o);n.has(id)?n.delete(id):n.add(id);return n})
 const rows=R.filter(r=>r.type!=='wire'&&r.type!=='edit'),own=r=>r.type==='code'||r.type==='loop'||r.type==='chan'?r.key:r.id,now=rows.find(r=>r.id===cur)||rows.find(r=>r.id===cur?.split('#')[0])||rows.find(r=>r.id===sel)||rows[0],trail=new Set([...(now?.path||[])])
 useEffect(()=>onLine(now&&(now.type==='code'||now.type==='loop'||(now.type==='chan'&&now.c.at!==null))?{key:own(now),i:now.type==='code'?now.i:now.type==='chan'?now.c.at:now.loop.at}:null),[now?.id])
 const pend=useRef(''),[find,setFind]=useState(null),term=useRef(''),field=useRef(),[miss,setMiss]=useState(false)
 const focus=()=>requestAnimationFrame(()=>{const e=box.current?.querySelector('[tabindex="0"]');e?.focus({preventScroll:true});e?.scrollIntoView({block:'nearest'})})
 useEffect(()=>{if(sel&&!mine.current){setCur(sel);requestAnimationFrame(()=>box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:'center'}))}mine.current=false},[sel])
 useEffect(()=>{if(document.activeElement===document.body||document.activeElement?.closest('nav'))focus()},[])
 const go=r=>{if(!r)return;setCur(r.id);if(r.type!=='program'&&own(r)!==sel){mine.current=true;pick(own(r))}focus()}
 const begin=(k,i)=>{setOpen(o=>new Set(o).add(k));setShut(o=>{const n=new Set(o);n.delete(k);return n});start(k,i)}
 const[done,setDone]=useState(null),copy=r=>{const text=r.type==='program'?r.i.cmd:r.type==='code'?r.l.trim():r.type==='chan'?r.c.where:r.type==='loop'?r.fn.f+':'+(r.fn.line+r.loop.at):r.s.f+':'+r.s.line;if(!text)return;clip(text).then(()=>setDone('Copied: '+text),()=>setDone('Could not copy.'))}
 useEffect(()=>{if(!done)return;const t=setTimeout(()=>setDone(null),2500);return()=>clearTimeout(t)},[done])
 const words=r=>r.type==='code'?r.l:r.type==='chan'?'chan '+(r.c.as||r.c.name)+' '+chanFlow(r.c):r.type==='loop'?r.loop.head+' '+r.loop.say:r.type==='step'?r.s.c+' '+r.s.t:r.type==='program'?(r.i.cmd||'')+' '+r.i.p:''
 const seek=dir=>{const q=term.current;if(!q)return;const cs=q!==q.toLowerCase(),all=lines(path,on,new Set,open,edit).filter(r=>r.type!=='wire'&&r.type!=='edit'),i=all.findIndex(r=>r.id===now?.id),n=all.length
  for(let k=1;k<=n;k++){const r=all[(i+dir*k+n*2)%n],w=words(r);if((cs?w:w.toLowerCase()).includes(q)){setMiss(false);setShut(o=>new Set([...o].filter(x=>!r.path.includes(x))));go(r);return}}setMiss(true);focus()}
 const folds=()=>new Set(lines(path,on,new Set,new Set,new Map).filter(r=>r.kids&&(r.type==='step'||r.type==='loop')).map(r=>r.id))
 const keys=e=>{if(e.target.closest('.edit,.find')||e.metaKey||e.altKey)return;const i=rows.indexOf(now),r=now;if(!r)return
  const m=/^(\d*)(.*)$/.exec(pend.current),count=+m[1]||1,k=e.key,to=n=>go(rows[Math.max(0,Math.min(rows.length-1,n))]);let c=m[2]+k;pend.current=''
  if(['Shift','Control'].includes(k)){pend.current=m[0];return}
  if(e.ctrlKey){const half=Math.max(1,Math.floor(box.current.clientHeight/52));if(k==='d')to(i+half);else if(k==='u')to(i-half);else return;e.preventDefault();return}
  if(!m[2]&&(/[1-9]/.test(k)||(k==='0'&&m[1]))){pend.current=m[1]+k;e.preventDefault();return}
  if(!m[2]&&(k==='g'||k==='z')){pend.current=m[0]+k;e.preventDefault();return}
  if(c==='gt'||c==='gT'){tab(c==='gt'?1:-1);e.preventDefault();return}
  const up=()=>go(rows.find(x=>x.id===(r.type==='code'?r.key:r.path.at(-1)))),fold=()=>r.kids&&!r.closed?flip(setShut,r.id):up(),unfold=()=>{if(r.closed)flip(setShut,r.id);else to(i+1)}
  const acts={j:()=>to(i+count),ArrowDown:()=>to(i+count),k:()=>to(i-count),ArrowUp:()=>to(i-count),h:fold,ArrowLeft:fold,l:unfold,ArrowRight:unfold,gg:()=>to(m[1]?count-1:0),Home:()=>to(0),G:()=>to(rows.length-1),End:()=>to(rows.length-1),
   '}':()=>go(rows.slice(i+1).find(x=>x.type==='program')||rows.at(-1)),'{':()=>go(rows.slice(0,i).findLast(x=>x.type==='program')||rows[0]),
   za:()=>r.kids&&flip(setShut,r.id),zc:fold,zo:()=>r.closed&&flip(setShut,r.id),zM:()=>{if(!edit.size){setOpen(new Set);setShut(folds());setCur(own(r))}},zR:()=>setShut(new Set),
   Enter:()=>r.type==='code'?begin(r.key,r.i):r.type==='step'?flip(setOpen,r.id):flip(setShut,r.id),i:()=>r.type==='code'?begin(r.key,r.i):r.type==='loop'?begin(r.key,r.loop.at):r.type==='chan'?(r.c.at!==null&&begin(r.key,r.c.at)):r.type==='step'&&begin(r.id,0),
   '/':()=>{setMiss(false);setFind('');requestAnimationFrame(()=>field.current?.focus())},n:()=>seek(1),N:()=>seek(-1),a:ask,x:chat,Y:()=>document.querySelector('.copy.trace')?.click(),b:()=>light('blocking'),w:()=>light('writes'),o:()=>light('handoffs'),'?':help,y:()=>copy(r)}
  acts[' ']=acts.Enter;if(acts[c]){acts[c]();e.preventDefault();if(!['/','a','?','i'].includes(c)&&!(c==='Enter'&&r.type==='code'))focus()}}
 const tone=r=>{if(!hot||r.type==='program')return'';const m=r.type==='step'?r.s.hl[hot]:r.type==='loop'?r.loop.hl[hot]:r.type==='chan'?(hot==='blocking'&&r.c.full==='waits'?'via':''):r.type==='code'?(r.at.some(c=>c.hl[hot]&&(hot==='handoffs'||c.l!=='handoff'))?'via':''):'';return m?' hot '+m:' cool'}
 const guides=r=>Array.from({length:r.d},(_,i)=><i key={i} className={'guide'+(r.path[i]?.includes('~')?' lp':'')+(trail.has(r.path[i])&&i===trail.size-1?' lit':'')}/>)
 return<div className="code"><div className="ed" role="tree" aria-label="Calls" ref={box} onKeyDown={keys}>{R.map(r=>{
  if(r.type==='wire')return<div key={r.id} className={'ln wire'+tone(r)} role="none"><span className="no"/><span className="fold"/><span className="tx" style={{color:`var(--${r.i.b})`}}>{r.i.how}<small>{r.i.what}</small></span></div>
  if(r.type==='edit')return<Edit key={r.id} row={r} save={save} done={()=>{stop(r.key);setCur(r.key+'#'+r.at);focus()}}/>
  if(r.type==='code')return<div key={r.id} className={'ln src'+tone(r)+(r===now?' now':'')} role="treeitem" aria-level={r.d+1} tabIndex={r===now?0:-1} title="Click to edit" onClick={()=>{if(!getSelection().toString())start(r.key,r.i)}}><span className="no">{r.n}</span><span className={'fold'+(r.lp?' lp':'')}>{r.top&&<Glyph k="loop"/>}</span>{guides(r)}<code className="tx">{paint(r.l)}</code></div>
  if(r.type==='chan'){const c=r.c,full=chanFull(c);return<div key={r.id} role="treeitem" aria-level={r.d+1} tabIndex={r===now?0:-1} className={'ln call chan'+tone(r)+(r===now?' now':'')} title={c.where} onClick={()=>go(r)}><span className="no">{c.at===null?'':r.fn.line+c.at}</span><span className="fold"/>{guides(r)}
   <span className="tx"><Glyph k="chan"/>{mode!=='plain'?<code>chan {c.as||c.name}</code>:<span>Channel of {c.type==='struct{}'?'signals':c.type}</span>}<span className="say">{chanSize(c)}{c.type==='struct{}'?', a signal':''}</span><span className="say">{chanFlow(c)}</span>{full&&<span className={c.full==='waits'?'wait':'say'}>{full}</span>}</span></div>}
  if(r.type==='loop'){const l=r.loop,w=l.waits,sel1=l.head==='for'&&w.length,code=sel1?'for select':l.head;return<div key={r.id} role="treeitem" aria-level={r.d+1} aria-expanded={!r.closed} tabIndex={r===now?0:-1} className={'ln call loop'+tone(r)+(r===now?' now':'')} onClick={()=>go(r)} onDoubleClick={()=>flip(setShut,r.id)}>
   <span className="no">{r.fn.line+l.at}</span><span className="fold"><button tabIndex={-1} aria-label={(r.closed?'Unfold ':'Fold ')+'loop'} onClick={e=>{e.stopPropagation();flip(setShut,r.id)}}>{r.closed?'›':'⌄'}</button></span>{guides(r)}
   <span className="tx"><Glyph k="loop"/>{mode!=='plain'&&<code title={sel1?'Waits for '+w.join(', '):undefined}>{code}{sel1?<small> {w.slice(0,3).join(', ')}{w.length>3?` and ${w.length-3} more`:''}</small>:null}</code>}{mode!=='code'&&<span className={mode==='both'?'say':''}>{l.say||'Repeats'}</span>}{l.held.length>0&&<span className="wait">can be held up by {[...new Set(l.held)].join(', ')}</span>}</span></div>}
  const s=r.s,on1=r.type==='step'&&r.id===sel;return<div key={r.id} role="treeitem" aria-level={r.d+1} aria-selected={on1} aria-expanded={r.kids?!r.closed:undefined} tabIndex={r===now?0:-1} className={'ln '+(s?'call':'program')+tone(r)+(r===now?' now':'')+(s?.changed?' chg':'')+(s?.missing?' gone':'')} onClick={()=>go(r)} onDoubleClick={()=>s?flip(setOpen,r.id):flip(setShut,r.id)}>
   <span className="no">{s?.line}</span><span className="fold">{r.kids>0&&<button tabIndex={-1} aria-label={(r.closed?'Unfold ':'Fold ')+(s?.c||r.i.p)} onClick={e=>{e.stopPropagation();flip(setShut,r.id)}}>{r.closed?'›':'⌄'}</button>}</span>{guides(r)}
   {s?<span className="tx"><Glyph k={s.k} l={s.l}/>{r.enter&&<span className="en">{r.enter.split('/').pop()}/</span>}{mode!=='plain'&&<code>{/^[\w.]+$/.test(s.c)?s.c+'()':s.c}</code>}{mode!=='code'&&<span className={mode==='both'?'say':''}>{s.t}</span>}{s.l!=='call'&&<span className="how">{s.l}</span>}{r.more>0&&<span className="how lpt">{r.more===1?'1 loop inside':r.more+' loops inside'}</span>}{s.w&&<span className={s.w.startsWith('never')?'say':'wait'}>{s.w}</span>}{(s.missing||s.changed)&&<span className="ok">{s.missing?'gone':s.isNew?'new':'changed'}</span>}</span>
    :<span className="tx">{r.i.cmd&&mode!=='plain'?<><span className="ps" aria-hidden="true">$</span><code className="cmd">{r.i.cmd}</code>{mode==='both'&&<small>{r.i.p}{r.i.by?', '+r.i.by:''}</small>}</>:<><b>{r.i.p}</b>{r.i.by&&!r.i.cmd&&<small>{r.i.by}</small>}</>}<small>{r.i.home}</small></span>}
   {!s&&r.i.cmd&&<button className="peek" tabIndex={-1} onClick={e=>{e.stopPropagation();go(r);copy(r)}}>Copy</button>}{s&&<button className="peek" tabIndex={-1} disabled={edit.has(r.id)} aria-pressed={open.has(r.id)} onClick={e=>{e.stopPropagation();go(r);flip(setOpen,r.id)}}>{open.has(r.id)?'Hide code':'Show code'}</button>}</div>})}</div>
  {find!==null?<form className="find" onSubmit={e=>{e.preventDefault();e.stopPropagation();term.current=find;setFind(null);seek(1)}}><label>/<input ref={field} aria-label="Find in this path" value={find} onChange={e=>setFind(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'){setFind(null);focus()}}} onBlur={()=>setFind(null)}/></label></form>:miss?<p className="find" role="status">No match for “{term.current}”</p>:done?<p className="find" role="status">{done}</p>:null}</div>}
