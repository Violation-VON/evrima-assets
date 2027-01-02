"""Shade the named landscape weights carried by the USD mesh primvars."""
import json
from pathlib import Path

import bpy


def bindings(root):
    root = root.resolve()
    table = {}
    for file in root.rglob('*.layers.json'):
        for key, (name, ref) in json.loads(file.read_bytes()).items():
            image = (root / ref).resolve() if ref else None
            if image and (not image.is_relative_to(root) or not image.is_file()):
                raise ValueError(f'Invalid landscape texture for {name}')
            if table.setdefault(key, (name, image)) != (name, image):
                raise ValueError(f'Conflicting landscape binding for {key}')
    return table


def tint(name):
    # Approximate linear albedos for layers without a resolvable base colour.
    for terms, rgb in [
        (('sand', 'beach'), (.68, .59, .46)),
        (('cliff', 'rock', 'stone'), (.39, .36, .31)),
        (('dirt', 'mud', 'soil'), (.17, .12, .065)),
        (('road', 'gravel'), (.36, .30, .22)),
        (('forest', 'jungle', 'moss'), (.11, .16, .046)),
    ]:
        if any(term in name.casefold() for term in terms):
            return rgb
    return (.30, .32, .105)


def material(keys, table):
    mat = bpy.data.materials.new('Gateway landscape')
    mat.use_nodes = True
    tree = mat.node_tree
    new, link = tree.nodes.new, tree.links.new
    shader = tree.nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = .92
    scale = new('ShaderNodeVectorMath')
    scale.operation = 'SCALE'
    scale.inputs['Scale'].default_value = .25
    link(new('ShaderNodeNewGeometry').outputs['Position'], scale.inputs[0])
    total = colour = None
    for key in keys:
        name, path = table[key]
        attr = new('ShaderNodeAttribute')
        attr.attribute_name = key
        weight = attr.outputs['Fac']
        product = new('ShaderNodeVectorMath')
        product.operation = 'SCALE'
        link(weight, product.inputs['Scale'])
        if path:
            texture = new('ShaderNodeTexImage')
            texture.image = bpy.data.images.load(str(path), check_existing=True)
            texture.projection = 'BOX'
            texture.projection_blend = .3
            link(scale.outputs[0], texture.inputs['Vector'])
            link(texture.outputs['Color'], product.inputs[0])
        else:
            product.inputs[0].default_value = tint(name)
        if colour is None:
            colour, total = product.outputs[0], weight
        else:
            add = new('ShaderNodeVectorMath')
            add.operation = 'ADD'
            link(colour, add.inputs[0])
            link(product.outputs[0], add.inputs[1])
            colour = add.outputs[0]
            plus = new('ShaderNodeMath')
            plus.operation = 'ADD'
            link(total, plus.inputs[0])
            link(weight, plus.inputs[1])
            total = plus.outputs[0]
    normalise = new('ShaderNodeMath')
    normalise.operation = 'DIVIDE'
    normalise.inputs[0].default_value = 1
    link(total, normalise.inputs[1])
    result = new('ShaderNodeVectorMath')
    result.operation = 'SCALE'
    link(colour, result.inputs[0])
    link(normalise.outputs[0], result.inputs['Scale'])
    # Unpainted vertices use a ground colour instead of producing black holes.
    mix = new('ShaderNodeMixRGB')
    mix.inputs[1].default_value = (*tint('grass'), 1)
    link(total, mix.inputs[0])
    link(result.outputs[0], mix.inputs[2])
    link(mix.outputs[0], shader.inputs['Base Color'])
    return mat


def apply(root):
    table = bindings(root)
    if not table:
        return 0
    materials = {}
    used = set()
    count = 0
    for mesh in bpy.data.meshes:
        keys = tuple(sorted(a.name for a in mesh.attributes if a.name in table))
        if not keys:
            continue
        used.update(keys)
        if not any(table[k][1] for k in keys) and any(
                m and m.use_nodes and any(n.type == 'TEX_IMAGE' and n.image
                                          for n in m.node_tree.nodes)
                for m in mesh.materials):
            continue
        if keys not in materials:
            materials[keys] = material(keys, table)
        mesh.materials.clear()
        mesh.materials.append(materials[keys])
        count += 1
    if not used:
        raise RuntimeError('No landscape weights survived USD import')
    print(f'Landscape meshes shaded: {count}', flush=True)
    for key in sorted(used):
        name, path = table[key]
        print(f'Landscape layer {name}: {path.name if path else "fallback tint"}', flush=True)
    return count
