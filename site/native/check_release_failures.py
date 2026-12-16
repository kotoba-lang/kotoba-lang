#!/usr/bin/env python3
"""Observe real native refusals, including rejection of partially emitted HTML."""
import argparse,json
from pathlib import Path
from build_support import native_run,sha,write_bytes,program_image
from build_site import Job

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--build',type=Path,required=True);a=p.parse_args();build=a.build.resolve(strict=True)
 candidate=build/'candidate';before={str(p.relative_to(candidate)):sha(p) for p in candidate.rglob('*') if p.is_file()}
 j=Job(build,'negative-controls');folder=j.folder;obs=[]
 def refuse(name,args,filename=None,replacement=None,partial=False):
  target=folder/filename if filename else None;old=target.read_bytes() if target else None
  if replacement is not None and replacement==old:raise ValueError(('negative-control mutation did not change input',name,filename))
  try:
   if target:target.write_bytes(replacement if replacement is not None else old+b' ')
   data=native_run(program_image(build/name),folder,args,expected=7)
   if bool(data)!=partial:raise ValueError(('unexpected refusal output',name,len(data),partial))
   obs.append({'producer':name,'argv':args,'modified':filename,'exit':7,'partialStdoutBytes':len(data),'candidateChanged':False})
  finally:
   if target:target.write_bytes(old)
 refuse('home_command',['hero','en'],'generator.cljk')
 refuse('home_command',['hero','../ja'])
 refuse('aiueos_body',['en'],'aiueos-release.edn')
 refuse('aiueos_body',['fr'])
 refuse('article_page',['research','fr'])
 refuse('article_page',['research-index','fr'])
 refuse('publication_json',[],'library-publication.edn')
 # Phase 3 direct S-form lang/claims.kotoba invariance & fail-closed refusal controls.
 claims_path=folder/'claims.kotoba';claims_orig=claims_path.read_bytes()
 try:
  ev_base=native_run(program_image(build/'home_evidence_template'),folder,['en'],expected=42)
  op_base=native_run(program_image(build/'home_opening_chapters'),folder,['opening','en'],expected=42)
  claims_path.write_bytes(claims_orig+b'\n; Phase 3 harmless trailing comment\n   \n')
  if native_run(program_image(build/'home_evidence_template'),folder,['en'],expected=42)!=ev_base:raise ValueError('claims.kotoba comment invariance failed for home_evidence_template')
  if native_run(program_image(build/'home_opening_chapters'),folder,['opening','en'],expected=42)!=op_base:raise ValueError('claims.kotoba comment invariance failed for home_opening_chapters')
 finally:
  claims_path.write_bytes(claims_orig)
 refuse('home_evidence_template',['en'],'claims.kotoba',claims_orig.replace(b'(:tcb',b'(:missing-tcb',1))
 refuse('home_evidence_template',['en'],'claims.kotoba',claims_orig.replace(b'(:as-of "',b'(:as-of #inst "',1))
 refuse('home_opening_chapters',['opening','en'],'claims.kotoba',claims_orig.replace(b'(:evidence\n',b'(:missing-evidence\n',1))
 refuse('home_opening_chapters',['opening','en'],'claims.kotoba',claims_orig.replace(b'not an infinite-disk claim.',b'claims unlimited physical storage.',1))
 # Phase 4A direct S-form lang/site-registries.kotoba invariance & fail-closed refusal controls.
 reg_path=folder/'site-registries.kotoba';reg_orig=reg_path.read_bytes()
 try:
  op_reg_base=native_run(program_image(build/'home_opening_chapters'),folder,['opening','en'],expected=42)
  ev_reg_base=native_run(program_image(build/'home_evidence_template'),folder,['en'],expected=42)
  cl_reg_base=native_run(program_image(build/'home_closing_chapter'),folder,['closing','en'],expected=42)
  reg_path.write_bytes(reg_orig+b'\n; Phase 4A harmless trailing comment\n   \n')
  if native_run(program_image(build/'home_opening_chapters'),folder,['opening','en'],expected=42)!=op_reg_base:raise ValueError('site-registries.kotoba comment invariance failed for home_opening_chapters')
  if native_run(program_image(build/'home_evidence_template'),folder,['en'],expected=42)!=ev_reg_base:raise ValueError('site-registries.kotoba comment invariance failed for home_evidence_template')
  if native_run(program_image(build/'home_closing_chapter'),folder,['closing','en'],expected=42)!=cl_reg_base:raise ValueError('site-registries.kotoba comment invariance failed for home_closing_chapter')
 finally:
  reg_path.write_bytes(reg_orig)
 refuse('home_opening_chapters',['opening','en'],'site-registries.kotoba',reg_orig.replace(b'(:as-of "',b'(:as-of #inst "',1))
 refuse('home_opening_chapters',['opening','en'],'site-registries.kotoba',reg_orig.replace(b':registry/typed-eval',b':registry/missing-typed-eval',1))
 refuse('home_opening_chapters',['opening','en'],'site-registries.kotoba',reg_orig.replace(b'(:enforcement :tracked-elaboration)',b'(:enforcement :untracked)',1))
 refuse('home_closing_chapter',['closing','en'],'site-registries.kotoba',reg_orig.replace(b':status :preparing',b':status :live',1))
 refuse('home_evidence_template',['en'],'site-registries.kotoba',reg_orig.replace(b':registry/docs-release',b':registry/missing-docs-release',1))
 # The native article head is emitted before an invalid section is refused.
 # Job.run must reject that stdout before any publishable fragment is staged.
 bad=b'{:title "Invalid section control" :description "Native partial output refusal" :sections ["invalid"]}'
 path=folder/'site/security-article.edn';old=path.read_bytes();failed=False
 try:
  path.write_bytes(bad)
  try:j.run('article_page','security','en')
  except RuntimeError:failed=True
  if not failed or not (folder/'failed.stdout').read_bytes().startswith(b'<!DOCTYPE html>'):raise ValueError('streaming refusal was not exercised')
  if (build/'fragments/negative-controls/article_page-security-en.html').exists():raise ValueError('failed fragment was retained as success')
  obs.append({'producer':'article_page','argv':['security','en'],'modified':'site/security-article.edn','partialStdoutBytes':(folder/'failed.stdout').stat().st_size,'failedFragmentPublished':False})
 finally:path.write_bytes(old)
 after={str(p.relative_to(candidate)):sha(p) for p in candidate.rglob('*') if p.is_file()}
 if before!=after:raise ValueError('negative controls changed candidate')
 result={'status':'PASS_NATIVE_RELEASE_REFUSALS','observations':obs,'candidateUnchanged':True,'buildReceiptSha256':sha(build/'receipt.json')}
 (build/'negative-controls.json').write_text(json.dumps(result,indent=2)+'\n');print(result['status'])
if __name__=='__main__':main()
