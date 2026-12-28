mod lod;
mod terrain;
use terrain::{TerrainChunk, CHUNK_SIZE};

use super::{Mode, Place, RegionalEdition};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};

type Cell = [u16; 2];

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RegionalLayout {
    size: Cell,
    regions: Vec<String>,
    nodes: BTreeMap<String, Cell>,
    layers: Vec<RegionalLayer>,
    overrides: Vec<SegmentOverride>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct RegionalLayer {
    terrain: Surface,
    polygon: Vec<Cell>,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[repr(u16)]
#[serde(rename_all = "snake_case")]
enum Surface {
    Ocean = 0,
    Land = 1,
    Forest = 2,
    Mountain = 3,
    Water = 4,
    Shallows = 5,
    DeepSea = 6,
    Lake = 7,
    Lagoon = 8,
    Snow = 9,
    Volcanic = 10,
    Marsh = 11,
    Sand = 12,
    Foothill = 13,
    Cliff = 14,
    City = 15,
    Basin = 16,
    Waterfall = 17,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SegmentOverride {
    feature: String,
    from: String,
    to: String,
    via: Vec<Cell>,
    #[serde(default)]
    offshore_only: bool,
}

#[derive(Debug, Serialize)]
pub struct RegionalSheet<'a> {
    size: Cell,
    chunk_size: u16,
    regions: &'a [String],
    edition: &'a str,
    layers: &'a [RegionalLayer],
    #[serde(skip_serializing_if = "Vec::is_empty")]
    contours: Vec<lod::Removal>,
    places: Vec<RegionalPlace<'a>>,
    segments: Vec<RegionalSegment<'a>>,
    dive_points: Vec<Cell>,
    #[serde(skip)]
    layout: &'a RegionalLayout,
}

impl RegionalSheet<'_> {
    pub fn terrain_chunks(&self) -> Vec<(Cell, TerrainChunk)> {
        self.layout.terrain_chunks()
    }
}

#[derive(Debug, Serialize)]
struct RegionalPlace<'a> {
    #[serde(flatten)]
    place: &'a Place,
    cell: Cell,
    url: &'a str,
}

#[derive(Debug, Serialize)]
struct RegionalSegment<'a> {
    feature: &'a str,
    mode: &'a Mode,
    points: Vec<Cell>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    offshore_only: bool,
}

fn default_path(from: Cell, to: Cell) -> Vec<Cell> {
    let [x, y] = from;
    let [end_x, end_y] = to;
    if x == end_x || y == end_y {
        return vec![from, to];
    }
    // A dogleg gives the two endpoints equal weight in the schematic sheet.
    let middle = x.midpoint(end_x);
    let mut points = vec![from, [middle, y], [middle, end_y], to];
    points.dedup();
    points
}

impl RegionalLayout {
    pub fn compile<'a>(
        &'a self,
        edition: &'a RegionalEdition,
    ) -> Result<RegionalSheet<'a>, String> {
        let [width, height] = self.size;
        let inside = |[x, y]: Cell| x < width && y < height;
        if !self
            .size
            .iter()
            .all(|dimension| (1..=8192).contains(dimension))
            || self.regions != edition.regions
            || self.layers.is_empty()
            || self.layers.iter().any(|layer| {
                layer.polygon.len() < 3
                    || layer.polygon.iter().any(|&[x, y]| x > width || y > height)
            })
        {
            return Err(format!("invalid regional sheet: {}", edition.id));
        }
        let surface_nodes = edition.nodes.iter().filter(|node| node.layer.is_surface());
        if self.nodes.len() != surface_nodes.clone().count()
            || surface_nodes
                .clone()
                .any(|node| self.nodes.get(&node.id).is_none_or(|&cell| !inside(cell)))
        {
            return Err(format!("invalid node positions: {}", edition.id));
        }
        let mut overrides = HashMap::new();
        for item in &self.overrides {
            let key = (item.feature.as_str(), item.from.as_str(), item.to.as_str());
            if overrides.insert(key, item).is_some() {
                return Err(format!("duplicate segment override: {:?}", key));
            }
        }

        let mut segments = Vec::new();
        let mut dive_points = Vec::new();
        let mut labels = HashMap::new();
        for node in surface_nodes {
            if let Some(place) = &node.place {
                labels.entry(place.as_str()).or_insert(self.nodes[&node.id]);
            }
        }
        for way in &edition.ways {
            let mut longest = None;
            for path in &way.paths {
                for pair in path.nodes.windows(2) {
                    let (a, b) = (pair[0].as_str(), pair[1].as_str());
                    let (from, to) = match (self.nodes.get(a), self.nodes.get(b)) {
                        (Some(&from), Some(&to)) => (from, to),
                        (Some(&cell), None) | (None, Some(&cell)) if path.mode == Mode::Dive => {
                            dive_points.push(cell);
                            labels.entry(way.feature.as_str()).or_insert(cell);
                            continue;
                        }
                        _ => continue,
                    };
                    let geometry = overrides.remove(&(way.feature.as_str(), a, b));
                    let offshore_only = geometry.is_some_and(|item| item.offshore_only);
                    if geometry.is_some_and(|item| {
                        item.offshore_only && (path.mode != Mode::Ferry || item.via.len() < 2)
                    }) {
                        return Err(format!("invalid ferry waterline: {a} to {b}"));
                    }
                    let points = match geometry {
                        Some(item) => std::iter::once(from)
                            .chain(item.via.iter().copied())
                            .chain(std::iter::once(to))
                            .collect(),
                        None => default_path(from, to),
                    };
                    if points.iter().any(|&cell| !inside(cell))
                        || points
                            .windows(2)
                            .any(|p| (p[0][0] == p[1][0]) == (p[0][1] == p[1][1]))
                    {
                        return Err(format!("invalid geometry of {}: {a} to {b}", way.feature));
                    }
                    let drawn = if offshore_only {
                        &points[1..points.len() - 1]
                    } else {
                        &points
                    };
                    for p in drawn.windows(2) {
                        let [x, y] = p[0];
                        let [nx, ny] = p[1];
                        let length = x.abs_diff(nx) + y.abs_diff(ny);
                        if longest.is_none_or(|(longest, _)| length > longest) {
                            longest = Some((length, [x.midpoint(nx), y.midpoint(ny)]));
                        }
                    }
                    segments.push(RegionalSegment {
                        feature: &way.feature,
                        mode: &path.mode,
                        points,
                        offshore_only,
                    });
                }
            }
            if let Some((_, cell)) = longest {
                labels.entry(&way.feature).or_insert(cell);
            }
        }
        if let Some((key, _)) = overrides.into_iter().next() {
            return Err(format!("unresolved segment override: {:?}", key));
        }

        let places = edition
            .places
            .iter()
            .filter_map(|place| {
                let cell = labels.get(place.id.as_str())?;
                Some(RegionalPlace {
                    place,
                    cell: *cell,
                    url: &edition.sources[&place.source],
                })
            })
            .collect();
        Ok(RegionalSheet {
            size: self.size,
            chunk_size: CHUNK_SIZE,
            regions: &edition.regions,
            edition: &edition.edition,
            layers: &self.layers,
            contours: Vec::new(),
            places,
            segments,
            dive_points,
            layout: self,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixtures() -> (RegionalEdition, RegionalLayout) {
        let edition =
            serde_json::from_str(include_str!("../../../../data/world/editions/hgss.json"))
                .unwrap();
        let layout = serde_json::from_str(include_str!(
            "../../../../data/world/regional-layouts/hgss.json"
        ))
        .unwrap();
        (edition, layout)
    }

    #[test]
    fn emerald_sheet_renders_all_settlements_and_routes_without_subsea_paths() {
        let edition: RegionalEdition =
            serde_json::from_str(include_str!("../../../../data/world/editions/emerald.json"))
                .unwrap();
        let layout: RegionalLayout = serde_json::from_str(include_str!(
            "../../../../data/world/regional-layouts/emerald.json"
        ))
        .unwrap();
        edition.validate(&crate::layout::bundled_atlas()).unwrap();
        let sheet = layout.compile(&edition).unwrap();
        assert_eq!(sheet.size, [896, 576]);
        assert_eq!(
            sheet
                .places
                .iter()
                .filter(|item| item.place.kind == super::super::PlaceKind::Settlement)
                .count(),
            16
        );
        for number in 101..=134 {
            let id = format!("hoenn/route-{number}");
            assert!(sheet.places.iter().any(|item| item.place.id == id));
            assert!(sheet.segments.iter().any(|segment| segment.feature == id));
        }
        assert_eq!(sheet.dive_points.len(), 7);
        assert!(sheet
            .dive_points
            .contains(&layout.nodes["hoenn/route-126/dive-entry"]));
        assert!(!sheet
            .segments
            .iter()
            .any(|segment| matches!(segment.mode, Mode::Dive | Mode::Underwater)));
        assert!(!sheet
            .places
            .iter()
            .any(|item| item.place.id == "hoenn/route-126-underwater"));
    }

    #[test]
    fn sheets_publish_every_settlement_and_numbered_route() {
        let fixtures = [
            (
                include_str!("../../../../data/world/editions/platinum.json"),
                include_str!("../../../../data/world/regional-layouts/platinum.json"),
                "sinnoh",
                [896, 576],
                17,
                201..=230,
            ),
            (
                include_str!("../../../../data/world/editions/black-white.json"),
                include_str!("../../../../data/world/regional-layouts/black-white.json"),
                "unova",
                [896, 576],
                15,
                1..=18,
            ),
            (
                include_str!("../../../../data/world/editions/x-y.json"),
                include_str!("../../../../data/world/regional-layouts/x-y.json"),
                "kalos",
                [896, 576],
                16,
                1..=22,
            ),
            (
                include_str!("../../../../data/world/editions/sun-moon.json"),
                include_str!("../../../../data/world/regional-layouts/sun-moon.json"),
                "alola",
                [896, 576],
                9,
                1..=17,
            ),
            (
                include_str!("../../../../data/world/editions/sword-shield.json"),
                include_str!("../../../../data/world/regional-layouts/sword-shield.json"),
                "galar",
                [640, 800],
                11,
                1..=10,
            ),
        ];
        let atlas = crate::layout::bundled_atlas();
        for (edition, layout, region, size, settlements, numbers) in fixtures {
            let edition: RegionalEdition = serde_json::from_str(edition).unwrap();
            let layout: RegionalLayout = serde_json::from_str(layout).unwrap();
            edition.validate(&atlas).unwrap();
            let sheet = layout.compile(&edition).unwrap();
            assert_eq!(sheet.size, size);
            assert_eq!(sheet.places.len(), edition.places.len());
            assert_eq!(
                sheet
                    .places
                    .iter()
                    .filter(|item| item.place.kind == super::super::PlaceKind::Settlement)
                    .count(),
                settlements
            );
            assert_eq!(
                sheet
                    .places
                    .iter()
                    .filter(|item| item.place.kind == super::super::PlaceKind::Route)
                    .count(),
                numbers.clone().count()
            );
            for number in numbers {
                let id = format!("{region}/route-{number}");
                assert!(sheet.places.iter().any(|item| item.place.id == id));
                assert!(sheet.segments.iter().any(|segment| segment.feature == id));
            }
        }
    }

    #[test]
    fn paldea_has_named_corridors_and_all_fifteen_province_areas() {
        use super::super::PlaceKind;

        let edition: RegionalEdition = serde_json::from_str(include_str!(
            "../../../../data/world/editions/scarlet-violet.json"
        ))
        .unwrap();
        let layout: RegionalLayout = serde_json::from_str(include_str!(
            "../../../../data/world/regional-layouts/scarlet-violet.json"
        ))
        .unwrap();
        edition.validate(&crate::layout::bundled_atlas()).unwrap();
        let sheet = layout.compile(&edition).unwrap();
        assert_eq!(sheet.places.len(), edition.places.len());
        assert_eq!(
            sheet
                .places
                .iter()
                .filter(|item| item.place.kind == PlaceKind::Settlement)
                .count(),
            12
        );
        assert!(sheet
            .places
            .iter()
            .all(|item| item.place.kind != PlaceKind::Route));
        for (province, count) in [("south", 6), ("west", 3), ("east", 3), ("north", 3)] {
            for number in ["one", "two", "three", "four", "five", "six"]
                .into_iter()
                .take(count)
            {
                let id = format!("paldea/{province}-province-area-{number}");
                assert!(sheet.places.iter().any(|item| item.place.id == id));
            }
        }
        for name in [
            "poco-mesagoza-corridor",
            "dalizapa-crossing",
            "zero-gate-approach",
        ] {
            let id = format!("paldea/{name}");
            assert!(sheet.segments.iter().any(|segment| segment.feature == id));
        }
    }

    #[test]
    fn hgss_sheet_preserves_node_endpoints_and_all_inventory_features() {
        let (edition, layout) = fixtures();
        edition.validate(&crate::layout::bundled_atlas()).unwrap();
        let sheet = layout.compile(&edition).unwrap();
        assert_eq!(sheet.size, [768, 512]);
        assert_eq!(sheet.places.len(), edition.places.len());
        let paths = edition
            .ways
            .iter()
            .flat_map(|way| &way.paths)
            .flat_map(|path| path.nodes.windows(2));
        assert_eq!(sheet.segments.len(), paths.clone().count());
        for (segment, nodes) in sheet.segments.iter().zip(paths) {
            assert_eq!(segment.points[0], layout.nodes[&nodes[0]]);
            assert_eq!(segment.points.last(), Some(&layout.nodes[&nodes[1]]));
        }
        assert!(
            layout.nodes["kanto/tohjo-falls/west"][0] < layout.nodes["kanto/tohjo-falls/east"][0]
        );
        assert!(layout.nodes["johto/new-bark-town"][0] < layout.nodes["johto/mt-silver"][0]);
        assert!(
            layout.nodes["johto/mt-silver"][0] < layout.nodes["kanto/league-reception-gate"][0]
        );
    }

    #[test]
    fn rejects_missing_positions_and_unmatched_geometry_overrides() {
        let (edition, mut layout) = fixtures();
        let cell = layout.nodes.remove("kanto/pallet-town").unwrap();
        assert_eq!(
            layout.compile(&edition).unwrap_err(),
            "invalid node positions: hgss"
        );
        layout.nodes.insert("kanto/pallet-town".into(), cell);
        layout.overrides[0].to = "kanto/unknown".into();
        assert!(layout
            .compile(&edition)
            .unwrap_err()
            .starts_with("unresolved segment override"));
    }
}
