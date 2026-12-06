"""Stage Markdown bytes and observe native Docs generation, never render in Python."""
import argparse,concurrent.futures,hashlib,json,shutil
from pathlib import Path
from build_support import Build,ROOT,native_run,sha,write_bytes,program_image

SLUGS=('', '01-first-program','02-forms','03-reader-and-names','04-checking-and-ir','05-ipld','06-definition-identity','07-effects-and-authority','08-code-generation','09-kototama','10-runtime-performance','11-build-performance','12-reading-and-experiments','examples','language-problem-matrix','security-speed-scorecard')
COURSE_SLUGS=SLUGS[:14]
REFERENCE_SLUGS=SLUGS[14:]
MAX_SOURCE_BYTES=1048576

def source_name(tag,slug):
 stem='README' if not slug else ('examples/README' if slug=='examples' else slug)
 return stem+('.ja' if tag=='ja' else '')+'.md'

def source_path(tag,slug):
 base='docs/lang' if slug in REFERENCE_SLUGS else 'docs/learn/amu'
 return ROOT/base/source_name(tag,slug)

def route(tag,slug):
 parent='docs/' if slug in REFERENCE_SLUGS else 'docs/amu/'
 return ('ja/' if tag=='ja' else '')+parent+(slug+'/' if slug else '')

def stage_index(folder,tag):
 # Read just the first line for navigation. Markdown never enters EDN.
 rows=[]
 for slug in SLUGS:
  with source_path(tag,slug).open('rb') as source:
   heading=source.readline(4097).removesuffix(b'\n').removesuffix(b'\r')
  if not heading.startswith(b'# ') or not 2<len(heading)<=4096:
   raise ValueError('Docs source requires a bounded first-line title: '+slug)
  rows.append([slug,'/'+route(tag,slug),heading[2:].decode('utf-8')])
 write_bytes(folder/'docs-index.edn', ('['+' '.join(
  '['+' '.join(json.dumps(field,ensure_ascii=False) for field in row)+']' for row in rows)+']').encode())

def stage_chapter(folder,tag,slug):
 path=source_path(tag,slug)
 with path.open('rb') as source:
  data=source.read(MAX_SOURCE_BYTES+1)
 if len(data)>MAX_SOURCE_BYTES:
  raise ValueError('Docs source exceeds 1 MiB: '+str(path))
 write_bytes(folder/'chapter.md',data)
 return hashlib.sha256(data).hexdigest()

def render_job(build,tag,group,jobs):
 build=Path(build);folder=build/'docs-jobs'/('render-'+tag+'-'+str(group));folder.mkdir(parents=True)
 stage_index(folder,tag)
 for index,slug in enumerate(SLUGS):
  if index%jobs!=group:continue
  pin=stage_chapter(folder,tag,slug)
  dest=route(tag,slug)+'index.html'
  write_bytes(build/'candidate'/dest,native_run(program_image(build/'docs_page'),folder,['render',tag,slug,pin]))
  print('Docs',tag,slug or 'index',flush=True)
def integrate_job(build,names,group,jobs):
 build=Path(build);folder=build/'docs-jobs'/('integrate-'+str(group));folder.mkdir(parents=True)
 for index,name in enumerate(names):
  if index%jobs!=group:continue
  original=(build/'candidate'/name).read_bytes()
  write_bytes(build/'docs-base-pages'/name,original)
  write_bytes(folder/'page.html',original)
  write_bytes(build/'candidate'/name,native_run(program_image(build/'docs_page'),folder,['integrate','ja' if name.startswith('ja/') else 'en','']))
def validate_existing_program(program,built):
 # Linux locks contain absolute staging paths. Each artifact must match its
 # own lock; equivalence across directories uses source/data content pins.
 records=[]
 for folder in (program,built):
  record=json.loads((folder/'build.json').read_text())
  if sha(program_image(folder))!=record['binarySha256'] or sha(folder/'project.ksl')!=record['sourceLockSha256']:raise ValueError('Docs program/lock drift')
  records.append({k:record.get(k) for k in ('profile','sources','data')})
 if records[0]!=records[1]:raise ValueError('existing Docs source/data differs')
def extend(build,compiler,packager,libraries,grammar,linux_inputs=None,jobs=1):
 build=Path(build).resolve(strict=True);base=json.loads((build/'receipt.json').read_text());candidate=build/'candidate'
 actual={str(p.relative_to(candidate)):sha(p) for p in candidate.rglob('*') if p.is_file()}
 if base['files']!=actual or len(actual)!=189 or base['cljkInvoked'] is not False:raise ValueError('expected an intact native base candidate')
 inputs=json.loads((build/'inputs.json').read_text())
 if sha(build/'inputs.json')!=base['inputsSha256'] or any(sha(path)!=pin for path,pin in inputs.items()):raise ValueError('base input drift')
 if linux_inputs:
  from linux_build import LinuxBuild
  b=LinuxBuild(build/'docs-build',linux_inputs,libraries,grammar)
 else:b=Build(build/'docs-build',compiler,packager,libraries,grammar)
 built=b.compile('docs_page')
 program=build/'docs_page'
 if program.exists():validate_existing_program(program,built)
 else:shutil.copytree(built,program)
 examples=tuple(p for p in sorted((ROOT/'docs/learn/amu/examples').iterdir()) if p.suffix in ('.kotoba','.py','.json'))
 # Bind source bytes before workers read them; finish rejects mid-build edits.
 for p in (*tuple((ROOT/'docs/learn/amu').rglob('*.md')),*(source_path(tag,slug) for tag in ('en','ja') for slug in REFERENCE_SLUGS),*examples,ROOT/'site/docs-course.css',ROOT/'site/native/docs_build.py',ROOT/'site/native/check_docs.py',ROOT/'site/native/build-components.json'):
  b.inputs[str(p)]=sha(p)
 pages=[route(tag,slug)+'index.html' for tag in ('en','ja') for slug in SLUGS]
 extra=list(pages)
 # Each native worker receives its own scoped files and process log. Python
 # dispatches independent work; native programs alone render and rewrite HTML.
 with concurrent.futures.ProcessPoolExecutor(max_workers=jobs) as pool:
  futures=[pool.submit(render_job,str(build),tag,group,jobs) for tag in ('en','ja') for group in range(jobs)]
  for future in futures:future.result()
  names=sorted(n for n in base['files'] if n.endswith('.html'))
  futures=[pool.submit(integrate_job,str(build),names,group,jobs) for group in range(jobs)]
  for future in futures:future.result()
 for p in examples:
  dest='docs/amu/examples/'+p.name;write_bytes(candidate/dest,p.read_bytes());extra.append(dest)
 dest='docs/amu/course.css';write_bytes(candidate/dest,(ROOT/'site/docs-course.css').read_bytes());extra.append(dest)
 write_bytes(program/'page.html',(candidate/'_redirects').read_bytes())
 write_bytes(candidate/'_redirects',native_run(program_image(program),program,['redirects','en','']))
 # Re-run the existing native sitemap over the complete final page set.
 folder=build/'docs-sitemap';folder.mkdir()
 html=sorted(candidate.rglob('*.html'))
 for p in html:write_bytes(folder/'pages'/p.relative_to(candidate),p.read_bytes())
 (folder/'manifest.edn').write_text('['+' '.join(json.dumps('/pages/'+str(p.relative_to(candidate))) for p in html)+']')
 write_bytes(candidate/'sitemap.xml',native_run(program_image(build/'sitemap'),folder))
 b.finish()
 for path,pin in b.inputs.items():
  if path in inputs and inputs[path]!=pin:raise ValueError('shared base/Docs input drift '+path)
  inputs[path]=pin
 (build/'inputs.json').write_text(json.dumps(inputs,indent=2)+'\n')
 final={str(p.relative_to(candidate)):sha(p) for p in sorted(candidate.rglob('*')) if p.is_file()}
 base.update(files=final,htmlPages=len(html),docsFiles=extra,docsPages=pages,docsLanguages=['en','ja'],inputsSha256=sha(build/'inputs.json'),baseFilesBeforeDocs=actual)
 (build/'receipt.json').write_text(json.dumps(base,indent=2)+'\n')
 print('BUILT_NATIVE_DOCS',len(pages),'pages;',len(final),'total files',flush=True)
 return program

def main():
 p=argparse.ArgumentParser(description=__doc__)
 for key in ('build','compiler','libraries','grammar'):p.add_argument('--'+key,type=Path,required=True)
 p.add_argument('--jobs',type=int,choices=range(1,4),default=1)
 p.add_argument('--packager',type=Path);p.add_argument('--linux-inputs',type=Path)
 a=p.parse_args()
 if not a.linux_inputs and not a.packager:p.error('--packager is required for the macOS profile')
 extend(a.build,a.compiler,a.packager,a.libraries,a.grammar,a.linux_inputs,a.jobs)
if __name__=='__main__':main()
