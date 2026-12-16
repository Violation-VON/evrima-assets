"""Native asset identity and material/growth metadata shared by the library and demo."""
from pathlib import Path
import json
import struct


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def read_glb(path):
    with path.open('rb') as file:
        file.seek(12)
        length, _ = struct.unpack('<I4s', file.read(8))
        return json.loads(file.read(length))


def object_path(source):
    path = str(source).replace('\\', '/').rsplit('.', 1)[0].casefold()
    if path.startswith('theisle/content/'):
        return '/game/' + path[len('theisle/content/'):]
    if path.startswith('engine/content/'):
        return '/engine/' + path[len('engine/content/'):]
    return path


def texture_path(reference, objects):
    source = (reference.get('ObjectPath') or reference.get('AssetPathName')) if isinstance(reference, dict) else reference
    return objects.get(object_path(source)) if source else None


def material_role(data):
    textures = data.get('Textures', {})
    colors = data.get('Parameters', {}).get('Colors', {})
    if 'Color_Iris_Primary' in colors or 'Iris Texture' in textures:
        return 'eyes'
    if 'Adult_Base_ColorOverlay' in textures:
        return 'body'
    return None


def material_slots(document):
    return [material.get('name', '') for material in document.get('materials', [])]


def material_for_role(materials, slots, role):
    candidates = [(item, data) for item, data in materials if material_role(data) == role]
    slot_names = {name.casefold() for name in slots}
    assigned = [(item, data) for item, data in candidates
                if Path(item['name']).stem.casefold() in slot_names]
    return next(iter(assigned or candidates), (None, {}))[1] if len(assigned or candidates) == 1 else {}


def scale_curves(stage, species):
    candidates = []
    for item in species['metadata']:
        if not item['name'].casefold().endswith('_scale.json'):
            continue
        for data in read_json(stage / item['path']):
            if data.get('Type') == 'CurveLinearColor':
                candidates.append(data)
    canonical_name = f"att_{species['id']}_scale"
    preferred = [data for data in candidates if data['Name'].casefold() == canonical_name]
    selected = preferred or candidates
    if len(selected) != 1:
        return None
    properties = selected[0]['Properties']
    ordinary = properties.get('FloatCurves', {}).get('Keys', [])
    prime = properties.get('FloatCurves[1]', {}).get('Keys', [])
    return {'ordinary': ordinary, 'prime': prime or ordinary}
