"use strict";
/**
 * Copyright (c) 2026 mol* contributors, licensed under MIT, See LICENSE file for more info.
 *
 * @author Alexander Rose <alexander.rose@weirdbyte.de>
 * @author Ludovic Autin <autin@scripps.edu>
 * @author Gianluca Tomasello <giagitom@gmail.com>
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.DefaultBlobSurfaceProps = void 0;
exports.computeBlobSurface = computeBlobSurface;
const common_1 = require("./common.js");
const boundary_1 = require("./boundary.js");
const box3d_1 = require("./primitives/box3d.js");
const grid_1 = require("./lookup3d/grid.js");
const common_2 = require("./lookup3d/common.js");
const ordered_set_1 = require("../../mol-data/int/ordered-set.js");
const vec3_1 = require("../linear-algebra/3d/vec3.js");
const mat4_1 = require("../linear-algebra/3d/mat4.js");
const tensor_1 = require("../linear-algebra/tensor.js");
const principal_axes_1 = require("../linear-algebra/matrix/principal-axes.js");
const approx_1 = require("../approx.js");
const spherical_harmonics_1 = require("./spherical-harmonics.js");
exports.DefaultBlobSurfaceProps = {
    blobSize: 30,
    method: 'grid',
    clusterIterations: 2,
    shape: 'ellipsoid',
    shDegree: 2,
    shRegularization: 0.05,
    resolution: 2,
    radiusOffset: 0,
    smoothness: 1.5,
};
/** margin applied over the largest observed per-atom target radius when clamping/padding an SH blob's `R(theta, phi)` */
const SH_OVERSHOOT_CLAMP = 1.25;
function blobMaxExtent(blob) {
    return blob.kind === 'ellipsoid' ? Math.max(blob.a0, blob.a1, blob.a2) : blob.maxR;
}
/**
 * Groups atoms into a small number of spatial clusters via a uniform spatial hash grid (reusing
 * `GridLookup3D`'s existing bucket-grid construction with a fixed `blobSize` cell size, rather
 * than hand-rolling one with a `Map`): atoms are binned by cell, one group per occupied cell.
 * This is a single O(atoms) pass, no iteration. The returned groups are plain views into
 * `GridLookup3D`'s own flat `buckets.array` (no copying).
 * `GridLookup3D` also guards against pathologically large grids (tiny `blobSize` on
 * a huge structure) by capping total cell count, silently coarsening cell size if needed.
 */
function groupAtomsByGrid(position, boundary, blobSize) {
    const { offset, count, array } = (0, grid_1.GridLookup3D)(position, boundary, vec3_1.Vec3.create(blobSize, blobSize, blobSize)).buckets;
    const groups = new Array(offset.length);
    for (let i = 0; i < offset.length; ++i) {
        groups[i] = { array, offset: offset[i], count: count[i] };
    }
    return groups;
}
/**
 * Groups atoms into a small number of spatial clusters via k-means (Lloyd's algorithm), seeded
 * from `groupAtomsByGrid`'s bins (both for the target cluster count `k` and for well-spread
 * initial centroids, for free). Each iteration reassigns every atom to its nearest centroid and
 * recomputes centroids as the mean of their assigned atoms (O(atoms * k) per iteration); empty
 * clusters are reseeded to the atom farthest from its currently assigned centroid, a standard
 * empty-cluster remedy. Softens/avoids the grid method's atoms-near-a-bin-boundary-split
 * artifact, at the cost of `clusterIterations` extra O(atoms * k) passes.
 */
async function groupAtomsByClustering(ctx, position, boundary, blobSize, iterations) {
    const initialGroups = groupAtomsByGrid(position, boundary, blobSize);
    const k = initialGroups.length;
    if (k <= 1)
        return initialGroups;
    const { indices, x, y, z } = position;
    const n = ordered_set_1.OrderedSet.size(indices);
    const centroids = initialGroups.map(group => {
        const c = (0, vec3_1.Vec3)();
        for (let k = 0; k < group.count; ++k) {
            const t = group.array[group.offset + k];
            const i = ordered_set_1.OrderedSet.getAt(indices, t);
            c[0] += x[i];
            c[1] += y[i];
            c[2] += z[i];
        }
        return vec3_1.Vec3.scale(c, c, 1 / group.count);
    });
    const assignment = new Int32Array(n);
    for (let gi = 0; gi < initialGroups.length; ++gi) {
        const group = initialGroups[gi];
        for (let k = 0; k < group.count; ++k) {
            const t = group.array[group.offset + k];
            assignment[t] = gi;
        }
    }
    const cx = new Float64Array(k), cy = new Float64Array(k), cz = new Float64Array(k);
    const centroidPositions = { x: cx, y: cy, z: cz, indices: ordered_set_1.OrderedSet.ofBounds(0, k) };
    const nearestResult = common_2.Result.create();
    const cellSize = vec3_1.Vec3.create(blobSize, blobSize, blobSize);
    for (let iter = 0; iter < iterations; ++iter) {
        if (ctx.shouldUpdate)
            await ctx.update({ message: 'clustering atoms', current: iter, max: iterations });
        // console.time('k-means iteration');
        let changed = false;
        // nearest-centroid assignment via a spatial index over the centroids, rebuilt once per
        // iteration (cheap: O(k)) - a brute-force scan of all `k` centroids per atom is
        // O(atoms * k), and since `k` itself grows with structure size for a fixed `blobSize`
        // (both atom count and bin count scale with volume), that is effectively O(atoms^2) and
        // becomes very slow well before 1M atoms. `GridLookup3D.nearest` turns the per-atom
        // lookup into an O(1)-amortized query, dropping the whole pass to ~O(atoms) regardless
        // of how large `k` gets.
        for (let ci = 0; ci < k; ++ci) {
            const c = centroids[ci];
            cx[ci] = c[0];
            cy[ci] = c[1];
            cz[ci] = c[2];
        }
        const centroidLookup = (0, grid_1.GridLookup3D)(centroidPositions, (0, boundary_1.getFastBoundary)(centroidPositions), cellSize);
        for (let t = 0; t < n; ++t) {
            const i = ordered_set_1.OrderedSet.getAt(indices, t);
            // TODO: rationalize radius value: blobSize / 3
            centroidLookup.approxNearest(x[i], y[i], z[i], blobSize / 3, nearestResult);
            const best = nearestResult.count > 0 ? nearestResult.indices[0] : assignment[t];
            if (assignment[t] !== best) {
                assignment[t] = best;
                changed = true;
            }
        }
        const sums = new Float64Array(k * 3);
        const counts = new Int32Array(k);
        for (let t = 0; t < n; ++t) {
            const i = ordered_set_1.OrderedSet.getAt(indices, t);
            const ci = assignment[t];
            sums[ci * 3] += x[i];
            sums[ci * 3 + 1] += y[i];
            sums[ci * 3 + 2] += z[i];
            counts[ci]++;
        }
        for (let ci = 0; ci < k; ++ci) {
            if (counts[ci] > 0) {
                vec3_1.Vec3.set(centroids[ci], sums[ci * 3] / counts[ci], sums[ci * 3 + 1] / counts[ci], sums[ci * 3 + 2] / counts[ci]);
                continue;
            }
            // empty cluster: reseed to the atom farthest from its currently assigned centroid
            let farthestT = 0, farthestDistSq = -1;
            for (let t = 0; t < n; ++t) {
                const i = ordered_set_1.OrderedSet.getAt(indices, t);
                const c = centroids[assignment[t]];
                const dx = x[i] - c[0], dy = y[i] - c[1], dz = z[i] - c[2];
                const dSq = dx * dx + dy * dy + dz * dz;
                if (dSq > farthestDistSq) {
                    farthestDistSq = dSq;
                    farthestT = t;
                }
            }
            const i = ordered_set_1.OrderedSet.getAt(indices, farthestT);
            vec3_1.Vec3.set(centroids[ci], x[i], y[i], z[i]);
            changed = true;
        }
        // console.timeEnd('k-means iteration');
        if (!changed)
            break;
    }
    const groups = Array.from({ length: k }, () => []);
    for (let t = 0; t < n; ++t)
        groups[assignment[t]].push(t);
    return groups.filter(g => g.length > 0).map(array => ({ array, offset: 0, count: array.length }));
}
/**
 * Fits a single ellipsoid blob (center + local covariance axes via `PrincipalAxes`, inflated by
 * the group's atom radii) to one group of atoms. Groups with a single atom fall back to an
 * isotropic sphere (no covariance to fit).
 */
function fitEllipsoidBlobFromGroup(position, radius, radiusOffset, group) {
    const { indices, x, y, z, id } = position;
    const m = group.count;
    const posBuf = [];
    let avgRadius = 0;
    for (let k = 0; k < group.count; ++k) {
        const t = group.array[group.offset + k];
        const i = ordered_set_1.OrderedSet.getAt(indices, t);
        posBuf.push(x[i], y[i], z[i]);
        avgRadius += radius(i);
    }
    avgRadius = avgRadius / m + radiusOffset;
    const axes = principal_axes_1.PrincipalAxes.calculateMomentsAxes(posBuf);
    const center = vec3_1.Vec3.clone(axes.origin);
    // representative atom: nearest to the fitted center
    let reprT = group.array[group.offset];
    let bestDistSq = Infinity;
    for (let k = 0; k < group.count; ++k) {
        const t = group.array[group.offset + k];
        const i = ordered_set_1.OrderedSet.getAt(indices, t);
        const dx = x[i] - center[0], dy = y[i] - center[1], dz = z[i] - center[2];
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < bestDistSq) {
            bestDistSq = dSq;
            reprT = t;
        }
    }
    const atomId = id ? id[reprT] : reprT;
    const u0 = vec3_1.Vec3.clone(axes.dirA), u1 = vec3_1.Vec3.clone(axes.dirB), u2 = vec3_1.Vec3.clone(axes.dirC);
    let a0, a1, a2;
    if (m === 1) {
        vec3_1.Vec3.set(u0, 1, 0, 0);
        vec3_1.Vec3.set(u1, 0, 1, 0);
        vec3_1.Vec3.set(u2, 0, 0, 1);
        a0 = a1 = a2 = avgRadius;
    }
    else {
        const s0 = vec3_1.Vec3.magnitude(u0), s1 = vec3_1.Vec3.magnitude(u1), s2 = vec3_1.Vec3.magnitude(u2);
        if (s0 > 1e-6)
            vec3_1.Vec3.scale(u0, u0, 1 / s0);
        else
            vec3_1.Vec3.set(u0, 1, 0, 0);
        if (s1 > 1e-6)
            vec3_1.Vec3.scale(u1, u1, 1 / s1);
        else
            vec3_1.Vec3.set(u1, 0, 1, 0);
        if (s2 > 1e-6)
            vec3_1.Vec3.scale(u2, u2, 1 / s2);
        else
            vec3_1.Vec3.set(u2, 0, 0, 1);
        a0 = (s0 > 1e-6 ? s0 : 0) + avgRadius;
        a1 = (s1 > 1e-6 ? s1 : 0) + avgRadius;
        a2 = (s2 > 1e-6 ? s2 : 0) + avgRadius;
    }
    return { kind: 'ellipsoid', center, u0, u1, u2, a0, a1, a2, atomId };
}
/**
 * Fits a spherical-harmonics radial boundary `R(theta, phi)` (about the group's centroid) to one
 * group of atoms via `fitSphericalHarmonics` (`./spherical-harmonics`), generalizing the
 * ellipsoid's fixed quadratic boundary into an angularly-varying one that can (for `degree > 2`)
 * hug non-ellipsoidal, even mildly concave, local atom-cluster shapes. Each atom contributes one
 * sample point placed at `center + direction * targetRadius` (`targetRadius` = distance to the
 * atom + its own radius + `radiusOffset`), so the fit already sees the desired inflated boundary
 * directly as its sample radii, rather than the bare atom positions. `fitSphericalHarmonics`'s
 * Tikhonov regularization (`regularization`) keeps degenerate/sparse groups (fewer atoms than
 * SH coefficients, collinear atoms, single-atom groups, etc.) well-defined instead of
 * oscillating/overfitting.
 */
function fitSHBlobFromGroup(position, radius, radiusOffset, group, degree, regularization) {
    const { indices, x, y, z, id } = position;
    const m = group.count;
    const center = (0, vec3_1.Vec3)();
    for (let k = 0; k < group.count; ++k) {
        const t = group.array[group.offset + k];
        const i = ordered_set_1.OrderedSet.getAt(indices, t);
        center[0] += x[i];
        center[1] += y[i];
        center[2] += z[i];
    }
    vec3_1.Vec3.scale(center, center, 1 / m);
    // inflated sample points `center + direction * targetRadius`, so `fitSphericalHarmonics`
    // (which samples r = |point - center|) sees the desired boundary radius directly
    const samples = new Float64Array(m * 3);
    let reprT = group.array[group.offset];
    let bestDistSq = Infinity;
    for (let k = 0; k < group.count; ++k) {
        const t = group.array[group.offset + k];
        const i = ordered_set_1.OrderedSet.getAt(indices, t);
        const dx = x[i] - center[0], dy = y[i] - center[1], dz = z[i] - center[2];
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < bestDistSq) {
            bestDistSq = dSq;
            reprT = t;
        }
        const dist = Math.sqrt(dSq);
        const targetR = dist + radius(i) + radiusOffset;
        const ux = dist > 1e-8 ? dx / dist : 1, uy = dist > 1e-8 ? dy / dist : 0, uz = dist > 1e-8 ? dz / dist : 0;
        samples[k * 3] = center[0] + ux * targetR;
        samples[k * 3 + 1] = center[1] + uy * targetR;
        samples[k * 3 + 2] = center[2] + uz * targetR;
    }
    const fit = (0, spherical_harmonics_1.fitSphericalHarmonics)(samples, center, degree, undefined, regularization);
    const atomId = id ? id[reprT] : reprT;
    // hard ceiling (used both for grid padding and, in computeBlobSurface, to clamp R(theta, phi)
    // itself) over the max observed target radius - bounds any residual fit overshoot in
    // unsampled directions to a small, fixed margin regardless of degree/sample distribution
    return { kind: 'sh', center, degree, coeffs: fit.coeffs, maxR: fit.rMax * SH_OVERSHOOT_CLAMP, atomId };
}
/**
 * Coarsens atoms into a small number of "blobs": atoms are first grouped either by a uniform
 * spatial hash grid (`method: 'grid'`, single O(atoms) pass) or refined further via k-means
 * clustering seeded from that same grid (`method: 'clustering'`, softens the grid's
 * atoms-near-a-bin-boundary-split artifact at the cost of `clusterIterations` extra passes), then
 * each group's atoms are fit to either an ellipsoid (`shape: 'ellipsoid'`) or a
 * spherical-harmonics radial boundary (`shape: 'sh'`).
 */
async function fitBlobs(ctx, position, boundary, radius, props) {
    const { blobSize, radiusOffset, method, clusterIterations, shape, shDegree, shRegularization } = props;
    const groups = method === 'clustering'
        ? await groupAtomsByClustering(ctx, position, boundary, blobSize, clusterIterations)
        : groupAtomsByGrid(position, boundary, blobSize);
    const blobs = [];
    for (let i = 0, il = groups.length; i < il; ++i) {
        blobs.push(shape === 'sh'
            ? fitSHBlobFromGroup(position, radius, radiusOffset, groups[i], shDegree, shRegularization)
            : fitEllipsoidBlobFromGroup(position, radius, radiusOffset, groups[i]));
        if (ctx.shouldUpdate)
            await ctx.update({ message: 'fitting blobs', current: i, max: il });
    }
    let maxSemiAxis = 0;
    for (const b of blobs) {
        const maxA = blobMaxExtent(b);
        if (maxA > maxSemiAxis)
            maxSemiAxis = maxA;
    }
    return { blobs, maxSemiAxis };
}
/** half-widths, along world x/y/z, of the axis-aligned bounding box of an ellipsoid scaled by `cutoff` */
function ellipsoidWorldPad(out, u0, u1, u2, a0, a1, a2, cutoff) {
    for (let axis = 0; axis < 3; ++axis) {
        const e0 = a0 * u0[axis], e1 = a1 * u1[axis], e2 = a2 * u2[axis];
        out[axis] = cutoff * Math.sqrt(e0 * e0 + e1 * e1 + e2 * e2);
    }
    return out;
}
/**
 * Estimates the density of the atom point cloud with a small number of ellipsoid "blobs"
 * (`fitBlobs`), then accumulates their union directly into a dense grid. The grid box is the
 * TIGHT union of each individual blob's own padded extent (`center ± pad`, not the atoms'
 * bounding box expanded uniformly by the single largest blob) - this avoids one big/outlier blob
 * forcing wasted padding across the entire box, which matters most for sparse/spread-out
 * structures (elongated chains, multi-domain assemblies) where most of the atoms' own bounding
 * box is otherwise empty space between blobs. `resolution` (grid cell size) is left entirely to
 * the caller - unlike `blobSize`, it's not auto-derived here, so callers that want a smooth
 * high-resolution mesh over big blobs can still ask for one; keeping the box tight is what keeps
 * that affordable instead of also depending on a coarse resolution to avoid blowing up cell count.
 */
async function computeBlobSurface(ctx, position, boundary, radius, props) {
    const { resolution, smoothness, shDegree } = props;
    const alpha = smoothness;
    const scaleFactor = 1 / resolution;
    const { blobs } = await fitBlobs(ctx, position, boundary, radius, props);
    const cutoff = 2; // matches the existing "2x radius" density cutoff convention
    const cutoffSq = cutoff * cutoff;
    // per-blob world-space padding, computed once and reused both for the tight box union below
    // and for the splat loop's local cell range (avoids recomputing it twice per blob)
    const blobPads = [];
    let maxSemiAxis = 0;
    const boxMin = vec3_1.Vec3.create(Infinity, Infinity, Infinity);
    const boxMax = vec3_1.Vec3.create(-Infinity, -Infinity, -Infinity);
    for (const blob of blobs) {
        const maxExtent = blobMaxExtent(blob);
        if (maxExtent > maxSemiAxis)
            maxSemiAxis = maxExtent;
        const padVec = (0, vec3_1.Vec3)();
        if (blob.kind === 'ellipsoid') {
            ellipsoidWorldPad(padVec, blob.u0, blob.u1, blob.u2, blob.a0, blob.a1, blob.a2, cutoff);
        }
        else {
            vec3_1.Vec3.set(padVec, maxExtent * cutoff, maxExtent * cutoff, maxExtent * cutoff);
        }
        blobPads.push(padVec);
        for (let axis = 0; axis < 3; ++axis) {
            const lo = blob.center[axis] - padVec[axis];
            const hi = blob.center[axis] + padVec[axis];
            if (lo < boxMin[axis])
                boxMin[axis] = lo;
            if (hi > boxMax[axis])
                boxMax[axis] = hi;
        }
    }
    const expandedBox = blobs.length > 0
        ? box3d_1.Box3D.create(vec3_1.Vec3.create(boxMin[0] - resolution, boxMin[1] - resolution, boxMin[2] - resolution), vec3_1.Vec3.create(boxMax[0] + resolution, boxMax[1] + resolution, boxMax[2] + resolution))
        : box3d_1.Box3D.expand((0, box3d_1.Box3D)(), boundary.box, vec3_1.Vec3.create(resolution, resolution, resolution));
    const min = expandedBox.min;
    const scaledBox = box3d_1.Box3D.scale((0, box3d_1.Box3D)(), expandedBox, scaleFactor);
    const dim = box3d_1.Box3D.size((0, vec3_1.Vec3)(), scaledBox);
    vec3_1.Vec3.ceil(dim, dim);
    // console.log(`computeBlobSurface: ${blobs.length} blobs, grid dim = ${dim[0]} x ${dim[1]} x ${dim[2]}`);
    const space = tensor_1.Tensor.Space(dim, [0, 1, 2], Float32Array);
    const data = space.create();
    const field = tensor_1.Tensor.create(space, data);
    const idData = space.create();
    idData.fill(-1);
    const idField = tensor_1.Tensor.create(space, idData);
    const [dimX, dimY, dimZ] = dim;
    const iu = dimZ, iv = dimY, iuv = iu * iv;
    const gridx = (0, common_1.fillGridDim)(dim[0], min[0], resolution);
    const gridy = (0, common_1.fillGridDim)(dim[1], min[1], resolution);
    const gridz = (0, common_1.fillGridDim)(dim[2], min[2], resolution);
    const densData = space.create();
    // Angular resolution for the SH radius lookup table (see `buildRadiusLUT`'s docstring for why
    // this exists): roughly 2*shDegree+1 samples per axis are enough to resolve degree-`shDegree`
    // angular detail without aliasing: a bit of oversampling on top of that keeps the bilinear
    // interpolation smooth. `shDegree` is one prop shared by every SH blob in this call, so the
    // table dimensions (and thus its `values` buffer) can be reused across all of them.
    const shLUTnTheta = 6 * (shDegree + 1);
    const shLUTnPhi = 12 * (shDegree + 1);
    let shLUT;
    for (let bi = 0; bi < blobs.length; ++bi) {
        if (ctx.shouldUpdate)
            await ctx.update({ message: 'filling density grid', current: bi, max: blobs.length });
        const blob = blobs[bi];
        const { center, atomId } = blob;
        const maxExtent = blobMaxExtent(blob);
        const padVec = blobPads[bi];
        const iax = Math.floor(scaleFactor * (center[0] - min[0]));
        const iay = Math.floor(scaleFactor * (center[1] - min[1]));
        const iaz = Math.floor(scaleFactor * (center[2] - min[2]));
        const ngx = Math.ceil(padVec[0] * scaleFactor);
        const ngy = Math.ceil(padVec[1] * scaleFactor);
        const ngz = Math.ceil(padVec[2] * scaleFactor);
        const begX = Math.max(0, iax - ngx);
        const begY = Math.max(0, iay - ngy);
        const begZ = Math.max(0, iaz - ngz);
        const endX = Math.min(dimX, iax + ngx + 2);
        const endY = Math.min(dimY, iay + ngy + 2);
        const endZ = Math.min(dimZ, iaz + ngz + 2);
        if (blob.kind === 'ellipsoid') {
            const { u0, u1, u2, a0, a1, a2 } = blob;
            const a0Sq = a0 * a0, a1Sq = a1 * a1, a2Sq = a2 * a2;
            for (let xi = begX; xi < endX; ++xi) {
                const dx = gridx[xi] - center[0];
                const xIdx = xi * iuv;
                for (let yi = begY; yi < endY; ++yi) {
                    const dy = gridy[yi] - center[1];
                    const xyIdx = yi * iu + xIdx;
                    for (let zi = begZ; zi < endZ; ++zi) {
                        const dz = gridz[zi] - center[2];
                        const l0 = dx * u0[0] + dy * u0[1] + dz * u0[2];
                        const l1 = dx * u1[0] + dy * u1[1] + dz * u1[2];
                        const l2 = dx * u2[0] + dy * u2[1] + dz * u2[2];
                        const q = (l0 * l0) / a0Sq + (l1 * l1) / a1Sq + (l2 * l2) / a2Sq;
                        if (q <= cutoffSq) {
                            const dens = (0, approx_1.fasterExp)(-alpha * q);
                            const idx = zi + xyIdx;
                            data[idx] += dens;
                            if (dens > densData[idx]) {
                                densData[idx] = dens;
                                idData[idx] = atomId;
                            }
                        }
                    }
                }
            }
        }
        else {
            const { degree, coeffs } = blob;
            const minR = 1e-3;
            // one O(tableSize * degree^2) build per blob instead of an O(degree^2) reconstruction
            // per voxel - see `buildRadiusLUT`'s docstring; `shLUT` (sized once for `shDegree`,
            // shared by every SH blob) is reused/overwritten in place across blobs
            shLUT = (0, spherical_harmonics_1.buildRadiusLUT)(coeffs, degree, shLUTnTheta, shLUTnPhi, minR, maxExtent, shLUT);
            for (let xi = begX; xi < endX; ++xi) {
                const dx = gridx[xi] - center[0];
                const xIdx = xi * iuv;
                for (let yi = begY; yi < endY; ++yi) {
                    const dy = gridy[yi] - center[1];
                    const xyIdx = yi * iu + xIdx;
                    for (let zi = begZ; zi < endZ; ++zi) {
                        const dz = gridz[zi] - center[2];
                        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
                        if (dist > maxExtent * cutoff)
                            continue;
                        // `dist` is already the radius `toSpherical` would recompute internally,
                        // so the direction is derived from it directly rather than re-deriving it
                        const cosTheta = dist > 1e-12 ? dz / dist : 1;
                        const r = (0, spherical_harmonics_1.sampleRadiusLUT)(shLUT, (0, approx_1.fastAcos)(cosTheta), (0, approx_1.fastAtan2)(dy, dx));
                        // r is already clamped to [minR, maxExtent] - baked into the LUT at build time
                        const q = (dist * dist) / (r * r);
                        if (q <= cutoffSq) {
                            const dens = (0, approx_1.fasterExp)(-alpha * q);
                            const idx = zi + xyIdx;
                            data[idx] += dens;
                            if (dens > densData[idx]) {
                                densData[idx] = dens;
                                idData[idx] = atomId;
                            }
                        }
                    }
                }
            }
        }
    }
    const transform = mat4_1.Mat4.identity();
    mat4_1.Mat4.fromScaling(transform, vec3_1.Vec3.create(resolution, resolution, resolution));
    mat4_1.Mat4.setTranslation(transform, expandedBox.min);
    return { field, idField, transform, radiusFactor: 1, resolution, maxRadius: maxSemiAxis };
}
