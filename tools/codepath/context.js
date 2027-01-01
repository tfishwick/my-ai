import{chanSize,chanFlow,chanFull}from'./chantext.js'
// Text to paste into a chat, or sent with a message: the picked step in full, then the whole trace as an outline.
export const keyOf=s=>s.f+'|'+s.t
const name=s=>/^[\w.]+$/.test(s.c)?s.c+'()':s.c,lang=f=>f.endsWith('.go')?'go':/\.tsx?$/.test(f)?'ts':''
export const chainTo=(p,key)=>{const go=(s,up,i)=>{const c=[...up,s];if(keyOf(s)===key)return{i,chain:c};for(const k of s.kids){const x=go(k,c,i);if(x)return x}};for(const i of p.items)for(const s of i.steps||[]){const x=go(s,[],i);if(x)return x}}
const picked=(x,at)=>{const s=x.chain.at(-1),up=x.chain.at(-2),L=s.src.split('\n'),o=['## Selected: `'+name(s)+'`','',s.t+'.','','- Where: `'+s.f+':'+s.line+'`','- Program: '+x.i.p+(x.i.cmd?' (`'+x.i.cmd+'`)':'')]
 if(at!=null&&L[at]!==undefined)o.push('- Selected line: `'+s.f+':'+(s.line+at)+'` `'+L[at].trim()+'`')
 if(up)o.push('- Called through: '+x.chain.slice(0,-1).map(name).join(' > '))
 if(up&&s.on>=0)o.push('- Called at: `'+up.f+':'+(up.line+s.on)+'` `'+up.src.split('\n')[s.on].trim()+'`')
 if(s.l!=='call')o.push('- Reached by: '+s.l+(s.via?', '+s.via:''))
 if(s.lp)o.push('- Runs inside a loop: `'+s.lp.head+'` in '+s.lp.fn)
 if(s.w)o.push('- Waiting: '+s.w)
 return[...o,'','```'+lang(s.f),s.src,'```']}
const outline=(p,key)=>{const o=[],put=(d,t)=>o.push('  '.repeat(d)+t)
 const step=(s,d)=>{const tags=[s.l!=='call'&&s.l+(s.via?': '+s.via:''),s.w&&'waiting: '+s.w].filter(Boolean);put(d,(keyOf(s)===key?'>> ':'')+name(s)+' - '+s.t+(tags.length?' ['+tags.join('; ')+']':'')+'  '+s.f+':'+s.line)
  ;(s.chans||[]).forEach(c=>put(d+1,'CHANNEL '+(c.as||c.name)+' of '+c.type+', '+[chanSize(c),chanFlow(c),chanFull(c)].filter(Boolean).join('; ')+'  '+c.where))
  const top=[];s.kids.forEach(c=>{let to=top;(s.loops||[]).forEach(l=>{if(c.on<l.at||c.on>l.end)return;let g=to.find(x=>x.loop===l);if(!g)to.push(g={loop:l,items:[]});to=g.items});to.push(c)})
  const each=(x,e)=>{if(!x.loop)return step(x,e);const l=x.loop;put(e,'LOOP '+l.head+(l.waits.length?' select on '+l.waits.join(', '):'')+(l.say?' - '+l.say:'')+(l.held.length?' [can be held up by '+[...new Set(l.held)].join(', ')+']':'')+'  '+s.f+':'+(s.line+l.at));x.items.forEach(y=>each(y,e+1))};top.forEach(x=>each(x,d+1))}
 p.items.forEach(i=>{if(i.b)put(0,'== '+i.how+': '+i.what+' ==');else{put(0,(i.cmd?'$ '+i.cmd+'  ':'')+'('+i.p+', '+i.home+')');i.steps.forEach(s=>step(s,1))}});return o}
export const contextOf=(p,key,at,git,trace=true)=>{const x=key?chainTo(p,key):null,o=['# '+(trace?'Trace: ':'From the trace: ')+p.name,'',git?'Code: '+git.name+', branch `'+git.branch+'` at '+git.commit+(git.dirty?', with uncommitted changes':''):'','']
 if(x)o.push(...picked(x,at),'')
 if(trace)o.push('## Whole trace','','Indented by call depth. A handoff moves to another goroutine, timer or queue, so its caller does not wait.'+(x?' `>>` marks the selected step.':''),'','```text',...outline(p,x?key:null),'```')
 return o.join('\n').replace(/\n{3,}/g,'\n\n').trim()+'\n'}
