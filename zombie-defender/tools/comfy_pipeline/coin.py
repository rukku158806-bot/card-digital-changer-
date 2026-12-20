import bpy, bmesh, math, os
from mathutils import Matrix
WORK = os.path.dirname(os.path.abspath(__file__))
bpy.ops.wm.read_factory_settings(use_empty=True)
def mat(name, col, rough, metal):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = col; b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    return m
gold = mat('gold', (1.0, 0.72, 0.12, 1), 0.35, 0.8)
dark = mat('gold_dark', (0.85, 0.5, 0.05, 1), 0.4, 0.8)
# coin body: upright disc facing -Y (front), radius 0.5, thickness 0.14
bm = bmesh.new()
bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=0.5, radius2=0.5, depth=0.14)
bmesh.ops.bevel(bm, geom=[e for e in bm.edges if abs(e.verts[0].co.z) > 0.06 and abs(e.verts[1].co.z) > 0.06], offset=0.03, segments=1)
me = bpy.data.meshes.new('coin'); bm.to_mesh(me); bm.free()
coin = bpy.data.objects.new('coin', me); bpy.context.scene.collection.objects.link(coin); me.materials.append(gold)
# raised star on both faces
def star(z, flip):
    bm = bmesh.new(); vs = []
    for i in range(10):
        r = 0.3 if i % 2 == 0 else 0.13; a = math.pi / 2 + i * math.pi / 5
        vs.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
    f = bm.faces.new(vs if not flip else vs[::-1])
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[v for v in ext['geom'] if isinstance(v, bmesh.types.BMVert)], vec=(0, 0, 0.03 if not flip else -0.03))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    m = bpy.data.meshes.new('star'); bm.to_mesh(m); bm.free()
    o = bpy.data.objects.new('star', m); bpy.context.scene.collection.objects.link(o); m.materials.append(dark); return o
s1 = star(0.07, False); s2 = star(-0.07, True)
for o in (coin, s1, s2): o.select_set(True)
bpy.context.view_layer.objects.active = coin; bpy.ops.object.join()
coin.data.transform(Matrix.Rotation(math.radians(90), 4, 'X'))   # stand it up, faces along -Y/+Y
coin.data.transform(Matrix.Translation((0, 0, 0.5)))
bpy.ops.object.shade_flat()
print('coin faces', len(coin.data.polygons))
bpy.ops.export_scene.gltf(filepath=os.path.join(WORK, '..', 'zombie-defender', 'models', 'coin.glb'), export_format='GLB')
