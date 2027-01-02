"""Render the complete textured scene in north-up orthographic tiles."""
from pathlib import Path
import math
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import landscape
from scene import import_roots as scene_stages

SPAN = 12192
SEA = 202.10
OVERVIEW = 2048
EDGE = 1920
COUNT = 20


def imported(path):
    available=set(bpy.ops.wm.usd_import.get_rna_type().properties.keys())
    kwargs={"filepath":str(path)}
    optional={"import_materials":True,"import_usd_preview":True,"import_meshes":True,
        "import_cameras":False,"import_lights":False,"import_volumes":False,"import_skeletons":False,
        "import_blendshapes":False,"import_visible_only":True,"apply_unit_conversion":True,
        "support_scene_instancing":True,"import_all_materials":False}
    kwargs.update({k:v for k,v in optional.items() if k in available})
    result=bpy.ops.wm.usd_import(**kwargs)
    if "FINISHED" not in result:raise RuntimeError(f"USD import failed: {path}")


def load_scene(root):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    stages = scene_stages(root)
    for i, stage in enumerate(stages):
        if i % 50 == 0:
            print(f'Importing stage {i+1}/{len(stages)}', flush=True)
        imported(stage)
    bpy.context.view_layer.update()
    landscape.apply(root)
    images = [im for im in bpy.data.images if im.source == 'FILE']
    missing = [im.name for im in images if not im.packed_file
               and not Path(bpy.path.abspath(im.filepath)).is_file()]
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
    if not meshes or not images or missing:
        raise RuntimeError(f'{len(meshes)} meshes, {len(images)} textures, missing {missing[:8]}')
    print(f'{len(meshes)} mesh objects, {len(images)} texture references', flush=True)


def daylight(scene):
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 8
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.cycles.transparent_max_bounces = 16
    scene.render.use_persistent_data = True
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.world = bpy.data.worlds.new('Tropical daylight')
    scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes.get('Background')
    sky.inputs[0].default_value = (.58, .72, 1, 1)
    sky.inputs[1].default_value = .38
    sun = bpy.data.lights.new('Sun', 'SUN')
    sun.energy = 4
    sun.color = (1, .95, .85)
    sun.angle = math.radians(.65)
    lamp = bpy.data.objects.new('Sun', sun)
    scene.collection.objects.link(lamp)
    lamp.rotation_euler = Vector((.48, -.54, -.82)).to_track_quat('-Z', 'Y').to_euler()
    data = bpy.data.cameras.new('Overhead')
    data.type = 'ORTHO'
    data.clip_end = 20000
    camera = bpy.data.objects.new('Overhead', data)
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.dither_intensity = 0


def ocean():
    # Blend camera-visible surfaces below sea level towards deep water.
    # Preserve the original material above sea level.
    bpy.ops.mesh.primitive_plane_add(size=SPAN+100, location=(0, 0, SEA-400))
    bed = bpy.data.materials.new('Deep water')
    bed.use_nodes = True
    bpy.context.object.data.materials.append(bed)
    for material in bpy.data.materials:
        if not material.use_nodes:
            continue
        tree = material.node_tree
        out = tree.get_output_node('CYCLES')
        if not out or not out.inputs['Surface'].links:
            continue
        original = out.inputs['Surface'].links[0].from_socket
        node = tree.nodes.new
        link = tree.links.new
        split = node('ShaderNodeSeparateXYZ')
        link(node('ShaderNodeNewGeometry').outputs['Position'], split.inputs[0])
        depth = node('ShaderNodeMapRange')
        depth.inputs['From Min'].default_value = SEA
        depth.inputs['From Max'].default_value = SEA-65
        link(split.outputs['Z'], depth.inputs[0])
        ramp = node('ShaderNodeValToRGB')
        ramp.color_ramp.elements.remove(ramp.color_ramp.elements[1])
        for pos, rgb in [(0, (.10,.49,.43)), (.045, (.012,.24,.25)),
                         (.22, (.005,.077,.14)), (1, (.003,.022,.066))]:
            stop = ramp.color_ramp.elements.new(pos) if pos else ramp.color_ramp.elements[0]
            stop.color = (*rgb, 1)
        link(depth.outputs[0], ramp.inputs[0])
        shader = node('ShaderNodeBsdfDiffuse')
        link(ramp.outputs[0], shader.inputs['Color'])
        factor = node('ShaderNodeMath')
        factor.operation = 'MULTIPLY'
        factor.use_clamp = True
        factor.inputs[1].default_value = 40
        link(depth.outputs[0], factor.inputs[0])
        mix = node('ShaderNodeMixShader')
        link(factor.outputs[0], mix.inputs[0])
        link(original, mix.inputs[1])
        link(shader.outputs[0], mix.inputs[2])
        link(mix.outputs[0], out.inputs['Surface'])


def frame(scene, folder, name, centre, span, pixels):
    scene.camera.data.ortho_scale = span
    scene.camera.location = (*centre, 3000)
    scene.render.resolution_x = scene.render.resolution_y = pixels
    scene.render.filepath = str(folder / (name + '.png'))
    bpy.ops.render.render(write_still=True)


def render(folder, mode):
    scene = bpy.context.scene
    folder.mkdir(exist_ok=True, parents=True)
    daylight(scene)
    ocean()
    frame(scene, folder, 'overview', (0, 0), SPAN, OVERVIEW)
    step = SPAN / COUNT
    if mode == 'preview':
        # The harbour and enclosure are useful material and scale checks.
        for name, u, v in [('port', .925, .28), ('enclosure', .47, .60),
                           ('forest', .51, .42)]:
            frame(scene, folder, name, ((u-.5)*SPAN, (.5-v)*SPAN), step, EDGE)
        return
    for y in range(COUNT):
        for x in range(COUNT):
            centre = ((x+.5)*step-SPAN/2, SPAN/2-(y+.5)*step)
            frame(scene, folder, f'{y:02}-{x:02}', centre, step, EDGE)


if __name__ == '__main__':
    source, output, mode = sys.argv[sys.argv.index('--')+1:]
    load_scene(Path(source))
    render(Path(output), mode)
