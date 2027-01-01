import fs from 'node:fs';import path from'node:path';import{state}from'./config.js'
const C={ide:35,you:36,gopls:33,file:32,claude:34}
// One line per message, long source text cut short. Tokens never reach here.
export const say=(who,what,data)=>{const t=new Date().toTimeString().slice(0,8),d=data===undefined?'':' '+JSON.stringify(data,(k,v)=>typeof v==='string'&&v.length>160?v.slice(0,160)+`… (${v.length} chars)`:v);fs.appendFileSync(process.env.LIVE_LOG||path.join(state,'live.log'),`\x1b[2m${t}\x1b[0m \x1b[1;${C[who]||37}m${what}\x1b[0m${d}\n`)}
