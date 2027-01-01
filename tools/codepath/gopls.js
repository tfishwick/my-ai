import{spawn}from'node:child_process';import{pathToFileURL,fileURLToPath}from'node:url';import{say}from'./log.js'
export const start=root=>{const p=spawn('gopls',['serve'],{cwd:root,stdio:['pipe','pipe','ignore']}),wait=new Map();let id=0,buf=Buffer.alloc(0)
 p.on('error',e=>say('gopls','gopls failed',e.message));p.on('exit',c=>{say('gopls','gopls stopped',c);wait.forEach(w=>w[1](Error('gopls stopped')));wait.clear()})
 const put=m=>{const b=JSON.stringify({jsonrpc:'2.0',...m});p.stdin.write(`Content-Length: ${Buffer.byteLength(b)}\r\n\r\n${b}`)}
 const ask=(method,params)=>new Promise((y,n)=>{wait.set(++id,[y,n]);put({id,method,params})})
 p.stdout.on('data',d=>{buf=Buffer.concat([buf,d]);for(;;){const h=buf.indexOf('\r\n\r\n');if(h<0)return;const n=+/Content-Length: (\d+)/i.exec(buf.subarray(0,h).toString())[1];if(buf.length<h+4+n)return;const m=JSON.parse(buf.subarray(h+4,h+4+n));buf=buf.subarray(h+4+n)
  if(m.method){if(m.id!==undefined)put({id:m.id,result:m.method==='workspace/configuration'?m.params.items.map(()=>null):null})}else{const w=wait.get(m.id);wait.delete(m.id);m.error?w?.[1](Error(m.error.message)):w?.[0](m.result)}}})
 const uri=f=>pathToFileURL(f).href
 const ready=ask('initialize',{processId:process.pid,rootUri:uri(root),workspaceFolders:[{uri:uri(root),name:'repo'}],capabilities:{workspace:{configuration:true,didChangeWatchedFiles:{dynamicRegistration:true}}}}).then(()=>{put({method:'initialized',params:{}});say('gopls','gopls started',{pid:p.pid,root})})
 return{pid:p.pid,stop:()=>p.kill(),changed:async files=>{await ready;put({method:'workspace/didChangeWatchedFiles',params:{changes:files.map(f=>({uri:uri(f),type:2}))}})},
  calls:async(file,line,character)=>{await ready;const it=await ask('textDocument/prepareCallHierarchy',{textDocument:{uri:uri(file)},position:{line,character}});if(!it?.[0])return[]
   return((await ask('callHierarchy/outgoingCalls',{item:it[0]}))||[]).map(c=>({name:c.to.name,file:fileURLToPath(c.to.uri),line:c.to.selectionRange.start.line+1})).filter(c=>c.file.startsWith(root+'/')&&!c.file.endsWith('.pb.go'))}}}
