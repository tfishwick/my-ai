import{useMemo}from'react';import{useNavigate,useSearchParams}from'react-router'
// Where you are in the app lives in the query string, so a reload, a link or the Back button returns to it.
export const slug=t=>t.replace(/[^\w.]+/g,'-').replace(/^-|-$/g,'')
export const LAST='codepath.last'
const text=q=>{const s=q.toString().replaceAll('%2F','/').replaceAll('%2C',',');return s?'?'+s:''}
export const usePlace=()=>{const[q]=useSearchParams(),nav=useNavigate()
 // A null value drops the parameter. Push adds a step for the Back button; the default replaces the current one.
 const go=useMemo(()=>(patch,push=false)=>{const n=new URLSearchParams(location.search);for(const k in patch)patch[k]===null||patch[k]===''?n.delete(k):n.set(k,patch[k]);const s=text(n);if(s===location.search)return;nav({search:s},{replace:!push});try{localStorage.setItem(LAST,s)}catch{}},[nav])
 return[q,go]}
// The plain address opens where you last were.
export const restore=()=>{if(location.search)return;try{const s=localStorage.getItem(LAST);if(s?.startsWith('?'))history.replaceState(null,'',location.pathname+s)}catch{}}
