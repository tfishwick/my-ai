import React,{useEffect,useMemo,useRef,useState}from'react';import{Glyph}from'./glyph.jsx';import{chanSize,chanFlow,chanFull}from'./chantext.js';import{key,former,paint}from'./tree.jsx';import{slug}from'./place.js'
const call=s=>/^[\w.]+$/.test(s.c)?s.c+'()':s.c,trim=(s,i)=>i>=0?(s.src.split('\n')[i]||'').trim():''
// What is inside a node: a program's first steps, a function's channels, loops and calls in line order, or a loop's calls.
const inside=(n,on)=>{const{kept,forms}=former(on),wrap=(k,from)=>k.loop?{type:'loop',id:key(k.fn)+'~'+k.n,own:key(k.fn),fn:k.fn,loop:k.loop,items:k.items,at:k.loop.at,line:k.fn.line+k.loop.at,code:trim(k.fn,k.loop.at)}
  :{type:'step',id:key(k.s),own:key(k.s),s:k.s,enter:k.enter,at:from?.kids.includes(k.s)&&k.s.on>=0?k.s.on:null,line:from?.kids.includes(k.s)&&k.s.on>=0?from.line+k.s.on:null,code:from?.kids.includes(k.s)?trim(from,k.s.on):''}
 if(n.type==='program')return n.i.steps.flatMap(s=>kept(s,'')).map(k=>wrap(k))
 if(n.type==='loop')return n.items.map(k=>wrap(k,n.fn))
 if(n.type!=='step')return[]
 const chans=on.chan?(n.s.chans||[]).map(c=>({type:'chan',id:n.id+'^'+c.where,own:n.id,fn:n.s,c,at:c.at,line:c.at===null?null:n.s.line+c.at,code:c.at===null?'':trim(n.s,c.at)})):[]
 return[...chans,...forms(n.s).map(k=>wrap(k,n.s))].map((x,i)=>[x,x.at??(x.type==='chan'?-1:1e9),i]).sort((a,b)=>a[1]-b[1]||a[2]-b[2]).map(x=>x[0])}
// Short names for the address. Siblings with the same name are numbered.
const word=n=>n.type==='program'?slug(n.i.p).toLowerCase():n.type==='loop'?'loop':n.type==='chan'?'chan-'+slug(n.c.as||n.c.name):n.type==='code'?'L'+n.line:slug(n.s.c)
const named=(l,n)=>{const k=l.filter(x=>word(x)===word(n)).indexOf(n);return word(n)+(k>0?'*'+(k+1):'')}
const programs=(p,on)=>p.items.map((i,n)=>({type:'program',id:'p'+n,own:i.steps?.[0]&&key(i.steps[0]),at:null,i,from:p.items[n-1]?.b?p.items[n-1]:null,to:p.items[n+1]?.b?p.items[n+1]:null})).filter(n=>n.i.steps&&inside(n,on).length)
const search=(list,own,on,trail=[])=>{for(const n of list){if(n.type==='step'&&n.own===own)return[...trail,n.id];const x=search(inside(n,on),own,on,[...trail,n.id]);if(x)return x}}
const Name=({n,mode})=>{const plain=mode==='plain'
 if(n.type==='program')return n.i.cmd&&!plain?<><span className="ps" aria-hidden="true">$</span> <code className="cmd">{n.i.cmd}</code></>:<b>{n.i.p}</b>
 if(n.type==='loop')return<><Glyph k="loop"/>{plain?<span>{n.loop.say||'Repeats'}</span>:<code className="lpt">{n.loop.head}</code>}</>
 if(n.type==='chan')return<><Glyph k="chan"/>{plain?<span>Channel of {n.c.type==='struct{}'?'signals':n.c.type}</span>:<code className="cht">chan {n.c.as||n.c.name}</code>}</>
 return<><Glyph k={n.s.k} l={n.s.l}/>{plain?<span>{n.s.t}</span>:<code>{n.enter&&<span className="en">{n.enter.split('/').pop()}/</span>}{call(n.s)}</code>}</>}
const does=n=>n.type==='program'?n.i.p+(n.i.by?', '+n.i.by:''):n.type==='loop'?n.loop.say||'Repeats':n.type==='chan'?chanSize(n.c)+', '+chanFlow(n.c):n.s.t
const waits=n=>n.type==='step'?n.s.w:n.type==='chan'?chanFull(n.c):n.type==='loop'&&n.loop.held.length?'can be held up by '+[...new Set(n.loop.held)].join(', '):''
const calm=n=>n.type==='step'?n.s.w.startsWith('never'):n.type==='chan'&&n.c.full!=='waits'
// Whether a highlighted step is anywhere below, even past a handoff, so the way down to it is never dimmed.
const holds=(s,hot)=>!!s.hl[hot]||s.kids.some(k=>holds(k,hot))
const how=n=>n.type==='step'&&n.s.l!=='call'?n.s.l:''
// One level at a time, one line per row. The cursor is on the current statement: l goes into it, and its list becomes the
// sidebar. h moves the cursor to the selected item on the left, where j and k change what the main pane shows. The view only
// shifts when that item is not on screen, and h does nothing on the entry points.
export function Levels({path,on,mode,sel,pick,hot,clip,onLine,tab,q,go}){const top=useMemo(()=>programs(path,on),[path,on])
 const body=n=>n.type==='step'?n.s.src.split('\n').map((l,i)=>({type:'code',id:'#'+i,own:n.own,i,at:i,line:n.s.line+i,l})):[{type:'code',id:'#',own:n.own,at:n.at,line:n.at===null?n.fn.line:n.line,l:n.code}]
 // The place the address names, as far as it still exists.
 const read=()=>{const ids=[];let l=top,at=null;for(const w of(q.get('at')||'').split('/').filter(Boolean)){const n=l.find(x=>named(l,x)===w);if(!n)break;ids.push(n.id);at=n;l=inside(n,on)}
  const src=q.get('src')==='1',m=at&&at.type!=='program'&&(src||!l.length)?body(at):l,r=q.get('row');return{ids,row:m.find(x=>named(m,x)===r)?.id??null,src,left:q.get('pane')==='side'}}
 const[start]=useState(()=>{if(q.get('at')||q.get('row'))return read();const t=sel&&search(top,sel,on);return t?{ids:t.slice(0,-1),row:t.at(-1),src:false,left:false}:null}),[ids,setIds]=useState(start?.ids||[]),[row,setRow]=useState(start?.row??null),[src,setSrc]=useState(start?.src||false),[left,setLeft]=useState(start?.left||false),[find,setFind]=useState(null),[miss,setMiss]=useState(false),box=useRef(),field=useRef(),term=useRef(''),mine=useRef(0),pend=useRef('')
 const lists=useMemo(()=>{const l=[top];for(const id of ids){const n=l.at(-1).find(x=>x.id===id);if(!n)break;l.push(inside(n,on))}return l},[top,ids,on])
 const trail=ids.slice(0,lists.length-1).map((id,i)=>lists[i].find(x=>x.id===id)),base=trail.map(n=>n.id),at=trail.at(-1),side=at?lists.at(-2):null,kids=lists.at(-1)
 const code=at?.s||at?.fn,text=!!code&&(src||!kids.length)
 const main=useMemo(()=>text?body(at):kids,[text,kids,code?.src]),now=main.find(x=>x.id===row)||main[0],onSide=left&&!!at,cur=onSide?at:now
 const focus=()=>requestAnimationFrame(()=>{const e=box.current?.querySelector('[data-now]');e?.focus({preventScroll:true});e?.scrollIntoView({block:'nearest'});box.current?.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'})})
 // The current statement is the picked step, so the card below and Claude follow the cursor.
 const view=(next,r,s=false,l=false)=>{setIds(next);setRow(r);setSrc(s);setLeft(l);setMiss(false);focus()}
 const into=n=>{if(n?.type==='code')n=kids.find(x=>x.at===n.at);if(n)view([...base,n.id],null)},out=()=>at&&view(base.slice(0,-1),at.id),aside=l=>{setLeft(l);focus()}
 const beside=(i,l)=>{const x=side[Math.max(0,Math.min(side.length-1,i))];if(x!==at)view([...base.slice(0,-1),x.id],null,false,l)}
 const west=()=>{if(!at)return;if(!onSide)aside(true);else if(trail.length>1)view(base.slice(0,-1),at.id,false,true)},east=()=>onSide?aside(false):into(now)
 useEffect(()=>{if(!cur?.own){onLine(null);return}onLine(cur.type!=='step'&&cur.at!==null?{key:cur.own,i:cur.at}:null);if(cur.own!==sel){mine.current=Date.now();pick(cur.own)}},[cur?.id,cur?.own])
 const first=useRef(true);useEffect(()=>{const mount=first.current;first.current=false;if(!sel||mount||(cur?.own===sel||Date.now()-mine.current<1000))return;const t=search(top,sel,on);if(t){setIds(t.slice(0,-1));setRow(t.at(-1));setSrc(false);setLeft(false)}},[sel])
 // Moving the cursor replaces the address, and changing level adds a step for the Back button. It waits for a held key to rest.
 const place=['at','row','pane','src'].map(k=>q.get(k)||''),wrote=useRef(place.join('|')),timer=useRef()
 useEffect(()=>{const want=[trail.map((n,i)=>named(lists[i],n)).join('/'),now?named(main,now):'',onSide?'side':'',src?'1':''],w=want.join('|');clearTimeout(timer.current);if(w===wrote.current)return
  timer.current=setTimeout(()=>{const was=wrote.current.split('|');wrote.current=w;const f=cur?.s||cur?.fn||at?.s||at?.fn;go({at:want[0],row:want[1],pane:want[2],src:want[3],step:f?slug(f.c):null},was[1]!==''&&was[0].split('/').filter(Boolean).length!==trail.length)},120);return()=>clearTimeout(timer.current)},[lists,row,onSide,src])
 useEffect(()=>{if(place.join('|')===wrote.current)return;clearTimeout(timer.current);wrote.current=place.join('|');const p=read();setIds(p.ids);setRow(p.row);setSrc(p.src);setLeft(p.left);focus()},[place.join('|')])
 useEffect(()=>{if(document.activeElement===document.body||document.activeElement?.closest('nav,.legend'))focus()},[ids,src])
 const hit=n=>(n.type==='program'?(n.i.cmd||'')+' '+n.i.p:n.type==='loop'?n.loop.head+' '+does(n):n.type==='chan'?'chan '+(n.c.as||n.c.name)+' '+does(n):n.s.c+' '+n.s.t)
 const seek=dir=>{const q=term.current;if(!q)return;const all=[],walk=(l,b)=>l.forEach(n=>{all.push([b,n]);walk(inside(n,on),[...b,n.id])});walk(top,[]);const cs=q!==q.toLowerCase(),here=text||onSide?[base.slice(0,-1),at.id]:[base,now?.id],i=all.findIndex(([b,n])=>n.id===here[1]&&b.join()===here[0].join()),n=all.length
  for(let k=1;k<=n;k++){const[b,x]=all[(i+dir*k+n*2)%n],w=hit(x);if((cs?w:w.toLowerCase()).includes(q)){view(b,x.id);return}}setMiss(true);focus()}
 const keys=e=>{if(e.target.closest('.find')||e.metaKey||e.altKey)return;const k=e.key,i=onSide?side.indexOf(at):main.indexOf(now),to=n=>{if(onSide){beside(n,true);return}const x=main[Math.max(0,Math.min(main.length-1,n))];if(x){setRow(x.id);setMiss(false);focus()}},eat=()=>{e.preventDefault();e.stopPropagation()}
  if(k==='Shift'||k==='Control')return
  if(e.ctrlKey){const half=Math.max(1,Math.floor(box.current.clientHeight/48));if(k==='d')to(i+half);else if(k==='u')to(i-half);else return;eat();return}
  const m=/^(\d*)(g?)$/.exec(pend.current),count=+m[1]||1;pend.current=''
  if(!m[2]&&(/[1-9]/.test(k)||k==='0'&&m[1])){pend.current=m[1]+k;eat();return}
  if(!m[2]&&k==='g'){pend.current=m[1]+k;eat();return}
  if(k==='Enter'&&e.target.closest('button:not([data-now])'))return
  const next=d=>side&&beside(side.indexOf(at)+d,onSide),end=(onSide?side:main).length-1
  const acts=m[2]?{g:()=>to(m[1]?count-1:0),t:()=>tab(1),T:()=>tab(-1)}:{j:()=>to(i+count),ArrowDown:()=>to(i+count),k:()=>to(i-count),ArrowUp:()=>to(i-count),l:east,ArrowRight:east,Enter:east,h:west,ArrowLeft:west,Backspace:out,J:()=>next(1),K:()=>next(-1),G:()=>to(m[1]?count-1:end),Home:()=>to(0),End:()=>to(end)
   ,c:()=>{if(at?.type==='step'&&kids.length)view(base,text?kids.findLast(x=>x.at!==null&&x.at<=now.i)?.id??null:now?.at!=null?'#'+now.at:null,!src,onSide)},n:()=>seek(1),N:()=>seek(-1),'/':()=>{setMiss(false);setFind('');requestAnimationFrame(()=>field.current?.focus())}
   ,y:()=>{const f=cur?.fn||cur?.s||code,t=cur?.type==='program'?cur.i.cmd:cur?.type==='code'?cur.l.trim():f&&f.f+':'+(cur.type==='step'?f.line:cur.line||f.line);if(t)clip(t).catch(()=>{})}}
  if(!acts[k])return;acts[k]();eat()}
 const tone=n=>{if(!hot||n.type==='code')return'';const m=n.type==='program'?(n.i.steps.some(s=>holds(s,hot))?'via':''):n.type==='step'?n.s.hl[hot]:n.type==='loop'?n.loop.hl[hot]:hot==='blocking'&&n.c.full==='waits'?'via':'';return m?' hot '+m:n.type==='step'&&holds(n.s,hot)||n.type==='loop'&&n.items.some(k=>k.s&&holds(k.s,hot))?'':' cool'}
 const state=n=>n.s?.missing?'gone':n.s?.isNew?'new':n.s?.changed?'changed':''
 const line=n=>({'data-now':n===cur?'':undefined,tabIndex:n===cur?0:-1,className:'lv-row'+tone(n)+(n===cur?' on':n===now&&row!==null?' was':''),onClick:()=>{if(getSelection().toString())return;if(n.type==='code'){setRow(n.id);aside(false)}else into(n)}})
 const notes=n=>{const w=waits(n),h=how(n);return<>{h&&<i> {h}</i>}{w&&<span className={calm(n)?'say':'wait'}> {w}</span>}{state(n)&&<span className="ok"> {state(n)}</span>}</>}
 return<div className={'levels'+(at?'':' top')} ref={box} onKeyDown={keys}>
  {at&&<nav className="lv-side" aria-label="Level above"><button className="lv-up" title="Up a level (Backspace)" onClick={out}>‹ {trail.length>1?<Name n={trail.at(-2)} mode={mode}/>:'Entry points'}</button>
   {side.map(n=><button key={n.id} data-now={n===cur?'':undefined} tabIndex={n===cur?0:-1} aria-current={n===at||undefined} className={tone(n)} title={does(n)} onClick={()=>n===at?aside(true):view([...base.slice(0,-1),n.id],null,false,true)}><Name n={n} mode={mode}/></button>)}</nav>}
  <div className="lv-main">{at&&<header><p><Name n={at} mode={mode==='plain'?'plain':'code'}/>{mode!=='plain'&&<span> {does(at)}</span>}{code&&<code className="say"> {code.f}:{at.fn?at.line||code.line:code.line}</code>}{notes(at)}</p>{at.type==='step'&&kids.length>0&&<button aria-pressed={src} title="Switch (c)" onClick={()=>view(base,null,!src,onSide)}>{src?'Show statements':'Show code'}</button>}</header>}
   <table className={!at?'t-top':text?'t-code':'t-st'}><colgroup>{(!at?['34%','','','130px']:text?['56px','']:mode==='code'?['56px','']:['56px','40%','']).map((w,i)=><col key={i} style={{width:w||undefined}}/>)}</colgroup>
    {!text&&<thead><tr>{(!at?['Entry point','Data comes from','Data goes to','Code']:['',at.type==='program'?'Starts with':'Statement',...(mode==='code'?[]:['What it does'])]).map((t,i)=><th key={i}>{t}</th>)}</tr></thead>}
    <tbody>{main.map(n=><tr key={n.id} {...line(n)}>{!at?<><td title={does(n)}><Name n={n} mode={mode}/>{mode==='both'&&n.i.cmd&&<span className="say"> {n.i.p}</span>}</td>{[n.from,n.to].map((w,i)=><td key={i} title={w?.what}>{w&&<><span style={{color:`var(--${w.b})`}}>{w.how}</span><span className="say"> {w.what}</span></>}</td>)}<td>{n.i.home}</td></>
     :text?<><td className="num">{n.line}</td><td><code className="lv-line">{paint(n.l)}</code>{kids.some(x=>x.at===n.at)&&<span className="say"> ›</span>}</td></>
     :<><td className="num">{n.line??''}</td><td title={n.code||undefined}><Name n={n} mode={mode}/>{mode==='code'&&notes(n)}</td>{mode!=='code'&&<td title={[does(n),how(n),waits(n)].filter(Boolean).join(', ')}>{mode==='plain'?null:does(n)}{notes(n)}</td>}</>}</tr>)}</tbody></table></div>
  {find!==null?<form className="find" onSubmit={e=>{e.preventDefault();e.stopPropagation();term.current=find;setFind(null);seek(1)}}><label>/<input ref={field} aria-label="Find in this path" value={find} onChange={e=>setFind(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'){setFind(null);focus()}}} onBlur={()=>setFind(null)}/></label></form>:miss?<p className="find" role="status">No match for “{term.current}”</p>:null}</div>}
