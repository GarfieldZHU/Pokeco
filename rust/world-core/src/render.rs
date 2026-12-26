//! Numeric work shared by the map's Canvas renderer and its hit tests.

use pokeco_core::spatial::PackedBounds;
use std::cell::RefCell;
use std::collections::VecDeque;

use pokeco_core::geometry::{overlaps, point_in_polygon};

thread_local! {
    static SCRATCH: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static SPATIAL: RefCell<IndexCache> = const { RefCell::new(IndexCache { next: 1, entries: VecDeque::new(), candidates: Vec::new() }) };
    static LABEL_ROWS: RefCell<Vec<Vec<usize>>> = const { RefCell::new(Vec::new()) };
}

// The browser writes and reads this buffer synchronously between calls. The pointer can change
// when it requests a larger buffer, so it must acquire a new typed array after each reservation.
#[no_mangle]
extern "C" fn atlas_render_scratch(len: usize) -> *mut f64 {
    SCRATCH.with_borrow_mut(|scratch| {
        if scratch.len() < len {
            scratch.resize(len, 0.0);
        }
        scratch.as_mut_ptr()
    })
}

fn label_row_range(area: [f64; 4], count: usize) -> std::ops::RangeInclusive<usize> {
    let top = ((area[1] / 24.0) as usize).min(count - 1);
    let bottom = (((area[1] + area[3]).max(area[1]) / 24.0) as usize).min(count - 1);
    top..=bottom.max(top)
}

fn layout_labels(
    rows: &mut [[f64; 4]],
    occupied: &mut [[f64; 4]],
    reserved: usize,
    width: f64,
    height: f64,
    label_height: f64,
    bins: &mut Vec<Vec<usize>>,
) {
    if !width.is_finite()
        || !height.is_finite()
        || !label_height.is_finite()
        || width <= 0.0
        || height <= 0.0
        || label_height <= 0.0
    {
        for row in rows {
            row[3] = 0.0;
        }
        return;
    }
    let count = ((height / 24.0) as usize).min(255) + 1;
    if bins.len() < count {
        bins.resize_with(count, Vec::new);
    }
    for bin in &mut bins[..count] {
        bin.clear();
    }
    for (slot, &[x, y, _, _]) in occupied[reserved..].iter_mut().zip(rows.iter()) {
        *slot = [x - 6.0, y - 6.0, 12.0, 12.0];
    }
    let mut used = reserved + rows.len();
    for (index, &area) in occupied[..used].iter().enumerate() {
        if !area.iter().all(|v| v.is_finite()) || area[2] <= 0.0 || area[3] <= 0.0 {
            continue;
        }
        for bin in &mut bins[label_row_range(area, count)] {
            bin.push(index);
        }
    }
    for row in rows {
        let [x, y, label_width, _] = *row;
        let half_height = label_height * 0.5;
        let half_width = label_width * 0.5;
        let placements = [
            [x + 7.0, y - half_height],
            [x - label_width - 7.0, y - half_height],
            [x - half_width, y - label_height - 7.0],
            [x - half_width, y + 7.0],
        ];
        row[3] = 0.0;
        for [left, top] in placements {
            if left < 3.0
                || top < 3.0
                || left + label_width > width - 3.0
                || top + label_height > height - 3.0
            {
                continue;
            }
            let area = [left, top, label_width, label_height];
            let row_range = label_row_range(area, count);
            if bins[row_range.clone()]
                .iter()
                .flatten()
                .any(|&index| overlaps(area, occupied[index]))
            {
                continue;
            }
            for bin in &mut bins[row_range] {
                bin.push(used);
            }
            *row = area;
            occupied[used] = area;
            used += 1;
            break;
        }
    }
}

#[no_mangle]
extern "C" fn atlas_layout_labels(
    count: usize,
    reserved: usize,
    width: f64,
    height: f64,
    label_height: f64,
) {
    SCRATCH.with_borrow_mut(|scratch| {
        let (boxes, _) = scratch.as_chunks_mut::<4>();
        if count > boxes.len()
            || reserved > boxes.len() - count
            || count > (boxes.len() - count - reserved) / 2
        {
            return;
        }
        let (rows, occupied) = boxes.split_at_mut(count);
        LABEL_ROWS.with_borrow_mut(|bins| {
            layout_labels(rows, occupied, reserved, width, height, label_height, bins)
        });
    });
}

fn route_hits(lines: &[[f64; 6]], tolerances: &[f64], hits: &mut [f64], x: f64, y: f64) -> usize {
    let mut found = 0;
    for &[ax, ay, bx, by, mode, id] in lines {
        if found > 0 && hits[found - 1] == id {
            continue;
        }
        if !mode.is_finite() || mode < 0.0 || mode.fract() != 0.0 {
            continue;
        }
        let Some(&tolerance) = tolerances.get(mode as usize) else {
            continue;
        };
        if tolerance <= 0.0
            || x < ax.min(bx) - tolerance
            || x > ax.max(bx) + tolerance
            || y < ay.min(by) - tolerance
            || y > ay.max(by) + tolerance
        {
            continue;
        }
        let dx = bx - ax;
        let dy = by - ay;
        let length = dx * dx + dy * dy;
        let offset = if length == 0.0 {
            0.0
        } else {
            (((x - ax) * dx + (y - ay) * dy) / length).clamp(0.0, 1.0)
        };
        let ex = x - (ax + offset * dx);
        let ey = y - (ay + offset * dy);
        if ex * ex + ey * ey <= tolerance * tolerance {
            hits[found] = id;
            found += 1;
        }
    }
    found
}

#[no_mangle]
extern "C" fn atlas_route_hits(count: usize, modes: usize, x: f64, y: f64) -> usize {
    SCRATCH.with_borrow_mut(|scratch| {
        if modes > scratch.len() || count > (scratch.len() - modes) / 7 {
            return 0;
        }
        let (input, rest) = scratch.split_at_mut(count * 6);
        let (lines, _) = input.as_chunks::<6>();
        let (tolerances, hits) = rest.split_at_mut(modes);
        route_hits(lines, tolerances, hits, x, y)
    })
}

// Bounded instance-local index LRU. Handles are checked on every query; older
// ABI callers keep using atlas_route_hits and the original scratch layout.
struct Indexed {
    id: u32,
    count: usize,
    tree: PackedBounds,
    lines: Option<Vec<[f64; 6]>>,
}
struct IndexCache {
    next: u32,
    entries: VecDeque<Indexed>,
    candidates: Vec<usize>,
}

impl IndexCache {
    fn insert(&mut self, tree: PackedBounds, count: usize, lines: Option<Vec<[f64; 6]>>) -> u32 {
        while self.entries.len() >= 12
            || self.entries.iter().map(|index| index.count).sum::<usize>() + count > 100_000
        {
            self.entries.pop_front();
        }
        let id = self.next;
        self.next = self.next.wrapping_add(1).max(1);
        self.entries.push_back(Indexed {
            id,
            count,
            tree,
            lines,
        });
        id
    }
    fn touch(&mut self, id: u32) -> Option<&Indexed> {
        let at = self.entries.iter().position(|item| item.id == id)?;
        let entry = self.entries.remove(at)?;
        self.entries.push_back(entry);
        self.entries.back()
    }
}

#[no_mangle]
extern "C" fn atlas_route_index_build(count: usize) -> u32 {
    if count == 0 || count > 100_000 {
        return 0;
    }
    SCRATCH.with_borrow(|scratch| {
        let (lines, _) = scratch.as_chunks::<6>();
        if count > lines.len() {
            return 0;
        }
        let lines = &lines[..count];
        let bounds: Vec<_> = lines
            .iter()
            .map(|&[ax, ay, bx, by, _, _]| [ax.min(bx), ay.min(by), ax.max(bx), ay.max(by)])
            .collect();
        if lines
            .iter()
            .any(|line| !line.iter().all(|value| value.is_finite()))
        {
            return 0;
        }
        let Some(tree) = PackedBounds::new(&bounds) else {
            return 0;
        };
        SPATIAL.with_borrow_mut(|cache| cache.insert(tree, count, Some(lines.to_vec())))
    })
}

#[no_mangle]
extern "C" fn atlas_bounds_index_build(count: usize) -> u32 {
    if count == 0 || count > 100_000 {
        return 0;
    }
    SCRATCH.with_borrow(|scratch| {
        let (bounds, _) = scratch.as_chunks::<4>();
        if count > bounds.len() {
            return 0;
        }
        let Some(tree) = PackedBounds::new(&bounds[..count]) else {
            return 0;
        };
        SPATIAL.with_borrow_mut(|cache| cache.insert(tree, count, None))
    })
}

#[no_mangle]
extern "C" fn atlas_bounds_index_query(
    id: u32,
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
) -> isize {
    SCRATCH.with_borrow_mut(|scratch| {
        SPATIAL.with_borrow_mut(|cache| {
            if cache.touch(id).is_none() {
                return -1;
            }
            let index = cache.entries.back().unwrap();
            if index.lines.is_some() || scratch.len() < index.count {
                return -1;
            }
            index
                .tree
                .query([left, top, right, bottom], &mut cache.candidates);
            for (slot, &value) in scratch.iter_mut().zip(&cache.candidates) {
                *slot = value as f64;
            }
            cache.candidates.len() as isize
        })
    })
}

#[no_mangle]
extern "C" fn atlas_route_index_hits(id: u32, modes: usize, x: f64, y: f64) -> isize {
    SCRATCH.with_borrow_mut(|scratch| {
        SPATIAL.with_borrow_mut(|cache| {
            if cache.touch(id).is_none() {
                return -1;
            }
            let index = cache.entries.back().unwrap();
            let Some(lines) = &index.lines else {
                return -1;
            };
            if modes > scratch.len() || index.count > scratch.len() - modes {
                return -1;
            }
            let (tolerances, hits) = scratch.split_at_mut(modes);
            let margin = tolerances.iter().copied().fold(0., f64::max);
            index.tree.query(
                [x - margin, y - margin, x + margin, y + margin],
                &mut cache.candidates,
            );
            let mut found = 0;
            for &candidate in &cache.candidates {
                let line = lines[candidate];
                if found > 0 && hits[found - 1] == line[5] {
                    continue;
                }
                found += route_hits(
                    std::slice::from_ref(&line),
                    tolerances,
                    &mut hits[found..],
                    x,
                    y,
                );
            }
            found as isize
        })
    })
}

fn nearest_point(points: &[[f64; 2]], x: f64, y: f64, max_dist_sq: f64) -> isize {
    if !x.is_finite() || !y.is_finite() || !max_dist_sq.is_finite() || max_dist_sq <= 0.0 {
        return -1;
    }
    let mut best = max_dist_sq;
    let mut found = -1isize;
    for (index, &[px, py]) in points.iter().enumerate() {
        let dx = px - x;
        let dy = py - y;
        let dist_sq = dx * dx + dy * dy;
        if dist_sq < best {
            best = dist_sq;
            found = index as isize;
        }
    }
    found
}

#[no_mangle]
extern "C" fn atlas_nearest_point(count: usize, x: f64, y: f64, max_dist_sq: f64) -> isize {
    SCRATCH.with_borrow(|scratch| {
        let (points, _) = scratch.as_chunks::<2>();
        if count > points.len() {
            return -1;
        }
        nearest_point(&points[..count], x, y, max_dist_sq)
    })
}

#[no_mangle]
extern "C" fn atlas_point_in_polygon(count: usize, x: f64, y: f64) -> u32 {
    SCRATCH.with_borrow(|scratch| {
        let (points, _) = scratch.as_chunks::<2>();
        if count > points.len() {
            return 0;
        }
        u32::from(point_in_polygon(&points[..count], x, y))
    })
}

fn toward(vertex: [f64; 2], neighbor: [f64; 2], distance: f64, length: f64) -> [f64; 2] {
    if length != 0.0 {
        [
            vertex[0] + (neighbor[0] - vertex[0]) * distance / length,
            vertex[1] + (neighbor[1] - vertex[1]) * distance / length,
        ]
    } else {
        vertex
    }
}

fn round_route(input: &[[f64; 3]], radius: f64, output: &mut [[f64; 2]]) -> usize {
    let n = input.len();
    if n == 0 || output.len() < n {
        return 0;
    }
    if n < 3 || !radius.is_finite() || radius <= 0.0 {
        for (dst, &[x, y, _]) in output.iter_mut().zip(input.iter()) {
            *dst = [x, y];
        }
        return n;
    }
    let mut out = 0usize;
    output[out] = [input[0][0], input[0][1]];
    out += 1;
    for i in 1..n - 1 {
        let vertex = [input[i][0], input[i][1]];
        if input[i][2] != 0.0 {
            if out >= output.len() {
                return 0;
            }
            output[out] = vertex;
            out += 1;
            continue;
        }
        let before = [input[i - 1][0], input[i - 1][1]];
        let after = [input[i + 1][0], input[i + 1][1]];
        let incoming = (before[0] - vertex[0]).hypot(before[1] - vertex[1]);
        let outgoing = (after[0] - vertex[0]).hypot(after[1] - vertex[1]);
        let distance = radius.min(incoming * 0.34).min(outgoing * 0.34);
        let enter = toward(vertex, before, distance, incoming);
        let exit = toward(vertex, after, distance, outgoing);
        if out + 7 > output.len() {
            return 0;
        }
        output[out] = enter;
        out += 1;
        for step in 1..=6 {
            let t = f64::from(step) / 6.0;
            let s = 1.0 - t;
            output[out] = [
                s * s * enter[0] + 2.0 * s * t * vertex[0] + t * t * exit[0],
                s * s * enter[1] + 2.0 * s * t * vertex[1] + t * t * exit[1],
            ];
            out += 1;
        }
    }
    if out >= output.len() {
        return 0;
    }
    output[out] = [input[n - 1][0], input[n - 1][1]];
    out + 1
}

#[no_mangle]
extern "C" fn atlas_round_route(count: usize, radius: f64) -> usize {
    SCRATCH.with_borrow_mut(|scratch| {
        let input_len = count.saturating_mul(3);
        let max_out_points = if count >= 2 {
            (count - 2) * 7 + 2
        } else {
            count
        };
        let needed = input_len.saturating_add(max_out_points.saturating_mul(2));
        if needed > scratch.len() {
            return 0;
        }
        let (input_raw, output_raw) = scratch.split_at_mut(input_len);
        let (input, _) = input_raw.as_chunks::<3>();
        let (output, _) = output_raw.as_chunks_mut::<2>();
        round_route(input, radius, &mut output[..max_out_points])
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atlas_labels_respect_reservations_priorities_and_viewport_edges() {
        let mut rows = [
            [24.0, 24.0, 32.0, 0.0],
            [30.0, 25.0, 32.0, 0.0],
            [1.0, 1.0, 150.0, 0.0],
        ];
        let mut occupied = [[0.0; 4]; 7];
        occupied[0] = [41.0, 18.0, 20.0, 12.0];
        layout_labels(
            &mut rows,
            &mut occupied,
            1,
            96.0,
            72.0,
            14.0,
            &mut Vec::new(),
        );
        assert_eq!(rows[0], [8.0, 3.0, 32.0, 14.0]);
        assert_eq!(rows[1], [14.0, 32.0, 32.0, 14.0]);
        assert_eq!(rows[2][3], 0.0);
    }

    #[test]
    fn atlas_hits_rounded_lines_caps_points_and_hidden_modes_in_order() {
        let lines = [
            [0.0, 0.0, 8.0, 8.0, 0.0, 0.0],
            [8.0, 8.0, 12.0, 8.0, 0.0, 0.0],
            [6.0, 6.0, 7.0, 7.0, 1.0, 1.0],
            [9.0, 8.0, 9.0, 8.0, 0.0, 2.0],
        ];
        let mut hits = [0.0; 4];
        assert_eq!(route_hits(&lines, &[2.0, 0.0], &mut hits, 9.0, 8.0), 2);
        assert_eq!(&hits[..2], &[0.0, 2.0]);
        assert_eq!(route_hits(&lines, &[2.0, 0.0], &mut hits, -2.0, 0.0), 1);
        assert_eq!(route_hits(&lines, &[2.0, 0.0], &mut hits, -2.1, 0.0), 0);
    }

    #[test]
    fn route_hits_ignores_negative_nan_and_non_integer_modes() {
        let lines = [
            [0.0, 0.0, 10.0, 0.0, -1.0, 1.0],
            [0.0, 0.0, 10.0, 0.0, f64::NAN, 2.0],
            [0.0, 0.0, 10.0, 0.0, 0.5, 3.0],
            [0.0, 0.0, 10.0, 0.0, 0.0, 4.0],
        ];
        let mut hits = [0.0; 4];
        assert_eq!(route_hits(&lines, &[2.0], &mut hits, 5.0, 0.0), 1);
        assert_eq!(hits[0], 4.0);
    }

    #[test]
    fn abi_wrappers_handle_negative_reservations_reuse_and_bounds_guards() {
        let len = 4 * (3 * 2 + 2);
        let ptr = atlas_render_scratch(len);
        assert!(!ptr.is_null());
        unsafe {
            let slice = std::slice::from_raw_parts_mut(ptr, len);
            slice.fill(0.0);
            // Two anchors
            slice[0..4].copy_from_slice(&[24.0, 24.0, 32.0, 99.0]);
            slice[4..8].copy_from_slice(&[40.0, 40.0, 20.0, 99.0]);
            // Reserved boxes including negative height and NaN (must not trap)
            slice[8..12].copy_from_slice(&[10.0, 20.0, 15.0, -30.0]);
            slice[12..16].copy_from_slice(&[f64::NAN, 10.0, 10.0, 10.0]);
        }
        atlas_layout_labels(2, 2, 120.0, 90.0, 14.0);
        unsafe {
            let slice = std::slice::from_raw_parts(ptr, len);
            assert_eq!(slice[3], 14.0);
            assert_eq!(slice[7], 14.0);
        }
        // Out-of-bounds count guard returns safely without panicking.
        atlas_layout_labels(usize::MAX, 0, 120.0, 90.0, 14.0);

        let route_len = 7 * 2 + 1;
        let rptr = atlas_render_scratch(route_len);
        unsafe {
            let slice = std::slice::from_raw_parts_mut(rptr, route_len);
            slice[0..6].copy_from_slice(&[0.0, 0.0, 10.0, 0.0, -2.0, 10.0]);
            slice[6..12].copy_from_slice(&[0.0, 0.0, 10.0, 0.0, 0.0, 20.0]);
            slice[12] = 2.0;
        }
        assert_eq!(atlas_route_hits(2, 1, 5.0, 0.5), 1);
        unsafe {
            let slice = std::slice::from_raw_parts(rptr, route_len);
            assert_eq!(slice[13], 20.0);
        }
        assert_eq!(atlas_route_hits(usize::MAX, 1, 0.0, 0.0), 0);
    }

    #[test]
    fn nearest_point_polygon_and_round_route_kernels_work() {
        let pts = [[0.0, 0.0], [10.0, 0.0], [5.0, 4.0]];
        assert_eq!(nearest_point(&pts, 5.2, 3.8, 1.0), 2);
        assert_eq!(nearest_point(&pts, 5.2, 3.8, 0.01), -1);

        let poly = [
            [0.0, 0.0],
            [10.0, 0.0],
            [10.0, 10.0],
            [5.0, 5.0],
            [0.0, 10.0],
        ];
        assert!(point_in_polygon(&poly, 1.0, 8.0));
        assert!(!point_in_polygon(&poly, 5.0, 8.0));

        let route = [[0.0, 0.0, 0.0], [10.0, 0.0, 0.0], [10.0, 10.0, 0.0]];
        let mut out = [[0.0; 2]; 16];
        let written = round_route(&route, 3.0, &mut out);
        assert_eq!(written, 9);
        assert_eq!(out[0], [0.0, 0.0]);
        assert_eq!(out[8], [10.0, 10.0]);
    }
}
