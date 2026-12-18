//! Pure, zero-dependency geometry helpers shared across world rendering and editor collision checks.

pub type Point = [f64; 2];

pub fn overlaps([x, y, w, h]: [f64; 4], [left, top, width, height]: [f64; 4]) -> bool {
    x < left + width && x + w > left && y < top + height && y + h > top
}

pub fn point_in_polygon(polygon: &[Point], x: f64, y: f64) -> bool {
    if polygon.len() < 3 || !x.is_finite() || !y.is_finite() {
        return false;
    }
    let mut inside = false;
    let mut prev = polygon[polygon.len() - 1];
    for &curr in polygon {
        if (prev[1] > y) != (curr[1] > y)
            && x < prev[0] + (curr[0] - prev[0]) * (y - prev[1]) / (curr[1] - prev[1])
        {
            inside = !inside;
        }
        prev = curr;
    }
    inside
}

/// Returns every integer grid cell `[gx, gy]` covered by a centered footprint (`center ± size / 2`).
pub fn building_footprint_cells(center: Point, size: Point) -> Vec<[i32; 2]> {
    let min_x = (center[0] - size[0] / 2.0).floor() as i32;
    let max_x = (center[0] + size[0] / 2.0).ceil() as i32 - 1;
    let min_y = (center[1] - size[1] / 2.0).floor() as i32;
    let max_y = (center[1] + size[1] / 2.0).ceil() as i32 - 1;
    let mut cells = Vec::new();
    for y in min_y..=max_y {
        for x in min_x..=max_x {
            cells.push([x, y]);
        }
    }
    cells
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn footprint_cells_match_centered_bounds() {
        assert_eq!(
            building_footprint_cells([5.0, 5.0], [2.0, 2.0]),
            vec![[4, 4], [5, 4], [4, 5], [5, 5]]
        );
    }

    #[test]
    fn point_in_polygon_handles_concave_shapes() {
        let poly = [
            [0.0, 0.0],
            [10.0, 0.0],
            [10.0, 10.0],
            [6.0, 10.0],
            [6.0, 4.0],
            [4.0, 4.0],
            [4.0, 10.0],
            [0.0, 10.0],
        ];
        assert!(point_in_polygon(&poly, 1.0, 8.0));
        assert!(!point_in_polygon(&poly, 5.0, 8.0));
    }
}
