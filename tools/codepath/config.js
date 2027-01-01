import fs from'node:fs';import os from'node:os';import path from'node:path'
// Traces hold code from the repos they follow, so they and the repo paths live outside this folder. Without them, the sample shows.
const here=import.meta.dirname,own=process.env.CODEPATH_DIR||path.join(os.homedir(),'.config/my-ai/codepath'),from=fs.existsSync(path.join(own,'config.json'))?own:path.join(here,'sample')
const read=f=>JSON.parse(fs.readFileSync(path.join(from,f),'utf8')),config=read('config.json')
export const traces=()=>read('paths.json')
export const repos=Object.fromEntries(Object.entries(config.repos).map(([k,p])=>[k,path.resolve(from,p)]))
// The Go repo that gopls reads.
export const main=config.main
export const nameOf=k=>path.basename(repos[k]||k)
export const state=process.env.CODEPATH_STATE||path.join(os.homedir(),'.local/state/codepath');fs.mkdirSync(state,{recursive:true,mode:0o700})
