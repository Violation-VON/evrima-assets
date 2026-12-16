"""Inspect cooked client class defaults and data assets for slope/sliding settings."""
from __future__ import annotations
import argparse
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
from pipeline import CONFIG, client_files, get_keys, run, ensure_export_ok, batches, valid_usmap, write_json

PROPERTY = re.compile(r'slid|slope|walkable|floorangle|floorz|incline|steep|hill|groundangle|groundnormal|surfaceangle', re.I)
MOVEMENT = re.compile(r'movement|locomotion|slid|slope|walkable|incline|steep|hill|character|dinosaur|playerpawn|playable', re.I)
BLUEPRINT = re.compile(r'^(?:bp|abp|bpc|bpi|da|dt|att|curve|cfg|gc|ge|ga|ti|skel)_', re.I)

def rank(path):
    name = PurePosixPath(path).stem
    low = path.lower()
    if PROPERTY.search(name):
        return 0
    if re.search(r'movement|locomotion|pawn', name, re.I):
        return 1
    if BLUEPRINT.match(name) and re.search(r'/core/characters/|/characters/dinosaurs/|/blueprints/characters/|/gameplay/|/movement/', low):
        if re.search(r'^(?:abp|ge|ga|curve)_', name, re.I) and not MOVEMENT.search(name):
            return None
        return 2
    if BLUEPRINT.match(name) and MOVEMENT.search(name):
        return 3
    return None

def evidence(value, prefix='', matched=False):
    if isinstance(value, dict):
        for k,v in value.items():
            path = prefix+'.'+k if prefix else k
            yield from evidence(v,path,matched or bool(PROPERTY.search(k)))
    elif isinstance(value,list):
        for i,v in enumerate(value):
            yield from evidence(v,f'{prefix}[{i}]',matched)
    elif matched or (isinstance(value,str) and PROPERTY.search(value) and re.search(r'Class|Name|ObjectPath|ObjectName|Function|Super',prefix,re.I)):
        yield {'property':prefix,'value':value}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--work',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    args=parser.parse_args()
    work=args.work.resolve()
    out=args.output.resolve()
    out.mkdir(parents=True,exist_ok=False)
    cli=Path(os.environ['EVRIMA_CLI']).resolve()
    mapping=work/'Mappings.usmap'
    if not valid_usmap(mapping):
        raise RuntimeError('Invalid mappings')
    shipping,paks=client_files(work)
    keys,_=get_keys(shipping,work,CONFIG,work/'logs')
    mount=work/'movement-mount'
    mount.mkdir()
    temporary=work/'movement-json'
    temporary.mkdir()
    try:
        for path in paks.iterdir():
            if path.is_file() and path.suffix.lower() in {'.pak','.utoc','.ucas','.sig'}:
                os.link(path,mount/path.name)
        base=[cli,'-i',mount,'-g',CONFIG['engine'],'-m',mapping]
        for key in keys:
            base.extend(['-k',key])
        logs=work/'logs'
        logs.mkdir(exist_ok=True)
        result=run([*base,'-l','-f','auto','-p','*.uasset'],cwd=cli.parent,timeout=300,log=logs/'movement-discovery.log',quiet=True)
        ensure_export_ok(result)
        packages=sorted({line.strip().replace('\\','/') for line in result.splitlines()
                         if re.fullmatch(r'[\w./ -]+\.uasset',line.strip().replace('\\','/'),re.I)},key=str.casefold)
        ranked=sorted((rank(p),p) for p in packages if rank(p) is not None)
        chosen=[p for _,p in ranked[:600]]
        write_json(out/'inventory.json',{'all_packages':len(packages),'candidate_count':len(ranked),'selected_count':len(chosen),
                       'candidates':[{'priority':priority,'path':p} for priority,p in ranked]})
        if not chosen:
            raise RuntimeError('No movement candidates discovered')
        print(f'{len(packages)} assets; {len(ranked)} movement candidates; selected {len(chosen)}',flush=True)
        rows=[]
        failures=[]
        scanned=0
        for i,group in enumerate(batches(chosen,20)):
            dest=temporary/str(i)
            dest.mkdir()
            listing=temporary/f'{i}.txt'
            listing.write_text('\n'.join(group)+'\n',encoding='utf-8')
            try:
                result=run([*base,'-c',listing,'-o',dest,'-y','-f','json'],cwd=cli.parent,timeout=180,
                           log=logs/f'movement-{i}.log',quiet=True)
                ensure_export_ok(result)
            except Exception as exc:
                failures.append({'batch':i,'packages':group,'error_type':type(exc).__name__})
            files=list(dest.rglob('*.json'))
            for file in files:
                try:
                    data=json.loads(file.read_text(encoding='utf-8-sig'))
                    if not isinstance(data,list):
                        continue
                    scanned+=1
                    for obj in data:
                        if not isinstance(obj,dict):
                            continue
                        matches=list(evidence(obj))
                        if matches:
                            rows.append({'file':file.relative_to(dest).as_posix(),'type':obj.get('Type'),'name':obj.get('Name'),
                                         'class':obj.get('Class'),'super':obj.get('Super'),'template':obj.get('Template'),
                                         'matches':matches})
                except (ValueError,OSError) as exc:
                    failures.append({'file':file.relative_to(dest).as_posix(),'error_type':type(exc).__name__})
            shutil.rmtree(dest)
            write_json(out/'evidence.json',rows)
            write_json(out/'summary.json',{'selected':len(chosen),'scanned_files':scanned,'matching_objects':len(rows),
                        'failed_batches_or_files':failures,'candidate_selection_truncated':len(ranked)>len(chosen),
                        'limitation':'Cooked serialized properties, not proof of effective native movement rules.'})
            print(f'Batch {i+1}: {scanned} files, {len(rows)} matching objects',flush=True)
        if not scanned:
            raise RuntimeError('No candidate packages decoded')
        # Numeric matches are useful in the runner log; full paths and context are in the artifact.
        for row in rows:
            for match in row['matches']:
                if isinstance(match['value'],(int,float,bool)) and PROPERTY.search(match['property']):
                    print(f"{row['file']} {row['name']} {match['property']} = {match['value']}",flush=True)
    finally:
        shutil.rmtree(mount)

if __name__=='__main__':
    main()
