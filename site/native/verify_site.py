#!/usr/bin/env python3
"""Observe a native site candidate; optionally compare an independent reference.

This observer never invokes either renderer. Reference comparison is optional,
explicit, and records the reference hashes; it is not a native-build fallback.
"""
import argparse,hashlib,json,re,xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import urljoin,urlsplit
from check_footers import Tree,normalize
from build_support import sha
STAMPS={'site/native/'+n+'.kotoba' for n in ['home_body_shell','library_body_shell','article_body','blog_body','legal_body','sponsor_body','start_card_body','aiueos_body']}
def dom(data,url,native=False):
 tree=Tree();tree.feed(data.decode());tree.close()
 if len(tree.stack)!=1:raise ValueError('unclosed document '+url)
 def walk(n):
  if not isinstance(n,list):return
  attrs=dict(n[1])
  if n[0]=='a' and 'hreflang' in attrs and attrs.get('aria-current') in ('true','page'):attrs['aria-current']='page'
  if n[0]=='article' and attrs.get('lang')=='en' and attrs.get('translate')=='no':
   if native and re.search(r'/((ar)|(arz)|(ur))/blog/$',url) and attrs.get('dir')!='ltr':raise ValueError('English island lacks LTR direction')
   attrs.setdefault('dir','ltr')
  n[1]=tuple(sorted((k,urljoin(url,v) if k in ('href','src','poster') and v else v) for k,v in attrs.items()))
  if native and n[0]=='code' and n[2] and len(n[2])==1 and isinstance(n[2][0],str) and n[2][0] in STAMPS:n[2]=['site/generate.cljk']
  for c in n[2]:walk(c)
  if n[0]=='head':
   metadata=[c for c in n[2] if isinstance(c,list) and (c[0]=='meta' or (c[0]=='link' and dict(c[1]).get('rel')!='stylesheet'))]
   rest=[c for c in n[2] if c not in metadata]
   n[2]=rest+sorted(metadata,key=repr)
 walk(tree.root);return normalize(tree.root)
def differences(a,b,path=''):
 if a==b:return []
 if type(a)!=type(b) or not isinstance(a,tuple):return [(path,str(a)[:500],str(b)[:500])]
 if len(a)!=len(b):return [(path+'#length',len(a),len(b))]
 out=[]
 for i,(x,y) in enumerate(zip(a,b)):out+=differences(x,y,path+'/'+str(i))
 return out


DATED=('embench-c-parity-20261015','embench-progress-20261012','kotoba-murakumo-how-to-use-20261015')
def find(node,tag):
 result=[]
 def visit(n):
  if not isinstance(n,tuple) or len(n)!=3 or not isinstance(n[0],str):return
  if n[0]==tag:result.append(n)
  for c in n[2]:visit(c)
 visit(node);return result

def one(node,tag):
 result=find(node,tag)
 if len(result)!=1:raise ValueError(('expected one',tag,len(result)))
 return result[0]

def rewrite(node,fn):
 if not isinstance(node,tuple) or len(node)!=3 or not isinstance(node[0],str):return node
 return fn((node[0],node[1],tuple(rewrite(c,fn) for c in node[2])))

def correct_japanese_library(data):
 # Exact existing native corrections, already covered by section observers.
 text=data.decode()
 text=text.replace('href="/ja/libraries/">日本語</a>','href="/libraries/">English</a>')
 old='<p class="kot-lead">その 2,215 公開リポジトリ内の <code class="kot-code">kotoba-lang</code> 組織、タグ語彙と共に 組織の GitHub トピック使用。名前、説明、またはでフィルター。 任意のタグの組み合わせ。</p>'
 new='<p class="kot-lead"><code class="kot-code">kotoba-lang</code> の公開リポジトリ 2,215 件を掲載しています。GitHub のトピックと共通のタグを使い、名前・説明・タグの組み合わせで絞り込めます。</p>'
 return text.replace(old,new).encode()

def qualify_identity(actual,port,url,ordinary):
 expected=dom((port/'identity-article.html').read_bytes(),url)
 if one(actual,'article')!=one(expected,'article'):raise ValueError('identity article differs from authored source observation')
 meta=json.loads((port/'identity-metadata.json').read_text())
 if one(actual,'title')[2]!=(meta['title'],):raise ValueError('identity title')
 descriptions=[dict(n[1]).get('content') for n in find(actual,'meta') if dict(n[1]).get('name')=='description']
 if descriptions!=[meta['description']]:raise ValueError('identity description')
 if find(actual,'style')!=find(ordinary,'style') or find(actual,'script')!=find(ordinary,'script'):raise ValueError('identity shared style/scripts')
 header=one(actual,'header');links=[dict(n[1]) for n in find(header,'a') if 'hreflang' in dict(n[1])]
 if [(n['hreflang'],n['href']) for n in links]!=[('en',url)]:raise ValueError('identity unpublished locale link')

def qualify_dated(name,expected,actual,port,url):
 tag='ja' if name.startswith('ja/') else 'en';slug=next(s for s in DATED if '/'+s+'/' in '/'+name)
 observed={kind:one(dom((port/(tag+'-'+slug+'-'+kind+'.html')).read_bytes(),url),kind) for kind in ('header','footer')}
 if tag=='ja':
  def local_aiueos(n):
   if n[0]=='a' and dict(n[1]).get('href')=='https://kotoba-lang.org/aiueos/':
    attrs=dict(n[1]);attrs['href']='https://kotoba-lang.org/ja/aiueos/';return (n[0],tuple(sorted(attrs.items())),n[2])
   return n
  observed['header']=rewrite(observed['header'],local_aiueos)
 for kind,node in observed.items():
  if one(actual,kind)!=node:raise ValueError(('dated chrome does not match source observation',name,kind))
 def adjust(n):
  if n[0] in observed:return observed[n[0]]
  if tag=='ja' and n[0]=='a' and dict(n[1]).get('class')=='kot-skip':return (n[0],n[1],(json.loads((Path(__file__).resolve().parents[2]/'site/i18n/ja.json').read_text())[hashlib.sha256(b'Skip to content').hexdigest()],))
  return n
 expected=rewrite(expected,adjust)
 if tag=='ja':
  guard='\n\npre,code,kbd,samp{direction:ltr;unicode-bidi:isolate}pre{text-align:left}'
  def strip(n):
   if n[0]=='style':
    if len(n[2])!=1 or not n[2][0].endswith(guard):raise ValueError('unexpected native bilingual code guard')
    return (n[0],n[1],(n[2][0][:-len(guard)],))
   return n
  actual=rewrite(actual,strip)
 return expected,actual

def unwrap_phase3_claims(node):
 if not isinstance(node,tuple) or len(node)!=3 or not isinstance(node[0],str):return node
 attrs=dict(node[1])
 href=attrs.get('href','')
 if node[0]=='a' and href=='https://kotoba-lang.org/ns/kotoba/claims.kotoba' and len(node[2])==1:
  child=node[2][0]
  if isinstance(child,tuple) and child[0]=='code' and child[2]==('lang/claims.kotoba',):
   return ('code',child[1],('lang/claims.kotoba',))
 if node[0]=='a' and (href.startswith('https://kotoba-lang.org/ns/kotoba/#claim/') or href.startswith('https://kotoba-lang.org/ns/kotoba/#product-default/')) and len(node[2])==1:
  child=node[2][0]
  if isinstance(child,tuple) and child[0]=='span':return child
 return (node[0],node[1],tuple(unwrap_phase3_claims(c) for c in node[2]))

def normalize_legacy_claims_code(node):
 if not isinstance(node,tuple) or len(node)!=3 or not isinstance(node[0],str):return node
 if node[0]=='code' and node[2] in (('lang/safety-claims.edn',),('lang/product-defaults.edn',)):
  return ('code',node[1],('lang/claims.kotoba',))
 return (node[0],node[1],tuple(normalize_legacy_claims_code(c) for c in node[2]))

def observe(build,reference=None,port_reference=None):
 root=build/'candidate';receipt=json.loads((build/'receipt.json').read_text())
 if sha(build/'inputs.json')!=receipt['inputsSha256']:raise ValueError('input manifest drift')
 build_inputs=json.loads((build/'inputs.json').read_text())
 if not any(k.endswith('/lang/claims.kotoba') for k in build_inputs):raise ValueError('Phase 3 cutover missing lang/claims.kotoba in build inputs')
 if not any(k.endswith('/lang/site-registries.kotoba') for k in build_inputs):raise ValueError('Phase 4A cutover missing lang/site-registries.kotoba in build inputs')
 if any(k.endswith('/lang/safety-claims.edn') or k.endswith('/lang/product-defaults.edn') for k in build_inputs):
  raise ValueError('Phase 3 cutover violation: legacy safety-claims.edn or product-defaults.edn staged in build inputs')
 if receipt.get('status')!='BUILT_NATIVE_SITE_CANDIDATE' or receipt.get('cljkInvoked') is not False:raise ValueError('not a native build receipt')
 files={str(p.relative_to(root)):sha(p) for p in root.rglob('*') if p.is_file()}
 if files!=receipt['files'] or len(files)!=190+len(receipt.get('docsFiles',[]))+len(receipt.get('researchFiles',[]))+len(receipt.get('ontologyFiles',[]))+len(receipt.get('playFiles',[]))+len(receipt.get('tourFiles',[]))+len(receipt.get('growthFiles',[]))+len(receipt.get('frontFiles',[])):raise ValueError('candidate file/hash drift')
 sitemap=ET.parse(root/'sitemap.xml');canonical_urls=set();json.loads((root/'.well-known/kotoba-libraries.json').read_text())
 report={'status':'PASS_NATIVE_SITE_OBSERVATION','buildReceiptSha256':sha(build/'receipt.json'),'files':files,'reference':{},'differences':{},'generatorStampNormalization':sorted(STAMPS),'published':False,'reviewedPortDifferences':{},'normalizationRules':['URL resolution','explicit native generator stamps','head metadata field order (style/script order retained)','equivalent hreflang aria-current true/page','LTR English source islands','Phase 3 S-form claims.kotoba provenance and /ns/kotoba/# anchor links'],'phase3DirectClaimsCutover':True}
 programs={}
 for manifest in sorted(build.glob('*/build.json')):
  record=json.loads(manifest.read_text());image=manifest.parent/record.get('image','entry.macho');lock=manifest.parent/'project.ksl'
  if sha(image)!=record['binarySha256'] or sha(lock)!=record['sourceLockSha256']:raise ValueError('native program drift '+manifest.parent.name)
  programs[manifest.parent.name]={'binarySha256':sha(image),'sourceLockSha256':sha(lock),'buildManifestSha256':sha(manifest)}
  if record.get('profile')=='Linux-x86_64':
   runner=Path(record['runner']['path'])
   if sha(runner)!=record['runner']['sha256']:raise ValueError('Linux runner drift')
   programs[manifest.parent.name].update(image=record['image'],runnerSha256=sha(runner))
 report['nativePrograms']=programs
 if port_reference:
  report['portReference']={str(p.relative_to(port_reference)):sha(p) for p in port_reference.rglob('*') if p.is_file()}
 if reference:
  refs={str(p.relative_to(reference)):sha(p) for p in reference.rglob('*') if p.is_file()}
  if refs.keys()!=files.keys():raise ValueError(('route sets differ',sorted(refs.keys()-files.keys()),sorted(files.keys()-refs.keys())))
  report['reference']=refs
 for name in sorted(files):
  f=root/name;data=f.read_bytes()
  if name.endswith('.html'):
   if name.startswith('anatomy/'):continue # Authored static assets, digest checked by build.
   if not data.startswith(b'<!DOCTYPE html>\n<html '):raise ValueError('document envelope '+name)
   if b'KOTOBA_' in data or b'UNQUALIFIED EVIDENCE FOR TEST' in data or b'UNQUALIFIED LIBRARY STATUS FOR TEST' in data:raise ValueError('fixture/slot '+name)
   if b'selfhost check' in data or (b'brew install kotoba\n' in data and 'kotoba-murakumo-how-to-use-20261015' not in name):raise ValueError('stale CLI install command '+name)
   path='/' + (name[:-10] if name.endswith('index.html') else name)
   canonical='https://kotoba-lang.org'+path
   matches=re.findall(rb'<link\b[^>]*rel="canonical"[^>]*>',data)
   if len(matches)!=1 or ('href="'+canonical+'"').encode() not in matches[0]:raise ValueError('canonical '+name)
   canonical_urls.add(canonical)
   actual=dom(data,canonical,True)
   if name.endswith('overview/index.html'):
    anchors=[dict(a[1]).get('href','') for a in find(actual,'a')]
    if anchors.count('https://kotoba-lang.org/ns/kotoba/claims.kotoba')!=2:raise ValueError(('missing Phase 3 /ns/kotoba/claims.kotoba provenance links',name))
    if not any(h.startswith('https://kotoba-lang.org/ns/kotoba/#claim/') for h in anchors):raise ValueError(('missing Phase 3 /ns/kotoba/#claim/ anchor links',name))
    if not any(h.startswith('https://kotoba-lang.org/ns/kotoba/#product-default/') for h in anchors):raise ValueError(('missing Phase 3 /ns/kotoba/#product-default/ anchor links',name))
   if reference:
    raw_expected=(reference/name).read_bytes()
    if name=='ja/libraries/index.html':
     raw_expected=correct_japanese_library(raw_expected)
    expected=dom(raw_expected,canonical)
    if port_reference and name=='spec/org-identity/index.html':
     qualify_identity(actual,port_reference,canonical,dom((reference/'blog/infra-cost-measured-path/index.html').read_bytes(),'https://kotoba-lang.org/blog/infra-cost-measured-path/'))
     report['reviewedPortDifferences'][name]='Legacy CLJK emits an empty body and undefined metadata for this registered route. Native article/title/description match the separately observed authored identity view; CSS and control scripts match the ordinary source article.'
     ds=[]
    elif port_reference and any('/'+slug+'/' in '/'+name for slug in DATED):
     expected,actual=qualify_dated(name,expected,actual,port_reference,canonical)
     report['reviewedPortDifferences'][name]='Metadata ordering/current-link enum normalized; Japanese chrome is checked against explicit catalog-localized source observations and the native LTR code guard is checked exactly.'
     ds=differences(actual,expected)
    else:ds=differences(unwrap_phase3_claims(actual),normalize_legacy_claims_code(expected))
    if ds:report['differences'][name]=ds
  elif reference:
   expected=(reference/name).read_bytes()
   if name=='.well-known/kotoba-libraries.json':equal=json.loads(data)==json.loads(expected)
   elif name=='sitemap.xml':
    urls=lambda content:[e.text for e in ET.fromstring(content).iter('{http://www.sitemaps.org/schemas/sitemap/0.9}loc')]
    actual_urls=urls(data);expected_urls=urls(expected)
    if port_reference and expected_urls.count('https://kotoba-lang.org')==1:
     expected_urls=[('https://kotoba-lang.org/spec/org-identity/' if u=='https://kotoba-lang.org' else u) for u in expected_urls]
     report['reviewedPortDifferences'][name]='Replace legacy undefined identity canonical with the authored spec route; all canonical URLs and duplicate counts are checked.'
    equal=sorted(actual_urls)==sorted(expected_urls) and len(actual_urls)==len(set(actual_urls))
   else:equal=data==expected
   if not equal:report['differences'][name]=[('bytes',hashlib.sha256(data).hexdigest(),hashlib.sha256(expected).hexdigest())]
 listed=[e.text for e in sitemap.iter('{http://www.sitemaps.org/schemas/sitemap/0.9}loc')]
 if set(listed)!=canonical_urls or len(listed)!=len(canonical_urls):raise ValueError('sitemap differs from actual page canonicals')
 if receipt.get('docsFiles'):
  from check_docs import observe_pages
  report['docs']=observe_pages(build)
 if receipt.get('researchFiles'):
  expected_research_routes=(
   ('en','research/index.html','research/'),
   ('ja','ja/research/index.html','research/'),
   ('en','research/disk-format-filesystem-20261201/index.html','research/disk-format-filesystem-20261201/'),
   ('ja','ja/research/disk-format-filesystem-20261201/index.html','research/disk-format-filesystem-20261201/'),
   ('en','research/ontology-as-code-12-models-20261220/index.html','research/ontology-as-code-12-models-20261220/'),
   ('ja','ja/research/ontology-as-code-12-models-20261220/index.html','research/ontology-as-code-12-models-20261220/'),
   ('en','research/git-worktree-disk-oac-20261220/index.html','research/git-worktree-disk-oac-20261220/'),
   ('ja','ja/research/git-worktree-disk-oac-20261220/index.html','research/git-worktree-disk-oac-20261220/'),
  )
  expected_research=[rel for _,rel,_ in expected_research_routes]
  if receipt.get('researchPages')!=expected_research or receipt.get('researchFiles')!=expected_research:raise ValueError('research route set mismatch')
  for tag,rel_path,base_slug in expected_research_routes:
   canonical='https://kotoba-lang.org/'+('' if tag=='en' else 'ja/')+base_slug
   page_node=dom((root/rel_path).read_bytes(),canonical,True)
   if dict(one(page_node,'html')[1]).get('lang')!=tag:raise ValueError('research lang '+rel_path)
   one(page_node,'h1')
   head_links=[dict(n[1]) for n in find(one(page_node,'head'),'link')]
   if [l.get('href') for l in head_links if l.get('rel')=='canonical']!=[canonical]:raise ValueError('research canonical '+rel_path)
   for lang,exp_url in (('en','https://kotoba-lang.org/'+base_slug),('ja','https://kotoba-lang.org/ja/'+base_slug)):
    if not any(l.get('rel')=='alternate' and l.get('hreflang')==lang and l.get('href')==exp_url for l in head_links):raise ValueError('research alternate '+rel_path)
   anchors=[dict(n[1]) for n in find(page_node,'a')]
   for lang,exp_url in (('en','https://kotoba-lang.org/'+base_slug),('ja','https://kotoba-lang.org/ja/'+base_slug)):
    if not any(a.get('hreflang')==lang and a.get('href')==exp_url for a in anchors):raise ValueError('research switcher '+rel_path)
   docs_expected='https://kotoba-lang.org/'+('ja/' if tag=='ja' else '')+'docs/amu/'
   if not any(a.get('href')==docs_expected for a in anchors):raise ValueError('research docs link '+rel_path)
   for a in anchors:
    href=a.get('href','')
    if href.startswith('https://kotoba-lang.org/'):
     sp=urlsplit(href).path
     if sp!='/' and sp.lstrip('/') not in files and (sp.rstrip('/')+'/index.html').lstrip('/') not in files:raise ValueError(('research broken route',rel_path,href))
  report['research']={'pages':len(expected_research),'languages':['en','ja'],'sameOriginNavigation':True}
 if receipt.get('ontologyFiles'):
  from check_ontology import observe_ontology
  report['ontology']=observe_ontology(build)
 if receipt.get('playFiles'):
  from check_play import check_build as observe_play
  observe_play(build)
  report['play']={'files':len(receipt['playFiles']),'pages':len(receipt['playPages']),'wasmSha256':receipt.get('playWasmSha256')}
 if receipt.get('tourFiles'):
  from check_tour import check_build as observe_tour
  observe_tour(build)
  report['tour']={'files':len(receipt['tourFiles']),'pages':len(receipt['tourPages']),'tourJsonSha256':receipt.get('tourJsonSha256')}
 if receipt.get('frontFiles'):
  from check_front import check_build as observe_front
  report['front']=observe_front(build)
 if report['differences']:report['status']='NATIVE_SITE_DIFFERENCES_REVIEW_REQUIRED'
 (build/'observation.json').write_text(json.dumps(report,indent=2,ensure_ascii=False)+'\n')
 return report

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--build',required=True,type=Path);p.add_argument('--reference',type=Path);p.add_argument('--port-reference',type=Path);a=p.parse_args()
 result=observe(a.build.resolve(strict=True),a.reference.resolve(strict=True) if a.reference else None,a.port_reference.resolve(strict=True) if a.port_reference else None)
 print(result['status'],len(result['files']),'files',len(result['differences']),'differences')
 if result['differences']:raise SystemExit(1)
if __name__=='__main__':main()
