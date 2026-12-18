# The Furniture Bank van: white cube van with the green stripe, for the phone Trucks page.
# Jake, 2026-12-18. No sign-writing: we have no picture of what is on its box.
# Run:  blender -b --factory-startup --python scripts/blender/build_van.py -- DECAL_DIR OUT.glb [PREVIEW_DIR]
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from truck_kit import *

FA, RA, R = 2.95, -1.45, 0.39          # front axle x, rear axle x, wheel radius
CAB_W = 0.98                            # half width of hood and cab
BOX_W = 1.15                            # half width of the box
BX0, BX1, BZ0, BZ1 = -2.95, 1.42, 0.86, 3.2

# Short hood with the front wheel arch, rounded nose.
hood = ([(2.3, 0.78)] + arch(180, 0, FA, R, 0.5) +
        [(3.55, 0.58), (3.66, 0.7), (3.7, 0.95), (3.68, 1.18), (3.58, 1.32), (3.35, 1.44), (2.95, 1.53), (2.5, 1.58), (2.3, 1.6)])
prism('Hood', hood, -CAB_W, CAB_W, WHITE, bevel=0.1, seg=6, taper=(1.3, 0.9), nose=(3.1, 0.14))
# Cab: steep windshield, roof tucked under the box overhang.
cab = [(1.3, 0.7), (2.45, 0.7), (2.45, 1.58), (2.02, 2.4), (1.88, 2.5), (1.3, 2.5)]
prism('Cab', cab, -CAB_W, CAB_W, WHITE, bevel=0.09, seg=5, taper=(2.0, 0.93))
slope_panel('WindshieldTrim', 2.44, 1.62, 2.04, 2.38, 0.86, 0.004, SATIN)
slope_panel('Windshield', 2.42, 1.66, 2.06, 2.34, 0.82, 0.009, GLASS)
for s in (1, -1):
    y = s * (CAB_W + 0.004)
    trim = [(1.55, y, 1.55), (2.38, y, 1.55), (2.0, y, 2.3), (1.55, y, 2.3)]
    glas = [(1.59, y + s * 0.004, 1.59), (2.32, y + s * 0.004, 1.59), (1.98, y + s * 0.004, 2.26), (1.59, y + s * 0.004, 2.26)]
    if s > 0: trim = [trim[1], trim[0], trim[3], trim[2]]; glas = [glas[1], glas[0], glas[3], glas[2]]
    quad('SideTrim', trim, SATIN, uv=False); quad('SideGlass', glas, GLASS, uv=False)
    box('DoorSeamF', 2.4, 2.415, y - 0.003, y + 0.003, 0.8, 1.55, SATIN)
    box('DoorSeamR', 1.5, 1.515, y - 0.003, y + 0.003, 0.8, 2.3, SATIN)
    box('Handle', 1.6, 1.76, y - 0.012 * s, y + 0.02 * s, 1.42, 1.47, SATIN, bevel=0.008)
    box('MirrorHead', 2.3, 2.38, s * 1.14, s * 1.22, 1.6, 1.98, SATIN, bevel=0.02)
    cyl('MirrorArm', 0.014, 0.2, (2.34, s * 1.06, 1.78), SATIN, axis='Y', segs=12)
    box('Step', 1.55, 2.2, s * (CAB_W - 0.05), s * (CAB_W + 0.06), 0.5, 0.56, BLACK, bevel=0.015)

# Front: black grille with a chrome bar, headlights, black bumper.
box('Grille', 3.64, 3.73, -0.5, 0.5, 0.86, 1.2, SATIN, bevel=0.03)
for z in (0.96, 1.1):
    box('GrilleBar', 3.72, 3.76, -0.5, 0.5, z - 0.02, z + 0.02, CHROME, bevel=0.01)
for s in (1, -1):
    hl = box('HeadlightHousing', 3.58, 3.75, s * 0.54, s * 0.8, 0.94, 1.2, SATIN, bevel=0.03)
    lens = box('Headlight', 3.6, 3.765, s * 0.57, s * 0.77, 0.97, 1.17, LENS, bevel=0.025)
    for o in (hl, lens):
        c = sum((v.co for v in o.data.vertices), Vector()) / len(o.data.vertices)
        o.data.transform(Matrix.Translation(c) @ Matrix.Rotation(-s * math.radians(16), 4, 'Z') @ Matrix.Translation(-c))
prism('Bumper', [(3.5, 0.44), (3.76, 0.44), (3.8, 0.52), (3.8, 0.7), (3.74, 0.76), (3.5, 0.76)], -1.0, 1.0, BLACK, bevel=0.05, seg=4, nose=(3.55, 0.1))

# Chassis under the box.
for s in (1, -1):
    box('Rail', -2.9, 3.5, s * 0.36, s * 0.46, 0.56, 0.78, BLACK)
cyl('RearAxle', 0.08, 1.7, (RA, 0, R), BLACK, axis='Y', segs=20)
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=0.19)
bmesh.ops.translate(bm, vec=Vector((RA, 0, R)), verts=bm.verts); finish('Diff', bm, BLACK)
cyl('FuelTank', 0.22, 0.8, (0.2, 0.72, 0.6), BLACK, axis='X', segs=32, bevel=0.03)
for s in (1, -1):
    wheel(FA, s * 0.86, 0.23, s, True, R)
    wheel(RA, s * 0.67, 0.22, s, False, R)        # inner dual
    wheel(RA, s * 0.91, 0.22, s, False, R)        # outer dual

# The box: white, aluminium corner posts, green stripe along the bottom, roll-up rear door.
box('Box', BX0, BX1, -BOX_W, BOX_W, BZ0, BZ1, WHITE, bevel=0.04)
for x in (BX0, BX1):
    for s in (1, -1):
        box('CornerPost', x - 0.04, x + 0.04, s * (BOX_W - 0.04), s * (BOX_W + 0.02), BZ0, BZ1, ALU, bevel=0.015)
    box('Cap', x - 0.04, x + 0.04, -BOX_W - 0.02, BOX_W + 0.02, BZ1 - 0.06, BZ1 + 0.02, ALU, bevel=0.015)
for s in (1, -1):
    box('TopRail', BX0, BX1, s * (BOX_W - 0.02), s * (BOX_W + 0.02), BZ1 - 0.06, BZ1 + 0.02, ALU, bevel=0.01)
    box('Stripe', BX0 + 0.05, BX1 - 0.05, s * (BOX_W - 0.01), s * (BOX_W + 0.008), BZ0 + 0.06, BZ0 + 0.26, PAINT)
    box('Skirt', -0.9, 0.9, s * (BOX_W - 0.25), s * (BOX_W - 0.2), 0.5, BZ0, BLACK)
    box('TailLight', BX0 - 0.03, BX0, s * 0.8, s * 1.04, 0.62, 0.76, RED, bevel=0.01)
box('RearDoor', BX0 - 0.02, BX0 + 0.01, -BOX_W + 0.1, BOX_W - 0.1, BZ0 + 0.05, BZ1 - 0.12, GREY)
for i in range(1, 9):
    z = BZ0 + 0.05 + i * (BZ1 - BZ0 - 0.17) / 9
    box('DoorRib', BX0 - 0.03, BX0 - 0.015, -BOX_W + 0.12, BOX_W - 0.12, z - 0.008, z + 0.008, ALU)
box('DoorHandle', BX0 - 0.06, BX0 - 0.02, -0.18, 0.18, BZ0 + 0.2, BZ0 + 0.26, SATIN, bevel=0.01)
box('RearStep', BX0 - 0.25, BX0, -0.9, 0.9, 0.44, 0.56, BLACK, bevel=0.02)

export_and_preview((0.3, 0, 1.5), (('front', (9.5, 7.6, 3.3)), ('rear', (-9.0, -8.2, 3.6))))
