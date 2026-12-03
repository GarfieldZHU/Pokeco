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

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum Surface {
    Land,
    Forest,
    Mountain,
    Water,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct SegmentOverride {
    feature: String,
    from: String,
    to: String,
    via: Vec<Cell>,
}

#[derive(Debug, Serialize)]
pub struct RegionalSheet<'a> {
    size: Cell,
    chunk_size: u16,
    regions: &'a [String],
    edition: &'a str,
    layers: &'a [RegionalLayer],
    places: Vec<RegionalPlace<'a>>,
    segments: Vec<RegionalSegment<'a>>,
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
        if self.nodes.len() != edition.nodes.len()
            || edition
                .nodes
                .iter()
                .any(|node| self.nodes.get(&node.id).is_none_or(|&cell| !inside(cell)))
        {
            return Err(format!("invalid node positions: {}", edition.id));
        }
        let mut overrides = HashMap::new();
        for item in &self.overrides {
            let key = (item.feature.as_str(), item.from.as_str(), item.to.as_str());
            if overrides.insert(key, &item.via).is_some() {
                return Err(format!("duplicate segment override: {:?}", key));
            }
        }

        let mut segments = Vec::new();
        let mut labels = HashMap::new();
        for node in &edition.nodes {
            if let Some(place) = &node.place {
                labels.entry(place.as_str()).or_insert(self.nodes[&node.id]);
            }
        }
        for way in &edition.ways {
            let mut longest = None;
            for path in &way.paths {
                for pair in path.nodes.windows(2) {
                    let (a, b) = (pair[0].as_str(), pair[1].as_str());
                    let from = self.nodes[a];
                    let to = self.nodes[b];
                    let points = match overrides.remove(&(way.feature.as_str(), a, b)) {
                        Some(via) => std::iter::once(from)
                            .chain(via.iter().copied())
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
                    for p in points.windows(2) {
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
                    });
                }
            }
            if let Some((_, cell)) = longest {
                labels.insert(&way.feature, cell);
            }
        }
        if let Some((key, _)) = overrides.into_iter().next() {
            return Err(format!("unresolved segment override: {:?}", key));
        }

        let places = edition
            .places
            .iter()
            .map(|place| {
                let cell = labels
                    .get(place.id.as_str())
                    .ok_or_else(|| format!("missing position: {}", place.id))?;
                Ok(RegionalPlace {
                    place,
                    cell: *cell,
                    url: &edition.sources[&place.source],
                })
            })
            .collect::<Result<_, String>>()?;
        Ok(RegionalSheet {
            size: self.size,
            chunk_size: CHUNK_SIZE,
            regions: &edition.regions,
            edition: &edition.edition,
            layers: &self.layers,
            places,
            segments,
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
