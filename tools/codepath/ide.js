// Shows the codepath mock in /ide: a lock file for discovery, and an MCP WebSocket that reports the picked step as the editor selection.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import crypto from 'node:crypto';import http from 'node:http';import{say}from'./log.js';import{repos,main}from'./config.js';import WebSocket,{WebSocketServer}from'ws'
const app=process.argv[2],token=crypto.randomUUID()
const dir=path.join(process.env.CLAUDE_CONFIG_DIR||path.join(os.homedir(),'.claude'),'ide');let lock,paths=[],last
const log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a)
const srv=http.createServer((q,r)=>r.writeHead(404).end())
const wss=new WebSocketServer({server:srv,maxPayload:1<<20,verifyClient:i=>{const ok=!i.req.headers.origin&&i.req.headers['x-claude-code-ide-authorization']===token;if(!ok)log('refused a connection');return ok}})
const all=m=>{if(wss.clients.size)say('ide','/ide  app → Claude Code',m);wss.clients.forEach(c=>c.readyState===1&&c.send(JSON.stringify(m)))}
wss.on('connection',c=>{say('ide','/ide  Claude Code connected');const S=c.send.bind(c);c.on('close',()=>say('ide','/ide  Claude Code disconnected'));log('connected');c.on('close',()=>log('disconnected'));c.on('message',d=>{let m;try{m=JSON.parse(d)}catch{return}
 say('ide','/ide  Claude Code → app',m);if(m.id===undefined||!m.method)return
 const ok=result=>{say('ide','/ide  app → Claude Code (reply)',result);S(JSON.stringify({jsonrpc:'2.0',id:m.id,result}))}
 if(m.method==='initialize'){ok({protocolVersion:m.params?.protocolVersion||'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'codepath',version:'0.0.1'}})}
 else if(m.method==='tools/list')ok({tools:[]});else if(m.method==='ping')ok({})
 else c.send(JSON.stringify({jsonrpc:'2.0',id:m.id,error:{code:-32601,message:'codepath does not support this'}}))
 if(m.method==='tools/list'&&last)setTimeout(()=>all(last),200)})})
const find=(k,l)=>{for(const[r,s]of l){if(s.f+'|'+s.t===k)return[r,s];const x=find(k,s.kids.map(c=>[r,c]));if(x)return x}}
// The mock's lines come from main, so look the function up again in the file as it is on disk now.
const select=k=>{const x=find(k,paths.flatMap(p=>p.items.flatMap(i=>(i.steps||[]).map(s=>[i.repo,s]))));if(!x)return;const[r,s]=x,file=path.join(repos[r],s.f)
 let L;try{L=fs.readFileSync(file,'utf8').split('\n')}catch{return log('cannot read',s.f)}
 if(s.missing)return log('not in the current file:',s.c);const at=s.line-1,end=Math.min(at+s.n,L.length)-1
 last={jsonrpc:'2.0',method:'selection_changed',params:{text:L.slice(at,end+1).join('\n'),filePath:file,fileUrl:'file://'+encodeURI(file),selection:{start:{line:at,character:0},end:{line:end,character:L[end].length},isEmpty:false}}};all(last);log('selected',s.f+':'+(at+1))}
const link=()=>{const w=new WebSocket(`ws://127.0.0.1:${app}`,{origin:`http://127.0.0.1:${app}`});let was
 w.on('message',d=>{const m=JSON.parse(d);if(m.type==='paths')paths=m.paths;if(m.type==='state'&&m.selected&&m.selected!==was){was=m.selected;select(was)}});w.on('error',()=>{});w.on('close',()=>setTimeout(link,1000))};link()
srv.listen(0,'127.0.0.1',()=>{fs.mkdirSync(dir,{recursive:true});lock=path.join(dir,srv.address().port+'.lock')
 fs.writeFileSync(lock,JSON.stringify({pid:process.pid,workspaceFolders:[repos[main]],ideName:'codepath',transport:'ws',authToken:token}),{mode:0o600,flag:'wx'});log('listening',srv.address().port)
 if(process.argv[3]==='test')test(srv.address().port)})
const bye=()=>{if(lock)fs.rmSync(lock,{force:true});process.exit()};process.on('SIGTERM',bye);process.on('SIGINT',bye)
const test=async p=>{const u=`ws://127.0.0.1:${p}`,bad=new WebSocket(u,'mcp',{headers:{'x-claude-code-ide-authorization':'wrong'}});await new Promise(r=>{bad.on('error',r);bad.on('open',()=>{log('FAIL wrong token accepted');r()})})
 const w=new WebSocket(u,'mcp',{headers:{'x-claude-code-ide-authorization':token}});w.on('message',d=>{const m=JSON.parse(d);log('client saw',m.method?JSON.stringify({method:m.method,file:m.params.filePath,sel:m.params.selection,first:m.params.text.split('\n')[0]}):JSON.stringify(m))})
 w.on('error',e=>log('FAIL',e.message));await new Promise(r=>w.on('open',r));w.send(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26'}}));w.send(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'}));w.send(JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/list'}));setTimeout(bye,1500)}
