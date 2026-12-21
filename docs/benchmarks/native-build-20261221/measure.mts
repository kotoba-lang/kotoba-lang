/**
 * KOTOBA-1060. External stopwatch only. No compiler or published binary
 * depends on this observer. Usage and exact inputs are in README.md.
 */
import {execFileSync,spawnSync} from 'node:child_process'
import {cpus,loadavg,arch,platform} from 'node:os'
import {mkdirSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'

const digest=(b:string|Buffer)=>createHash('sha256').update(b).digest('hex')
const hash=(p:string)=>digest(readFileSync(p))
const revision='944d8a7bff2c715f9afa721737f11f0ebabe1ed9'
const root=resolve(process.argv[2]), rust=resolve(process.argv[3]), dest=resolve(process.argv[4])
const pilot=process.argv.includes('--pilot')
const sizes=[1,128,1024]
const cases=['clean','repeat','edit']
const order=['arc','rca','car','cra','rac','acr']
// a = Amu, r = rustc, c = Apple Clang. Each order occurs four times per size.
const reps=pilot?1:24
const program=(cmd:string,...args:string[])=>execFileSync(cmd,args,{encoding:'utf8',timeout:30000}).trim()
assert.equal(platform(),'darwin')
assert.equal(arch(),'arm64')
const clang=program('/usr/bin/xcrun','--find','clang')
process.env.SDKROOT=program('/usr/bin/xcrun','--show-sdk-path')
const amu=join(root,'bin','amu')
const runtime=join(root,'seed/bootstrap/aarch64-macos')
const tools={a:amu,r:rust,c:clang}
const pins=['amu-cli.macho','amu-full-root.macho','kotoba-packager-root.macho']
const expectedPins=['36218744ca0762aaaa9918b126153606f5c8a4458360fa43fa04f9c566bf0bae','f5bd27763e131bfe8bae988a2358b8dda3a5cc9813e7de2942ea08297504861b','1c95379508efade22b0504c63fec01e0a6212d1b64fc74497862c3b7e42231ea']
const confirm=()=>{
 assert.equal(hash(amu),expectedPins[0])
 for(const [i,name] of pins.entries()){
  assert.equal(hash(join(runtime,name)),expectedPins[i])
  program('/usr/bin/codesign','--verify','--strict',join(runtime,name))
 }
}
confirm()
const drivers=join(program(rust,'--print','sysroot'),'lib')
const driver=readdirSync(drivers).find(n=>/^librustc_driver-.*\.dylib$/.test(n))
assert(driver)
const args={a:['compile','input.kotoba','-o','result'],r:['--edition=2021','input.rs','-o','result'],c:['-std=c17','input.c','-o','result']}
const meta={revision,amu:Object.fromEntries(pins.map((p,i)=>[p,expectedPins[i]])),rustc:program(rust,'-Vv'),rustHash:hash(rust),driverHash:hash(join(drivers,driver)),clang:program(clang,'--version').split('\n').slice(0,2),clangHash:hash(clang),sdk:program('/usr/bin/xcrun','--show-sdk-version'),cpu:cpus()[0].model,cores:cpus().length,os:program('/usr/bin/sw_vers','-productVersion'),arch:arch(),node:process.version,observer:hash(import.meta.filename),args,sizes,reps,order,cases,pilot}
function generate(n:number,edit:boolean){
 const k=['(ns pipeline (:export [main]))'],r:string[]=[],c=['#include <stdio.h>']
 let answer=13n
 for(let i=0;i<n;i++){
  const prev=i?'f'+(i-1)+'(x)':'x',sx=i?'(f'+(i-1)+' x)':'x'
  const salt=(i%251)+3+(i===0&&edit?1:0)
  answer=(answer*3n+BigInt(salt))%65536n
  k.push('(defn- f'+i+' [x :i64] :i64 (bit-and (+ (* '+sx+' 3) '+salt+') 65535))')
  c.push('static long long f'+i+'(long long x) { return ('+prev+' * 3 + '+salt+') & 65535; }')
  r.push('fn f'+i+'(x: i64) -> i64 { ('+prev+' * 3 + '+salt+') & 65535 }')
 }
 k.push('(defn main [] :i64 (f'+(n-1)+' 13))')
 c.push('int main(void) { printf("%lld\\n", f'+(n-1)+'(13)); return 0; }')
 r.push('fn main() { println!("{}", f'+(n-1)+'(13)); }')
 return {output:String(answer)+'\n',a:k.join('\n')+'\n',r:r.join('\n')+'\n',c:c.join('\n')+'\n'}
}
const stages=['a','r','c'] as const
const now=()=>new Date().toISOString()
const run=(n:number,id:typeof stages[number],round:number,dir:string)=>{
 const cwd=join(dir,'work-'+id)
 mkdirSync(cwd)
 const file=join(cwd,args[id][1]),binary=join(cwd,'result')
 const rows=[]
 for(const phase of cases){
  const input=generate(n,phase==='edit')
  if(phase!=='repeat')writeFileSync(file,input[id])
  const sourceHash=hash(file)
  assert.equal(sourceHash,digest(input[id]))
  assert(!existsSync(binary))
  const opts={cwd,timeout:60000,encoding:'utf8' as const,maxBuffer:131072}
  const start=process.hrtime.bigint()
  const build=spawnSync(tools[id],args[id],opts)
  const ns=Number(process.hrtime.bigint()-start)
  if(build.status!==0||!existsSync(binary))throw Error(JSON.stringify({id,n,round,phase,code:build.status,err:build.stderr?.slice(-400),out:build.stdout?.slice(-240),signal:build.signal}))
  const result=spawnSync(binary,[],opts)
  assert.equal(result.status,0)
  assert.equal(result.stdout,input.output)
  assert.equal(result.stderr,'')
  const bytes=readFileSync(binary)
  assert.equal(bytes.readUInt32LE(0),0xfeedfacf)
  assert.equal(bytes.readUInt32LE(4),0x0100000c)
  assert.equal(bytes.readUInt32LE(12),2)
  rows.push({round,n,id,phase,ns,out:result.stdout.trim(),bytes:bytes.length,binary:digest(bytes),source:sourceHash,sourceBytes:statSync(file).size})
  rmSync(binary)
 }
 return rows
}
function snap(){
 const arr=cpus().map(c=>c.times)
 return {total:arr.reduce((s,c)=>s+c.user+c.sys+c.idle+c.irq+c.nice,0),idle:arr.reduce((s,c)=>s+c.idle,0)}
}
async function quiet(){
 const a=snap()
 await wait(1100)
 const b=snap()
 assert(b.total>a.total)
 return {at:now(),busy:1-(b.idle-a.idle)/(b.total-a.total),load1:loadavg()[0]}
}
mkdirSync(dest)
writeFileSync(join(dest,'meta.json'),JSON.stringify(meta,null,2)+'\n')
const only=process.argv.find(s=>s.startsWith('--only='))?.slice(7)
if(only)assert(sizes.includes(Number(only)))
for(const n of sizes.filter(s=>!only||s===Number(only))){
 const dir=join(dest,'n'+n)
 mkdirSync(dir)
 const rows=[], checks=[]
 for(const id of stages){
  for(const edit of [false,true]){
   const d=join(dir,edit?'edit':'base')
   mkdirSync(d,{recursive:true})
   writeFileSync(join(d,args[id][1]),generate(n,edit)[id])
  }
 }
 const warm=join(dir,'warm')
 mkdirSync(warm)
 const warmup=stages.flatMap(id=>run(n,id,-1,warm))
 writeFileSync(join(dir,'warmup.json'),JSON.stringify(warmup,null,2)+'\n')
 const pre=await quiet()
 checks.push(pre)
 if(!pilot&&pre.busy>0.10){
  for(let i=0;i<16&&checks.at(-1)!.busy>0.10;i++)checks.push(await quiet())
 }
 const before=checks.at(-1)!
 writeFileSync(join(dir,'checks.json'),JSON.stringify(checks)+'\n')
 if(!pilot&&before.busy>0.10)throw Error('host busy before K='+n)
 const started=now()
 for(let i=0;i<reps;i++){
  const round=join(dir,'round-'+i)
  mkdirSync(round)
  for(const id of order[i%order.length])rows.push(...run(n,id as typeof stages[number],i,round))
 }
 const ended=now()
 const after=await quiet()
 const record={started,ended,checks,before,after,quiet:before.busy<=0.10&&after.busy<=0.10,rows}
 writeFileSync(join(dir,'data.json'),JSON.stringify(record)+'\n')
 console.log(n,rows.length,record.quiet,before.busy,after.busy,rows.slice(0,9).map(r=>[r.id,r.phase,Math.round(r.ns/1000)/1000,r.out]))
}
confirm()
console.log('completed',now())
