// Finds the loops in a step's code by its formatting, and the line where each nested step is reached.
export const markLoops=paths=>{const ind=l=>/^ */.exec(l)[0].length
 const loops=src=>{const L=src.split('\n'),o=[];L.forEach((l,at)=>{const m=/^\s*(for\b.*?)\s*\{(\s*\/\/.*)?$/.exec(l);if(!m)return;const d=ind(l),end=L.findIndex((x,i)=>i>at&&ind(x)===d&&x.trim().startsWith('}'));if(end<0)return
   const sel=m[1]==='for'?L.findIndex((x,i)=>i>at&&i<end&&ind(x)===d+2&&x.trim()==='select {'):-1,waits=[]
   if(sel>0)for(let i=sel+1;i<end&&!(ind(L[i])===d+2&&L[i].trim()==='}');i++){const c=ind(L[i])===d+2&&/^\s*case (.*?):(\s*\/\/.*)?$/.exec(L[i]);if(!c)continue;const r=/<-\s*(.+)$/.exec(c[1]),s=/^(\S+) <- /.exec(c[1]),ch=s?s[1]:r?.[1];if(ch&&!/[cC]tx\.Done\(\)$/.test(ch))waits.push(ch.replace(/\(\)$/,''))}
   o.push({at,end,head:m[1],waits})});return o}
 const walk=s=>{s.loops=loops(s.src);const L=s.src.split('\n')
  for(const c of s.kids){const nm=c.site||(/^[\w.\[\]]+$/.test(c.c)?c.c.split('.').pop()+'(':c.c),esc=nm.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),re=new RegExp('(^|[^\\w])'+esc);c.on=L.findIndex((l,i)=>i>0&&!/^\s*\/\//.test(l)&&re.test(l))
   const inside=s.loops.filter(l=>c.on>=l.at&&c.on<=l.end).at(-1);c.lp=inside?{fn:s.c,head:inside.head}:null;walk(c)}
  const slow=(c,o)=>{if(c.l==='handoff')return;if(c.w&&!c.w.startsWith('never'))o.push(c.c);c.kids.forEach(k=>slow(k,o))}
  // self: the step matches the highlight. via: a step it calls does. A handoff ends the chain, since the caller goes on.
  const via=k=>s.kids.some(c=>c.hl[k]&&c.l!=='handoff')?'via':''
  s.hl={blocking:s.w&&!s.w.startsWith('never')?'self':via('blocking'),writes:s.wr?'self':via('writes'),handoffs:s.l==='handoff'?'self':''}
  for(const l of s.loops){l.held=[];s.kids.filter(c=>c.on>=l.at&&c.on<=l.end).forEach(c=>slow(c,l.held));l.hl={};for(const k of['blocking','writes'])l.hl[k]=s.kids.some(c=>c.on>=l.at&&c.on<=l.end&&c.hl[k]&&c.l!=='handoff')?'via':'';l.say=s.lw?.[l.head]||''}}
 paths.forEach(p=>p.items.forEach(i=>(i.steps||[]).forEach(s=>{s.on=-1;s.lp=null;walk(s)})))}
