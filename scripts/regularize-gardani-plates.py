#!/usr/bin/env python3
"""Square up the Gardani floor plates and the tower outline.

The plate polygons traced from the public floor drawings come out skewed (L5) or turned (L13).
The building model is an orthogonal cross: a central block with a wing on each side and a notch
at every corner. This script fits one affine map per plate onto that cross and rewrites:
  - types[].outline in public/data/apartments.json
  - towers[0].poly and site.podium in public/data/context.json

Usage: python3 -I scripts/regularize-gardani-plates.py
"""
import json
from pathlib import Path

import numpy as np
from scipy.optimize import minimize
from shapely import affinity
from shapely.geometry import Polygon
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[1]
APTS = ROOT / 'public' / 'data' / 'apartments.json'
CTX = ROOT / 'public' / 'data' / 'context.json'


def plate_union(types, plate):
    ps = [Polygon(t['outline']) for t in types if t['plate'] == plate]
    return unary_union([p.buffer(2.5, join_style=2) for p in ps]).buffer(-2.5, join_style=2)


def apply(m, pts):
    a, b, c, d, e, f = m
    return [[a * x + b * z + c, d * x + e * z + f] for x, z in pts]


def main():
    doc = json.loads(APTS.read_text(encoding='utf-8'))
    ctx = json.loads(CTX.read_text(encoding='utf-8'))
    types = doc['types']

    # 1. L5: its simplified outline has the 12 corners of the cross, in order.
    l5 = plate_union(types, 'L5').simplify(0.8)
    src = np.array(l5.exterior.coords[:-1])
    if len(src) != 12:
        raise SystemExit(f'L5 outline has {len(src)} corners, expected 12')
    # Remove the skew: horizontal edges share one slope.
    k = np.median([(src[(i + 1) % 12][1] - src[i][1]) / (src[(i + 1) % 12][0] - src[i][0])
                   for i in range(12) if abs(src[(i + 1) % 12][0] - src[i][0]) > 5])
    ds = np.column_stack([src[:, 0], src[:, 1] - k * src[:, 0]])
    # Snap to an orthogonal cross: x breaks and z breaks are averaged from the corners.
    xs = np.sort(ds[:, 0]); zs = np.sort(ds[:, 1])
    xb = [xs[:2].mean(), xs[2:6].mean(), xs[6:10].mean(), xs[10:].mean()]
    zb = [zs[:2].mean(), zs[2:6].mean(), zs[6:10].mean(), zs[10:].mean()]
    snap = lambda v, br: min(br, key=lambda b: abs(b - v))
    cross = [[round(snap(x, xb), 2), round(snap(z, zb), 2)] for x, z in ds]
    cx = (xb[0] + xb[3]) / 2; cz = (zb[0] + zb[3]) / 2
    cross = [[round(x - cx, 2), round(z - cz, 2)] for x, z in cross]
    target = Polygon(cross)
    # Affine for L5: least squares from the traced corners to the cross corners.
    A = np.column_stack([src, np.ones(12)])
    sol_x, *_ = np.linalg.lstsq(A, np.array(cross)[:, 0], rcond=None)
    sol_z, *_ = np.linalg.lstsq(A, np.array(cross)[:, 1], rcond=None)
    maps = {'L5': [*sol_x, *sol_z]}

    # 2. L13: best overlap with the same cross (rotation, scale, shear, shift), several starts.
    l13 = plate_union(types, 'L13')
    c13 = np.array(l13.centroid.coords[0])
    def loss(p):
        th, sx, sz, sh, tx, tz = p
        R = np.array([[np.cos(th), -np.sin(th)], [np.sin(th), np.cos(th)]])
        M = R @ np.array([[sx, sh], [0, sz]])
        t = np.array([tx, tz]) - M @ c13
        g = affinity.affine_transform(l13, [M[0, 0], M[0, 1], M[1, 0], M[1, 1], t[0], t[1]])
        if not g.is_valid:
            return 1.0
        return 1 - g.intersection(target).area / g.union(target).area
    best = None
    for deg in range(-90, 91, 15):
        r = minimize(loss, [np.radians(deg), 1, 1, 0, 0, 0], method='Nelder-Mead', options={'maxiter': 4000, 'xatol': 1e-4, 'fatol': 1e-6})
        if best is None or r.fun < best.fun:
            best = r
    th, sx, sz, sh, tx, tz = best.x
    R = np.array([[np.cos(th), -np.sin(th)], [np.sin(th), np.cos(th)]])
    M = R @ np.array([[sx, sh], [0, sz]])
    t = np.array([tx, tz]) - M @ c13
    maps['L13'] = [M[0, 0], M[0, 1], t[0], M[1, 0], M[1, 1], t[1]]

    l5_iou = 1 - (lambda g: 1 - g.intersection(target).area / g.union(target).area)(
        affinity.affine_transform(plate_union(types, 'L5'), [maps['L5'][0], maps['L5'][1], maps['L5'][3], maps['L5'][4], maps['L5'][2], maps['L5'][5]]))
    print('skew', round(k, 3), 'cross', cross)
    print('L5 IoU', round(l5_iou, 3), 'L13 IoU', round(1 - best.fun, 3), 'L13 turn deg', round(np.degrees(th), 1))

    for t_ in types:
        t_['outline'] = [[round(x, 2), round(z, 2)] for x, z in apply(maps[t_['plate']], t_['outline'])]
    doc['meta']['notes'] = [n for n in doc['meta']['notes'] if not n.startswith('Plates are squared')] + [
        'Plates are squared to the building model: the traced floor outlines are mapped onto one orthogonal cross '
        '(central block, side wings, notched corners). L5 is de-skewed; L13 is turned and fitted to the same cross.']
    tw = ctx['towers'][0]
    tw['poly'] = cross
    ctx['site']['podium'] = cross
    ctx['site']['note'] = 'Podium outline follows the tower cross. The real podium is larger; its outline is not surveyed here.'
    APTS.write_text(json.dumps(doc, ensure_ascii=False, indent=None, separators=(',', ':')) if APTS.read_text(encoding='utf-8').count('\n') < 3 else json.dumps(doc, ensure_ascii=False, indent=1), encoding='utf-8')
    CTX.write_text(json.dumps(ctx, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    main()
