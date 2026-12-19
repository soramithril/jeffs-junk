# The Hino 195 cab-over roll-off truck (the 2016, 2019 and 2020) in Jeff's green, for the
# phone Trucks page. Shapes follow assets/truck-bin-*.png. Jake, 2026-12-18.
# Run:  blender -b --factory-startup --python scripts/blender/build_195.py -- DECAL_DIR OUT.glb [PREVIEW_DIR]
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from truck_kit import *

DECAL_SIDE = mat('DecalSide', (255, 255, 255), 0.0, 0.4, image='decal_bin_side.png')
DECAL_DOOR = mat('DecalDoor', (255, 255, 255), 0.0, 0.35, image='decal_door.png')

FA, RA, R = 2.25, -1.3, 0.42           # front axle x, rear axle x, wheel radius
CAB_W = 1.0                             # half width of the cab
CX0 = 1.45                              # back of the cab

# Cab over the front wheel: near-upright face leaning back a little, domed roof, arch round the wheel.
def front_x(z):
    return 3.3 - (z - 0.6) * 0.1
cab = ([(CX0, 0.66), (FA - 0.56, 0.66)] + arch(180, 0, FA, R, 0.56) +
       [(3.24, 0.5), (3.3, 0.6), (front_x(1.5), 1.5), (front_x(2.3), 2.3), (3.08, 2.52), (2.9, 2.62), (2.2, 2.67), (CX0, 2.66)])
prism('Cab', cab, -CAB_W, CAB_W, PAINT, bevel=0.12, seg=6, taper=(2.1, 0.92), nose=(2.75, 0.16))

# Windshield on the front, with the black surround.
slope_panel('WindshieldTrim', front_x(1.46), 1.46, front_x(2.44), 2.44, 0.82, 0.004, SATIN)
slope_panel('Windshield', front_x(1.5), 1.5, front_x(2.4), 2.4, 0.78, 0.009, GLASS)
for s in (1, -1):
    y = s * (CAB_W + 0.004)
    # Door window, dipping lower at the front like the 195.
    trim = [(1.95, y, 1.72), (2.95, y, 1.5), (2.95, y, 2.4), (1.95, y, 2.4)]
    glas = [(1.99, y + s * 0.004, 1.76), (2.91, y + s * 0.004, 1.55), (2.91, y + s * 0.004, 2.36), (1.99, y + s * 0.004, 2.36)]
    if s > 0: trim = [trim[1], trim[0], trim[3], trim[2]]; glas = [glas[1], glas[0], glas[3], glas[2]]
    quad('SideTrim', trim, SATIN, uv=False); quad('SideGlass', glas, GLASS, uv=False)
    box('DoorSeamR', 1.88, 1.895, y - 0.003, y + 0.003, 1.05, 2.45, SATIN)
    box('Handle', 2.0, 2.16, y - 0.012 * s, y + 0.02 * s, 1.58, 1.63, SATIN, bevel=0.008)
    side_panel('DoorDecal', 2.42, 1.3, 0.8, 0.5, y + s * 0.006, s, DECAL_DOOR)
    box('Step', 1.5, 1.66, s * (CAB_W - 0.25), s * (CAB_W + 0.02), 0.5, 0.56, ALU, bevel=0.015)
    # Big mirror on two arms off the front corner, small kerb mirror under it.
    box('MirrorHead', 3.02, 3.1, s * 1.18, s * 1.26, 1.55, 2.12, SATIN, bevel=0.02)
    cyl('MirrorArmT', 0.014, 0.26, (3.03, s * 1.08, 2.05), SATIN, axis='Y', segs=12)
    cyl('MirrorArmB', 0.014, 0.26, (3.03, s * 1.08, 1.62), SATIN, axis='Y', segs=12)
    box('KerbMirror', 3.0, 3.08, s * 1.14, s * 1.24, 1.3, 1.48, SATIN, bevel=0.02)

# Front: slotted green grille, headlights low in the corners, amber lamps, emblem.
GZ0, GK = 0.6, 0.1
lean(box('GrillePanel', 3.27, 3.31, -0.55, 0.55, 1.02, 1.36, BLACK, bevel=0.02), GZ0, GK)
for z in (1.08, 1.17, 1.26):
    lean(box('GrilleSlat', 3.29, 3.33, -0.53, 0.53, z - 0.025, z + 0.025, PAINT, bevel=0.01), GZ0, GK)
cyl('Emblem', 0.06, 0.03, (front_x(1.4) + 0.01, 0, 1.4), CHROME, axis='X', segs=32, bevel=0.01)
for s in (1, -1):
    hl = box('HeadlightHousing', 3.2, 3.31, s * 0.58, s * 0.85, 0.92, 1.32, CHROME, bevel=0.03)
    lens = box('Headlight', 3.22, 3.32, s * 0.61, s * 0.82, 0.95, 1.29, LENS, bevel=0.025)
    lamp = box('TurnLamp', 3.2, 3.31, s * 0.62, s * 0.82, 1.34, 1.42, AMBER, bevel=0.015)
    for o in (hl, lens, lamp):
        lean(o, GZ0, GK)
# Green bumper with the black lower lip.
prism('Bumper', [(3.1, 0.52), (3.36, 0.52), (3.4, 0.6), (3.4, 0.82), (3.34, 0.88), (3.1, 0.88)], -1.02, 1.02, PAINT, bevel=0.06, seg=4, nose=(3.2, 0.06))
box('BumperLip', 3.12, 3.38, -0.9, 0.9, 0.44, 0.54, BLACK, bevel=0.02)

# Roof marker lights.
for i, y in enumerate((-0.35, 0, 0.35)):
    box('Marker%d' % i, 2.9, 2.98, y - 0.05, y + 0.05, 2.64, 2.69, AMBER, bevel=0.012)

# Chassis: rails, cross members, axles, black tank and battery box like the photos.
for s in (1, -1):
    box('Rail', -2.95, 3.0, s * 0.36, s * 0.46, 0.6, 0.84, BLACK)
for x in (-2.9, -1.0, 0.4):
    box('Cross', x - 0.05, x + 0.05, -0.42, 0.42, 0.64, 0.8, BLACK)
box('FrontAxle', FA - 0.08, FA + 0.08, -0.85, 0.85, 0.36, 0.48, BLACK)
cyl('RearAxle', 0.08, 1.8, (RA, 0, R), BLACK, axis='Y', segs=20)
bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=0.2)
bmesh.ops.translate(bm, vec=Vector((RA, 0, R)), verts=bm.verts); finish('Diff', bm, BLACK)
box('FuelTank', 0.05, 0.85, 0.5, 0.98, 0.42, 0.82, BLACK, bevel=0.05)
box('BatteryBox', 0.95, 1.3, 0.5, 0.98, 0.46, 0.8, SATIN, bevel=0.02)
box('ExhaustBox', 0.0, 0.9, -0.98, -0.5, 0.42, 0.82, BLACK, bevel=0.05)

for s in (1, -1):
    wheel(FA, s * 0.88, 0.25, s, True, R)
    wheel(RA, s * 0.69, 0.24, s, False, R)        # inner dual
    wheel(RA, s * 0.95, 0.24, s, False, R)        # outer dual
    band = arch(0, 180, RA, R, 0.6, 20) + list(reversed(arch(0, 180, RA, R, 0.54, 20)))
    prism('RearFender', band, s * 0.55 if s > 0 else -1.1, s * 1.1 if s > 0 else -0.55, SATIN, bevel=0.015, seg=2)
    box('MudFlapR', -1.94, -1.91, s * 0.55, s * 1.1, 0.2, 0.78, RUBBER)
    box('TailLight', -3.0, -2.94, s * 0.72, s * 0.94, 0.66, 0.8, RED, bevel=0.015)
box('RearBar', -3.02, -2.92, -0.95, 0.95, 0.44, 0.54, BLACK)

# Hoist rails and lift cylinder, then the bin.
for s in (1, -1):
    box('HoistRail', -2.95, 1.2, s * 0.34, s * 0.54, 0.84, 0.94, SATIN)
cyl('LiftRam', 0.06, 0.9, (1.0, 0, 1.12), ALU, axis='X', segs=20)
roll_off_bin(-2.98, 1.3, 0.94, 2.78, 1.08, DECAL_SIDE)

export_and_preview((0.2, 0, 1.4), (('front', (9.5, 7.2, 3.2)), ('rear', (-9.0, -8.0, 3.4))))
