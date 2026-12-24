#!/usr/bin/env python3
"""Build the static site with pinned Amu native programs, without CLJK fallback.

Python stages bytes, hashes files, and observes child exit codes. Kotoba owns
all authority parsing, localization, HTML/JSON rendering and composition.
The new output directory is private until every native producer succeeds.
"""
import argparse,concurrent.futures,hashlib,json,os,shutil,time
from pathlib import Path
from build_support import Build,ROOT,TAGS,native_run,sha,write_bytes,program_image

def wait_shared(output,filename,timeout=3600):
 # Locale jobs start before library_rows finishes (JUN-1443). The coordinator
 # publishes the bytes atomically, or a .failed marker; the job fails closed.
 path=Path(output)/filename;failed=path.with_name(filename+'.failed');deadline=time.monotonic()+timeout
 while not path.exists():
  if failed.exists():raise ValueError('shared producer failed '+filename)
  if time.monotonic()>deadline:raise TimeoutError('shared output not published '+filename)
  time.sleep(0.2)
 return path.read_bytes()

def publish_shared(path,data):
 path=Path(path);tmp=path.with_name(path.name+'.tmp')
 write_bytes(tmp,data);os.replace(tmp,path)

def manifest(folder,tag,parts,name='manifest.edn'):
 for k,data in parts.items():write_bytes(folder/(k+'.html'),data)
 (folder/name).write_text('{:tag '+json.dumps(tag)+' '+' '.join(':'+k+' "'+sha(folder/(k+'.html'))+'"' for k in parts)+'}')

class Job:
 def __init__(self,output,tag):
  self.output=Path(output);self.tag=tag;self.folder=self.output/'jobs'/tag
  self.folder.mkdir(parents=True,exist_ok=False)
  # Immutable input copies are shared by this job's sequential native processes.
  data=json.loads((self.output/'data.json').read_text())
  for name,path in data.items():write_bytes(self.folder/name,Path(path).read_bytes())
  self.fragments={}
 def run(self,name,*args,catalog_summary=False):
  run_args=('--catalog-summary',args[-1]) if catalog_summary else args
  result=native_run(program_image(self.output/name),self.folder,run_args)
  write_bytes(self.output/'fragments'/self.tag/(name+'-'+('-'.join(args) or 'data')+'.html'),result)
  return result
 def compose(self,name,parts,document=False,tag=None):
  manifest(self.folder,tag or self.tag,parts,'document-manifest.edn' if document else 'manifest.edn')
  return self.run(name,tag or self.tag)
 def publish(self,path,data):
  if b'KOTOBA_' in data or b'UNQUALIFIED EVIDENCE FOR TEST' in data or b'UNQUALIFIED LIBRARY STATUS FOR TEST' in data:raise ValueError('unfilled/test fragment '+path)
  write_bytes(self.output/'candidate'/path,data)
 def home(self):
  t=self.tag
  cards={key:self.run('home_benchmark_'+which+'_card',which,t) for key,which in [('startup','startup'),('coverage','runtime_coverage'),('speed','runtime_speed'),('loop','loop'),('scaling','scaling'),('domain','domain')]}
  grid=self.compose('home_benchmark_cards',cards)
  tail=self.compose('home_benchmark_tail',{'domain':self.run('home_benchmark_domain_section',t),'evidence':self.run('home_benchmark_evidence',t)})
  bench=self.compose('home_benchmark_compose',{'intro':self.run('home_benchmark_intro','intro',t),'cards':grid,'scaling':self.run('home_benchmark_scaling_section',t),'runtime':self.run('home_benchmark_runtime_section',t),'compile':self.run('home_benchmark_compile_section',t),'remainder':tail})
  chapters=self.compose('home_chapters_compose',{'opening':self.run('home_opening_chapters','opening',t),'evidence':self.run('home_evidence_template',t),'benchmark':bench,'developer':self.run('home_developer_template',t),'library':self.run('home_library','library',t,catalog_summary=True),'closing':self.run('home_closing_chapter','closing',t)})
  scripts=(self.output/'home-scripts.html').read_bytes()
  write_bytes(self.output/'fragments'/t/'home_script_bundle-data.html',scripts)
  body=self.compose('home_body_compose',{'shell':self.run('home_body_shell',t),'hero':self.run('home_command','hero',t),'chapters':chapters,'scripts':scripts})
  doc=self.compose('home_document',{'head':self.run('home_head',t),'body':body},True)
  self.publish(('' if t=='en' else t+'/')+'index.html',doc)
  print(t,'home',len(doc),flush=True)
 def library(self):
  t=self.tag;write_bytes(self.folder/'rows.html',wait_shared(self.output,'rows.html'))
  body=self.compose('library_body_compose',{'shell':self.run('library_body_shell',t),'hero':self.run('library_hero','top',t),'identity':self.run('library_static_section','identity',t),'publish':self.run('library_publish','publish',t),'catalog':self.run('library_catalog_section',t,catalog_summary=True),'status':self.run('library_status','status',t),'compare':self.run('library_static_section','compare',t)})
  doc=self.compose('library_document',{'head':self.run('library_head',t),'body':body},True)
  self.publish(('' if t=='en' else t+'/')+'libraries/index.html',doc)
  print(t,'libraries',len(doc),flush=True)
 def sections(self):
  t=self.tag;prefix='' if t=='en' else t+'/'
  for page in ['blog','legal','sponsor']:
   doc=self.compose('home_document',{'head':self.run(page+'_head',t),'body':self.run(page+'_body',t)},True)
   self.publish(prefix+page+'/index.html',doc)
  for name,path in [('infra','blog/infra-cost-measured-path'),('security','blog/csf2-attack-graphs')]:self.publish(prefix+path+'/index.html',self.run('article_page',name,t))
  if t in ('en','ja'):
   for name,path in [('parity','blog/embench-c-parity-20261015'),('progress','blog/embench-progress-20261012'),('usage','blog/kotoba-murakumo-how-to-use-20261015')]:self.publish(prefix+path+'/index.html',self.run('article_page',name,t))
   self.publish(prefix+'aiueos/index.html',self.compose('home_document',{'head':self.run('aiueos_head',t),'body':self.run('aiueos_body',t)},True))
  if t=='en':self.publish('spec/org-identity/index.html',self.run('article_page','identity','en'))
  print(t,'sections complete',flush=True)

 def start_pages(self):
  for tag,path in [('en','start'),('ta','ta'),('uk','uk')]:
   self.publish(path+'/index.html',self.compose('start_document',{'head':self.run('start_card_head',tag),'body':self.run('start_card_body',tag)},True,tag))

def locale_job(output,tag):
 j=Job(output,tag)
 write_bytes(j.folder/'library-summary.tsv',(j.output/'library-summary.tsv').read_bytes())
 j.home();j.library();j.sections();return tag

def main():
 start_time=time.monotonic()
 p=argparse.ArgumentParser(description=__doc__)
 for name in ['compiler','libraries','grammar','output']:p.add_argument('--'+name,type=Path,required=True)
 p.add_argument('--packager',type=Path);p.add_argument('--linux-inputs',type=Path)
 p.add_argument('--jobs',type=int,default=3);a=p.parse_args()
 if a.jobs<1 or a.jobs>8:raise ValueError('jobs must be 1..8')
 if a.linux_inputs:
  if a.packager:raise ValueError('Linux profile does not accept the macOS --packager option')
  if (a.linux_inputs/'amu.elf').resolve(strict=True)!=a.compiler.resolve(strict=True):raise ValueError('Linux compiler argument mismatch')
  from linux_build import LinuxBuild
  b=LinuxBuild(a.output,a.linux_inputs,a.libraries,a.grammar)
 else:
  if not a.packager:raise ValueError('macOS profile requires --packager')
  b=Build(a.output,a.compiler,a.packager,a.libraries,a.grammar)
 # Docs and Ontology have their own closures and source pins in docs_build/ontology_build.
 base_recipes=(name for name in b.recipes if name not in ('docs_page','ontology_page'))
 with concurrent.futures.ThreadPoolExecutor(max_workers=a.jobs if a.linux_inputs else 1) as pool:
  for _ in pool.map(b.compile,base_recipes):pass
 closures_done=time.monotonic()
 (b.output/'data.json').write_text(json.dumps({n:str(p) for n,p in b.data.items()},indent=2)+'\n')
 ordered_tags=sorted(TAGS,key=lambda t:0 if t in ('en','ja') else 1)
 j=Job(b.output,'extras')
 with concurrent.futures.ProcessPoolExecutor(max_workers=a.jobs) as pool:
  # These producers use independent input directories. The same worker limit
  # applies to the shared preparation, start pages and locale rendering.
  shared_outputs={'library_rows':'rows.html','library_summary':'library-summary.tsv','home_script_bundle':'home-scripts.html'}
  prep={name:pool.submit(native_run,program_image(b.output/name),b.output/name) for name in shared_outputs}
  start_pages=pool.submit(j.start_pages)
  # Home and sections need only the summary and scripts; library_rows is
  # awaited by each job's library page, so locale work overlaps it (JUN-1443).
  for name in ('library_summary','home_script_bundle'):write_bytes(b.output/shared_outputs[name],prep[name].result())
  pending={pool.submit(locale_job,str(b.output),t):t for t in ordered_tags[:a.jobs]}
  try:publish_shared(b.output/shared_outputs['library_rows'],prep['library_rows'].result())
  except BaseException:
   write_bytes(b.output/(shared_outputs['library_rows']+'.failed'),b'')
   for other in pending:other.cancel()
   raise
  rest=iter(ordered_tags[a.jobs:]);completed=[]
  while pending:
   done,_=concurrent.futures.wait(pending,return_when=concurrent.futures.FIRST_COMPLETED)
   for future in done:
    tag=pending.pop(future)
    try:completed.append(future.result())
    except BaseException:
     print('FAILED LOCALE',tag,flush=True)
     for other in pending:other.cancel()
     raise
    following=next(rest,None)
    if following:pending[pool.submit(locale_job,str(b.output),following)]=following
  start_pages.result()
 if set(completed)!=set(TAGS):raise ValueError('locale set mismatch')
 static=json.loads((ROOT/'site/native/build-static-assets.json').read_text())
 for dest,source,pin in static:
  path=(ROOT/source).resolve(strict=True)
  if not path.is_relative_to(ROOT) or sha(path)!=pin:raise ValueError('static input drift '+source)
  target=b.output/'candidate'/dest
  if target.exists():raise ValueError('duplicate static destination '+dest)
  write_bytes(target,path.read_bytes());b.inputs[str(path)]=pin
 for name,kind in [('_headers','headers'),('_redirects','redirects'),('robots.txt','robots')]:
  for dest,src in [('headers','headers.txt'),('generator','generator.cljk'),('play-source','play.kotoba')]:write_bytes(j.folder/dest,(j.folder/src).read_bytes())
  write_bytes(b.output/'candidate'/name,j.run('hosting_metadata',kind))
 write_bytes(b.output/'candidate/.well-known/kotoba-libraries.json',j.run('publication_json'))
 pages=sorted((b.output/'candidate').rglob('*.html'))
 for f in pages:write_bytes(j.folder/'pages'/f.relative_to(b.output/'candidate'),f.read_bytes())
 (j.folder/'manifest.edn').write_text('['+' '.join(json.dumps('/pages/'+str(f.relative_to(b.output/'candidate'))) for f in pages)+']')
 write_bytes(b.output/'candidate/sitemap.xml',j.run('sitemap'))
 b.finish()
 files={str(f.relative_to(b.output/'candidate')):sha(f) for f in sorted((b.output/'candidate').rglob('*')) if f.is_file()}
 if len(files)!=190 or len(pages)!=133:raise ValueError(('release route count',len(files),len(pages)))
 receipt={'status':'BUILT_NATIVE_SITE_CANDIDATE','files':files,'htmlPages':len(pages),'locales':list(TAGS),'compilerSha256':sha(b.compiler),'packagerSha256':sha(b.packager),'inputsSha256':sha(b.output/'inputs.json'),'cljkInvoked':False,'published':False,'profile':getattr(b,'profile','macOS-ARM64'),'elapsedSeconds':round(time.monotonic()-start_time,2)}
 (b.output/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n');print(receipt['status'],len(files),flush=True)
 site_done=time.monotonic()
 from docs_build import extend
 extend(b.output,a.compiler,a.packager,a.libraries,a.grammar,a.linux_inputs,min(a.jobs,3))
 from research_build import extend as extend_research
 extend_research(b.output)
 from ontology_build import extend as extend_ontology
 extend_ontology(b.output,a.compiler,a.packager,a.libraries,a.grammar,a.linux_inputs)
 from play_build import extend as extend_play
 extend_play(b.output)
 from tour_build import extend as extend_tour
 extend_tour(b.output)
 from growth_build import extend as extend_growth
 extend_growth(b.output)
 # Last step: it moves the finished home pages, so nothing may follow it.
 from front_build import extend as extend_front
 extend_front(b.output,a.jobs)
 (b.output/'builder-timing.json').write_text(json.dumps({
  'closure_compilation':closures_done-start_time,
  'locale_generation':site_done-closures_done,
  'docs_generation':time.monotonic()-site_done,
 },indent=2)+'\n')
if __name__=='__main__':main()
