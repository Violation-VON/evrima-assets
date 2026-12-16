"""Run in Blender background mode. USD importer retains material bindings and UVs."""
import bpy,sys,json,math,collections
from pathlib import Path
from mathutils import Vector
def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)
def camera(scene,scale,res):
    data=bpy.data.cameras.new("Gateway orthographic")
    data.type="ORTHO";data.ortho_scale=scale;data.clip_start=1;data.clip_end=50000
    obj=bpy.data.objects.new("Gateway top-down",data);scene.collection.objects.link(obj)
    obj.location=(0,0,12000);obj.rotation_euler=(0,0,0);scene.camera=obj
    scene.render.resolution_x=res;scene.render.resolution_y=res;scene.render.resolution_percentage=100
def mesh_bounds(objs):
    lo=Vector((float("inf"),)*3);hi=Vector((-float("inf"),)*3);count=0
    for o in objs:
        if o.type!="MESH":continue
        count+=1
        for c in o.bound_box:
            p=o.matrix_world@Vector(c)
            for i in range(3):lo[i]=min(lo[i],p[i]);hi[i]=max(hi[i],p[i])
    return {"mesh_objects":count,"min":list(lo) if count else None,"max":list(hi) if count else None}
def imported(path):
    available=set(bpy.ops.wm.usd_import.get_rna_type().properties.keys())
    kwargs={"filepath":str(path)}
    optional={"import_materials":True,"import_usd_preview":True,"import_meshes":True,
        "import_cameras":False,"import_lights":False,"import_volumes":False,"import_skeletons":False,
        "import_blendshapes":False,"import_visible_only":True,"apply_unit_conversion":True,
        "support_scene_instancing":True,"import_all_materials":False}
    kwargs.update({k:v for k,v in optional.items() if k in available})
    before=set(bpy.data.objects)
    result=bpy.ops.wm.usd_import(**kwargs)
    if "FINISHED" not in result:raise RuntimeError(f"USD import failed: {path}")
    return set(bpy.data.objects)-before
def calibrate(directory):
    p=directory/"unit-calibration.usda"
    p.write_text('#usda 1.0\n(\n metersPerUnit = 0.01\n upAxis = "Z"\n)\ndef Mesh "Probe" {\n point3f[] points = [(0,0,0),(100,0,0),(0,100,0)]\n int[] faceVertexCounts = [3]\n int[] faceVertexIndices = [0,1,2]\n}\n')
    objects=imported(p);b=mesh_bounds(objects)
    if not b["mesh_objects"] or abs(b["max"][0]-1)>0.001:
        raise RuntimeError(f"USD centimetre conversion failed: {b}")
    p.unlink();clear()
def pack_images():
    missing=[];packed=0
    for img in bpy.data.images:
        if img.source!="FILE":continue
        try:
            if not img.packed_file:
                if not Path(bpy.path.abspath(img.filepath,library=img.library)).is_file():
                    missing.append(img.filepath);continue
                img.pack()
            if img.packed_file:packed+=1
        except Exception as e:missing.append(str(e))
    return {"packed_images":packed,"missing_images":missing}
def import_batch(config):
    clear();calibrate(Path(config["report"]).parent)
    scene=bpy.context.scene
    col=bpy.data.collections.new(config["collection"]);scene.collection.children.link(col)
    errors=[];n=0
    for p in config["stages"]:
        before=set(bpy.data.collections)
        objs=imported(p)
        n+=len(objs)
        for o in objs:
            # Preserve parent transforms and instancing collections. Reparent
            # collection membership only for scene objects, not hidden prototypes.
            if any(c.name in scene.collection.children.keys() for c in o.users_collection) or scene.collection in o.users_collection:
                for c in list(o.users_collection):c.objects.unlink(o)
                col.objects.link(o)
        for c in set(bpy.data.collections)-before:
            if c==col:continue
            if c.name in scene.collection.children.keys():
                scene.collection.children.unlink(c)
                col.children.link(c)
    bpy.context.view_layer.update()
    report=mesh_bounds(col.all_objects)
    report.update(pack_images());report.update({"imported_objects":n,"materials":len(bpy.data.materials),
        "mesh_datablocks":len(bpy.data.meshes),"stages":len(config["stages"]),
        "geometry_nodes_objects":sum(any(m.type=="NODES" for m in o.modifiers) for o in col.all_objects)})
    Path(config["report"]).write_text(json.dumps(report,indent=2))
    bpy.ops.wm.save_as_mainfile(filepath=config["output"],compress=True)
def assemble(root,pilot=False):
    clear();scene=bpy.context.scene
    scene.unit_settings.system="METRIC";scene.unit_settings.scale_length=1
    for file in sorted((root/"libraries").glob("*.blend")):
        with bpy.data.libraries.load(str(file),link=True,relative=True) as (source,target):
            target.collections=[file.stem]
        for col in target.collections:
            if col:scene.collection.children.link(col)
    # Ocean reference surface at the directly measured 202.10 m, not the
    # original enormous camera-centred tile system. Shader is explicitly approximate.
    bpy.ops.mesh.primitive_plane_add(size=12192,location=(0,0,202.10))
    ocean=bpy.context.object;ocean.name="Ocean surface - measured 202.10 m"
    mat=bpy.data.materials.new("Ocean - approximate Blender shader");mat.use_nodes=True
    p=mat.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value=(.025,.12,.17,1)
    p.inputs["Roughness"].default_value=.22
    ocean.data.materials.append(mat)
    camera(scene,12192,12192)
    if pilot:
        bounds=mesh_bounds([o for o in scene.objects if o != ocean])
        if bounds["min"] is None:raise RuntimeError("No imported pilot meshes")
        lo,hi=Vector(bounds["min"]),Vector(bounds["max"])
        center=(lo+hi)/2
        scene.camera.location=(center.x,center.y,12000)
        scene.camera.data.ortho_scale=max(hi.x-lo.x,hi.y-lo.y,1)*1.1
        scene.render.resolution_x=scene.render.resolution_y=1600
        ocean.hide_render=True

    scene.world=bpy.data.worlds.new("Daylight");scene.world.use_nodes=True
    scene.world.node_tree.nodes.get("Background").inputs[0].default_value=(.45,.55,.7,1)
    scene.world.node_tree.nodes.get("Background").inputs[1].default_value=.5
    sun=bpy.data.lights.new("Sun",type="SUN");sun.energy=3
    obj=bpy.data.objects.new("Sun",sun);scene.collection.objects.link(obj);obj.rotation_euler=(.55,-.4,-.4)
    scene.render.engine="CYCLES";scene.cycles.samples=8
    scene.render.image_settings.file_format="PNG"
    scene.render.filepath="//Gateway-top-down.png"
    bpy.ops.wm.save_as_mainfile(filepath=str(root/"Gateway.blend"),compress=True)
    # Render a smaller independently inspectable preview, leaving saved full
    # camera setup at 12192 pixels square. Use CPU for hosted runners.
    scene.render.resolution_percentage=100 if pilot else 12
    scene.render.filepath=str(root/"Gateway-preview.png")
    bpy.ops.render.render(write_still=True)
    (root/"scene-report.json").write_text(json.dumps({"camera_scale_m":12192,"render_px":[12192,12192],
        "linked_libraries":len(list((root/"libraries").glob("*.blend"))),
        "material_limitations":"USD Preview Surface; complex Unreal shaders not exactly reproduced; ocean shader approximate"},indent=2))
if __name__=="__main__":
    cmd,arg=sys.argv[sys.argv.index("--")+1:]
    if cmd=="import":import_batch(json.loads(Path(arg).read_text()))
    elif cmd=="assemble":assemble(Path(arg))
    elif cmd=="pilot":assemble(Path(arg),pilot=True)
    else:raise ValueError(cmd)
