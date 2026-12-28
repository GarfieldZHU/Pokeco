// Nested vertex removal on the same rings. Reject a change whenever its
// swept triangle could touch another edge, a route, an anchor or a region cut.
use super::{Cell, RegionalSheet, Surface};
use serde::Serialize;

#[derive(Debug, Serialize)]
pub(super) struct Removal {
    layer: usize,
    regional: Vec<usize>,
    world: Vec<usize>,
}

fn overlaps(lo: Cell, hi: Cell, a: Cell, b: Cell) -> bool {
    (0..2).all(|i| a[i].min(b[i]) <= hi[i] && a[i].max(b[i]) >= lo[i])
}

// Separating axes for the swept triangle and a segment. Touches count
// as intersections, including collinear overlaps and contained islets.
fn touches(triangle: [Cell; 3], u: Cell, v: Cell, margin: i64) -> bool {
    let [a, b, c] = triangle;
    [(a, b), (b, c), (c, a), (u, v)]
        .into_iter()
        .all(|(from, to)| {
            let dx = i64::from(to[0]) - i64::from(from[0]);
            let dy = i64::from(to[1]) - i64::from(from[1]);
            let project = |[x, y]: Cell| dx * i64::from(y) - dy * i64::from(x);
            let t = triangle.map(project);
            let padding = margin * (dx.abs() + dy.abs());
            project(u).max(project(v)) + padding >= *t.iter().min().unwrap()
                && project(u).min(project(v)) - padding <= *t.iter().max().unwrap()
        })
}

fn within(p: Cell, a: Cell, b: Cell, tolerance: f64) -> bool {
    let [x, y] = p.map(f64::from);
    let [u, v] = a.map(f64::from);
    let dx = f64::from(b[0]) - u;
    let dy = f64::from(b[1]) - v;
    let t = ((x - u) * dx + (y - v) * dy) / (dx * dx + dy * dy);
    (0.0..=1.0).contains(&t) && (x - u - t * dx).hypot(y - v - t * dy) <= tolerance
}

impl RegionalSheet<'_> {
    pub fn derive_contours(&mut self, cuts: &[u16]) {
        let mut rings: Vec<Vec<usize>> = self
            .layers
            .iter()
            .map(|l| (0..l.polygon.len()).collect())
            .collect();
        // Neighbouring rings can switch levels at different screen errors.
        // Keep retired edges as obstacles for every subsequent ring.
        let mut retired: Vec<(usize, Cell, Cell)> = Vec::new();
        let mut output = Vec::new();
        for (layer, source) in self.layers.iter().enumerate() {
            if matches!(source.terrain, Surface::Waterfall | Surface::City) {
                continue;
            }
            let polygon = &source.polygon;
            let mut result = Removal {
                layer,
                regional: vec![],
                world: vec![],
            };
            // Retain index zero so the source interval never wraps twice.
            for tolerance in [1.0, 4.0] {
                let mut pos = 1;
                while pos < rings[layer].len() && rings[layer].len() > 5 {
                    let ring = &rings[layer];
                    let start = ring[pos - 1];
                    let middle = ring[pos];
                    let end = ring.get(pos + 1).copied().unwrap_or(polygon.len());
                    let a = polygon[start];
                    let b = polygon[end % polygon.len()];
                    let p = polygon[middle];
                    let lo = std::array::from_fn(|i| a[i].min(b[i]).min(p[i]));
                    let hi = std::array::from_fn(|i| a[i].max(b[i]).max(p[i]));
                    let near = |u: Cell, v: Cell| {
                        overlaps(lo.map(|n| n.saturating_sub(1)), hi.map(|n| n + 1), u, v)
                            && touches([a, p, b], u, v, 1)
                    };
                    let blocked = !polygon[start + 1..end]
                        .iter()
                        .all(|&q| within(q, a, b, tolerance))
                        || cuts.iter().any(|&x| lo[0] <= x && x <= hi[0])
                        || self.layout.nodes.values().any(|&c| near(c, c))
                        || self
                            .segments
                            .iter()
                            .any(|s| s.points.windows(2).any(|w| near(w[0], w[1])))
                        || retired.iter().any(|&(other, u, v)| {
                            other != layer && overlaps(lo, hi, u, v) && touches([a, p, b], u, v, 0)
                        })
                        || rings.iter().enumerate().any(|(other, indices)| {
                            let points = &self.layers[other].polygon;
                            indices.iter().enumerate().any(|(i, &u)| {
                                let v = indices[(i + 1) % indices.len()];
                                if other == layer {
                                    if u == middle || v == middle {
                                        return false;
                                    }
                                    // Adjacent edges may meet the box only at
                                    // their retained endpoint. Require the other
                                    // endpoint to extend strictly outwards.
                                    if v == start || u == end % polygon.len() {
                                        let (joint, far) = if v == start {
                                            (a, points[u])
                                        } else {
                                            (b, points[v])
                                        };
                                        return !(0..2).any(|k| {
                                            (joint[k] == lo[k] && far[k] < lo[k])
                                                || (joint[k] == hi[k] && far[k] > hi[k])
                                        });
                                    }
                                }
                                overlaps(lo, hi, points[u], points[v])
                                    && touches([a, p, b], points[u], points[v], 0)
                            })
                        });
                    if blocked {
                        pos += 1;
                        continue;
                    }
                    retired.extend([(layer, a, p), (layer, p, b)]);
                    rings[layer].remove(pos);
                    if tolerance == 1.0 {
                        result.regional.push(middle);
                    } else {
                        result.world.push(middle);
                    }
                }
            }
            if !result.world.is_empty() || !result.regional.is_empty() {
                output.push(result);
            }
        }
        self.contours = output;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn swept_area_rejects_contacts_and_contained_islands() {
        let triangle = [[0, 0], [10, 10], [20, 0]];
        assert!(touches(triangle, [8, 2], [9, 3], 0));
        assert!(touches(triangle, [0, 1], [20, 1], 0));
        assert!(touches(triangle, [7, 0], [12, 0], 0));
        assert!(!touches(triangle, [1, 9], [3, 9], 0));
        assert!(!within([1, 2], [0, 0], [4, 0], 1.0));
    }

    #[test]
    fn hgss_preserves_anchors_routes_rings_and_seam() {
        let edition =
            serde_json::from_str(include_str!("../../../../../data/world/editions/hgss.json"))
                .unwrap();
        let layout: super::super::RegionalLayout = serde_json::from_str(include_str!(
            "../../../../../data/world/regional-layouts/hgss.json"
        ))
        .unwrap();
        let mut sheet = layout.compile(&edition).unwrap();
        let before = serde_json::to_value(&sheet).unwrap();
        sheet.derive_contours(&[384]);
        let after = serde_json::to_value(&sheet).unwrap();
        for key in ["places", "segments", "layers", "dive_points"] {
            assert_eq!(before[key], after[key]);
        }
        assert!(sheet
            .contours
            .iter()
            .any(|c| !c.world.is_empty() && !c.regional.is_empty()));
        for c in &sheet.contours {
            let ring = &sheet.layers[c.layer].polygon;
            let mut kept: Vec<_> = (0..ring.len()).collect();
            for (indices, tolerance) in [(&c.regional, 1.0), (&c.world, 4.0)] {
                kept.retain(|i| !indices.contains(i));
                assert!(kept.len() >= 5);
                for (j, &start) in kept.iter().enumerate() {
                    let end = kept.get(j + 1).copied().unwrap_or(ring.len());
                    if end == start + 1 {
                        continue;
                    }
                    let a = ring[start];
                    let b = ring[end % ring.len()];
                    assert!((a[0] < 384 && b[0] < 384) || (a[0] > 384 && b[0] > 384));
                    assert!(ring[start + 1..end]
                        .iter()
                        .all(|&q| within(q, a, b, tolerance)));
                }
            }
        }
    }
}
