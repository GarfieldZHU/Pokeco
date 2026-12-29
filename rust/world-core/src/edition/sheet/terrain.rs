use super::{Cell, RegionalLayer, RegionalLayout};
use serde::Serialize;

pub(super) const CHUNK_SIZE: u16 = 64;

#[derive(Debug, Serialize)]
pub struct TerrainChunk {
    size: Cell,
    runs: Vec<[u16; 2]>,
}

fn inside(polygon: &[Cell], column: u16, row: u16) -> bool {
    let x = f64::from(column) + 0.5;
    let y = f64::from(row) + 0.5;
    let mut last = polygon.last().copied().unwrap_or_default().map(f64::from);
    let mut inside = false;
    for vertex in polygon {
        let [x0, y0] = last;
        let [x1, y1] = vertex.map(f64::from);
        if (y0 > y) != (y1 > y) && x < x0 + (x1 - x0) * (y - y0) / (y1 - y0) {
            inside = !inside;
        }
        last = [x1, y1];
    }
    inside
}

fn paint(cells: &mut [u16], width: u16, layer: &RegionalLayer) {
    let (mut left, mut top, mut right, mut bottom) = (u16::MAX, u16::MAX, 0, 0);
    for &[x, y] in &layer.polygon {
        (left, top, right, bottom) = (left.min(x), top.min(y), right.max(x), bottom.max(y));
    }
    let tile = layer.terrain as u16;
    for y in top..bottom {
        for x in left..right {
            if inside(&layer.polygon, x, y) {
                cells[usize::from(y) * usize::from(width) + usize::from(x)] = tile;
            }
        }
    }
}

impl RegionalLayout {
    pub(super) fn terrain_chunks(&self) -> Vec<(Cell, TerrainChunk)> {
        let [width, height] = self.size;
        let mut cells = vec![0; usize::from(width) * usize::from(height)];
        for layer in &self.layers {
            paint(&mut cells, width, layer);
        }

        let mut chunks = Vec::new();
        for cy in 0..height.div_ceil(CHUNK_SIZE) {
            for cx in 0..width.div_ceil(CHUNK_SIZE) {
                let (left, top) = (cx * CHUNK_SIZE, cy * CHUNK_SIZE);
                let size = [
                    (width - left).min(CHUNK_SIZE),
                    (height - top).min(CHUNK_SIZE),
                ];
                let mut runs: Vec<[u16; 2]> = Vec::new();
                for y in top..top + size[1] {
                    let from = usize::from(y) * usize::from(width) + usize::from(left);
                    for &tile in &cells[from..from + usize::from(size[0])] {
                        match runs.last_mut() {
                            Some([length, value]) if *value == tile => *length += 1,
                            _ => runs.push([1, tile]),
                        }
                    }
                }
                chunks.push(([cx, cy], TerrainChunk { size, runs }));
            }
        }
        chunks
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::edition::sheet::Surface;

    fn tile(chunk: &TerrainChunk, x: u16, y: u16) -> u16 {
        let index: u16 = y * chunk.size[0] + x;
        let mut end = 0;
        for &[length, tile] in &chunk.runs {
            end += length;
            if index < end {
                return tile;
            }
        }
        panic!("tile outside encoded chunk");
    }

    #[test]
    fn layered_terrain_keeps_water_and_land_continuous_across_chunk_seams() {
        let layout = RegionalLayout {
            size: [66, 65],
            regions: Vec::new(),
            nodes: Default::default(),
            layers: vec![
                RegionalLayer {
                    terrain: Surface::Land,
                    polygon: vec![[2, 2], [66, 2], [66, 65], [2, 65]],
                },
                RegionalLayer {
                    terrain: Surface::Water,
                    polygon: vec![[60, 5], [66, 5], [66, 8], [60, 8]],
                },
            ],
            overrides: Vec::new(),
        };
        let grid = layout.terrain_chunks();
        assert_eq!(grid.len(), 4);
        let west = &grid[0].1;
        let east = &grid[1].1;
        assert_eq!(tile(west, 63, 6), 4);
        assert_eq!(tile(east, 0, 6), 4);
        assert_eq!(tile(west, 63, 63), 1);
        assert_eq!(tile(&grid[2].1, 63, 0), 1);
        assert_eq!(grid[3].1.size, [2, 1]);
        for (_, chunk) in grid {
            assert_eq!(
                chunk.runs.iter().map(|r| r[0]).sum::<u16>(),
                chunk.size[0] * chunk.size[1]
            );
        }
    }

    #[test]
    fn hgss_uses_a_distinct_terrain_class_at_the_mt_silver_summit() {
        let layout: RegionalLayout = serde_json::from_str(include_str!(
            "../../../../../data/world/regional-layouts/hgss.json"
        ))
        .unwrap();
        let [x, y] = layout.nodes["johto/mt-silver-summit"];
        let chunks = layout.terrain_chunks();
        let key = [x / CHUNK_SIZE, y / CHUNK_SIZE];
        let (_, chunk) = chunks.iter().find(|(id, _)| *id == key).unwrap();
        assert_eq!(
            tile(chunk, x % CHUNK_SIZE, y % CHUNK_SIZE),
            Surface::Snow as u16
        );
    }

    #[test]
    fn hgss_falls_connect_the_upper_and_lower_pools() {
        let layout: RegionalLayout = serde_json::from_str(include_str!(
            "../../../../../data/world/regional-layouts/hgss.json"
        ))
        .unwrap();
        let chunks = layout.terrain_chunks();
        // The mouths need exposed rock immediately north of their Surf
        // anchors, with a continuous channel between the two shelves.
        for (x, y, surface) in [
            (365, 332, Surface::Cliff),
            (377, 332, Surface::Cliff),
            (365, 333, Surface::Water),
            (377, 333, Surface::Water),
            (371, 333, Surface::Water),
        ] {
            let key = [x / CHUNK_SIZE, y / CHUNK_SIZE];
            let (_, chunk) = chunks.iter().find(|(id, _)| *id == key).unwrap();
            assert_eq!(tile(chunk, x % CHUNK_SIZE, y % CHUNK_SIZE), surface as u16);
        }
        for [x, lip, foot] in [
            [365, 318, 327],
            [377, 318, 327],
            [24, 281, 292],
            [51, 297, 305],
        ] {
            for y in lip - 1..=foot {
                let key = [x / CHUNK_SIZE, y / CHUNK_SIZE];
                let (_, chunk) = chunks.iter().find(|(id, _)| *id == key).unwrap();
                let expected = if (lip..foot).contains(&y) {
                    Surface::Waterfall
                } else {
                    Surface::Water
                };
                assert_eq!(tile(chunk, x % CHUNK_SIZE, y % CHUNK_SIZE), expected as u16);
            }
        }
    }

    #[test]
    fn hgss_cinnabar_shore_crater_trail_and_tunnel_are_connected() {
        let layout: RegionalLayout = serde_json::from_str(include_str!(
            "../../../../../data/world/regional-layouts/hgss.json"
        ))
        .unwrap();
        let edition =
            serde_json::from_str(include_str!("../../../../../data/world/editions/hgss.json"))
                .unwrap();
        let chunks = layout.terrain_chunks();
        let sample = |[x, y]: Cell| {
            let key = [x / CHUNK_SIZE, y / CHUNK_SIZE];
            let (_, chunk) = chunks.iter().find(|(id, _)| *id == key).unwrap();
            tile(chunk, x % CHUNK_SIZE, y % CHUNK_SIZE)
        };
        let town = layout.nodes["kanto/cinnabar-island"];
        let shore = layout.nodes["kanto/route-21/cinnabar-shore"];
        let [x, y] = shore;
        assert!(x <= town[0] && town[0] - x <= 4 && (town[1] + 3..=town[1] + 5).contains(&y));
        assert_eq!(sample(shore), Surface::Land as u16);
        assert!([
            Surface::Ocean as u16,
            Surface::Shallows as u16,
            Surface::Water as u16
        ]
        .contains(&sample([x, y + 1])));
        assert_eq!(sample(town), Surface::Land as u16);

        let sheet = layout.compile(&edition).unwrap();
        let crater = layout.nodes["kanto/cinnabar-island/crater"];
        assert_eq!(sample(crater), Surface::Volcanic as u16);
        let walk = sheet
            .segments
            .iter()
            .find(|segment| {
                segment.feature == "kanto/route-21" && segment.points.first() == Some(&town)
            })
            .unwrap();
        assert_eq!(walk.points.last(), Some(&shore));
        let trail = sheet
            .segments
            .iter()
            .find(|segment| segment.feature == "kanto/cinnabar-island")
            .unwrap();
        assert_eq!(trail.points, [town, [470, 423], [482, 423], crater]);

        for (segment, volcanic_allowed) in [(walk, false), (trail, true)] {
            for pair in segment.points.windows(2) {
                let [[x0, y0], [x1, y1]] = [pair[0], pair[1]];
                for y in y0.min(y1)..=y0.max(y1) {
                    for x in x0.min(x1)..=x0.max(x1) {
                        let surface = sample([x, y]);
                        assert!(
                            surface == Surface::Land as u16
                                || (volcanic_allowed && surface == Surface::Volcanic as u16),
                            "{} at [{x}, {y}]",
                            segment.feature
                        );
                    }
                }
            }
        }
        let tunnel = sheet
            .segments
            .iter()
            .find(|segment| {
                segment.feature == "kanto/route-20" && segment.points.first() == Some(&crater)
            })
            .unwrap();
        assert_eq!(
            tunnel.points.last(),
            Some(&layout.nodes["kanto/seafoam-islands/east"])
        );
    }

    #[test]
    fn emerald_dive_anchors_are_deep_water_and_inland_basins_stay_distinct() {
        let layout: RegionalLayout = serde_json::from_str(include_str!(
            "../../../../../data/world/regional-layouts/emerald.json"
        ))
        .unwrap();
        let chunks = layout.terrain_chunks();
        let sample = |[x, y]: Cell| {
            let key = [x / CHUNK_SIZE, y / CHUNK_SIZE];
            let (_, chunk) = chunks.iter().find(|(id, _)| *id == key).unwrap();
            tile(chunk, x % CHUNK_SIZE, y % CHUNK_SIZE)
        };
        for number in [124, 126, 127, 128, 134] {
            let id = format!("hoenn/route-{number}/dive-entry");
            assert_eq!(sample(layout.nodes[&id]), Surface::DeepSea as u16, "{id}");
        }
        assert_eq!(
            sample(layout.nodes["hoenn/sootopolis-city"]),
            Surface::Lagoon as u16
        );
        assert_eq!(
            sample(layout.nodes["hoenn/scorched-slab"]),
            Surface::Lake as u16
        );
        assert_eq!(
            sample(layout.nodes["hoenn/pacifidlog-town"]),
            Surface::Shallows as u16
        );
        // ORAS geography calibration. Mt. Pyre must be a disconnected landmass
        // surrounded by the Route 122 channel, and both bridges span real water.
        let pyre = layout.nodes["hoenn/mt-pyre"];
        assert_eq!(sample(pyre), Surface::Mountain as u16);
        for point in [[548, 223], [548, 264], [527, 244], [576, 244]] {
            assert_eq!(sample(point), Surface::Shallows as u16, "{point:?}");
        }
        let institute = layout.nodes["hoenn/weather-institute"];
        assert!(institute[0] < 436);
        assert_ne!(sample(institute), Surface::Water as u16);
        assert_eq!(sample([440, 157]), Surface::Water as u16);
        let dive = layout.nodes["hoenn/route-126/dive-entry"];
        let city = layout.nodes["hoenn/sootopolis-city"];
        assert!(dive[0] < city[0] && dive[1] > city[1]);
        for point in [[835, 386], [127, 131], [157, 117], [443, 145], [448, 183]] {
            assert_eq!(sample(point), Surface::Waterfall as u16, "{point:?}");
        }
        assert_eq!(
            sample(layout.nodes["hoenn/new-mauville"]),
            Surface::Land as u16
        );
        assert_eq!(sample([20, 20]), Surface::Ocean as u16);
        assert_eq!(
            sample(layout.nodes["hoenn/mt-chimney"]),
            Surface::Volcanic as u16
        );
    }
}
