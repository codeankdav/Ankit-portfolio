"""
AY NEXUS — Blender 4.3.2 Visual Quality Review Renderer (Read-Only on GLB)
Imports public/models/ay-nexus.glb unchanged and renders 6 locked studio frames:
  0%, 20%, 40%, 60%, 75%, 100% + a 3x2 composite contact sheet.
"""

import math
import os
import bpy
import numpy as np
from mathutils import Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
GLB_PATH = os.path.join(REPO_ROOT, "public", "models", "ay-nexus.glb")
OUT_DIR = os.path.join(REPO_ROOT, "reviews", "ay-nexus")

STAGES = [
    ("01_assembled_00pct.png", 0.00),
    ("02_unlocked_20pct.png", 0.20),
    ("03_expansion_40pct.png", 0.40),
    ("04_internal_reveal_60pct.png", 0.60),
    ("05_energy_activation_75pct.png", 0.75),
    ("06_reassembled_100pct.png", 1.00),
]


def setup_render_engine(scene):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    use_gpu = any(d.type == "METAL" for d in prefs.devices)
    for d in prefs.devices:
        d.use = (d.type == "METAL") if use_gpu else (d.type == "CPU")
    scene.cycles.device = "GPU" if use_gpu else "CPU"
    scene.cycles.samples = 64
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 6
    scene.cycles.transparent_max_bounces = 8

    scene.render.resolution_x = 1200
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"

    # Clean studio AgX / Filmic tone mapping
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        scene.view_settings.view_transform = "Filmic"
    scene.view_settings.exposure = 0.25

    # Restrained glare compositor node (subtle cyan highlight, never blowing out geometry)
    scene.use_nodes = True
    tree = scene.node_tree
    tree.nodes.clear()
    rl = tree.nodes.new("CompositorNodeRLayers")
    glare = tree.nodes.new("CompositorNodeGlare")
    glare.glare_type = "FOG_GLOW"
    glare.quality = "HIGH"
    glare.threshold = 1.65
    glare.size = 6
    glare.mix = -0.78
    comp = tree.nodes.new("CompositorNodeComposite")
    tree.links.new(rl.outputs["Image"], glare.inputs["Image"])
    tree.links.new(glare.outputs["Image"], comp.inputs["Image"])


def setup_studio_environment(scene):
    # Dark graphite studio ambient world
    world = bpy.data.worlds.new("AY_Studio_World")
    scene.world = world
    world.use_nodes = True
    wnodes = world.node_tree.nodes
    wlinks = world.node_tree.links
    wnodes.clear()
    bg = wnodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.038, 0.044, 0.062, 1.0)
    bg.inputs["Strength"].default_value = 0.9
    out = wnodes.new("ShaderNodeOutputWorld")
    wlinks.new(bg.outputs["Background"], out.inputs["Surface"])

    # Dark graphite matte pedestal floor slightly below heatsink bottom (z=-0.22)
    bpy.ops.mesh.primitive_plane_add(size=24.0, location=(0, 0, -0.22))
    floor = bpy.context.active_object
    floor.name = "Studio_Floor"
    fmat = bpy.data.materials.new("MAT_Studio_Floor")
    fmat.use_nodes = True
    bsdf = fmat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.025, 0.029, 0.040, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.55
    bsdf.inputs["Metallic"].default_value = 0.15
    floor.data.materials.append(fmat)

    def add_area_light(name, loc, target, energy, color, size_x, size_y=None):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.color = color
        ldata.shape = "RECTANGLE" if size_y else "SQUARE"
        ldata.size = size_x
        if size_y:
            ldata.size_y = size_y
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        scene.collection.objects.link(lobj)
        lobj.location = loc
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        return lobj

    # 1. Large soft studio key light (front-right-above)
    add_area_light("Studio_Key", (4.8, -4.6, 5.4), (0, 0, 0.35), 420.0, (0.97, 0.98, 1.0), 5.5, 4.2)
    # 2. Broad cool studio fill light (front-left)
    add_area_light("Studio_Fill", (-5.2, -4.2, 3.2), (0, 0, 0.35), 210.0, (0.76, 0.85, 0.98), 6.5, 4.8)
    # 3. Overhead titanium specular strip (highlights brushed metal tops & rings)
    add_area_light("Studio_TopStrip", (0.2, 0.4, 6.2), (0, 0, 0.3), 180.0, (0.94, 0.97, 1.0), 6.0, 2.2)
    # 4. Controlled cyan-slate rim light (separates rear silhouette from dark studio backdrop)
    add_area_light("Studio_Rim", (-3.8, 5.2, 3.4), (0, 0, 0.35), 320.0, (0.58, 0.88, 1.0), 4.8, 3.6)


def setup_camera(scene):
    cam_data = bpy.data.cameras.new("Review_Camera")
    cam_data.lens = 50.0
    cam_data.sensor_width = 36.0
    cam_obj = bpy.data.objects.new("Review_Camera", cam_data)
    scene.collection.objects.link(cam_obj)

    # Consistent three-quarter elevated product camera angle framing closed & 3.57x1.41x3.57 expanded states
    loc = Vector((4.15, -4.35, 3.15))
    target = Vector((0.0, 0.0, 0.36))
    cam_obj.location = loc
    cam_obj.rotation_euler = (target - loc).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj
    return cam_obj


def build_contact_sheet(paths, labels, out_path):
    # Load all 6 rendered PNGs via Blender images and assemble clean 3x2 grid with dark gutters
    imgs = [bpy.data.images.load(p) for p in paths]
    w, h = imgs[0].size
    tw, th = w // 2, h // 2  # Downscale 2x -> 600x450 tiles -> 1840x930 contact sheet
    gutter = 20
    cols, rows = 3, 2
    out_w = cols * tw + (cols + 1) * gutter
    out_h = rows * th + (rows + 1) * gutter

    canvas = np.zeros((out_h, out_w, 4), dtype=np.float32)
    canvas[:, :, 0] = 0.03
    canvas[:, :, 1] = 0.035
    canvas[:, :, 2] = 0.05
    canvas[:, :, 3] = 1.0

    for idx, img in enumerate(imgs):
        arr = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, 4))
        # Fast clean 2x box filter downsample
        tile = 0.25 * (arr[0::2, 0::2] + arr[1::2, 0::2] + arr[0::2, 1::2] + arr[1::2, 1::2])
        c = idx % cols
        r = (rows - 1) - (idx // cols)  # Blender image row 0 is bottom!
        x0 = gutter + c * (tw + gutter)
        y0 = gutter + r * (th + gutter)
        canvas[y0:y0 + th, x0:x0 + tw] = tile
        bpy.data.images.remove(img)

    sheet = bpy.data.images.new("ContactSheet", width=out_w, height=out_h, alpha=True)
    sheet.pixels.foreach_set(canvas.ravel())
    sheet.filepath_raw = out_path
    sheet.file_format = "PNG"
    sheet.save()
    bpy.data.images.remove(sheet)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB_PATH)

    scene = bpy.context.scene
    scene.render.fps = 30

    # Determine exact imported max frame across all actions
    max_frame = 0.0
    for obj in bpy.data.objects:
        if obj.animation_data and obj.animation_data.action:
            max_frame = max(max_frame, obj.animation_data.action.frame_range[1])

    setup_render_engine(scene)
    setup_studio_environment(scene)
    setup_camera(scene)

    rendered_paths = []
    for filename, pct in STAGES:
        exact_f = pct * max_frame
        f_int = int(math.floor(exact_f))
        sub = exact_f - f_int
        scene.frame_set(f_int, subframe=sub)
        bpy.context.view_layer.update()

        out_file = os.path.join(OUT_DIR, filename)
        scene.render.filepath = out_file
        bpy.ops.render.render(write_still=True)
        rendered_paths.append(out_file)
        print(f"Rendered {filename} (pct={pct*100:.0f}%, frame={exact_f:.2f}/{max_frame:.2f})")

    sheet_path = os.path.join(OUT_DIR, "contact_sheet_ay_nexus.png")
    build_contact_sheet(rendered_paths, [s[0] for s in STAGES], sheet_path)
    print(f"Saved contact sheet: {sheet_path}")


if __name__ == "__main__":
    main()
