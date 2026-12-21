/** Run with Node >= 24 from this folder. No build or network access needed. */
import {readFileSync as read,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex')
const json=(p:string)=>JSON.parse(read(p,'utf8'))
const tools=['a','r','c']
const extensions=['kotoba','rs','c']
const phases=['clean','repeat','edit']
const sizes=[1,128,1024]
const meta=json('meta.json')
const permutations=['arc','rca','car','cra','rac','acr']
assert.deepEqual(meta.order,permutations)
assert.deepEqual(meta.sizes,sizes)
assert.deepEqual(meta.cases,phases)
assert.deepEqual([meta.pilot,meta.reps],[false,24])
assert.equal(meta.observer,sha(read('measure.mts')))
assert.equal(meta.revision,'944d8a7bff2c715f9afa721737f11f0ebabe1ed9')
assert.deepEqual(meta.args,{a:['compile','input.kotoba','-o','result'],r:['--edition=2021','input.rs','-o','result'],c:['-std=c17','input.c','-o','result']})
let count=0
const result=[]
for(const n of sizes){
 const dir='n'+n+'/'
 const folders=readdirSync(dir).filter(f=>/^attempt-\d+$/.test(f)).sort()
 assert(folders.length)
 let selected:any
 for(const [pos,folder] of folders.entries()){
  const file=dir+folder+'/'
  const checks=json(file+'checks.json')
  const warm=json(file+'warmup.json')
  assert.equal(warm.length,9)
  if(!readdirSync(file).includes('data.json')){
   assert(checks.length===17&&checks.every((c:any)=>c.busy>0.1)&&pos<folders.length-1)
   continue
  }
  const d=json(file+'data.json')
  assert.deepEqual(d.checks,checks)
  assert.deepEqual(checks.at(-1),d.before)
  assert(Date.parse(d.before.at)<=Date.parse(d.started)&&Date.parse(d.started)<Date.parse(d.ended)&&Date.parse(d.ended)<=Date.parse(d.after.at))
  for(const c of [...checks,d.after])assert(c.busy>=0&&c.busy<=1)
  assert(d.before.busy<=0.10)
  assert.equal(d.quiet,d.after.busy<=0.10)
  assert.equal(d.quiet,pos===folders.length-1,'use the first eligible block')
  assert.equal(d.rows.length,216)
  for(const [i,row] of [...warm,...d.rows].entries()){
   const round=Math.floor(i/9)-1
   const order=round===-1?'arc':permutations[round%6]
   const id=order[Math.floor(i/3)%3],phase=phases[i%3]
   assert.deepEqual([row.n,row.id,row.phase,row.round],[n,id,phase,round])
   assert(Number.isSafeInteger(row.ns)&&row.ns>0)
   assert(Number.isSafeInteger(row.bytes)&&row.bytes>0)
   assert.match(row.binary,/^[a-f0-9]{64}$/)
   const changed=phase==='edit'
   const input=read(dir+(changed?'edit':'base')+'/input.'+extensions[tools.indexOf(id)]+'.txt')
   assert.equal(row.source,sha(input))
   assert.equal(row.sourceBytes,input.length)
   let x=13
   for(let j=0;j<n;j++)x=(x*3+3+j%251+Number(changed&&j===0))&65535
   assert.equal(row.out,String(x))
  }
  if(d.quiet)selected=d
 }
 assert(selected)
 count+=selected.rows.length
 for(const phase of phases){
  const times=tools.map(id=>{
   const ns=selected.rows.filter((v:any)=>v.id===id&&v.phase===phase).map((v:any)=>v.ns).sort((a:number,b:number)=>a-b)
   assert.equal(ns.length,24)
   return {medianMs:(ns[11]+ns[12])/2e6,p95Ms:ns[22]/1e6}
  })
  result.push({n,phase,amu:times[0],rustc:times[1],clang:times[2]})
 }
}
assert.equal(count,648)
console.log(JSON.stringify({count,result},null,2))
