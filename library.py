"""Normalise validated exporter output into a stable, indexed asset library."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
import shutil


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2)+'\n', encoding='utf-8')


def species_part(path):
    parts=Path(path).parts
    return next((parts[i+1] for i,p in enumerate(parts[:-1]) if p.casefold()=='dinosaurs'), None)


def source_object(path):
    s=Path(path).with_suffix('').as_posix()
    if s.startswith('TheIsle/Content/'):
        return ('/Game/'+s[len('TheIsle/Content/'):]).casefold()
    if s.startswith('Engine/Content/'):
        return ('/Engine/'+s[len('Engine/Content/'):]).casefold()
    return None


def curve_keys(path):
    data=json.loads(path.read_text(encoding='utf-8-sig'))
    if isinstance(data,list):
        for obj in data:
            if isinstance(obj,dict) and obj.get('Type')=='CurveFloat':
                keys=obj.get('Properties',{}).get('FloatCurve',{}).get('Keys',[])
                if keys and all('Time' in k and 'Value' in k for k in keys):
                    return sorted(keys,key=lambda k:k['Time'])
    return None


def normalise(stage, read_glb, packages):
    stage=Path(stage)
    dest=stage.with_name(stage.name+'-library')
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir()
    original=sorted((p for p in stage.rglob('*') if p.is_file()),key=lambda p:p.as_posix().casefold())
    models={}
    for p in original:
        if p.suffix.lower()=='.glb':
            name=species_part(p.relative_to(stage))
            if not name or name.casefold() in models:
                raise ValueError(f'Unexpected primary model {p.name}')
            models[name.casefold()]=name
    groups={slug:{'id':slug,'name':name,'model':None,'textures':[],'materials':[],'metadata':[],
                  'animations':[],'morphTargets':[],'skin':{'bindings':{},'patternTextures':[],'palettes':[]}}
            for slug,name in sorted(models.items())}
    shared={'textures':[],'materials':[],'metadata':[]}
    source_paths={}
    object_paths={}
    used=set()
    for src in original:
        rel=src.relative_to(stage)
        name=species_part(rel)
        slug=name.casefold() if name and name.casefold() in groups else 'shared'
        entry=groups.get(slug,shared)
        ext=rel.suffix.lower()
        parts=list(rel.parts)
        lower=[p.casefold() for p in parts]
        if ext=='.glb':
            target=Path(slug)/'model.glb'
            category='model'
        elif ext in {'.png','.hdr'}:
            category='textures'
            tail=parts[lower.index('textures')+1:] if 'textures' in lower else [rel.name]
            target=Path(slug)/category/Path(*tail)
        elif ext in {'.json','.mat','.props'}:
            category='materials' if ('materials' in lower and rel.stem.casefold().startswith(('mi_','m_'))) else 'metadata'
            target=Path(slug)/category/rel.name
        else:
            raise ValueError('Unexpected retained asset '+rel.as_posix())
        if target.as_posix().casefold() in used:
            suffix=hashlib.sha256(rel.as_posix().encode()).hexdigest()[:10]
            target=target.with_name(target.stem+'-'+suffix+target.suffix)
        key=target.as_posix()
        if key.casefold() in used:
            raise ValueError('Library path collision '+key)
        used.add(key.casefold())
        output=dest/target
        output.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(src,output)
        source_paths[key]=rel.as_posix()
        obj=source_object(rel)
        if obj: object_paths[obj]=key
        if category=='model':
            entry['model']=key
            doc=read_glb(src)
            entry['morphTargets']=sorted({n for m in doc.get('meshes',[]) for n in m.get('extras',{}).get('targetNames',[])})
            entry['animations']=[{'name':a['name'],'duration':max((doc['accessors'][s['input']].get('max',[0])[0] for s in a.get('samplers',[])),default=0)}
                                 for a in doc.get('animations',[])]
        else:
            item={'name':rel.name,'path':key,'source':rel.as_posix()}
            entry[category].append(item)
            if category=='metadata' and ext=='.json' and re.search(r'visual_?growth',rel.stem,re.I):
                keys=curve_keys(src)
                if keys:
                    item['keys']=keys
                    item['kind']='visualGrowthCurve'
    for slug,entry in groups.items():
        if not entry['model']:
            raise ValueError('Missing model for '+slug)
        body=None
        for mat in entry['materials']:
            if not mat['path'].endswith('.json'):continue
            data=json.loads((dest/mat['path']).read_text(encoding='utf-8-sig'))
            if not isinstance(data,dict):continue
            if re.search(r'_body\.json$',mat['name'],re.I) or 'Adult_Base_ColorOverlay' in data.get('Textures',{}):
                body=data
                break
        if body:
            for parameter,reference in body.get('Textures',{}).items():
                if not isinstance(reference,str):
                    continue
                package=reference.split('.',1)[0].casefold()
                entry['skin']['bindings'][parameter]={'source':reference,'path':object_paths.get(package)}
            entry['skin']['parameters']=body.get('Parameters',{})
        for t in entry['textures']:
            stem=Path(t['name']).stem
            if re.search(r'pattern',stem,re.I) and not re.search(r'palette|mask',stem,re.I):
                n=re.search(r'pattern_?(?:adult_?)?(\d+)',stem,re.I)
                stage_name='hatchling' if re.search(r'hatch|hatcl',stem,re.I) else 'juvenile' if re.search(r'juv',stem,re.I) else 'adult'
                entry['skin']['patternTextures'].append({**t,'stage':stage_name,
                    'filenamePatternNumber':int(n.group(1)) if n else None})
            if re.search(r'gradient|palette',t['source'],re.I):
                entry['skin']['palettes'].append(t)
        entry['availability']='present-in-client'
        write_json(dest/slug/'index.json',entry)
    write_json(dest/'shared/index.json',shared)
    write_json(dest/'index.json',{'schemaVersion':1,'species':[{'id':k,'name':v['name'],'model':v['model'],
        'index':k+'/index.json','animationCount':len(v['animations']),'availability':v['availability']} for k,v in groups.items()],
        'shared':'shared/index.json','sourcePackages':packages})
    shutil.rmtree(stage)
    dest.rename(stage)
    return source_paths
