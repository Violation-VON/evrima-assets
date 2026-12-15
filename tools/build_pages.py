"""Build a size-bounded Pages demo from validated exports, never from game archives."""
from __future__ import annotations

import argparse
import json
import hashlib
import os
import re
from pathlib import Path
import shutil
import struct
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
LIMIT = 950_000_000  # Leave room below the published-site 1 GB limit.


def file_bytes(root):
    return sum(p.stat().st_size for p in root.rglob('*') if p.is_file())


def species_name(path):
    parts = Path(path).parts
    return next((parts[i+1] for i, part in enumerate(parts[:-1]) if part.casefold() == 'dinosaurs'), None)


def build(stage, manifest_path, three, dest):
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    if dest.exists():
        shutil.rmtree(dest)
    shutil.copytree(ROOT/'site', dest)
    vendor = dest/'vendor/three'
    (vendor/'build').mkdir(parents=True)
    for name in ('three.module.js', 'three.core.js'):
        shutil.copyfile(three/'build'/name, vendor/'build'/name)
    shutil.copytree(three/'examples/jsm', vendor/'examples/jsm')
    shutil.copyfile(three/'LICENSE', vendor/'LICENSE')
    groups = {item['id']:{'name':item['name'],'id':item['id'],'textures':[],'materials':[],'metadata':[]}
              for item in manifest['species']}
    for index in manifest['species']:
        entry=groups[index['id']]
        entry['skinBindings']=index['skin']['bindings']
        entry['skinScalars']=index['skin'].get('parameters',{}).get('Scalars',{})
        entry['skinColors']=index['skin'].get('parameters',{}).get('Colors',{})
        # Eye parameters belong to a separate material, not the body material.
        eye_materials=[m for m in index['materials'] if re.search(r'_eye(?:_|\.)',m['name'],re.I)]
        if len(eye_materials)==1:
            eye=json.loads((stage/eye_materials[0]['path']).read_text(encoding='utf-8-sig'))
            entry['eyeColors']=eye.get('Parameters',{}).get('Colors',{})
            entry['eyeScalars']=eye.get('Parameters',{}).get('Scalars',{})
            entry['eyeTextures']=eye.get('Textures',{})
        else:
            entry['eyeColors']={}
            entry['eyeScalars']={}
            entry['eyeTextures']={}
        entry['skinMasked']=index['skin'].get('parameters',{}).get('Switches',{}).get('IsOpacity') is True
        native=[m for m in index['metadata'] if m.get('kind')=='visualGrowthCurve']
        if len(native)==1: entry['visualGrowthCurve']=native[0]['keys']
    shared = {'textures':[], 'materials':[], 'metadata':[]}
    curves = []
    pngs = []
    for item in manifest['files']:
        relative = Path(item['path'])
        if relative.is_absolute() or '..' in relative.parts:
            raise ValueError('Invalid export path')
        src = stage/relative
        if src.stat().st_size != item['bytes']:
            raise ValueError('Export size mismatch: '+relative.name)
        if relative.suffix.lower() not in ('.glb','.png','.json'):
            continue
        name = relative.parts[0]
        entry = groups.get(name, shared)
        url = (Path('assets')/relative).as_posix()
        out = dest/url
        if relative.suffix.lower() == '.png':
            pngs.append((src,out,url,entry))
            continue
        out.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(src,out)
        if relative.suffix.lower() == '.glb':
            if 'model' in entry:
                raise ValueError('More than one primary mesh for '+name)
            entry.update(model=url,bytes=item['bytes'])
            with src.open('rb') as glb:
                magic,version,total,length,chunk = struct.unpack('<4sIIII',glb.read(20))
                if magic != b'glTF' or version != 2 or chunk != 0x4e4f534a:
                    raise ValueError('Invalid GLB header: '+relative.name)
                doc=json.loads(glb.read(length))
            if name in ('tenontosaurus','omniraptor'):
                # Fingerprint actual sampler data, not GLB names or accessor offsets.
                with src.open('rb') as binary:
                    binary.seek(20+length)
                    bin_length,bin_kind=struct.unpack('<II',binary.read(8))
                    if bin_kind!=0x004e4942: raise ValueError('Missing GLB binary chunk')
                    base=binary.tell()
                    for clip in doc.get('animations',[]):
                        if not re.search(r'_(?:sleepidle|sittosleep|sleeptosit)$',clip['name'],re.I): continue
                        digest=hashlib.sha256()
                        for sampler in clip['samplers']:
                            for key in ('input','output'):
                                accessor=doc['accessors'][sampler[key]]
                                view=doc['bufferViews'][accessor['bufferView']]
                                width={'SCALAR':1,'VEC3':3,'VEC4':4}[accessor['type']]
                                size=accessor['count']*width*4
                                binary.seek(base+view.get('byteOffset',0)+accessor.get('byteOffset',0))
                                digest.update(binary.read(size))
                        print(f"Native clip {clip['name']}: {len(clip['channels'])} channels, sampler SHA256 {digest.hexdigest()}",flush=True)
            names=sorted({n for m in doc.get('meshes',[]) for n in m.get('extras',{}).get('targetNames',[])})
            entry['morphTargets']=names
            print(f"{name} morph targets: {', '.join(names) or '(none)'}",flush=True)
        elif len(relative.parts)>1 and relative.parts[1]=='materials':
            entry['materials'].append({'name':relative.name,'path':url})
        elif len(relative.parts)>1 and relative.parts[1]=='metadata':
            entry['metadata'].append({'name':relative.name,'path':url})
            if re.search(r'visual_?growth',relative.stem,re.I):
                curves.append({'name':relative.stem,'species':entry.get('name'),'path':url})
    if len(groups) != manifest['skinned_glbs'] or any('model' not in e for e in groups.values()):
        raise ValueError('Incomplete Pages model coverage')
    fixed_bytes = file_bytes(dest)
    if fixed_bytes >= LIMIT:
        raise RuntimeError('Original GLBs alone exceed the Pages size budget')
    total_png = sum(src.stat().st_size for src, *_ in pngs)
    original = fixed_bytes + total_png < LIMIT - 2_000_000
    for resolution in ([None] if original else [768,512,256,128]):
        for entry in [*groups.values(), shared]:
            entry['textures'].clear()
        for src,out,url,entry in pngs:
            out.parent.mkdir(parents=True,exist_ok=True)
            with Image.open(src) as img:
                width,height = img.size
                if resolution is None or max(width,height) <= resolution:
                    shutil.copyfile(src,out)
                    preview = False
                else:
                    # Preserve PNG alpha and packed channels; no JPEG conversion.
                    if img.mode not in ('RGB','RGBA','L','LA','I;16'):
                        img = img.convert('RGBA')
                    img.thumbnail((resolution,resolution),Image.Resampling.LANCZOS)
                    img.save(out,format='PNG',compress_level=6)
                    preview = True
                entry['textures'].append({'name':src.name,'path':url,
                                          'width':img.width,'height':img.height,
                                          'originalWidth':width,'originalHeight':height,
                                          'preview':preview})
        if file_bytes(dest) < LIMIT - 2_000_000:
            break
    else:
        raise RuntimeError('Unable to fit the complete model/texture demo within Pages limits')
    print(f"Shared dependencies: {len(shared['textures'])} textures, {len(shared['materials'])} materials",flush=True)
    for entry in groups.values():
        entry['textures'].extend(dict(t, name='Shared / '+t['name']) for t in shared['textures'])
        entry['materials'].extend(dict(t, name='Shared / '+t['name']) for t in shared['materials'])
        entry['metadata'].extend(dict(t,name='Shared / '+t['name']) for t in shared['metadata'])
        entry['textures'].sort(key=lambda t:t['name'].casefold())
        entry['materials'].sort(key=lambda t:t['name'].casefold())
    catalog = {'build_id':manifest['build_id'],'server_build_id':manifest['server_build_id'],
               'animation_count':manifest['animation_count'],'client_manifest':manifest['client_manifest'],
               'viewer_revision':os.environ.get('EVRIMA_VIEWER_FINGERPRINT',os.environ.get('GITHUB_SHA','local')),
               'extraction_fingerprint':manifest.get('extraction_fingerprint'), 'growth_curves':curves,'species':sorted(groups.values(),key=lambda e:e['name'].casefold())}
    (dest/'catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    (dest/'.nojekyll').touch()
    size = file_bytes(dest)
    if size >= LIMIT:
        raise RuntimeError('Pages size limit exceeded')
    resized = sum(t['preview'] for e in groups.values() for t in e['textures'] if not t['name'].startswith('Shared / ')) + sum(t['preview'] for t in shared['textures'])
    print(f'Pages demo: {len(groups)} original GLBs, {len(pngs)} textures ({resized} resized), {size:,} bytes',flush=True)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('stage',type=Path)
    p.add_argument('manifest',type=Path)
    p.add_argument('three',type=Path)
    p.add_argument('dest',type=Path)
    a = p.parse_args()
    build(a.stage,a.manifest,a.three,a.dest)
