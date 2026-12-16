//! Numeric work shared by the map's Canvas renderer and its hit tests.

use std::cell::RefCell;

thread_local! {
    static SCRATCH: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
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

fn overlaps([x, y, w, h]: [f64; 4], [left, top, width, height]: [f64; 4]) -> bool {
    x < left + width && x + w > left && y < top + height && y + h > top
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
}
