# The Hino L7 (2023) roll-off truck in Jeff's green, for the phone Trucks page. Jake, 2026-12-18.
# Run:  blender -b --factory-startup --python scripts/blender/build_l7.py -- DECAL_DIR OUT.glb [PREVIEW_DIR]
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from truck_kit import *

DECAL_SIDE = mat('DecalSide', (255, 255, 255), 0.0, 0.4, image='decal_bin_side.png')
DECAL_DOOR = mat('DecalDoor', (255, 255, 255), 0.0, 0.35, image='decal_door.png')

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

for s in (1, -1):
    wheel(FA, s * 0.99, 0.29, s, True, R)
    wheel(RA, s * 0.79, 0.27, s, False, R)       # inner dual
    wheel(RA, s * 1.08, 0.27, s, False, R)       # outer dual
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

roll_off_bin(-3.22, 0.56, 1.1, 2.8, 1.15, DECAL_SIDE)

export_and_preview((0.45, 0, 1.45), (('front', (10.5, 7.5, 3.4)), ('rear', (-9.5, -8.5, 3.6))))
