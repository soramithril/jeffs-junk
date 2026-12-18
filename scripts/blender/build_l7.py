# Builds the Hino L7 roll-off truck in Jeff's green and saves it as a .glb for the phone
# Trucks page (phone-truck3d.js). Jake, 2026-12-18.
# Run:  blender -b --factory-startup --python scripts/blender/build_l7.py -- DECAL_DIR OUT.glb [PREVIEW_DIR]
# DECAL_DIR holds decal_bin_side.png and decal_door.png from make_decals.py.
# With PREVIEW_DIR it also renders two still pictures (Cycles) to check the look.
# Axes: X = forward (front of the truck at +X), Y = left, Z = up, metres.
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix

args = sys.argv[sys.argv.index('--') + 1:]
DECALS, OUT = args[0], args[1]
PREVIEW = args[2] if len(args) > 2 else None

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------- materials ----------
def srgb(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def mat(name, rgb, metal=0.0, rough=0.5, coat=0.0, emit=None, image=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (srgb(rgb[0]), srgb(rgb[1]), srgb(rgb[2]), 1)
    p.inputs['Metallic'].default_value = metal
    p.inputs['Roughness'].default_value = rough
    if coat:
        p.inputs['Coat Weight'].default_value = coat
        p.inputs['Coat Roughness'].default_value = 0.04
    if emit:
        p.inputs['Emission Color'].default_value = (srgb(emit[0]), srgb(emit[1]), srgb(emit[2]), 1)
        p.inputs['Emission Strength'].default_value = emit[3]
    if image:
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(os.path.join(DECALS, image))
        m.node_tree.links.new(t.outputs['Color'], p.inputs['Base Color'])
        m.node_tree.links.new(t.outputs['Alpha'], p.inputs['Alpha'])
        m.surface_render_method = 'BLENDED'
    return m

PAINT  = mat('Paint',  (18, 112, 40), 0.3, 0.36, coat=0.35)
BINP   = mat('BinPaint', (16, 100, 36), 0.25, 0.42, coat=0.5)
BININ  = mat('BinInside', (12, 70, 26), 0.1, 0.6)
CHROME = mat('Chrome', (235, 238, 240), 1.0, 0.07)
ALU    = mat('Aluminium', (205, 208, 212), 1.0, 0.28)
STEEL  = mat('WheelSteel', (196, 199, 204), 0.85, 0.3)
BLACK  = mat('Black', (22, 23, 25), 0.15, 0.55)
SATIN  = mat('BlackSatin', (12, 13, 14), 0.3, 0.35)
RUBBER = mat('Rubber', (14, 14, 15), 0.0, 0.88)
GLASS  = mat('Glass', (12, 18, 24), 0.0, 0.03, coat=1.0)
LENS   = mat('Headlight', (235, 238, 240), 0.2, 0.04, emit=(255, 250, 235, 0.6))
AMBER  = mat('Amber', (255, 150, 20), 0.0, 0.15, emit=(255, 140, 0, 1.2))
RED    = mat('Red', (200, 20, 20), 0.0, 0.15, emit=(220, 0, 0, 0.8))
DECAL_SIDE = mat('DecalSide', (255, 255, 255), 0.0, 0.4, image='decal_bin_side.png')
DECAL_DOOR = mat('DecalDoor', (255, 255, 255), 0.0, 0.35, image='decal_door.png')

# ---------- mesh helpers ----------
def finish(name, bm, material, bevel=0.0, seg=3, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    me.materials.append(material)
    if smooth:
        for f in me.polygons: f.use_smooth = True
    if bevel:
        b = ob.modifiers.new('Bevel', 'BEVEL')
        b.width = bevel; b.segments = seg
        b.limit_method = 'ANGLE'; b.angle_limit = math.radians(35)
        w = ob.modifiers.new('Normals', 'WEIGHTED_NORMAL')
        w.mode = 'FACE_AREA'; w.keep_sharp = True
    return ob

def box(name, x0, x1, y0, y1, z0, z1, material, bevel=0.0, seg=3):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector(((x0 + x1) / 2 + v.co.x * (x1 - x0), (y0 + y1) / 2 + v.co.y * (y1 - y0), (z0 + z1) / 2 + v.co.z * (z1 - z0)))
    return finish(name, bm, material, bevel, seg, smooth=bool(bevel))

def prism(name, pts, y0, y1, material, bevel=0.0, seg=4, taper=None, nose=None):
    """Side outline [(x,z),...] pushed across Y from y0 to y1. taper=(z_from, factor) narrows the top;
    nose=(x_from, factor) narrows the front on a curve, so the corners round off seen from above."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in pts]
    b = [bm.verts.new((x, y1, z)) for x, z in pts]
    bm.faces.new(a); bm.faces.new(list(reversed(b)))
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if taper:
        zc, k = taper
        mid = (y0 + y1) / 2
        for v in bm.verts:
            if v.co.z > zc:
                t = min(1.0, (v.co.z - zc) / 0.6)
                v.co.y = mid + (v.co.y - mid) * (1 - (1 - k) * t)
    if nose:
        xs, k = nose
        xm = max(x for x, z in pts)
        mid = (y0 + y1) / 2
        for v in bm.verts:
            if v.co.x > xs:
                t = (v.co.x - xs) / (xm - xs)
                v.co.y = mid + (v.co.y - mid) * (1 - k * t * t)
    return finish(name, bm, material, bevel, seg)

def lean(o, z0, k):
    """Tilt a part back so its top follows the sloping nose."""
    for v in o.data.vertices:
        v.co.x -= (v.co.z - z0) * k
    return o

def cyl(name, r, depth, loc, material, axis='Y', segs=40, bevel=0.0, seg=3, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    rot = {'Y': Matrix.Rotation(math.pi / 2, 4, 'X'), 'X': Matrix.Rotation(math.pi / 2, 4, 'Y'), 'Z': Matrix.Identity(4)}[axis]
    bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(loc)) @ rot, verts=bm.verts)
    return finish(name, bm, material, bevel, seg)

def quad(name, corners, material, uv=True):
    """Flat 4-corner panel: corners in order bottom-left, bottom-right, top-right, top-left as seen from its front."""
    bm = bmesh.new()
    vs = [bm.verts.new(c) for c in corners]
    f = bm.faces.new(vs)
    if uv:
        lay = bm.loops.layers.uv.new('UVMap')
        for loop, co in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            loop[lay].uv = co
    return finish(name, bm, material, smooth=False)

def side_panel(name, cx, cz, w, h, y, s, material):
    """A flat panel on a side face (y), readable from outside on side s (+1 left, -1 right)."""
    r = Vector((-s, 0, 0)); u = Vector((0, 0, 1)); c = Vector((cx, y, cz))
    return quad(name, [c - r * w / 2 - u * h / 2, c + r * w / 2 - u * h / 2, c + r * w / 2 + u * h / 2, c - r * w / 2 + u * h / 2], material)

def arch(n0, n1, cx, cz, r, steps=16):
    return [(cx + r * math.cos(math.radians(a)), cz + r * math.sin(math.radians(a))) for a in [n0 + (n1 - n0) * i / steps for i in range(steps + 1)]]

# ---------- the truck ----------
FA, RA, R = 3.05, -1.65, 0.5          # front axle x, rear axle x, wheel radius
CAB_W = 1.12                            # half width of cab and hood

# Hood with the fenders, arch cut round the front wheel, crowned on top.
# 2023 L7: the hood falls away in a long curve to a rounded nose (Jake: "more of a curve").
hood = ([(2.3, 0.86)] + arch(180, 0, FA, 0.5, 0.64) +
        [(3.9, 0.84), (3.98, 0.94), (4.01, 1.08), (3.99, 1.24), (3.93, 1.38), (3.84, 1.5), (3.7, 1.6),
         (3.5, 1.69), (3.2, 1.77), (2.8, 1.82), (2.3, 1.85)])
prism('Hood', hood, -CAB_W, CAB_W, PAINT, bevel=0.12, seg=6, taper=(1.3, 0.84), nose=(3.3, 0.2))

# Cab, sloped windshield, slightly narrower roof.
cab = [(0.72, 0.95), (2.36, 0.95), (2.36, 1.98), (2.1, 2.78), (1.96, 2.88), (0.72, 2.88)]
prism('Cab', cab, -CAB_W, CAB_W, PAINT, bevel=0.1, seg=5, taper=(2.4, 0.95))

# Windshield: dark rubber surround, then the glass just proud of it.
def slope_panel(name, x0, z0, x1, z1, half, off, material):
    nx, nz = (z1 - z0), -(x1 - x0)
    L = math.hypot(nx, nz); nx, nz = nx / L * off, nz / L * off
    quad(name, [(x0 + nx, -half, z0 + nz), (x0 + nx, half, z0 + nz), (x1 + nx, half, z1 + nz), (x1 + nx, -half, z1 + nz)], material, uv=False)
slope_panel('WindshieldTrim', 2.355, 2.01, 2.105, 2.765, 1.0, 0.004, SATIN)
slope_panel('Windshield', 2.35, 2.04, 2.115, 2.74, 0.96, 0.009, GLASS)
for s in (1, -1):
    y = s * (CAB_W + 0.004)
    # Door window follows the windshield line at the front.
    trim = [(1.0, y, 1.92), (2.22, y, 1.92), (1.99, y, 2.72), (1.0, y, 2.72)]
    glas = [(1.04, y + s * 0.004, 1.96), (2.16, y + s * 0.004, 1.96), (1.96, y + s * 0.004, 2.68), (1.04, y + s * 0.004, 2.68)]
    if s > 0: trim = [trim[1], trim[0], trim[3], trim[2]]; glas = [glas[1], glas[0], glas[3], glas[2]]
    quad('SideTrim', trim, SATIN, uv=False); quad('SideGlass', glas, GLASS, uv=False)
    # Door seams, handle, door sign.
    box('DoorSeamF', 2.22, 2.235, y - 0.003, y + 0.003, 1.02, 1.92, SATIN)
    box('DoorSeamR', 0.97, 0.985, y - 0.003, y + 0.003, 1.02, 2.72, SATIN)
    box('Handle', 1.12, 1.3, y - 0.012 * s, y + 0.02 * s, 1.78, 1.83, SATIN, bevel=0.008)
    side_panel('DoorDecal', 1.6, 1.38, 0.92, 0.575, y + s * 0.006, s, DECAL_DOOR)
    # Steps under the door.
    box('Step1', 1.28, 1.98, s * (CAB_W - 0.05), s * (CAB_W + 0.12), 0.56, 0.62, ALU, bevel=0.015)
    box('Step2', 1.28, 1.98, s * (CAB_W - 0.05), s * (CAB_W + 0.08), 0.8, 0.86, ALU, bevel=0.015)
    # West-coast mirror on two arms, plus the round convex mirror on the fender.
    box('MirrorHead', 2.12, 2.2, s * 1.42, s * 1.5, 1.86, 2.36, SATIN, bevel=0.02)
    cyl('MirrorArmT', 0.014, 0.36, (2.2, s * 1.3, 2.3), CHROME, axis='Y', segs=12)
    cyl('MirrorArmB', 0.014, 0.36, (2.2, s * 1.3, 1.92), CHROME, axis='Y', segs=12)
    cyl('FenderStalk', 0.012, 0.22, (3.8, s * 1.0, 1.72), SATIN, axis='Z', segs=10)
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=0.06)
    bmesh.ops.translate(bm, vec=Vector((3.8, s * 1.0, 1.88)), verts=bm.verts); finish('FenderMirror', bm, SATIN)

# Roof marker lights.
for i, y in enumerate((-0.5, -0.25, 0, 0.25, 0.5)):
    box('Marker%d' % i, 1.9, 1.98, y - 0.05, y + 0.05, 2.87, 2.92, AMBER, bevel=0.012)

# Grille: tall chrome frame leaning back with the nose, four chrome bars, emblem on top.
GZ0, GK = 0.92, 0.28
lean(box('GrilleBack', 4.06, 4.11, -0.56, 0.56, 0.95, 1.42, SATIN), GZ0, GK)
for nm, a2 in (('GrilleTop', (4.08, 4.16, -0.6, 0.6, 1.42, 1.49)), ('GrilleBot', (4.08, 4.16, -0.6, 0.6, 0.88, 0.95)),
               ('GrilleL', (4.08, 4.16, 0.53, 0.6, 0.88, 1.49)), ('GrilleR', (4.08, 4.16, -0.6, -0.53, 0.88, 1.49))):
    lean(box(nm, *a2, CHROME, bevel=0.025), GZ0, GK)
for z in (1.04, 1.14, 1.24, 1.34):
    lean(box('GrilleBar', 4.1, 4.15, -0.53, 0.53, z - 0.022, z + 0.022, CHROME, bevel=0.012), GZ0, GK)
cyl('Emblem', 0.07, 0.03, (4.0, 0, 1.53), CHROME, axis='X', segs=32, bevel=0.01)
# Headlights swept back round the rounded corners, amber turn lamps under them.
for s in (1, -1):
    hl = box('HeadlightHousing', 3.82, 4.03, s * 0.63, s * 0.99, 1.09, 1.35, CHROME, bevel=0.03)
    lens = box('Headlight', 3.86, 4.07, s * 0.66, s * 0.96, 1.12, 1.32, LENS, bevel=0.025)
    lamp = box('TurnLamp', 3.86, 4.06, s * 0.7, s * 0.94, 0.99, 1.07, AMBER, bevel=0.015)
    for o in (hl, lens, lamp):
        c = sum((v.co for v in o.data.vertices), Vector()) / len(o.data.vertices)
        o.data.transform(Matrix.Translation(c) @ Matrix.Rotation(-s * math.radians(30), 4, 'Z') @ Matrix.Translation(-c))
        lean(o, GZ0, GK)

# Bumper, rounded at the ends, and the black air dam under it.
prism('Bumper', [(3.92, 0.5), (4.26, 0.5), (4.3, 0.6), (4.3, 0.8), (4.24, 0.86), (3.92, 0.86)], -1.12, 1.12, CHROME, bevel=0.07, seg=4, nose=(3.95, 0.12))
box('AirDam', 3.9, 4.12, -0.95, 0.95, 0.4, 0.52, BLACK, bevel=0.03)

# Chassis: rails, cross members, axles, tank, exhaust box, battery box.
for s in (1, -1):
    box('Rail', -3.2, 3.95, s * 0.4, s * 0.5, 0.74, 1.0, BLACK)
for x in (-3.15, -1.0, 0.6, 2.6):
    box('Cross', x - 0.05, x + 0.05, -0.45, 0.45, 0.78, 0.96, BLACK)
box('FrontAxle', FA - 0.08, FA + 0.08, -0.9, 0.9, 0.42, 0.56, BLACK)
cyl('RearAxle', 0.09, 1.9, (RA, 0, R), BLACK, axis='Y', segs=20)
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=0.22)
bmesh.ops.translate(bm, vec=Vector((RA, 0, R)), verts=bm.verts); finish('Diff', bm, BLACK)
cyl('FuelTank', 0.27, 1.05, (0.25, 0.82, 0.68), ALU, axis='X', segs=40, bevel=0.04)
for x in (-0.15, 0.65):
    box('TankStrap', x - 0.03, x + 0.03, 0.54, 1.1, 0.4, 0.96, SATIN)
box('ExhaustBox', -0.25, 0.75, -1.08, -0.56, 0.42, 0.9, ALU, bevel=0.06)
box('BatteryBox', 0.8, 1.2, -1.08, -0.6, 0.48, 0.86, BLACK, bevel=0.02)

# Wheels: rounded tyre, steel disc with hand holes, chrome hub and lug nuts.
def wheel(x, yc, w, outer_s, front):
    cyl('Tyre', R, w, (x, yc, R), RUBBER, axis='Y', segs=48, bevel=0.085, seg=4)
    face = yc + outer_s * (w / 2 + 0.006)
    cyl('Disc', R * 0.64, 0.02, (x, face, R), STEEL, axis='Y', segs=40)
    cyl('Barrel', R * 0.6, w * 0.8, (x, yc, R), SATIN, axis='Y', segs=32)
    for i in range(10):
        a = 2 * math.pi * i / 10 + 0.31
        cyl('HandHole', 0.042, 0.022, (x + 0.24 * math.cos(a), face + outer_s * 0.002, R + 0.24 * math.sin(a)), SATIN, axis='Y', segs=14)
        cyl('Lug', 0.019, 0.05, (x + 0.15 * math.cos(a - 0.31), face + outer_s * 0.02, R + 0.15 * math.sin(a - 0.31)), CHROME, axis='Y', segs=8)
    if front:
        cyl('HubCap', 0.11, 0.09, (x, face + outer_s * 0.05, R), CHROME, axis='Y', segs=32, bevel=0.03)
    else:
        cyl('HubCone', 0.12, 0.14, (x, face + outer_s * 0.07, R), CHROME, axis='Y', segs=32, r2=0.07)

for s in (1, -1):
    wheel(FA, s * 0.99, 0.29, s, True)
    wheel(RA, s * 0.79, 0.27, s, False)          # inner dual
    wheel(RA, s * 1.08, 0.27, s, False)          # outer dual
    # Black half fender over the duals, mud flaps.
    band = arch(0, 180, RA, R, 0.66, 20) + list(reversed(arch(0, 180, RA, R, 0.6, 20)))
    prism('RearFender', band, s * 0.62 if s > 0 else -1.25, s * 1.25 if s > 0 else -0.62, SATIN, bevel=0.015, seg=2)
    box('MudFlapR', -2.36, -2.33, s * 0.62, s * 1.24, 0.22, 0.86, RUBBER)
    box('MudFlapF', 2.32, 2.35, s * 0.85, s * 1.12, 0.3, 0.84, RUBBER)
    box('TailLight', -3.26, -3.18, s * 0.78, s * 1.02, 0.78, 0.92, RED, bevel=0.015)

# Hoist rails and the lift cylinder.
for s in (1, -1):
    box('HoistRail', -3.2, 0.6, s * 0.36, s * 0.58, 1.0, 1.1, SATIN)
cyl('LiftRam', 0.07, 1.1, (0.75, 0, 1.3), ALU, axis='X', segs=20)

# The roll-off bin: open top, posts, top rail, rear door with hinges and the sign-writing.
BX0, BX1, BZ0, BZ1, BH = -3.22, 0.56, 1.1, 2.8, 1.15
box('BinFloor', BX0, BX1, -BH, BH, BZ0, BZ0 + 0.08, BINP, bevel=0.02)
for s in (1, -1):
    box('BinWall', BX0, BX1, s * (BH - 0.05), s * BH, BZ0, BZ1, BINP)
    box('BinWallIn', BX0 + 0.05, BX1 - 0.05, s * (BH - 0.06), s * (BH - 0.05), BZ0 + 0.08, BZ1 - 0.02, BININ)
box('BinFront', BX1 - 0.05, BX1, -BH, BH, BZ0, BZ1, BINP)
box('BinRear', BX0, BX0 + 0.05, -BH, BH, BZ0, BZ1, BINP)
box('BinFloorIn', BX0 + 0.05, BX1 - 0.05, -BH + 0.06, BH - 0.06, BZ0 + 0.08, BZ0 + 0.085, BININ)
# Top rail all round.
for s in (1, -1):
    box('TopRail', BX0 - 0.04, BX1 + 0.04, s * (BH - 0.04), s * (BH + 0.06), BZ1 - 0.06, BZ1 + 0.04, BINP, bevel=0.02)
box('TopRailF', BX1 - 0.04, BX1 + 0.06, -BH - 0.06, BH + 0.06, BZ1 - 0.06, BZ1 + 0.04, BINP, bevel=0.02)
box('TopRailR', BX0 - 0.06, BX0 + 0.04, -BH - 0.06, BH + 0.06, BZ1 - 0.06, BZ1 + 0.04, BINP, bevel=0.02)
box('BottomRail', BX0 - 0.04, BX1 + 0.04, -BH - 0.06, BH + 0.06, BZ0, BZ0 + 0.1, BINP, bevel=0.02)
# Posts: both corners and one in the middle of each side, between the two sign panels.
for s in (1, -1):
    for x in (BX0 + 0.06, (BX0 + BX1) / 2 - 0.02, BX1 - 0.06):
        box('Post', x - 0.05, x + 0.05, s * BH, s * (BH + 0.07), BZ0 + 0.1, BZ1 - 0.06, BINP, bevel=0.015)
    # Sign-writing between the posts.
    side_panel('BinDecal', (BX0 + BX1) / 2 - 0.02, (BZ0 + BZ1) / 2 + 0.02, 3.3, 3.3 * 768 / 2048, s * (BH + 0.004), s, DECAL_SIDE)
# Front hook plate, rear door hinges and latch bars.
box('HookPlate', BX1, BX1 + 0.1, -0.18, 0.18, BZ1 - 0.4, BZ1 + 0.02, SATIN, bevel=0.02)
for s in (1, -1):
    for z in (BZ0 + 0.35, BZ1 - 0.35):
        cyl('Hinge', 0.04, 0.16, (BX0 - 0.03, s * (BH - 0.02), z), SATIN, axis='Z', segs=16)
box('Latch', BX0 - 0.06, BX0 - 0.02, -0.06, 0.06, BZ0 + 0.15, BZ1 - 0.15, SATIN)
box('LatchArm', BX0 - 0.07, BX0 - 0.03, -BH + 0.1, BH - 0.1, (BZ0 + BZ1) / 2 - 0.03, (BZ0 + BZ1) / 2 + 0.03, SATIN)
box('DoorSeam', BX0 - 0.006, BX0, -0.006, 0.006, BZ0 + 0.1, BZ1 - 0.08, SATIN)

# ---------- export ----------
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_yup=True,
                          export_cameras=False, export_lights=False, export_image_format='AUTO')
tris = sum(len(o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.loop_triangles) for o in scene.objects if o.type == 'MESH')
print('EXPORTED', OUT, os.path.getsize(OUT), 'bytes', tris, 'triangles')

# ---------- preview pictures ----------
if PREVIEW:
    os.makedirs(PREVIEW, exist_ok=True)
    world = bpy.data.worlds.new('W'); scene.world = world; world.use_nodes = True
    env = world.node_tree.nodes.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(os.path.join(bpy.utils.resource_path('LOCAL'), 'datafiles', 'studiolights', 'world', 'city.exr'))
    world.node_tree.links.new(env.outputs['Color'], world.node_tree.nodes['Background'].inputs['Color'])
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.1
    sun = bpy.data.lights.new('Sun', 'SUN'); sun.energy = 3.5; sun.angle = math.radians(8)
    so = bpy.data.objects.new('Sun', sun); scene.collection.objects.link(so); so.rotation_euler = (math.radians(50), 0, math.radians(35))
    bpy.ops.mesh.primitive_plane_add(size=40); fl = bpy.context.active_object; fl.is_shadow_catcher = True
    cam = bpy.data.cameras.new('Cam'); cam.lens = 55
    co = bpy.data.objects.new('Cam', cam); scene.collection.objects.link(co); scene.camera = co
    target = bpy.data.objects.new('T', None); scene.collection.objects.link(target); target.location = (0.45, 0, 1.45)
    tc = co.constraints.new('TRACK_TO'); tc.target = target; tc.track_axis = 'TRACK_NEGATIVE_Z'; tc.up_axis = 'UP_Y'
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 40; scene.cycles.use_denoising = True
    scene.render.film_transparent = True; scene.render.resolution_x = 1280; scene.render.resolution_y = 720
    scene.view_settings.view_transform = 'Standard'
    for nm, loc in (('front', (10.5, 7.5, 3.4)), ('rear', (-9.5, -8.5, 3.6))):
        co.location = loc
        scene.render.filepath = os.path.join(PREVIEW, 'l7_' + nm + '.png')
        bpy.ops.render.render(write_still=True)
        print('RENDERED', scene.render.filepath)
