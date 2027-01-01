import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import{spawnSync}from'node:child_process';import{WebSocketServer}from'ws';import{say}from'./log.js';import{start}from'./gopls.js';import{markLoops}from'./loops.js';import{markChans}from'./chans.js';import{contextOf,chainTo}from'./context.js';import{traces,repos,main,nameOf,state as kept}from'./config.js'
const root=path.resolve('site'),chatFile=path.join(kept,'chat.json'),paths=traces();paths.forEach(p=>p.items.forEach(i=>{if(!i.b)i.home=nameOf(i.repo)}));const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.ttf':'font/ttf'}
// Save writes one function, only if the file still holds the text the edit started from and the result parses.
const save=m=>{const x=find(m.key);if(!x||typeof m.text!=='string'||typeof m.base!=='string'||m.text.length>200000)return'That step is no longer in the path.'
 const[,i,s]=x,file=path.join(repos[i.repo],s.f);let t;try{t=fs.readFileSync(file,'utf8')}catch{return'Could not read '+s.f+'.'}
 const L=t.split('\n'),B=m.base.split('\n');let at=-1;for(let k=0;k<=L.length-B.length;k++)if(B.every((l,j)=>L[k+j]===l)&&(at<0||Math.abs(k+1-s.line)<Math.abs(at+1-s.line)))at=k
 if(at<0)return'This code changed on disk after you started editing. Copy what you need, then discard to see the new version.'
 L.splice(at,B.length,...m.text.replace(/\n+$/,'').split('\n'));const out=L.join('\n')
 if(file.endsWith('.go')){const g=spawnSync('gofmt',['-e'],{input:out,timeout:5000,encoding:'utf8',maxBuffer:1<<26});if(g.status!==0){const e=(g.stderr||'gofmt did not run').split('\n')[0].replace('<standard input>:','line ');return'Not saved. Go cannot read this yet: '+e}}
 try{fs.writeFileSync(file,out)}catch(e){return'Could not write '+s.f+': '+e.code}say('file','you saved',{file:s.f,step:s.c});return''}
const gitInfo=()=>{const g=(...a)=>spawnSync('git',['--no-optional-locks','-C',repos[main],...a],{encoding:'utf8',timeout:3000}).stdout?.trim();return{name:nameOf(main),branch:g('branch','--show-current')||'(none)',commit:g('rev-parse','--short','HEAD'),dirty:!!g('status','--porcelain')}};let git=gitInfo()
const chat=(()=>{try{return JSON.parse(fs.readFileSync(chatFile))}catch{return[]}})();let selected=null,queue=[],waiters=new Set()
const port=+process.argv[2],origin=`http://127.0.0.1:${port}`
const srv=http.createServer((q,r)=>{if(q.headers.host!==`127.0.0.1:${port}`){r.writeHead(403).end();return}
 const u=new URL(q.url,origin)
 if(u.pathname==='/reply'){if(q.method!=='POST'||q.headers['x-codepath']!=='1'){r.writeHead(403).end();return}let b='';q.on('data',d=>{b+=d;if(b.length>20000)q.destroy()});q.on('end',()=>{const text=b.trim();if(!text){r.writeHead(400).end('empty reply\n');return}chat.push({from:'claude',text});if(chat.length>100)chat.shift();say('claude','session → app',{text});all(state());r.end('shown\n')});return}
 if(u.pathname==='/wait'){const m=queue.shift();if(m){r.end(m);all(state());return}waiters.add(r);all(state());r.on('close',()=>{waiters.delete(r);all(state())});return}
 const f=path.join(root,u.pathname==='/'?'index.html':decodeURIComponent(u.pathname));if(!f.startsWith(root+path.sep)){r.writeHead(403).end();return}
 fs.readFile(f,(e,b)=>e?r.writeHead(404).end():r.writeHead(200,{'content-type':types[path.extname(f)]||'application/octet-stream','cache-control':'no-store'}).end(b))})
const ws=new WebSocketServer({server:srv,maxPayload:1<<20,verifyClient:i=>i.origin===origin})
const state=()=>({type:'state',selected,listening:waiters.size>0,kept:queue.length,chat}),all=m=>ws.clients.forEach(c=>c.readyState===1&&c.send(JSON.stringify(m)))
const find=(k,l=paths.flatMap(p=>p.items.flatMap(i=>(i.steps||[]).map(s=>[p,i,s]))))=>{for(const[p,i,s]of l){if(s.f+'|'+s.t===k)return[p,i,s];const x=find(k,s.kids.map(c=>[p,i,c]));if(x)return x}}
// The page reloads itself when this changes.
const built=()=>['app.js','index.html'].map(f=>{try{return fs.statSync(path.join(root,f)).mtimeMs}catch{return 0}}).join('-');let rebuilt;fs.watch(root,()=>{clearTimeout(rebuilt);rebuilt=setTimeout(()=>all({type:'build',id:built()}),300)})
ws.on('connection',c=>{c.send(JSON.stringify({type:'build',id:built()}));c.send(JSON.stringify({type:'paths',paths,files,git,repos}));c.send(JSON.stringify(state()))
 c.on('message',d=>{let m;try{m=JSON.parse(d)}catch{return}
  if(m.type==='select'&&find(m.key)){selected=m.key;say('you','you picked',m.key);all(state())}
  if(m.type==='copy'&&m.ctx){const p=paths[m.ctx.path]||paths[0],x=typeof m.ctx.key==='string'?chainTo(p,m.ctx.key):null;m.text=contextOf(p,x?m.ctx.key:null,Number.isInteger(m.ctx.at)?m.ctx.at:null,git)}
  if(m.type==='copy'&&typeof m.text==='string'){const r=spawnSync(process.env.COPY_CMD||'pbcopy',{input:m.text,timeout:3000,env:{...process.env,LC_ALL:'en_US.UTF-8'}});c.send(JSON.stringify({type:'copied',id:m.id,ok:r.status===0}))}
  if(m.type==='save')c.send(JSON.stringify({type:'saved',key:m.key,error:save(m)}))
  if(m.type==='send'&&typeof m.note==='string'){const note=m.note.trim().slice(0,4000);if(!note)return;const p=paths[m.path]||paths[0],x=typeof m.key==='string'?chainTo(p,m.key):null,s=x?.chain.at(-1),context=contextOf(p,x?m.key:null,Number.isInteger(m.at)?m.at:null,git)
   const out='MESSAGE\n'+note+'\n\nCONTEXT\n'+context;chat.push({from:'you',text:note,step:s?.c});if(chat.length>100)chat.shift()
   const w=waiters.values().next().value;say('claude',w?'app → waiting session':'kept, no session waiting',{note,step:s?.c||null,with:'the whole trace, '+context.split('\n').length+' lines'});if(w){waiters.delete(w);w.end(out)}else queue.push(out)
   c.send(JSON.stringify({type:'sent',direct:!!w}));all(state())}})})
// Live part: find each step in the files as they are on disk, ask gopls for its direct calls, and mark what changed.
const go=start(repos[main]),files={};let base=null,busy=false,again=null
const steps=()=>{const o=[],w=(r,l)=>l.forEach(s=>{o.push([r,s]);w(r,s.kids)});paths.forEach(p=>p.items.forEach(i=>w(i.repo,i.steps||[])));return o}
const locate=(L,s)=>{const h=s.src.split('\n')[0].trim(),f=/^func (\(\w+ (\*?[\w\[\]]+)\) )?(\w+)/.exec(h),hit=L.map((l,i)=>{if(!f)return l.trim()===h?i:-1;const g=/^func (\(\w+ (\*?[\w\[\]]+)\) )?(\w+)/.exec(l);return g&&g[3]===f[3]&&g[2]===f[2]?i:-1}).filter(i=>i>=0).sort((a,b)=>Math.abs(a+1-s.line)-Math.abs(b+1-s.line))[0];return[hit,f&&f[3]]}
const refresh=async touched=>{if(busy){again=[...(again||[]),...touched];return}busy=true;const began=Date.now()
 try{if(touched.length)await go.changed(touched.filter(f=>f.endsWith('.go')))
 const now=Date.now(),seen={},first=base===null;if(first)base=new Map;let diff=[]
 for(const[r,s]of steps()){if(s.isNew)continue;const file=path.join(repos[r],s.f);let t=seen[file];if(t===undefined){try{t=fs.readFileSync(file,'utf8')}catch{t=''}seen[file]=t;files[s.f]=t}
  const L=t.split('\n'),[at,fn]=locate(L,s);if(at===undefined){if(!s.missing)diff.push('gone: '+s.c);s.missing=true;s.kids=s.kids.filter(k=>!k.isNew);continue}
  s.missing=false;s.n??=s.src.split('\n').length;let n=s.n;if(fn){const e=L.findIndex((l,i)=>i>=at&&/^\}/.test(l));n=(e<0?at:e)-at+1}
  const raw=L.slice(at,at+n).join('\n').replaceAll('\t','  ');if(!first&&raw!==s.now){s.changed=now;diff.push('changed: '+s.c)}s.now=raw;s.src=raw;s.raw=L.slice(at,at+n).join('\n');s.line=at+1;s.n=n
  if(fn&&file.endsWith('.go')){const calls=await go.calls(file,at,L[at].indexOf(fn+'(')<0?L[at].indexOf(fn):L[at].indexOf(fn+'(')),b=base.get(s.f+s.t);s.calls=calls.map(c=>c.name)
   if(!b)base.set(s.f+s.t,new Set(calls.map(c=>c.file+c.name)));else{const fresh=calls.filter(c=>!b.has(c.file+c.name)),old=s.kids.filter(k=>k.isNew).map(k=>k.c).join();s.kids=s.kids.filter(k=>!k.isNew)
    for(const c of fresh){let src='',raw='';try{const X=fs.readFileSync(c.file,'utf8').split('\n'),e=X.findIndex((l,i)=>i>=c.line-1&&/^\}/.test(l));raw=X.slice(c.line-1,e+1).join('\n');src=raw.replaceAll('\t','  ');files[path.relative(repos[main],c.file)]=X.join('\n')}catch{}
     s.kids.push({k:'fn',t:'New call to '+c.name+' from '+s.c,c:c.name,f:path.relative(repos[main],c.file),line:c.line,src,raw,n:src.split('\n').length,kids:[],w:'',l:'call',via:'',isNew:true,changed:now})}
    const nw=fresh.map(c=>c.name).join();if(nw!==old)diff.push(`calls from ${s.c}: ${nw?'new '+nw:'back to before'}`)}}}
 markLoops(paths);markChans(paths,repos,main);say('gopls',first?'gopls read the path':'path updated',{ms:Date.now()-began,...(first?{steps:steps().length,missing:steps().filter(x=>x[1].missing).map(x=>x[1].c)}:{diff})})
 git=gitInfo();if(first||diff.length)all({type:'paths',paths,files,git,repos});watch()
 }catch(e){say('gopls','refresh failed',e.message)}finally{busy=false;if(again){const a=again;again=null;refresh(a)}}}
const watching=new Set;let pend=new Set,timer
const watch=()=>{for(const[r,s]of steps()){const d=path.join(repos[r],path.dirname(s.f));if(watching.has(d)||!fs.existsSync(d))continue;watching.add(d);fs.watch(d,(_,f)=>{if(!f||!/\.(go|tsx?)$/.test(f))return;pend.add(path.join(d,f));clearTimeout(timer);timer=setTimeout(()=>{const t=[...pend];pend.clear();say('file','file saved',t.map(x=>path.basename(x)));refresh(t)},150)})}}
process.on('SIGTERM',()=>{fs.writeFileSync(chatFile,JSON.stringify(chat),{mode:0o600});go.stop();process.exit()});markLoops(paths);markChans(paths,repos,main);refresh([])
srv.listen(port,'127.0.0.1')
