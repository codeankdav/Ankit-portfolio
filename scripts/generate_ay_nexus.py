"""
AY NEXUS — Automated Blender 4.3+ Architectural Core Generator
Creates a precision multi-layered futuristic intelligence-processing mechanism
with beveled mechanical components, parent-child rigging, industrial PBR materials,
and a reversible 6-stage scroll-ready master animation exported to GLB.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python scripts/generate_ay_nexus.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Euler, Vector

OUTPUT_PATH = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "public", "models", "ay-nexus.glb")
)

FRAME_START = 1
FRAME_END = 240
FPS = 30


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth_with_bevel(obj):
    if obj.type != "MESH":
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True


def add_bevel_modifier(obj, width=0.012, segments=2):
    mod = obj.modifiers.new(name="Bevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(28)
    mod.harden_normals = False
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def make_material(
    name,
    base_color,
    metallic=0.85,
    roughness=0.28,
    alpha=1.0,
    emission_color=None,
    emission_strength=0.0,
    coat_weight=0.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat_weight
    if emission_color is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission_color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    if alpha < 1.0:
        mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else "BLEND"
    return mat


def create_materials():
    return {
        "titanium": make_material("MAT_Brushed_Titanium", (0.52, 0.57, 0.64), 0.88, 0.26),
        "ceramic": make_material("MAT_Graphite_Ceramic", (0.09, 0.11, 0.15), 0.28, 0.36, coat_weight=0.35),
        "anodized": make_material("MAT_Dark_Anodized_Alum", (0.18, 0.22, 0.28), 0.84, 0.31),
        "copper": make_material("MAT_Copper_Pathway", (0.76, 0.43, 0.22), 0.92, 0.20),
        "silver": make_material("MAT_Silver_Conductive", (0.80, 0.84, 0.90), 0.94, 0.16),
        "sapphire": make_material("MAT_Sapphire_Glass", (0.64, 0.85, 0.96), 0.06, 0.06, alpha=0.30, coat_weight=0.8),
        "cyan": make_material(
            "MAT_Cyan_Optical_Core",
            (0.45, 0.92, 1.0),
            0.15,
            0.18,
            emission_color=(0.24, 0.84, 1.0),
            emission_strength=2.2,
        ),
    }


def link_obj(obj, parent=None, collection=None):
    target_col = collection or bpy.context.scene.collection
    if obj.name not in target_col.objects:
        target_col.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def make_empty(name, location=(0, 0, 0), rotation=(0, 0, 0), parent=None):
    emp = bpy.data.objects.new(name, None)
    emp.empty_display_type = "PLAIN_AXES"
    emp.empty_display_size = 0.15
    emp.location = location
    emp.rotation_euler = rotation
    link_obj(emp, parent=parent)
    return emp


def create_octagonal_plate(name, radius, thickness, corner_chamfer=0.14, mat=None, parent=None):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bm = bmesh.new()

    pts = []
    for i in range(8):
        ang = math.radians(22.5 + i * 45.0)
        pts.append((math.cos(ang) * radius, math.sin(ang) * radius, -thickness * 0.5))

    verts_bot = [bm.verts.new(p) for p in pts]
    verts_top = [bm.verts.new((p[0], p[1], thickness * 0.5)) for p in pts]
    bm.faces.new(verts_bot[::-1])
    bm.faces.new(verts_top)
    for i in range(8):
        j = (i + 1) % 8
        bm.faces.new([verts_bot[i], verts_bot[j], verts_top[j], verts_top[i]])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    if mat:
        obj.data.materials.append(mat)
    link_obj(obj, parent=parent)
    add_bevel_modifier(obj, width=min(corner_chamfer * 0.15, thickness * 0.22), segments=2)
    set_smooth_with_bevel(obj)
    return obj


def create_stepped_ring(name, inner_r, outer_r, height, bevel_w=0.014, segments=64, mat=None, parent=None):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bm = bmesh.new()

    h2 = height * 0.5
    c = min(bevel_w, (outer_r - inner_r) * 0.25, height * 0.25)
    profile = [
        Vector((inner_r, 0, -h2 + c)),
        Vector((inner_r + c, 0, -h2)),
        Vector((outer_r - c, 0, -h2)),
        Vector((outer_r, 0, -h2 + c)),
        Vector((outer_r, 0, h2 - c)),
        Vector((outer_r - c, 0, h2)),
        Vector((inner_r + c, 0, h2)),
        Vector((inner_r, 0, h2 - c)),
    ]

    rings = []
    for s in range(segments):
        ang = (s / segments) * math.pi * 2.0
        ca, sa = math.cos(ang), math.sin(ang)
        ring_verts = []
        for pv in profile:
            v = bm.verts.new((pv.x * ca, pv.x * sa, pv.z))
            ring_verts.append(v)
        rings.append(ring_verts)

    n_prof = len(profile)
    for s in range(segments):
        ns = (s + 1) % segments
        for p in range(n_prof):
            np = (p + 1) % n_prof
            bm.faces.new([rings[s][p], rings[ns][p], rings[ns][np], rings[s][np]])

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    if mat:
        obj.data.materials.append(mat)
    link_obj(obj, parent=parent)
    set_smooth_with_bevel(obj)
    return obj


def create_box(name, size, location=(0, 0, 0), rotation=(0, 0, 0), bevel=0.008, mat=None, parent=None):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = location
    obj.rotation_euler = rotation
    if mat:
        obj.data.materials.append(mat)
    link_obj(obj, parent=parent)
    if bevel > 0:
        add_bevel_modifier(obj, width=bevel, segments=2)
    set_smooth_with_bevel(obj)
    return obj


def create_cylinder(name, radius, depth, verts=24, location=(0, 0, 0), rotation=(0, 0, 0), bevel=0.004, mat=None, parent=None):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=radius, radius2=radius, depth=depth)
    bm.to_mesh(mesh)
    bm.free()
    obj.location = location
    obj.rotation_euler = rotation
    if mat:
        obj.data.materials.append(mat)
    link_obj(obj, parent=parent)
    if bevel > 0:
        add_bevel_modifier(obj, width=bevel, segments=2)
    set_smooth_with_bevel(obj)
    return obj


def create_curved_tube(name, points, radius, mat=None, parent=None):
    curve_data = bpy.data.curves.new(name + "_Curve", type="CURVE")
    curve_data.dimensions = "3D"
    curve_data.resolution_u = 16
    curve_data.bevel_depth = radius
    curve_data.bevel_resolution = 4

    spline = curve_data.splines.new("NURBS")
    spline.points.add(len(points) - 1)
    for idx, pt in enumerate(points):
        spline.points[idx].co = (pt[0], pt[1], pt[2], 1.0)
    spline.use_endpoint_u = True

    curve_obj = bpy.data.objects.new(name, curve_data)
    link_obj(curve_obj, parent=parent)
    bpy.context.view_layer.objects.active = curve_obj
    curve_obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    curve_obj.select_set(False)
    if mat:
        curve_obj.data.materials.append(mat)
    set_smooth_with_bevel(curve_obj)
    return curve_obj


def create_ay_monogram(name, location, scale=0.14, mat=None, parent=None):
    txt = bpy.data.curves.new(name + "_Text", type="FONT")
    txt.body = "AY"
    txt.align_x = "CENTER"
    txt.align_y = "CENTER"
    txt.extrude = 0.08
    txt.bevel_depth = 0.015
    txt.bevel_resolution = 2

    obj = bpy.data.objects.new(name, txt)
    obj.location = location
    obj.scale = (scale, scale, scale)
    link_obj(obj, parent=parent)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.convert(target="MESH")
    obj.select_set(False)
    if mat:
        obj.data.materials.append(mat)
    set_smooth_with_bevel(obj)
    return obj


def build_ay_nexus():
    clear_scene()
    mats = create_materials()

    # Master Root Group
    root = make_empty("AY_NEXUS_ROOT")

    # =========================================================================
    # 1. CHASSIS BASE, PILLARS & HEATSINK INFRASTRUCTURE
    # =========================================================================
    chassis_grp = make_empty("GRP_Core_Chassis", parent=root)

    # Lower machined stepped heatsink base plate
    create_octagonal_plate("Chassis_Base_Heatsink", radius=0.92, thickness=0.12, mat=mats["anodized"], parent=chassis_grp)
    create_stepped_ring("Chassis_Base_Retaining_Collar", 0.56, 0.86, 0.09, mat=mats["titanium"], parent=chassis_grp).location = (0, 0, -0.09)
    create_octagonal_plate("Chassis_Upper_Bridge", radius=0.68, thickness=0.07, mat=mats["titanium"], parent=chassis_grp).location = (0, 0, 0.62)

    # 12 Radial CNC heatsink fins on base underside
    for i in range(12):
        ang = (i / 12) * math.pi * 2
        fx = math.cos(ang) * 0.72
        fy = math.sin(ang) * 0.72
        create_box(
            f"Heatsink_Fin_{i+1:02d}",
            size=(0.30, 0.025, 0.08),
            location=(fx, fy, -0.09),
            rotation=(0, 0, ang),
            bevel=0.004,
            mat=mats["ceramic"],
            parent=chassis_grp,
        )

    # 4 Precision Vertical Guide Pillars anchoring base -> upper bridge
    pillar_angles = [math.radians(45 + k * 90) for k in range(4)]
    crown_telescopic_rods = []
    for idx, ang in enumerate(pillar_angles):
        px = math.cos(ang) * 0.56
        py = math.sin(ang) * 0.56
        create_cylinder(
            f"Chassis_Tension_Pillar_{idx+1:02d}",
            radius=0.036,
            depth=0.92,
            verts=20,
            location=(px, py, 0.14),
            bevel=0.003,
            mat=mats["silver"],
            parent=chassis_grp,
        )
        create_cylinder(
            f"Pillar_Base_Nut_{idx+1:02d}",
            radius=0.058,
            depth=0.055,
            verts=6,
            location=(px, py, -0.05),
            bevel=0.006,
            mat=mats["titanium"],
            parent=chassis_grp,
        )
        create_cylinder(
            f"Pillar_Collar_Collar_{idx+1:02d}",
            radius=0.054,
            depth=0.06,
            verts=12,
            location=(px, py, 0.62),
            bevel=0.005,
            mat=mats["anodized"],
            parent=chassis_grp,
        )

    # 4 Telescoping Linear Guide Rail Assemblies bolted to chassis periphery
    door_angles = [math.radians(k * 90) for k in range(4)]
    telescopic_rail_bars = []
    for idx, ang in enumerate(door_angles):
        rail_mount = make_empty(f"Chassis_Rail_Mount_{idx+1:02d}", rotation=(0, 0, ang), parent=chassis_grp)
        # Rigid rail sleeve anchored firmly from r=0.56 to r=0.98 inside closed silhouette
        for z_off in (-0.18, 0.18):
            create_box(
                f"Guide_Rail_Sleeve_{idx+1:02d}_{'B' if z_off < 0 else 'T'}",
                size=(0.44, 0.056, 0.056),
                location=(0.77, 0, z_off),
                bevel=0.006,
                mat=mats["anodized"],
                parent=rail_mount,
            )
        # Animated telescoping rail carrier sliding coaxially inside Guide_Rail_Sleeve
        rail_bar_grp = make_empty(f"GRP_Telescopic_RailBar_{idx+1:02d}", location=(0.74, 0, 0), parent=rail_mount)
        telescopic_rail_bars.append(rail_bar_grp)
        for z_off in (-0.18, 0.18):
            create_cylinder(
                f"Linear_Guide_Bar_{idx+1:02d}_{'B' if z_off < 0 else 'T'}",
                radius=0.018,
                depth=0.72,
                verts=14,
                location=(0, 0, z_off),
                rotation=(0, math.pi / 2, 0),
                bevel=0.002,
                mat=mats["silver"],
                parent=rail_bar_grp,
            )

    # =========================================================================
    # 2. CENTRAL AY INTELLIGENCE PROCESSOR DIE ASSEMBLY (GRP_Processor_Core)
    # =========================================================================
    proc_grp = make_empty("GRP_Processor_Core", location=(0, 0, 0.06), parent=root)

    create_box("Processor_Substrate_Wafer", size=(0.48, 0.48, 0.045), location=(0, 0, 0), bevel=0.008, mat=mats["ceramic"], parent=proc_grp)
    create_stepped_ring("Processor_Heat_Spreader_Ring", 0.17, 0.26, 0.055, bevel_w=0.01, segments=32, mat=mats["titanium"], parent=proc_grp).location = (0, 0, 0.03)
    create_cylinder("Processor_Cyan_Energy_Die", radius=0.145, depth=0.07, verts=32, location=(0, 0, 0.045), bevel=0.005, mat=mats["cyan"], parent=proc_grp)
    create_ay_monogram("Processor_AY_Engraving", location=(0, -0.008, 0.088), scale=0.145, mat=mats["silver"], parent=proc_grp)

    # Sapphire glass dome lens shielding the central AY processor
    create_stepped_ring("Processor_Sapphire_Lens_Bezel", 0.15, 0.21, 0.035, bevel_w=0.007, segments=32, mat=mats["anodized"], parent=proc_grp).location = (0, 0, 0.085)
    create_cylinder("Processor_Sapphire_Cover", radius=0.155, depth=0.024, verts=32, location=(0, 0, 0.098), bevel=0.004, mat=mats["sapphire"], parent=proc_grp)

    # 24 Copper Micro-Leads around processor wafer perimeter
    for side in range(4):
        ang = side * (math.pi / 2)
        for pin in range(-2, 3):
            offset = pin * 0.072
            lx = math.cos(ang) * 0.24 - math.sin(ang) * offset
            ly = math.sin(ang) * 0.24 + math.cos(ang) * offset
            create_box(
                f"Processor_Copper_Lead_{side}_{pin+2}",
                size=(0.045, 0.022, 0.018),
                location=(lx, ly, -0.008),
                rotation=(0, 0, ang),
                bevel=0.003,
                mat=mats["copper"],
                parent=proc_grp,
            )

    # 8 Optical Fibre Data Conduits linking processor bay to lower chassis ports
    for i in range(8):
        ang = math.radians(22.5 + i * 45)
        r_in = 0.26
        r_mid = 0.42
        r_out = 0.50
        pts = [
            (math.cos(ang) * r_in, math.sin(ang) * r_in, 0.05),
            (math.cos(ang) * r_mid, math.sin(ang) * r_mid, 0.01),
            (math.cos(ang) * r_out, math.sin(ang) * r_out, -0.05),
        ]
        create_curved_tube(
            f"Optical_Data_Conduit_{i+1:02d}",
            pts,
            radius=0.014,
            mat=mats["cyan"] if i % 2 == 0 else mats["copper"],
            parent=chassis_grp,
        )

    # =========================================================================
    # 3. STACKED CIRCUIT BOARDS, MICROCHIPS & MEMORY MODULES
    # =========================================================================
    pcb_lower = make_empty("GRP_Circuit_Stack_Lower", location=(0, 0, 0.16), parent=root)
    pcb_upper = make_empty("GRP_Circuit_Stack_Upper", location=(0, 0, 0.34), parent=root)

    for deck_name, deck_grp, z_flip in [("Lower", pcb_lower, 1), ("Upper", pcb_upper, -1)]:
        create_stepped_ring(f"PCB_{deck_name}_RingBoard", 0.29, 0.62, 0.042, bevel_w=0.008, segments=48, mat=mats["ceramic"], parent=deck_grp)
        # Inner copper & outer silver bus traces routed around board
        create_stepped_ring(f"PCB_{deck_name}_Copper_Bus", 0.32, 0.36, 0.048, bevel_w=0.004, segments=48, mat=mats["copper"], parent=deck_grp)
        create_stepped_ring(f"PCB_{deck_name}_Silver_Bus", 0.54, 0.57, 0.048, bevel_w=0.004, segments=48, mat=mats["silver"], parent=deck_grp)

        # 4 Bearing sleeves riding around vertical guide pillars
        for p_idx, ang in enumerate(pillar_angles):
            create_cylinder(
                f"PCB_{deck_name}_PillarSleeve_{p_idx+1:02d}",
                radius=0.05,
                depth=0.068,
                verts=16,
                location=(math.cos(ang) * 0.56, math.sin(ang) * 0.56, 0),
                bevel=0.004,
                mat=mats["titanium"],
                parent=deck_grp,
            )

        # 8 Microchips & 4 Memory Modules seated cleanly on board surface
        for m_idx in range(8):
            ang = math.radians(m_idx * 45)
            rm = 0.45
            mx, my = math.cos(ang) * rm, math.sin(ang) * rm
            is_mem = m_idx % 2 == 0
            chip_size = (0.11, 0.065, 0.036) if is_mem else (0.07, 0.07, 0.028)
            create_box(
                f"PCB_{deck_name}_{'MemoryModule' if is_mem else 'Microchip'}_{m_idx+1:02d}",
                size=chip_size,
                location=(mx, my, 0.032),
                rotation=(0, 0, ang),
                bevel=0.005,
                mat=mats["anodized"] if is_mem else mats["titanium"],
                parent=deck_grp,
            )
            # Copper connector trace strip into inner bus
            create_box(
                f"PCB_{deck_name}_Trace_{m_idx+1:02d}",
                size=(0.08, 0.016, 0.012),
                location=(math.cos(ang) * 0.37, math.sin(ang) * 0.37, 0.025),
                rotation=(0, 0, ang),
                bevel=0.002,
                mat=mats["copper"],
                parent=deck_grp,
            )

    # =========================================================================
    # 4. CONCENTRIC MECHANICAL RINGS & PRECISION BEARINGS
    # =========================================================================
    ring_inner = make_empty("GRP_Ring_Inner_Gimbal", location=(0, 0, 0.25), parent=root)
    create_stepped_ring("Ring_Inner_Titanium", 0.64, 0.74, 0.11, bevel_w=0.016, segments=64, mat=mats["titanium"], parent=ring_inner)
    create_stepped_ring("Ring_Inner_Cyan_Track", 0.72, 0.75, 0.035, bevel_w=0.005, segments=64, mat=mats["cyan"], parent=ring_inner)
    for b_idx in range(4):
        ang = b_idx * (math.pi / 2)
        create_cylinder(
            f"Ring_Inner_BearingLug_{b_idx+1:02d}",
            radius=0.042,
            depth=0.14,
            verts=14,
            location=(math.cos(ang) * 0.69, math.sin(ang) * 0.69, 0),
            bevel=0.004,
            mat=mats["silver"],
            parent=ring_inner,
        )

    ring_mid = make_empty("GRP_Ring_Mid_DataBus", location=(0, 0, 0.25), parent=root)
    create_stepped_ring("Ring_Mid_Anodized", 0.77, 0.88, 0.15, bevel_w=0.02, segments=64, mat=mats["anodized"], parent=ring_mid)
    create_stepped_ring("Ring_Mid_Copper_Channel", 0.86, 0.89, 0.042, bevel_w=0.005, segments=64, mat=mats["copper"], parent=ring_mid)

    # =========================================================================
    # 5. UPPER PROTECTIVE SAPPHIRE CROWN (GRP_Upper_Sapphire_Crown)
    # =========================================================================
    crown_grp = make_empty("GRP_Upper_Sapphire_Crown", location=(0, 0, 0.56), parent=root)
    create_stepped_ring("Crown_Anodized_Bezel", 0.48, 0.76, 0.11, bevel_w=0.018, segments=48, mat=mats["anodized"], parent=crown_grp)
    create_octagonal_plate("Crown_Sapphire_Glass_Window", radius=0.52, thickness=0.045, mat=mats["sapphire"], parent=crown_grp)
    for idx, ang in enumerate(pillar_angles):
        cx, cy = math.cos(ang) * 0.56, math.sin(ang) * 0.56
        create_cylinder(
            f"Crown_Lock_Bolt_{idx+1:02d}",
            radius=0.036,
            depth=0.13,
            verts=6,
            location=(cx, cy, 0.01),
            bevel=0.004,
            mat=mats["silver"],
            parent=crown_grp,
        )
        # Telescoping vertical shaft descending from Crown into Chassis_Tension_Pillar (0.56 len)
        create_cylinder(
            f"Crown_Guide_Piston_{idx+1:02d}",
            radius=0.022,
            depth=0.56,
            verts=16,
            location=(cx, cy, -0.28),
            bevel=0.002,
            mat=mats["titanium"],
            parent=crown_grp,
        )

    # =========================================================================
    # 6. OUTER LOCKING RING & 4 SLIDING LAYERED ARMOUR DOORS
    # =========================================================================
    lock_ring_grp = make_empty("GRP_Outer_Lock_Ring", location=(0, 0, 0.25), parent=root)
    create_stepped_ring("Outer_Lock_Collar", 0.90, 0.98, 0.09, bevel_w=0.014, segments=64, mat=mats["titanium"], parent=lock_ring_grp)

    for idx, ang in enumerate(door_angles):
        # Rotary Locking Cam Lug seated cleanly along Outer_Lock_Collar
        cam_x, cam_y = math.cos(ang + 0.14) * 0.95, math.sin(ang + 0.14) * 0.95
        create_box(
            f"Lock_Cam_Tooth_{idx+1:02d}",
            size=(0.14, 0.08, 0.12),
            location=(cam_x, cam_y, 0),
            rotation=(0, 0, ang + 0.14),
            bevel=0.008,
            mat=mats["silver"],
            parent=lock_ring_grp,
        )

        # Sliding Exterior Armour Quadrant (rides twin Linear_Guide_Bar rails on Chassis_Rail_Mount)
        quad_pivot = make_empty(f"GRP_Armour_QuadPivot_{idx+1:02d}", rotation=(0, 0, ang), parent=root)
        armour_door = make_empty(f"GRP_Armour_Door_{idx+1:02d}", location=(0.98, 0, 0.25), parent=quad_pivot)

        # Carriage brackets gripping guide rails at z = ±0.18
        for z_off in (-0.18, 0.18):
            create_box(
                f"Armour_Carriage_{idx+1:02d}_{'B' if z_off < 0 else 'T'}",
                size=(0.18, 0.12, 0.09),
                location=(-0.05, 0, z_off),
                bevel=0.008,
                mat=mats["titanium"],
                parent=armour_door,
            )

        # Layered Armour Door: inner anodized frame + main ceramic exterior + sapphire slit + fasteners
        create_box(f"Armour_InnerFrame_{idx+1:02d}", size=(0.06, 0.86, 0.68), location=(0.03, 0, 0), bevel=0.012, mat=mats["anodized"], parent=armour_door)
        create_box(f"Armour_CeramicShield_{idx+1:02d}", size=(0.08, 0.78, 0.58), location=(0.09, 0, 0), bevel=0.018, mat=mats["ceramic"], parent=armour_door)
        create_box(f"Armour_SapphireSlit_{idx+1:02d}", size=(0.025, 0.42, 0.055), location=(0.125, 0, 0), bevel=0.004, mat=mats["sapphire"], parent=armour_door)
        create_box(f"Armour_CyanBusbar_{idx+1:02d}", size=(0.02, 0.36, 0.028), location=(0.105, 0, 0), bevel=0.002, mat=mats["cyan"], parent=armour_door)
        create_box(f"Armour_TitaniumFinTop_{idx+1:02d}", size=(0.05, 0.58, 0.06), location=(0.12, 0, 0.21), bevel=0.008, mat=mats["titanium"], parent=armour_door)
        create_box(f"Armour_TitaniumFinBot_{idx+1:02d}", size=(0.05, 0.58, 0.06), location=(0.12, 0, -0.21), bevel=0.008, mat=mats["titanium"], parent=armour_door)

    # =========================================================================
    # 7. ANIMATE 6-STAGE REVERSIBLE SEQUENCE (Frames 1..240 @ 30fps = 8.0s)
    # =========================================================================
    scene = bpy.context.scene
    scene.frame_start = FRAME_START
    scene.frame_end = FRAME_END
    scene.render.fps = FPS

    armour_doors = [bpy.data.objects[f"GRP_Armour_Door_{k+1:02d}"] for k in range(4)]

    def keyframe_all(frame, lock_rot_deg, door_slide_r, crown_z, pcb_sep, inner_ring_z, inner_rot_deg, mid_rot_deg, proc_z, proc_scale):
        scene.frame_set(frame)

        # Stage 2 Unlocking Collar
        lock_ring_grp.rotation_euler = Euler((0, 0, math.radians(lock_rot_deg)), "XYZ")
        lock_ring_grp.keyframe_insert(data_path="rotation_euler", frame=frame)

        # 4 Sliding Exterior Armour Doors & Telescoping Linear Guide Bars along rails
        for d in armour_doors:
            d.location = (0.98 + door_slide_r, 0, 0.25)
            d.keyframe_insert(data_path="location", frame=frame)
        for rb in telescopic_rail_bars:
            rb.location = (0.74 + door_slide_r * 0.85, 0, 0)
            rb.keyframe_insert(data_path="location", frame=frame)

        # Upper Protective Sapphire Crown along 4 Pillars
        crown_grp.location = (0, 0, 0.56 + crown_z)
        crown_grp.keyframe_insert(data_path="location", frame=frame)

        # Upper & Lower High-Density PCB Stacks separating axially
        pcb_lower.location = (0, 0, 0.16 + pcb_sep * 0.22)
        pcb_lower.keyframe_insert(data_path="location", frame=frame)
        pcb_upper.location = (0, 0, 0.34 + pcb_sep)
        pcb_upper.keyframe_insert(data_path="location", frame=frame)

        # Concentric Rings
        ring_inner.location = (0, 0, 0.25 + inner_ring_z)
        ring_inner.rotation_euler = Euler((0, 0, math.radians(inner_rot_deg)), "XYZ")
        ring_inner.keyframe_insert(data_path="location", frame=frame)
        ring_inner.keyframe_insert(data_path="rotation_euler", frame=frame)

        ring_mid.rotation_euler = Euler((0, 0, math.radians(mid_rot_deg)), "XYZ")
        ring_mid.keyframe_insert(data_path="rotation_euler", frame=frame)

        # Central Processor Activation Rise
        proc_grp.location = (0, 0, 0.06 + proc_z)
        proc_grp.scale = (proc_scale, proc_scale, proc_scale)
        proc_grp.keyframe_insert(data_path="location", frame=frame)
        proc_grp.keyframe_insert(data_path="scale", frame=frame)

    # Frame 1 (0%): 1. ASSEMBLED
    keyframe_all(1,   0.0,  0.00, 0.00, 0.00, 0.00,   0.0,   0.0, 0.00, 1.00)
    # Frame 36 (15%): End of ASSEMBLED hold (subtle inner ring alignment only)
    keyframe_all(36,  0.0,  0.00, 0.00, 0.00, 0.00,  18.0,  -9.0, 0.00, 1.00)
    # Frame 60 (25%): 2. UNLOCK (outer lock ring turns 22.5 deg clear of door catches)
    keyframe_all(60, 22.5,  0.00, 0.00, 0.00, 0.00,  36.0, -18.0, 0.00, 1.00)
    # Frame 108 (45%): 3. EXPANSION (armour doors slide out +0.62, crown lifts, PCB stacks separate)
    keyframe_all(108, 22.5, 0.62, 0.42, 0.30, 0.22,  90.0, -45.0, 0.02, 1.00)
    # Frame 156 (65%): 4. INTERNAL REVEAL (held expanded, rings rotate smoothly to showcase traces)
    keyframe_all(156, 22.5, 0.66, 0.46, 0.34, 0.26, 150.0, -75.0, 0.05, 1.00)
    # Frame 192 (80%): 5. ENERGY ACTIVATION (processor die lifts cleanly inside exposed bay)
    keyframe_all(192, 22.5, 0.66, 0.46, 0.34, 0.26, 180.0, -90.0, 0.11, 1.03)
    # Frame 216 (90%): Mid REASSEMBLY
    keyframe_all(216, 22.5, 0.18, 0.14, 0.10, 0.08,  60.0, -30.0, 0.02, 1.00)
    # Frame 240 (100%): 6. REASSEMBLY LOCKED (exact Frame 1 pose!)
    keyframe_all(240,  0.0, 0.00, 0.00, 0.00, 0.00,   0.0,   0.0, 0.00, 1.00)

    # Set clean ease-in-out bezier curves across all keyframes
    for obj in bpy.data.objects:
        if obj.animation_data and obj.animation_data.action:
            for fcu in obj.animation_data.action.fcurves:
                for kp in fcu.keyframe_points:
                    kp.interpolation = "BEZIER"
                    kp.handle_left_type = "AUTO_CLAMPED"
                    kp.handle_right_type = "AUTO_CLAMPED"

    # Export optimised GLB with merged single master timeline
    os.makedirs(os.path.dirname(OUTPUT_PATH), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUTPUT_PATH,
        export_format="GLB",
        export_apply=False,
        export_animations=True,
        export_animation_mode="ACTIVE_ACTIONS",
        export_nla_strips_merged_animation_name="AY_Nexus_Master_Timeline",
        export_bake_animation=True,
        export_anim_slide_to_zero=True,
        export_materials="EXPORT",
        export_normals=True,
        export_lights=False,
        export_cameras=False,
        export_yup=True,
    )
    print(f"Exported AY NEXUS GLB successfully to: {OUTPUT_PATH}")


if __name__ == "__main__":
    build_ay_nexus()
