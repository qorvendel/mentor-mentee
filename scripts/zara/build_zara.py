"""
ZARA 3D AI Robot — High-Craft Reference-Matched Blender Generator
=================================================================
Generates the premium, sculpted 3D ZARA robot with corrected front-facing
local-bone kinematics (-X rotates forward toward -Y world / +Z camera):
  - Sculpted white metallic armor (#FFFFFF) with navy-blue joints & cap (#0B1F4D)
  - Glossy dark-navy face display (#05112E) with bright cyan LED eyes (#00E5FF)
  - Dual ear-pods with cyan rings & curved cyan-tipped antennae
  - Blue graduation-cap chest emblem (#1E88E5) & flowing split-tail cape
  - Complete articulated arms, hands, fingers, legs & chunky boots
  - 14 verified animation clips with front-facing greeting & seated sleeping

Run headless with Blender 5.x:
  blender --background --python-exit-code 1 --python scripts/zara/build_zara.py
"""

import math
import os
import struct
import zlib
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "frontend", "public", "assets", "zara")
ANIM_DIR = os.path.join(OUT_DIR, "animations")
TEX_DIR = os.path.join(OUT_DIR, "textures")
BLEND_PATH = os.path.join(OUT_DIR, "zara.blend")
GLB_PATH = os.path.join(OUT_DIR, "zara.glb")

os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(ANIM_DIR, exist_ok=True)
os.makedirs(TEX_DIR, exist_ok=True)

FPS = 30


# ---------------------------------------------------------------------------
# Procedural PNG Texture Generator
# ---------------------------------------------------------------------------
def write_png(filepath: str, width: int, height: int, rgba_bytes: bytes) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack("!I", len(data))
            + tag
            + data
            + struct.pack("!I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)
        raw_rows.extend(rgba_bytes[y * stride : (y + 1) * stride])

    ihdr = struct.pack("!IIBBBBB", width, height, 8, 6, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw_rows), 9))
        + chunk(b"IEND", b"")
    )
    with open(filepath, "wb") as f:
        f.write(png)


def generate_textures() -> dict:
    w, h = 256, 160
    buf = bytearray(w * h * 4)
    for y in range(h):
        for x in range(w):
            idx = (y * w + x) * 4
            border = x < 5 or x >= w - 5 or y < 5 or y >= h - 5
            bar1 = 36 <= x <= 62 and 86 <= y <= 132
            bar2 = 82 <= x <= 108 and 64 <= y <= 132
            bar3 = 128 <= x <= 154 and 46 <= y <= 132
            bar4 = 174 <= x <= 200 and 30 <= y <= 132
            grid = x % 32 == 0 or y % 24 == 0
            if border:
                r, g, b, a = 0, 229, 255, 245
            elif bar1 or bar2 or bar3 or bar4:
                r, g, b, a = 0, 229, 255, 230
            elif grid:
                r, g, b, a = 14, 116, 144, 115
            else:
                r, g, b, a = 6, 24, 58, 185
            buf[idx : idx + 4] = bytes((r, g, b, a))
    holo_path = os.path.join(TEX_DIR, "zara_holo_ui.png")
    write_png(holo_path, w, h, bytes(buf))

    w2, h2 = 128, 128
    buf2 = bytearray(w2 * h2 * 4)
    for y in range(h2):
        for x in range(w2):
            idx = (y * w2 + x) * 4
            seam = (x in (0, 1, 63, 64)) or (y in (0, 1, 63, 64))
            val = 205 if seam else 245
            buf2[idx : idx + 4] = bytes((val, val, val, 255))
    panel_path = os.path.join(TEX_DIR, "zara_panel_detail.png")
    write_png(panel_path, w2, h2, bytes(buf2))

    return {"holo": holo_path, "panel": panel_path}


# ---------------------------------------------------------------------------
# Scene & Materials
# ---------------------------------------------------------------------------
def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def set_bsdf_input(bsdf, names, value):
    for name in names:
        if name in bsdf.inputs:
            bsdf.inputs[name].default_value = value
            return


def make_pbr_material(
    name: str,
    base_color,
    metallic=0.0,
    roughness=0.35,
    emission_color=None,
    emission_strength=0.0,
    coat_weight=0.0,
    alpha=1.0,
    image_path: str = None,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (420, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (100, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    set_bsdf_input(bsdf, ["Base Color"], base_color)
    set_bsdf_input(bsdf, ["Metallic"], metallic)
    set_bsdf_input(bsdf, ["Roughness"], roughness)
    set_bsdf_input(bsdf, ["Coat Weight", "Clearcoat"], coat_weight)
    set_bsdf_input(bsdf, ["Specular IOR Level", "Specular"], 0.65)
    set_bsdf_input(bsdf, ["Alpha"], alpha)

    if alpha < 1.0 and hasattr(mat, "blend_method"):
        mat.blend_method = "BLEND"

    if emission_color is not None and emission_strength > 0:
        set_bsdf_input(bsdf, ["Emission Color", "Emission"], emission_color)
        set_bsdf_input(bsdf, ["Emission Strength"], emission_strength)

    if image_path and os.path.exists(image_path):
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.location = (-260, 0)
        tex.image = bpy.data.images.load(image_path)
        tex.image.pack()
        nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        if emission_strength > 0 and "Emission Color" in bsdf.inputs:
            nt.links.new(tex.outputs["Color"], bsdf.inputs["Emission Color"])

    return mat


def create_materials(tex_paths: dict) -> dict:
    return {
        "white": make_pbr_material(
            "Zara_White", (0.99, 0.995, 1.0, 1.0), metallic=0.22, roughness=0.14, coat_weight=0.85
        ),
        "navy": make_pbr_material(
            "Zara_Navy", (0.025, 0.075, 0.24, 1.0), metallic=0.40, roughness=0.22, coat_weight=0.55
        ),
        "blue": make_pbr_material(
            "Zara_Blue",
            (0.08, 0.56, 0.96, 1.0),
            metallic=0.20,
            roughness=0.18,
            coat_weight=0.55,
            emission_color=(0.04, 0.28, 0.58, 1.0),
            emission_strength=0.45,
        ),
        "cape_blue": make_pbr_material(
            "Zara_CapeBlue",
            (0.03, 0.24, 0.72, 1.0),
            metallic=0.18,
            roughness=0.26,
            coat_weight=0.45,
        ),
        "face_navy": make_pbr_material(
            "Zara_FaceNavy", (0.012, 0.038, 0.125, 1.0), metallic=0.15, roughness=0.05, coat_weight=0.95
        ),
        "cyan_led": make_pbr_material(
            "Zara_CyanLED",
            (0.0, 0.94, 1.0, 1.0),
            metallic=0.0,
            roughness=0.08,
            emission_color=(0.0, 0.94, 1.0, 1.0),
            emission_strength=2.5,
        ),
        "accent_gold": make_pbr_material(
            "Zara_AccentGold",
            (1.0, 0.82, 0.40, 1.0),
            metallic=0.15,
            roughness=0.20,
            emission_color=(1.0, 0.82, 0.40, 1.0),
            emission_strength=1.8,
        ),
        "success_green": make_pbr_material(
            "Zara_SuccessGreen",
            (0.09, 0.88, 0.50, 1.0),
            metallic=0.0,
            roughness=0.15,
            emission_color=(0.09, 0.92, 0.52, 1.0),
            emission_strength=2.0,
        ),
        "error_red": make_pbr_material(
            "Zara_ErrorRed",
            (1.0, 0.28, 0.30, 1.0),
            metallic=0.0,
            roughness=0.15,
            emission_color=(1.0, 0.26, 0.28, 1.0),
            emission_strength=2.0,
        ),
        "holo_ui": make_pbr_material(
            "Zara_HoloUI",
            (0.0, 0.90, 1.0, 1.0),
            metallic=0.0,
            roughness=0.10,
            emission_color=(0.0, 0.90, 1.0, 1.0),
            emission_strength=1.6,
            alpha=0.88,
            image_path=tex_paths["holo"],
        ),
    }


# ---------------------------------------------------------------------------
# Sculpted Geometry Helpers
# ---------------------------------------------------------------------------
def smooth_object(obj) -> None:
    if obj.type != "MESH":
        return
    for poly in obj.data.polygons:
        poly.use_smooth = True


def add_sculpted_lathe(name: str, profile_rz: list, location, material, segments=28, scale=(1, 1, 1)):
    """Creates a smooth organic lathe/revolved shell (ideal for cute armor, torso, limbs)."""
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    rings = []
    for r, z in profile_rz:
        if r <= 0.0005:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
        else:
            ring = []
            for s in range(segments):
                ang = 2.0 * math.pi * s / segments
                ring.append(bm.verts.new((math.cos(ang) * r, math.sin(ang) * r, z)))
            rings.append(ring)

    for i in range(len(rings) - 1):
        r1, r2 = rings[i], rings[i + 1]
        if len(r1) == 1 and len(r2) > 1:
            for s in range(segments):
                bm.faces.new((r1[0], r2[s], r2[(s + 1) % segments]))
        elif len(r1) > 1 and len(r2) == 1:
            for s in range(segments):
                bm.faces.new((r1[s], r2[0], r1[(s + 1) % segments]))
        elif len(r1) > 1 and len(r2) > 1:
            for s in range(segments):
                sn = (s + 1) % segments
                bm.faces.new((r1[s], r1[sn], r2[sn], r2[s]))

    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    obj.location = location
    obj.scale = scale
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.transform_apply(scale=True)
    obj.select_set(False)
    obj.data.materials.append(material)
    smooth_object(obj)
    return obj


def add_rounded_box(name, size, location, material, rotation=(0, 0, 0), bevel=0.025, segments=3):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segments, profile=0.5, affect="EDGES")
    bm.to_mesh(mesh)
    bm.free()
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(material)
    smooth_object(obj)
    return obj


def add_cylinder(name, radius, depth, location, material, rotation=(0, 0, 0), vertices=26):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(material)
    smooth_object(obj)
    return obj


def add_sphere(name, radius, scale, location, material, rotation=(0, 0, 0), segments=28, ring_count=18):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=ring_count, radius=radius, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(material)
    smooth_object(obj)
    return obj


def add_torus(name, major_radius, minor_radius, location, material, rotation=(0, 0, 0), scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_torus_add(
        major_segments=28, minor_segments=12, major_radius=major_radius, minor_radius=minor_radius, location=location, rotation=rotation
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(material)
    smooth_object(obj)
    return obj


def add_arc_curve(name, radius, tube_radius, start_deg, end_deg, location, material, rotation=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    steps = 14
    ring = 8
    verts_rings = []
    for i in range(steps + 1):
        t = i / steps
        ang = math.radians(start_deg + (end_deg - start_deg) * t)
        cx = math.cos(ang) * radius
        cz = math.sin(ang) * radius
        normal = Vector((math.cos(ang), 0, math.sin(ang))).normalized()
        binorm = Vector((0, 1, 0))
        r_verts = []
        for j in range(ring):
            phi = 2 * math.pi * j / ring
            p = Vector((cx, 0, cz)) + (normal * math.cos(phi) + binorm * math.sin(phi)) * tube_radius
            r_verts.append(bm.verts.new(p))
        verts_rings.append(r_verts)
    for i in range(steps):
        for j in range(ring):
            jn = (j + 1) % ring
            bm.faces.new((verts_rings[i][j], verts_rings[i + 1][j], verts_rings[i + 1][jn], verts_rings[i][jn]))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(material)
    smooth_object(obj)
    return obj


# ---------------------------------------------------------------------------
# Full Bipedal + Facial + Prop Armature
# ---------------------------------------------------------------------------
def build_armature():
    arm_data = bpy.data.armatures.new("Zara_Armature_Data")
    arm_obj = bpy.data.objects.new("Zara_Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def make_bone(name, head, tail, parent=None, roll=0.0):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        b.roll = roll
        if parent is not None:
            b.parent = parent
        return b

    root = make_bone("Root", (0, 0, 0.0), (0, 0, 0.16))
    hips = make_bone("Hips", (0, 0, 0.44), (0, 0, 0.56), root)
    torso = make_bone("Torso", (0, 0, 0.56), (0, 0, 0.86), hips)
    neck = make_bone("Neck", (0, 0, 0.86), (0, 0, 0.92), torso)
    head = make_bone("Head", (0, 0, 0.92), (0, 0, 1.46), neck)

    make_bone("Cape_Ctrl", (0, 0.12, 0.82), (0, 0.16, 0.42), torso)

    # Facial Expression Rig
    make_bone("EyeRound_L", (-0.105, -0.23, 1.14), (-0.105, -0.27, 1.14), head)
    make_bone("EyeRound_R", (0.105, -0.23, 1.14), (0.105, -0.27, 1.14), head)
    make_bone("EyeHappy_Ctrl", (0, -0.23, 1.14), (0, -0.27, 1.14), head)
    make_bone("EyeClosed_Ctrl", (0, -0.23, 1.14), (0, -0.27, 1.14), head)
    make_bone("MouthSmile_Ctrl", (0, -0.23, 1.05), (0, -0.27, 1.05), head)
    make_bone("MouthSad_Ctrl", (0, -0.23, 1.05), (0, -0.27, 1.05), head)

    # Reaction Props
    make_bone("Prop_Sparkle", (0.38, -0.14, 1.28), (0.38, -0.18, 1.28), root)
    make_bone("Prop_Question", (0.36, -0.05, 1.46), (0.36, -0.09, 1.46), root)
    make_bone("Prop_WaveR", (0.38, -0.05, 1.16), (0.38, -0.09, 1.16), root)
    make_bone("Prop_WaveL", (-0.38, -0.05, 1.16), (-0.38, -0.09, 1.16), root)
    make_bone("Prop_Chart", (-0.42, -0.18, 0.90), (-0.42, -0.22, 0.90), root)
    make_bone("Prop_Success", (0.40, -0.12, 1.16), (0.40, -0.16, 1.16), root)
    make_bone("Prop_Error", (0.40, -0.12, 1.18), (0.40, -0.16, 1.18), root)
    make_bone("Prop_Zzz", (0.28, -0.06, 1.24), (0.28, -0.10, 1.24), root)
    make_bone("Prop_Confetti", (0, 0, 1.24), (0, -0.05, 1.24), root)
    make_bone("Prop_Laptop", (0, -0.34, 0.48), (0, -0.40, 0.48), root)

    # Articulated Arms (Note: bone points -Z world -> local +Y; local +X is world +X; local +Z is world +Y BACK)
    # Therefore NEGATIVE X rotation swings arm FORWARD toward camera (-Y world)!
    for side, sx in (("L", -1.0), ("R", 1.0)):
        sh = make_bone(f"Shoulder_{side}", (sx * 0.16, 0, 0.78), (sx * 0.24, 0, 0.76), torso)
        ua = make_bone(f"UpperArm_{side}", (sx * 0.24, 0, 0.76), (sx * 0.29, 0, 0.60), sh)
        fa = make_bone(f"Forearm_{side}", (sx * 0.29, 0, 0.60), (sx * 0.31, -0.02, 0.45), ua)
        hd = make_bone(f"Hand_{side}", (sx * 0.31, -0.02, 0.45), (sx * 0.31, -0.03, 0.36), fa)
        make_bone(f"Thumb_{side}", (sx * 0.27, -0.04, 0.43), (sx * 0.25, -0.07, 0.40), hd)
        make_bone(f"Index_{side}", (sx * 0.30, -0.04, 0.39), (sx * 0.30, -0.06, 0.32), hd)
        make_bone(f"Fingers_{side}", (sx * 0.33, -0.02, 0.39), (sx * 0.33, -0.03, 0.32), hd)

    # Articulated Legs & Boots
    for side, sx in (("L", -1.0), ("R", 1.0)):
        hp = make_bone(f"LegHip_{side}", (sx * 0.095, 0, 0.44), (sx * 0.105, 0, 0.36), hips)
        th = make_bone(f"Thigh_{side}", (sx * 0.105, 0, 0.36), (sx * 0.11, 0, 0.22), hp)
        sn = make_bone(f"Shin_{side}", (sx * 0.11, 0, 0.22), (sx * 0.11, 0, 0.08), th)
        make_bone(f"Foot_{side}", (sx * 0.11, 0, 0.08), (sx * 0.11, -0.08, 0.03), sn)

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def attach_to_bone(obj, arm_obj, bone_name: str) -> None:
    obj.parent = arm_obj
    obj.parent_type = "BONE"
    obj.parent_bone = bone_name
    bone = arm_obj.data.bones[bone_name]
    bone_mat = arm_obj.matrix_world @ bone.matrix_local
    tail_mat = bone_mat @ Matrix.Translation(Vector((0, bone.length, 0)))
    obj.matrix_parent_inverse = tail_mat.inverted()


# ---------------------------------------------------------------------------
# Sculpted Robot Mesh Construction
# ---------------------------------------------------------------------------
def build_robot_meshes(arm_obj, mats: dict):
    def bind(obj, bone_name: str):
        attach_to_bone(obj, arm_obj, bone_name)
        return obj

    # 1. Sculpted Pelvis & Waist Belt
    bind(
        add_sculpted_lathe(
            "Zara_PelvisNavy",
            [(0.0, -0.06), (0.09, -0.05), (0.13, -0.01), (0.12, 0.04), (0.0, 0.05)],
            (0, 0, 0.49),
            mats["navy"],
            scale=(1.05, 0.80, 1.0),
        ),
        "Hips",
    )
    bind(add_rounded_box("Zara_BeltWhite", (0.23, 0.18, 0.038), (0, 0, 0.54), mats["white"], bevel=0.014), "Hips")

    # 2. Sculpted White Metallic Torso Armor + Navy Core + Graduation Cap Emblem
    bind(
        add_sculpted_lathe(
            "Zara_TorsoWhite",
            [(0.0, -0.11), (0.115, -0.09), (0.162, 0.0), (0.168, 0.08), (0.125, 0.14), (0.0, 0.155)],
            (0, 0, 0.69),
            mats["white"],
            scale=(1.08, 0.76, 1.0),
        ),
        "Torso",
    )
    bind(add_sphere("Zara_TorsoNavyCore", 0.14, (0.95, 0.75, 0.68), (0, 0, 0.61), mats["navy"]), "Torso")
    # Crisp Blue Graduation Cap inside a cyan-rimmed white chest shield (no protruding sphere)
    bind(add_rounded_box("Zara_GradShieldRim", (0.122, 0.010, 0.122), (0, -0.126, 0.732), mats["cyan_led"], rotation=(math.radians(8), math.radians(45), 0), bevel=0.004, segments=1), "Torso")
    bind(add_rounded_box("Zara_GradShield", (0.112, 0.012, 0.112), (0, -0.129, 0.732), mats["white"], rotation=(math.radians(8), math.radians(45), 0), bevel=0.004, segments=1), "Torso")
    bind(add_rounded_box("Zara_GradBoard", (0.086, 0.010, 0.086), (0, -0.141, 0.746), mats["blue"], rotation=(math.radians(10), math.radians(45), 0), bevel=0.002, segments=1), "Torso")
    bind(add_rounded_box("Zara_GradBase", (0.050, 0.010, 0.026), (0, -0.140, 0.718), mats["navy"], rotation=(math.radians(8), 0, 0), bevel=0.002, segments=1), "Torso")
    bind(add_cylinder("Zara_GradTassel", 0.004, 0.036, (0.044, -0.142, 0.724), mats["blue"], rotation=(0, math.radians(10), 0), vertices=8), "Torso")

    # 3. Flowing Rich Royal-Blue Split-Tail Cape with Glowing Cyan Edge Trim
    for sx in (-1.0, 1.0):
        bind(add_rounded_box(f"Zara_CapeWing_{sx}", (0.24, 0.018, 0.50), (sx * 0.12, 0.15, 0.53), mats["cape_blue"], rotation=(math.radians(-16), sx * math.radians(14), sx * math.radians(-14)), bevel=0.008, segments=2), "Cape_Ctrl")
        bind(add_rounded_box(f"Zara_CapeTrim_{sx}", (0.015, 0.022, 0.49), (sx * 0.23, 0.16, 0.525), mats["cyan_led"], rotation=(math.radians(-16), sx * math.radians(14), sx * math.radians(-14)), bevel=0.004, segments=1), "Cape_Ctrl")

    # 4. Snug Navy Neck
    bind(add_cylinder("Zara_Neck", 0.068, 0.055, (0, 0, 0.875), mats["navy"]), "Neck")

    # 5. Rounded Futuristic Helmet + Navy Top Cap with Cyan Strip + Glossy Navy Face Screen
    bind(add_sphere("Zara_HeadShell", 0.315, (1.04, 0.85, 0.80), (0, 0.01, 1.135), mats["white"], segments=36, ring_count=22), "Head")
    bind(add_sphere("Zara_HeadTopCap", 0.185, (0.98, 0.80, 0.42), (0, 0.015, 1.345), mats["navy"], segments=28, ring_count=16), "Head")
    bind(add_rounded_box("Zara_HeadCapStrip", (0.12, 0.014, 0.014), (0, -0.112, 1.355), mats["cyan_led"], bevel=0.004, segments=1), "Head")
    bind(add_rounded_box("Zara_HeadBezel", (0.45, 0.14, 0.31), (0, -0.178, 1.12), mats["white"], bevel=0.088, segments=4), "Head")
    bind(add_rounded_box("Zara_FaceDisplay", (0.415, 0.13, 0.27), (0, -0.205, 1.12), mats["face_navy"], bevel=0.075, segments=4), "Head")

    # Ear pods & curved cyan antennae
    for sx in (-1.0, 1.0):
        bind(add_cylinder(f"Zara_EarPod_{sx}", 0.095, 0.065, (sx * 0.312, 0.01, 1.135), mats["navy"], rotation=(0, math.radians(90), 0)), "Head")
        bind(add_torus(f"Zara_EarRing_{sx}", 0.076, 0.011, (sx * 0.336, 0.01, 1.135), mats["cyan_led"], rotation=(0, math.radians(90), 0)), "Head")
        bind(add_rounded_box(f"Zara_Antenna_{sx}", (0.024, 0.036, 0.14), (sx * 0.332, 0.01, 1.26), mats["cyan_led"], rotation=(math.radians(8), sx * math.radians(-12), 0), bevel=0.009, segments=2), "Head")

    # 6. Expressive Cyan Eyes & Mouth on Glossy Navy Display
    bind(add_sphere("Zara_EyeRound_L", 0.044, (0.90, 0.35, 1.20), (-0.105, -0.270, 1.135), mats["cyan_led"], segments=20, ring_count=14), "EyeRound_L")
    bind(add_sphere("Zara_EyeRound_R", 0.044, (0.90, 0.35, 1.20), (0.105, -0.270, 1.135), mats["cyan_led"], segments=20, ring_count=14), "EyeRound_R")

    bind(add_arc_curve("Zara_EyeHappy_L", 0.048, 0.013, 20, 160, (-0.105, -0.272, 1.125), mats["cyan_led"]), "EyeHappy_Ctrl")
    bind(add_arc_curve("Zara_EyeHappy_R", 0.048, 0.013, 20, 160, (0.105, -0.272, 1.125), mats["cyan_led"]), "EyeHappy_Ctrl")

    bind(add_arc_curve("Zara_EyeClosed_L", 0.046, 0.012, 200, 340, (-0.105, -0.272, 1.14), mats["cyan_led"]), "EyeClosed_Ctrl")
    bind(add_arc_curve("Zara_EyeClosed_R", 0.046, 0.012, 200, 340, (0.105, -0.272, 1.14), mats["cyan_led"]), "EyeClosed_Ctrl")

    bind(add_arc_curve("Zara_MouthSmile", 0.048, 0.010, 205, 335, (0, -0.272, 1.055), mats["cyan_led"]), "MouthSmile_Ctrl")
    bind(add_arc_curve("Zara_MouthSad", 0.044, 0.010, 25, 155, (0, -0.272, 1.025), mats["cyan_led"]), "MouthSad_Ctrl")

    # 7. Articulated Arms, Gauntlets & Hands
    for side, sx in (("L", -1.0), ("R", 1.0)):
        bind(add_sphere(f"Zara_Shoulder_{side}", 0.056, (1, 1, 1), (sx * 0.205, 0, 0.77), mats["navy"]), f"Shoulder_{side}")
        bind(
            add_sculpted_lathe(
                f"Zara_UpperArm_{side}",
                [(0.0, -0.065), (0.046, -0.05), (0.054, 0.0), (0.050, 0.05), (0.0, 0.065)],
                (sx * 0.268, 0, 0.68),
                mats["white"],
            ),
            f"UpperArm_{side}",
        )
        bind(add_sphere(f"Zara_Elbow_{side}", 0.045, (1, 1, 1), (sx * 0.295, 0, 0.59), mats["navy"]), f"Forearm_{side}")
        bind(
            add_sculpted_lathe(
                f"Zara_Forearm_{side}",
                [(0.0, -0.065), (0.048, -0.05), (0.058, 0.0), (0.052, 0.05), (0.0, 0.065)],
                (sx * 0.305, -0.01, 0.51),
                mats["white"],
            ),
            f"Forearm_{side}",
        )
        bind(add_torus(f"Zara_WristRing_{side}", 0.046, 0.006, (sx * 0.31, -0.02, 0.45), mats["cyan_led"]), f"Forearm_{side}")
        bind(add_rounded_box(f"Zara_Palm_{side}", (0.068, 0.048, 0.068), (sx * 0.31, -0.025, 0.405), mats["navy"], bevel=0.016), f"Hand_{side}")
        bind(add_rounded_box(f"Zara_Thumb_{side}", (0.022, 0.022, 0.044), (sx * 0.27, -0.045, 0.41), mats["white"], rotation=(math.radians(15), sx * math.radians(28), 0), bevel=0.007), f"Thumb_{side}")
        bind(add_rounded_box(f"Zara_Index_{side}", (0.020, 0.022, 0.048), (sx * 0.295, -0.042, 0.355), mats["white"], bevel=0.006), f"Index_{side}")
        bind(add_rounded_box(f"Zara_Fingers_{side}", (0.040, 0.022, 0.046), (sx * 0.322, -0.025, 0.355), mats["white"], bevel=0.006), f"Fingers_{side}")

    # 8. Articulated Legs, Sculpted Thighs/Shins, Knee Plates & Chunky Boots
    for side, sx in (("L", -1.0), ("R", 1.0)):
        bind(add_sphere(f"Zara_HipJoint_{side}", 0.058, (1, 1, 1), (sx * 0.105, 0, 0.41), mats["navy"]), f"LegHip_{side}")
        bind(
            add_sculpted_lathe(
                f"Zara_Thigh_{side}",
                [(0.0, -0.075), (0.056, -0.055), (0.068, 0.0), (0.062, 0.055), (0.0, 0.075)],
                (sx * 0.112, 0, 0.30),
                mats["white"],
            ),
            f"Thigh_{side}",
        )
        bind(add_sphere(f"Zara_Knee_{side}", 0.052, (1, 1, 1), (sx * 0.115, -0.01, 0.22), mats["navy"]), f"Shin_{side}")
        bind(
            add_sculpted_lathe(
                f"Zara_Shin_{side}",
                [(0.0, -0.070), (0.060, -0.05), (0.070, 0.0), (0.060, 0.05), (0.0, 0.070)],
                (sx * 0.115, 0, 0.15),
                mats["white"],
            ),
            f"Shin_{side}",
        )
        bind(add_rounded_box(f"Zara_BootTop_{side}", (0.130, 0.185, 0.088), (sx * 0.115, -0.035, 0.06), mats["white"], bevel=0.036), f"Foot_{side}")
        bind(add_rounded_box(f"Zara_BootSole_{side}", (0.136, 0.194, 0.030), (sx * 0.115, -0.035, 0.015), mats["navy"], bevel=0.010), f"Foot_{side}")
        bind(add_torus(f"Zara_BootGlow_{side}", 0.022, 0.005, (sx * 0.182, -0.02, 0.062), mats["cyan_led"], rotation=(0, math.radians(90), 0)), f"Foot_{side}")

    # 9. Reaction Props
    bind(add_rounded_box("Zara_Sparkle1", (0.016, 0.016, 0.06), (0.42, -0.14, 1.30), mats["accent_gold"], rotation=(0, math.radians(30), 0), bevel=0.003, segments=1), "Prop_Sparkle")
    bind(add_rounded_box("Zara_Sparkle2", (0.016, 0.016, 0.05), (0.48, -0.14, 1.22), mats["accent_gold"], rotation=(0, math.radians(65), 0), bevel=0.003, segments=1), "Prop_Sparkle")

    bind(add_arc_curve("Zara_QuestionArc", 0.052, 0.012, -30, 210, (0.36, -0.06, 1.47), mats["cyan_led"]), "Prop_Question")
    bind(add_sphere("Zara_QuestionDot", 0.015, (1, 1, 1), (0.36, -0.06, 1.36), mats["cyan_led"]), "Prop_Question")

    bind(add_arc_curve("Zara_WaveR1", 0.045, 0.009, -55, 55, (0.38, -0.05, 1.16), mats["cyan_led"]), "Prop_WaveR")
    bind(add_arc_curve("Zara_WaveR2", 0.075, 0.009, -50, 50, (0.38, -0.05, 1.16), mats["cyan_led"]), "Prop_WaveR")
    bind(add_arc_curve("Zara_WaveL1", 0.045, 0.009, 125, 235, (-0.38, -0.05, 1.16), mats["cyan_led"]), "Prop_WaveL")
    bind(add_arc_curve("Zara_WaveL2", 0.075, 0.009, 130, 230, (-0.38, -0.05, 1.16), mats["cyan_led"]), "Prop_WaveL")

    bind(add_rounded_box("Zara_ChartPanel", (0.28, 0.012, 0.20), (-0.42, -0.18, 0.90), mats["holo_ui"], rotation=(0, 0, math.radians(15)), bevel=0.005, segments=1), "Prop_Chart")

    bind(add_torus("Zara_SuccessRing", 0.09, 0.012, (0.40, -0.12, 1.16), mats["success_green"], rotation=(math.radians(90), 0, 0)), "Prop_Success")
    bind(add_rounded_box("Zara_SuccessCheck1", (0.016, 0.016, 0.045), (0.38, -0.12, 1.15), mats["success_green"], rotation=(0, math.radians(-40), 0), bevel=0.003, segments=1), "Prop_Success")
    bind(add_rounded_box("Zara_SuccessCheck2", (0.016, 0.016, 0.085), (0.415, -0.12, 1.165), mats["success_green"], rotation=(0, math.radians(40), 0), bevel=0.003, segments=1), "Prop_Success")

    for idx, (ox, oz, rot_y) in enumerate(((0, 0.055, 0), (-0.048, -0.025, 30), (0.048, -0.025, -30))):
        bind(add_rounded_box(f"Zara_ErrTri_{idx}", (0.14 if idx == 0 else 0.016, 0.016, 0.016 if idx == 0 else 0.14), (0.40 + ox, -0.12, 1.14 + oz), mats["error_red"], rotation=(0, math.radians(rot_y), 0), bevel=0.003, segments=1), "Prop_Error")
    bind(add_rounded_box("Zara_ErrBang", (0.016, 0.016, 0.055), (0.40, -0.12, 1.18), mats["error_red"], bevel=0.003, segments=1), "Prop_Error")
    bind(add_sphere("Zara_ErrDot", 0.011, (1, 1, 1), (0.40, -0.12, 1.135), mats["error_red"]), "Prop_Error")

    for idx, (dx, dz, sc) in enumerate(((0, 0, 1.0), (0.06, 0.08, 0.8), (0.11, 0.15, 0.6))):
        bind(add_rounded_box(f"Zara_Z_{idx}", (0.055 * sc, 0.012, 0.014 * sc), (0.28 + dx, -0.06, 1.24 + dz), mats["cyan_led"], rotation=(0, math.radians(-20), 0), bevel=0.002, segments=1), "Prop_Zzz")

    for idx, (cx, cz, mat_k) in enumerate(((-0.34, 1.36, "accent_gold"), (0.36, 1.38, "cyan_led"), (-0.28, 1.00, "success_green"), (0.32, 1.02, "error_red"))):
        bind(add_rounded_box(f"Zara_Confetti_{idx}", (0.025, 0.012, 0.025), (cx, -0.08, cz), mats[mat_k], rotation=(0, math.radians(35 * idx), 0), bevel=0.003, segments=1), "Prop_Confetti")

    bind(add_rounded_box("Zara_HoloDeck", (0.30, 0.18, 0.012), (0, -0.34, 0.45), mats["holo_ui"], bevel=0.004, segments=1), "Prop_Laptop")
    bind(add_rounded_box("Zara_HoloLid", (0.32, 0.012, 0.22), (0, -0.43, 0.56), mats["holo_ui"], rotation=(math.radians(15), 0, 0), bevel=0.004, segments=1), "Prop_Laptop")


# ---------------------------------------------------------------------------
# Pose & Corrected Front-Facing Animation Builders (-X = Forward!)
# ---------------------------------------------------------------------------
HIDDEN_PROPS = [
    "EyeHappy_Ctrl",
    "EyeClosed_Ctrl",
    "MouthSmile_Ctrl",
    "MouthSad_Ctrl",
    "Prop_Sparkle",
    "Prop_Question",
    "Prop_WaveR",
    "Prop_WaveL",
    "Prop_Chart",
    "Prop_Success",
    "Prop_Error",
    "Prop_Zzz",
    "Prop_Confetti",
    "Prop_Laptop",
]

ALL_BONES = [
    "Root",
    "Hips",
    "Torso",
    "Neck",
    "Head",
    "Cape_Ctrl",
    "EyeRound_L",
    "EyeRound_R",
    "EyeHappy_Ctrl",
    "EyeClosed_Ctrl",
    "MouthSmile_Ctrl",
    "MouthSad_Ctrl",
    *HIDDEN_PROPS[4:],
    "Shoulder_L",
    "UpperArm_L",
    "Forearm_L",
    "Hand_L",
    "Thumb_L",
    "Index_L",
    "Fingers_L",
    "Shoulder_R",
    "UpperArm_R",
    "Forearm_R",
    "Hand_R",
    "Thumb_R",
    "Index_R",
    "Fingers_R",
    "LegHip_L",
    "Thigh_L",
    "Shin_L",
    "Foot_L",
    "LegHip_R",
    "Thigh_R",
    "Shin_R",
    "Foot_R",
]


def reset_pose(arm) -> None:
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)
    for h in HIDDEN_PROPS:
        arm.pose.bones[h].scale = (0.001, 0.001, 0.001)


def set_pose(arm, bone: str, loc=None, rot_deg=None, scale=None) -> None:
    pb = arm.pose.bones[bone]
    if loc is not None:
        pb.location = Vector(loc)
    if rot_deg is not None:
        pb.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), "XYZ")
    if scale is not None:
        pb.scale = Vector(scale)


def use_happy_eyes(arm, smile_scale=(1, 1, 1)) -> None:
    set_pose(arm, "EyeRound_L", scale=(0.001, 0.001, 0.001))
    set_pose(arm, "EyeRound_R", scale=(0.001, 0.001, 0.001))
    set_pose(arm, "EyeHappy_Ctrl", scale=(1, 1, 1))
    set_pose(arm, "MouthSmile_Ctrl", scale=smile_scale)


def use_closed_eyes(arm) -> None:
    set_pose(arm, "EyeRound_L", scale=(0.001, 0.001, 0.001))
    set_pose(arm, "EyeRound_R", scale=(0.001, 0.001, 0.001))
    set_pose(arm, "EyeClosed_Ctrl", scale=(1, 1, 1))


def key_all(arm, frame: int) -> None:
    for name in ALL_BONES:
        pb = arm.pose.bones[name]
        pb.keyframe_insert(data_path="location", frame=frame)
        pb.keyframe_insert(data_path="rotation_euler", frame=frame)
        pb.keyframe_insert(data_path="scale", frame=frame)


def build_clip(arm, clip_name: str, end_frame: int, builder_fn):
    action = bpy.data.actions.new(name=clip_name)
    arm.animation_data_create()
    arm.animation_data.action = action
    reset_pose(arm)
    key_all(arm, 1)
    builder_fn(arm, end_frame)
    if hasattr(action, "fcurves"):
        for fc in action.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "BEZIER"
                kp.handle_left_type = "AUTO_CLAMPED"
                kp.handle_right_type = "AUTO_CLAMPED"
    track = arm.animation_data.nla_tracks.new()
    track.name = clip_name
    strip = track.strips.new(clip_name, 1, action)
    strip.name = clip_name
    arm.animation_data.action = None
    return action


# 1. Idle: friendly standing, gentle breathing, subtle head look, natural blink
def anim_idle(arm, end):
    for f, z_bob, chest, yaw in ((1, 0.0, 0.0, 0.0), (30, 0.014, -1.5, 3.0), (60, 0.0, 0.5, 0.0), (90, 0.014, -1.5, -3.0), (end, 0.0, 0.0, 0.0)):
        reset_pose(arm)
        set_pose(arm, "Hips", loc=(0, 0, z_bob))
        set_pose(arm, "Torso", rot_deg=(chest, 0, 0))
        set_pose(arm, "Head", rot_deg=(0, 0, yaw))
        set_pose(arm, "UpperArm_L", rot_deg=(-4, 0, -6))
        set_pose(arm, "UpperArm_R", rot_deg=(-4, 0, 6))
        key_all(arm, f)
    for bf, sy in ((52, 1.0), (55, 0.06), (59, 1.0)):
        set_pose(arm, "EyeRound_L", scale=(1, 1, sy))
        set_pose(arm, "EyeRound_R", scale=(1, 1, sy))
        for b in ("EyeRound_L", "EyeRound_R"):
            arm.pose.bones[b].keyframe_insert(data_path="scale", frame=bf)


# 2. Greeting: Reference 2 — viewer-left arm (_L) raised outward & up beside head, waving forward
def anim_greeting(arm, end):
    for f, lift, wave, tilt in ((1, 0, 0, 0), (14, 1, -18, 6), (26, 1, 18, 4), (38, 1, -16, 6), (52, 1, 16, 4), (end, 0, 0, 0)):
        reset_pose(arm)
        use_happy_eyes(arm)
        set_pose(arm, "Prop_Sparkle", scale=(max(0.001, lift), max(0.001, lift), max(0.001, lift)))
        set_pose(arm, "Head", rot_deg=(-4 * lift, tilt, -4 * lift))
        # _L is -X (viewer's left): -X rot swings forward, -Z rot raises outward beside head
        set_pose(arm, "Shoulder_L", rot_deg=(-14 * lift, 0, -24 * lift))
        set_pose(arm, "UpperArm_L", rot_deg=(-78 * lift, 0, -56 * lift))
        set_pose(arm, "Forearm_L", rot_deg=(-44 * lift, 0, -wave))
        set_pose(arm, "Hand_L", rot_deg=(-10 * lift, -14 * lift, -wave * 0.5))
        set_pose(arm, "UpperArm_R", rot_deg=(-8, 0, 12))
        key_all(arm, f)


# 3. Thinking: tilted head, hand brought FORWARD (-X) to chin, cyan ? prop
def anim_thinking(arm, end):
    for f, p, roll in ((1, 0, 0), (20, 1, 12), (50, 1, 14), (72, 1, 10), (end, 0, 0)):
        reset_pose(arm)
        set_pose(arm, "Prop_Question", scale=(max(0.001, p), max(0.001, p), max(0.001, p)))
        set_pose(arm, "Head", rot_deg=(-6 * p, roll, -6 * p))
        set_pose(arm, "EyeRound_L", loc=(0.01 * p, 0, 0.01 * p))
        set_pose(arm, "EyeRound_R", loc=(0.01 * p, 0, 0.01 * p))
        set_pose(arm, "UpperArm_R", rot_deg=(-58 * p, 0, -18 * p))
        set_pose(arm, "Forearm_R", rot_deg=(-82 * p, 0, -18 * p))
        set_pose(arm, "UpperArm_L", rot_deg=(-12, 0, -10))
        key_all(arm, f)


# 4. Speaking: happy crescent eyes, animated smile mouth, cyan ))) wave, front conversational hands
def anim_speaking(arm, end):
    for f, m, nod, la, ra in ((1, 0.9, 0, -18, -22), (12, 1.5, -4, -34, -24), (24, 1.0, 2, -22, -38), (36, 1.55, -5, -36, -26), (48, 1.0, 2, -24, -32), (end, 0.9, 0, -18, -22)):
        reset_pose(arm)
        use_happy_eyes(arm, smile_scale=(1.1, 1.0, m))
        set_pose(arm, "Prop_WaveR", scale=(1, 1, 1))
        set_pose(arm, "Head", rot_deg=(nod, 0, 0))
        set_pose(arm, "UpperArm_L", rot_deg=(la, 0, -12))
        set_pose(arm, "Forearm_L", rot_deg=(-36, 0, 0))
        set_pose(arm, "UpperArm_R", rot_deg=(ra, 0, 12))
        set_pose(arm, "Forearm_R", rot_deg=(-36, 0, 0))
        key_all(arm, f)


# 5. Listening: attentive eyes, slight forward lean, dual ear waves
def anim_listening(arm, end):
    for f, p, tilt in ((1, 0, 0), (20, 1, -8), (52, 1, -10), (end, 0, 0)):
        reset_pose(arm)
        use_closed_eyes(arm)
        set_pose(arm, "Prop_WaveL", scale=(max(0.001, p), max(0.001, p), max(0.001, p)))
        set_pose(arm, "Prop_WaveR", scale=(max(0.001, p), max(0.001, p), max(0.001, p)))
        set_pose(arm, "Torso", rot_deg=(-6 * p, 0, 0))
        set_pose(arm, "Head", rot_deg=(-4 * p, tilt, 0))
        key_all(arm, f)


# 6. Pointing: right arm extends FORWARD (-X) toward viewer-right, Index_R straight
def anim_pointing(arm, end):
    for f, p in ((1, 0), (16, 1), (44, 1), (end, 0)):
        reset_pose(arm)
        set_pose(arm, "Prop_Sparkle", scale=(max(0.001, p), max(0.001, p), max(0.001, p)))
        set_pose(arm, "Torso", rot_deg=(-4 * p, 0, -10 * p))
        set_pose(arm, "Head", rot_deg=(0, 0, -12 * p))
        set_pose(arm, "UpperArm_R", rot_deg=(-78 * p, 0, 16 * p))
        set_pose(arm, "Forearm_R", rot_deg=(-18 * p, 0, 0))
        set_pose(arm, "Fingers_R", rot_deg=(-70 * p, 0, 0))
        set_pose(arm, "Thumb_R", rot_deg=(-40 * p, 0, 0))
        key_all(arm, f)


# 7. Explaining: open two-hand forward gesture + holographic bar chart
def anim_explaining(arm, end):
    for f, p, la, ra in ((1, 0, -20, -20), (20, 1, -52, -34), (48, 1, -36, -52), (70, 1, -48, -38), (end, 0, -20, -20)):
        reset_pose(arm)
        use_happy_eyes(arm, smile_scale=(1.1, 1, 1.25))
        set_pose(arm, "Prop_Chart", scale=(max(0.001, p), max(0.001, p), max(0.001, p)))
        set_pose(arm, "UpperArm_L", rot_deg=(la, 0, -14))
        set_pose(arm, "Forearm_L", rot_deg=(-42, 0, -16))
        set_pose(arm, "UpperArm_R", rot_deg=(ra, 0, 14))
        set_pose(arm, "Forearm_R", rot_deg=(-42, 0, 16))
        key_all(arm, f)


# 8. Thumbs Up: happy eyes, raised forward right forearm, thumb extended
def anim_thumbs_up(arm, end):
    for f, p, nod in ((1, 0, 0), (16, 1, -6), (36, 1, 3), (50, 1, -4), (end, 0, 0)):
        reset_pose(arm)
        use_happy_eyes(arm, smile_scale=(1.15, 1, 1.2))
        set_pose(arm, "Prop_Sparkle", scale=(max(0.001, p), max(0.001, p), max(0.001, p)))
        set_pose(arm, "Head", rot_deg=(nod, -4 * p, 0))
        set_pose(arm, "UpperArm_R", rot_deg=(-44 * p, 0, 12 * p))
        set_pose(arm, "Forearm_R", rot_deg=(-76 * p, 0, 0))
        set_pose(arm, "Thumb_R", rot_deg=(-35 * p, 0, 0), scale=(1.18, 1.18, 1.18))
        set_pose(arm, "Index_R", rot_deg=(-75 * p, 0, 0))
        set_pose(arm, "Fingers_R", rot_deg=(-75 * p, 0, 0))
        key_all(arm, f)


# 9. Celebration: mid-air joyful jump, knees bent, arms raised high in front, confetti
def anim_celebration(arm, end):
    for f, hop, p in ((1, 0.0, 0), (18, 0.22, 1), (36, 0.05, 0.7), (54, 0.24, 1), (end, 0.0, 0)):
        reset_pose(arm)
        use_happy_eyes(arm, smile_scale=(1.25, 1, 1.35))
        set_pose(arm, "Prop_Confetti", scale=(max(0.001, p), max(0.001, p), max(0.001, p)))
        set_pose(arm, "Root", loc=(0, 0, hop))
        set_pose(arm, "UpperArm_L", rot_deg=(-115 * p, 0, -28 * p))
        set_pose(arm, "UpperArm_R", rot_deg=(-115 * p, 0, 28 * p))
        set_pose(arm, "Thigh_L", rot_deg=(-35 * p, 0, -14 * p))
        set_pose(arm, "Shin_L", rot_deg=(65 * p, 0, 0))
        set_pose(arm, "Thigh_R", rot_deg=(-35 * p, 0, 14 * p))
        set_pose(arm, "Shin_R", rot_deg=(65 * p, 0, 0))
        key_all(arm, f)


# 10. Success: happy crescent eyes, forward thumbs up + glowing green checkmark circle
def anim_success(arm, end):
    for f, p, nod in ((1, 0, 0), (15, 1, -8), (34, 1, 2), (50, 1, -5), (end, 0, 0)):
        reset_pose(arm)
        use_happy_eyes(arm, smile_scale=(1.2, 1, 1.25))
        set_pose(arm, "Prop_Success", scale=(max(0.001, p), max(0.001, p), max(0.001, p)))
        set_pose(arm, "Head", rot_deg=(nod, 0, 0))
        set_pose(arm, "UpperArm_R", rot_deg=(-45 * p, 0, 12 * p))
        set_pose(arm, "Forearm_R", rot_deg=(-72 * p, 0, 0))
        set_pose(arm, "Thumb_R", rot_deg=(-35 * p, 0, 0))
        set_pose(arm, "Index_R", rot_deg=(-72 * p, 0, 0))
        set_pose(arm, "Fingers_R", rot_deg=(-72 * p, 0, 0))
        key_all(arm, f)


# 11. Error: round eyes + concerned frown mouth + red warning triangle + forward shrug
def anim_error(arm, end):
    for f, p, shake in ((1, 0, 0), (16, 1, -10), (34, 1, 10), (50, 1, -6), (end, 0, 0)):
        reset_pose(arm)
        set_pose(arm, "MouthSad_Ctrl", scale=(max(0.001, p), max(0.001, p), max(0.001, p)))
        set_pose(arm, "Prop_Error", scale=(max(0.001, p), max(0.001, p), max(0.001, p)))
        set_pose(arm, "Head", rot_deg=(-6 * p, 0, shake))
        set_pose(arm, "UpperArm_L", rot_deg=(-24 * p, 0, -16 * p))
        set_pose(arm, "Forearm_L", rot_deg=(-44 * p, 0, -18 * p))
        set_pose(arm, "UpperArm_R", rot_deg=(-24 * p, 0, 16 * p))
        set_pose(arm, "Forearm_R", rot_deg=(-44 * p, 0, 18 * p))
        key_all(arm, f)


# 12. Sleeping: Reference 1 — grounded cross-legged nap pose (Root local Y = world +Z up)
def anim_sleeping(arm, end):
    for f, breath in ((1, 0.0), (48, -0.012), (end, 0.0)):
        reset_pose(arm)
        use_closed_eyes(arm)
        set_pose(arm, "Prop_Zzz", scale=(0.92, 0.92, 0.92), loc=(0.05, -0.24 - breath * 1.4, -0.04))
        set_pose(arm, "Root", loc=(0, -0.32 + breath * 0.35, 0))
        set_pose(arm, "Torso", rot_deg=(8 + breath * 80, 0, 0))
        set_pose(arm, "Head", rot_deg=(14 + breath * 50, -4, -10))
        # Exact wide cross-legged pose resting flush on world Z = 0
        set_pose(arm, "Thigh_L", rot_deg=(-86, 48, 0))
        set_pose(arm, "Shin_L", rot_deg=(0, 0, -96))
        set_pose(arm, "Foot_L", rot_deg=(18, 0, -10))
        set_pose(arm, "Thigh_R", rot_deg=(-86, -48, 0))
        set_pose(arm, "Shin_R", rot_deg=(0, 0, 96))
        set_pose(arm, "Foot_R", rot_deg=(18, 0, 10))
        # Arms folded gently inward in front of lap/belly
        set_pose(arm, "UpperArm_L", rot_deg=(-34, 0, 8))
        set_pose(arm, "Forearm_L", rot_deg=(-26, 0, -52))
        set_pose(arm, "UpperArm_R", rot_deg=(-34, 0, -8))
        set_pose(arm, "Forearm_R", rot_deg=(-26, 0, 52))
        key_all(arm, f)


# 13. Working: glowing holographic laptop + forward typing hands
def anim_working(arm, end):
    for f, p, tl, tr, scan in ((1, 0, 0, 0, 0), (16, 1, 8, -4, -0.008), (36, 1, -6, 10, 0.008), (58, 1, 9, -5, -0.006), (end, 0, 0, 0, 0)):
        reset_pose(arm)
        set_pose(arm, "Prop_Laptop", scale=(max(0.001, p), max(0.001, p), max(0.001, p)))
        set_pose(arm, "Torso", rot_deg=(-8 * p, 0, 0))
        set_pose(arm, "Head", rot_deg=(-12 * p, 0, scan * 400))
        set_pose(arm, "EyeRound_L", loc=(scan, 0, -0.006 * p))
        set_pose(arm, "EyeRound_R", loc=(scan, 0, -0.006 * p))
        set_pose(arm, "UpperArm_L", rot_deg=(-48 * p, 0, -10 * p))
        set_pose(arm, "Forearm_L", rot_deg=(-(55 + tl) * p, 0, 0))
        set_pose(arm, "UpperArm_R", rot_deg=(-48 * p, 0, 10 * p))
        set_pose(arm, "Forearm_R", rot_deg=(-(55 + tr) * p, 0, 0))
        key_all(arm, f)


# 14. Calm / Slightly Sad: full body & both legs visible, subtle lowered gaze, relaxed arms
def anim_calm(arm, end):
    for f, breath, droop in ((1, 0.0, -8.0), (45, -0.012, -12.0), (end, 0.0, -8.0)):
        reset_pose(arm)
        use_closed_eyes(arm)
        set_pose(arm, "Hips", loc=(0, 0, breath))
        set_pose(arm, "Head", rot_deg=(droop, -4, 0))
        set_pose(arm, "UpperArm_L", rot_deg=(-8, 0, -10))
        set_pose(arm, "UpperArm_R", rot_deg=(-8, 0, 10))
        key_all(arm, f)


ANIMATIONS = [
    ("idle", 120, anim_idle),
    ("greeting", 72, anim_greeting),
    ("thinking", 90, anim_thinking),
    ("speaking", 60, anim_speaking),
    ("listening", 75, anim_listening),
    ("pointing", 60, anim_pointing),
    ("explaining", 90, anim_explaining),
    ("thumbs_up", 66, anim_thumbs_up),
    ("celebration", 78, anim_celebration),
    ("success", 66, anim_success),
    ("error", 72, anim_error),
    ("sleeping", 96, anim_sleeping),
    ("working", 90, anim_working),
    ("calm", 90, anim_calm),
]


def setup_lighting() -> None:
    def add_light(name, ltype, loc, energy, color, rot_deg):
        ldata = bpy.data.lights.new(name=name, type=ltype)
        ldata.energy = energy
        ldata.color = color
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        lobj.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), "XYZ")

    add_light("Zara_KeyLight", "AREA", (2.2, -2.5, 2.8), 185.0, (0.96, 0.98, 1.0), (50, 0, 38))
    add_light("Zara_FillLight", "AREA", (-2.4, -1.8, 1.6), 80.0, (0.72, 0.90, 1.0), (65, 0, -48))
    add_light("Zara_RimLight", "AREA", (0.0, 2.6, 2.3), 135.0, (0.0, 0.90, 1.0), (-55, 0, 180))


def export_gltf(filepath: str, export_animations=True) -> None:
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=False,
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_animations=export_animations,
        export_nla_strips=True,
        export_nla_strips_merged_animation_name="",
        export_optimize_animation_size=True,
    )


def main() -> None:
    clear_scene()
    tex_paths = generate_textures()
    mats = create_materials(tex_paths)
    arm_obj = build_armature()
    build_robot_meshes(arm_obj, mats)
    setup_lighting()

    for clip_name, end_frame, fn in ANIMATIONS:
        build_clip(arm_obj, clip_name, end_frame, fn)

    reset_pose(arm_obj)
    bpy.context.scene.frame_set(1)

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    export_gltf(GLB_PATH, export_animations=True)
    print(f"[ZARA] Exported combined GLB: {GLB_PATH} ({os.path.getsize(GLB_PATH)} bytes)")

    all_tracks = list(arm_obj.animation_data.nla_tracks)
    for clip_name, _, _ in ANIMATIONS:
        for tr in all_tracks:
            tr.mute = tr.name != clip_name
        clip_glb = os.path.join(ANIM_DIR, f"{clip_name}.glb")
        export_gltf(clip_glb, export_animations=True)

    for tr in all_tracks:
        tr.mute = False
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print("[ZARA] Sculpted build complete: 14 animation clips exported.")


if __name__ == "__main__":
    main()
