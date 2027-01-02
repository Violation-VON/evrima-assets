"""Exercise the installed Blender USD importer and renderer without game files."""
import json
from pathlib import Path
import sys
import tempfile

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import render


with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.mesh.primitive_cube_add(size=10, location=(0, 0, 205))
    mesh = bpy.context.object
    mat = bpy.data.materials.new('Test material')
    mat.use_nodes = True
    image = bpy.data.images.new('swatch', width=8, height=8)
    image.generated_color = (.25, .48, .1, 1)
    image.filepath_raw = str(root / 'swatch.png')
    image.file_format = 'PNG'
    image.save()
    texture = mat.node_tree.nodes.new('ShaderNodeTexImage')
    texture.image = bpy.data.images.load(image.filepath_raw)
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    mat.node_tree.links.new(texture.outputs['Color'], bsdf.inputs['Base Color'])
    mesh.data.materials.append(mat)
    if '--' in sys.argv:
        destination = Path(sys.argv[sys.argv.index('--')+1])
        destination.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.usd_export(filepath=str(destination / 'test.usda'), export_textures=True)
        (destination / 'stages.json').write_text(json.dumps(['test.usda']))
        print('Wrote portable textured fixture')
    if bpy.app.build_options.usd:
        bpy.ops.wm.usd_export(filepath=str(root / 'test.usda'), export_textures=True)
        (root / 'stages.json').write_text(json.dumps(['test.usda']))
        render.load_scene(root)
    else:
        print('USD unavailable in this Blender build')
    scene = bpy.context.scene
    render.daylight(scene)
    render.ocean()
    render.frame(scene, root, 'sample', (0, 0), 24, 128)
    result = bpy.data.images.load(str(root / 'sample.png'))
    centre = list(result.pixels[4*(64*128+64):4*(64*128+64)+3])
    corner = list(result.pixels[:3])
    assert centre[1] > centre[0] and corner[2] > corner[0], (centre, corner)
