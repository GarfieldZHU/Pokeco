//! Edition inventories and traversal topology. Rendering geometry has a separate lifetime.
mod sheet;
pub use sheet::RegionalLayout;

use crate::Atlas;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct RegionalEdition {
    schema_version: u32,
    pub id: String,
    edition: String,
    version_group_id: u32,
    version_ids: Vec<u32>,
    regions: Vec<String>,
    sources: BTreeMap<String, String>,
    conditions: BTreeMap<String, Citation>,
    places: Vec<Place>,
    nodes: Vec<Node>,
    ways: Vec<Way>,
    exclusions: Vec<InventoryNote>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    indexed: Vec<InventoryNote>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Citation {
    en: String,
    name: String,
    source: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Place {
    id: String,
    kind: PlaceKind,
    en: String,
    name: String,
    source: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    overview: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    overview_aliases: Vec<String>,
}

#[derive(Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum PlaceKind {
    Settlement,
    Landmark,
    Facility,
    Route,
    Connector,
    Transport,
}

impl PlaceKind {
    fn is_way(&self) -> bool {
        matches!(self, Self::Route | Self::Connector | Self::Transport)
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Node {
    id: String,
    kind: NodeKind,
    #[serde(default, skip_serializing_if = "NodeLayer::is_surface")]
    layer: NodeLayer,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    place: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum NodeKind {
    Entry,
    Junction,
    Station,
    Port,
}

#[derive(Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum NodeLayer {
    #[default]
    Surface,
    Underwater,
    Interior,
}

impl NodeLayer {
    fn is_surface(&self) -> bool {
        *self == Self::Surface
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Way {
    feature: String,
    paths: Vec<Path>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Path {
    nodes: Vec<String>,
    mode: Mode,
    direction: Direction,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    requires: Vec<String>,
}

#[derive(Debug, Deserialize, Serialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
enum Mode {
    Walk,
    Trail,
    Bike,
    Surf,
    Cave,
    Rail,
    CableCar,
    Ferry,
    Dive,
    Underwater,
    Portal,
}

#[derive(Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Direction {
    Unreviewed,
    Both,
    Forward,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct InventoryNote {
    id: String,
    en: String,
    name: String,
    source: String,
}

fn slug(value: &str) -> bool {
    !value.is_empty()
        && value.split('-').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        })
}

fn labeled(en: &str, name: &str) -> bool {
    !en.trim().is_empty() && !name.trim().is_empty()
}

impl RegionalEdition {
    pub(crate) fn contains_exterior_host(&self, id: &str) -> bool {
        self.places.iter().any(|place| {
            place.id == id
                && matches!(
                    place.kind,
                    PlaceKind::Settlement | PlaceKind::Landmark | PlaceKind::Facility
                )
        })
    }

    pub(crate) fn place_ids(&self) -> impl Iterator<Item = &str> {
        self.places
            .iter()
            .map(|place| place.id.as_str())
            .chain(self.indexed.iter().map(|place| place.id.as_str()))
    }

    pub fn validate(&self, atlas: &Atlas) -> Result<(), String> {
        let regions: HashSet<_> = self.regions.iter().map(String::as_str).collect();
        if self.schema_version != 1
            || !slug(&self.id)
            || self.edition.trim().is_empty()
            || self.version_group_id == 0
            || self.version_ids.is_empty()
            || self.version_ids.contains(&0)
            || self.version_ids.iter().collect::<HashSet<_>>().len() != self.version_ids.len()
            || regions.is_empty()
            || regions.len() != self.regions.len()
            || regions.iter().any(|id| {
                !atlas
                    .regions
                    .iter()
                    .any(|r| &r.id == id && r.role == "region")
            })
        {
            return Err(format!("invalid edition metadata: {}", self.id));
        }
        let qualified = |id: &str| {
            let mut parts = id.split('/');
            matches!(parts.next(), Some(region) if regions.contains(region))
                && matches!(parts.next(), Some(part) if slug(part))
                && parts.all(slug)
        };
        let cited = |source: &str| self.sources.contains_key(source);
        for (key, url) in &self.sources {
            if !slug(key)
                || !url
                    .strip_prefix("https://")
                    .is_some_and(|url| !url.is_empty())
            {
                return Err(format!("invalid edition source: {key}"));
            }
        }
        for (key, condition) in &self.conditions {
            if !slug(key) || !labeled(&condition.en, &condition.name) || !cited(&condition.source) {
                return Err(format!("invalid condition: {key}"));
            }
        }

        let mut places = HashMap::new();
        let mut references = HashSet::new();
        for place in &self.places {
            if !qualified(&place.id)
                || !labeled(&place.en, &place.name)
                || !cited(&place.source)
                || places.insert(place.id.as_str(), place).is_some()
            {
                return Err(format!("invalid edition place: {}", place.id));
            }
            for reference in place.overview.iter().chain(&place.overview_aliases) {
                let exists = atlas.regions.iter().any(|region| {
                    region
                        .locations
                        .iter()
                        .any(|location| reference == &format!("{}/{}", region.id, location.id))
                });
                if !qualified(reference) || !exists || !references.insert(reference) {
                    return Err(format!("invalid overview reference: {reference}"));
                }
            }
        }
        let mut exclusions = HashSet::new();
        for item in self.exclusions.iter().chain(&self.indexed) {
            if !qualified(&item.id)
                || !labeled(&item.en, &item.name)
                || !cited(&item.source)
                || places.contains_key(item.id.as_str())
                || !exclusions.insert(&item.id)
            {
                return Err(format!("invalid edition note: {}", item.id));
            }
        }

        let mut nodes = HashMap::new();
        let mut attached = HashSet::new();
        for node in &self.nodes {
            if !qualified(&node.id) || nodes.insert(node.id.as_str(), node).is_some() {
                return Err(format!("invalid graph node: {}", node.id));
            }
            match (&node.kind, node.place.as_deref()) {
                (NodeKind::Junction, None) => {}
                (kind, Some(place)) if *kind != NodeKind::Junction => {
                    let record = places
                        .get(place)
                        .ok_or_else(|| format!("unknown node place: {place}"))?;
                    if record.kind.is_way() || node.id.split('/').next() != place.split('/').next()
                    {
                        return Err(format!("invalid node place: {place}"));
                    }
                    attached.insert(place);
                }
                _ => return Err(format!("invalid node role: {}", node.id)),
            }
        }
        let mut used = HashSet::new();
        let mut mapped = HashSet::new();
        for way in &self.ways {
            let place = places
                .get(way.feature.as_str())
                .ok_or_else(|| format!("unknown way: {}", way.feature))?;
            if !mapped.insert(way.feature.as_str()) || way.paths.is_empty() {
                return Err(format!("invalid way: {}", way.feature));
            }
            if !place.kind.is_way()
                && !way.paths.iter().all(|path| {
                    path.nodes.iter().any(|id| {
                        nodes
                            .get(id.as_str())
                            .is_some_and(|node| node.place.as_ref() == Some(&way.feature))
                    })
                })
            {
                return Err(format!("access path misses its feature: {}", way.feature));
            }
            let mut segments = HashSet::new();
            for path in &way.paths {
                if path.nodes.len() < 2
                    || path.requires.iter().collect::<HashSet<_>>().len() != path.requires.len()
                    || path
                        .requires
                        .iter()
                        .any(|id| !self.conditions.contains_key(id))
                {
                    return Err(format!("invalid path: {}", way.feature));
                }
                for id in &path.nodes {
                    let node = nodes
                        .get(id.as_str())
                        .ok_or_else(|| format!("unresolved node: {id}"))?;
                    match path.mode {
                        Mode::Rail | Mode::CableCar if node.kind != NodeKind::Station => {
                            return Err(format!("rail or cable car requires a station: {id}"))
                        }
                        Mode::Ferry if node.kind != NodeKind::Port => {
                            return Err(format!("ferry requires a port: {id}"))
                        }
                        _ => {}
                    }
                    used.insert(id.as_str());
                }
                for pair in path.nodes.windows(2) {
                    let [a, b] = [&pair[0], &pair[1]];
                    let layers = [&nodes[a.as_str()].layer, &nodes[b.as_str()].layer];
                    let valid_layer = match path.mode {
                        Mode::Dive => matches!(
                            layers,
                            [NodeLayer::Surface, NodeLayer::Underwater]
                                | [NodeLayer::Underwater, NodeLayer::Surface]
                        ),
                        Mode::Underwater => {
                            matches!(layers, [NodeLayer::Underwater, NodeLayer::Underwater])
                        }
                        Mode::Walk
                        | Mode::Trail
                        | Mode::Bike
                        | Mode::Rail
                        | Mode::CableCar
                        | Mode::Ferry => {
                            layers.iter().all(|layer| **layer != NodeLayer::Underwater)
                        }
                        Mode::Surf => layers.iter().all(|layer| **layer == NodeLayer::Surface),
                        Mode::Cave | Mode::Portal => true,
                    };
                    if !valid_layer {
                        return Err(format!(
                            "incompatible traversal layer for {}: {a} to {b}",
                            way.feature
                        ));
                    }
                    if a == b || !segments.insert((a.min(b), a.max(b), &path.mode)) {
                        return Err(format!("invalid segment of {}: {a} to {b}", way.feature));
                    }
                }
            }
        }
        for place in &self.places {
            let known = if place.kind.is_way() {
                &mapped
            } else {
                &attached
            };
            if !known.contains(place.id.as_str()) {
                return Err(format!("unconnected inventory feature: {}", place.id));
            }
        }
        for node in &self.nodes {
            if !used.contains(node.id.as_str()) {
                return Err(format!("unused graph node: {}", node.id));
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hgss() -> RegionalEdition {
        serde_json::from_str(include_str!("../../../data/world/editions/hgss.json")).unwrap()
    }

    #[test]
    fn hgss_inventory_covers_settlements_and_numbered_routes() {
        let edition = hgss();
        edition.validate(&crate::layout::bundled_atlas()).unwrap();
        for (region, numbers) in [("johto", 29..=48), ("kanto", 1..=28)] {
            let prefix = format!("{region}/");
            let places: Vec<_> = edition
                .places
                .iter()
                .filter(|p| p.id.starts_with(&prefix))
                .collect();
            assert_eq!(
                places
                    .iter()
                    .filter(|p| p.kind == PlaceKind::Settlement)
                    .count(),
                10
            );
            let routes: HashSet<_> = places
                .iter()
                .filter(|p| p.kind == PlaceKind::Route)
                .map(|p| p.id.as_str())
                .collect();
            let expected: HashSet<_> = numbers
                .filter(|number| *number != 23)
                .map(|number| format!("{prefix}route-{number}"))
                .collect();
            assert_eq!(routes, expected.iter().map(String::as_str).collect());
        }
    }

    fn connected(edition: &RegionalEdition, origin: &str) -> HashSet<String> {
        let mut edges = HashMap::<&str, Vec<&str>>::new();
        for path in edition.ways.iter().flat_map(|way| &way.paths) {
            for pair in path.nodes.windows(2) {
                edges.entry(&pair[0]).or_default().push(&pair[1]);
                edges.entry(&pair[1]).or_default().push(&pair[0]);
            }
        }
        let mut seen = HashSet::new();
        let mut pending = vec![origin];
        while let Some(node) = pending.pop() {
            if seen.insert(node.to_owned()) {
                pending.extend(edges.get(node).into_iter().flatten());
            }
        }
        seen
    }

    #[test]
    fn surface_graphs_reach_every_mapped_node() {
        let fixtures = [
            (
                include_str!("../../../data/world/editions/platinum.json"),
                "sinnoh/twinleaf-town",
            ),
            (
                include_str!("../../../data/world/editions/black-white.json"),
                "unova/nuvema-town",
            ),
            (
                include_str!("../../../data/world/editions/x-y.json"),
                "kalos/vaniville-town",
            ),
            (
                include_str!("../../../data/world/editions/sun-moon.json"),
                "alola/iki-town",
            ),
            (
                include_str!("../../../data/world/editions/sword-shield.json"),
                "galar/postwick",
            ),
            (
                include_str!("../../../data/world/editions/scarlet-violet.json"),
                "paldea/cabo-poco",
            ),
        ];
        for (source, start) in fixtures {
            let edition: RegionalEdition = serde_json::from_str(source).unwrap();
            assert_eq!(connected(&edition, start).len(), edition.nodes.len());
        }
    }

    #[test]
    fn black_and_white_route_variants_have_exclusive_edition_access() {
        let source = include_str!("../../../data/world/editions/black-white.json");
        for (excluded, available, absent) in [
            ("white-only", "unova/black-city", "unova/white-forest"),
            ("black-only", "unova/white-forest", "unova/black-city"),
        ] {
            let mut edition: RegionalEdition = serde_json::from_str(source).unwrap();
            for way in &mut edition.ways {
                way.paths
                    .retain(|path| !path.requires.iter().any(|condition| condition == excluded));
            }
            let reached = connected(&edition, "unova/nuvema-town");
            assert!(reached.contains(available));
            assert!(!reached.contains(absent));
            assert_eq!(reached.len(), edition.nodes.len() - 1);
        }
    }

    #[test]
    fn hgss_crossings_retain_required_entrances_and_modes() {
        let mut edition = hgss();
        assert_eq!(
            connected(&edition, "johto/new-bark-town").len(),
            edition.nodes.len()
        );
        let paths_for = |id: &str| {
            &edition
                .ways
                .iter()
                .find(|way| way.feature == id)
                .unwrap()
                .paths
        };
        let crossing = &paths_for("kanto/tohjo-passage")[0];
        assert_eq!(
            crossing.nodes,
            ["kanto/tohjo-falls/west", "kanto/tohjo-falls/east"]
        );
        assert!(crossing.requires.iter().any(|id| id == "waterfall"));
        assert!(paths_for("johto/magnet-train")
            .iter()
            .any(|p| p.mode == Mode::Rail
                && p.nodes == ["johto/goldenrod-station", "kanto/saffron-station"]));
        assert!(paths_for("johto/ss-aqua")
            .iter()
            .any(|p| p.mode == Mode::Ferry
                && p.nodes == ["johto/olivine-port", "kanto/vermilion-port"]));
        edition.ways.retain(|way| {
            !way.feature.ends_with("magnet-train") && !way.feature.ends_with("ss-aqua")
        });
        assert!(connected(&edition, "johto/new-bark-town").contains("kanto/league-reception-gate"));
        edition
            .ways
            .retain(|way| way.feature != "kanto/tohjo-passage");
        assert!(!connected(&edition, "johto/new-bark-town").contains("kanto/league-reception-gate"));
    }

    #[test]
    fn hgss_separates_cycling_gates_mountain_descent_and_island_entries() {
        let edition = hgss();
        let paths = |id| {
            &edition
                .ways
                .iter()
                .find(|way| way.feature == id)
                .unwrap()
                .paths
        };
        assert_eq!(paths("johto/route-45")[0].direction, Direction::Forward);
        assert_eq!(paths("johto/route-45")[0].mode, Mode::Trail);
        assert!(paths("kanto/route-16")
            .iter()
            .any(|p| p.mode == Mode::Walk && p.requires.is_empty()));
        assert_eq!(paths("kanto/route-17")[0].requires, ["bicycle"]);
        let entries: HashSet<_> = paths("johto/route-41")
            .iter()
            .filter(|p| p.requires.iter().any(|id| id == "whirlpool"))
            .filter_map(|p| {
                p.nodes
                    .last()
                    .and_then(|id| id.strip_prefix("johto/whirl-islands/"))
            })
            .collect();
        assert_eq!(entries, HashSet::from(["nw", "ne", "sw", "se"]));
        assert!(paths("johto/route-47").iter().any(|p| p
            .nodes
            .last()
            .is_some_and(|id| id == "johto/embedded-tower")
            && p.requires == ["rock-climb"]));
        assert_eq!(paths("johto/route-35")[1].requires, ["cut"]);
        assert_eq!(paths("kanto/league-approach")[0].mode, Mode::Walk);
    }

    #[test]
    fn rejects_unknown_references_duplicate_ids_and_invalid_transfer_endpoints() {
        let atlas = crate::layout::bundled_atlas();
        let mut edition = hgss();
        edition.ways[0].paths[0].nodes[0] = "kanto/missing".into();
        assert!(edition
            .validate(&atlas)
            .unwrap_err()
            .contains("unresolved node"));
        let mut edition = hgss();
        edition.places[1].id = edition.places[0].id.clone();
        assert!(edition
            .validate(&atlas)
            .unwrap_err()
            .contains("edition place"));
        let mut edition = hgss();
        let port = edition
            .nodes
            .iter_mut()
            .find(|node| node.kind == NodeKind::Port)
            .unwrap();
        port.kind = NodeKind::Entry;
        assert!(edition
            .validate(&atlas)
            .unwrap_err()
            .contains("ferry requires a port"));
    }

    fn emerald() -> RegionalEdition {
        serde_json::from_str(include_str!("../../../data/world/editions/emerald.json")).unwrap()
    }

    #[test]
    fn emerald_coverage_preserves_numbered_routes_and_layered_transfers() {
        let edition = emerald();
        edition.validate(&crate::layout::bundled_atlas()).unwrap();
        assert_eq!(
            edition
                .places
                .iter()
                .filter(|p| p.kind == PlaceKind::Settlement)
                .count(),
            16
        );
        let routes = edition
            .places
            .iter()
            .filter(|p| p.kind == PlaceKind::Route)
            .map(|p| p.id.as_str())
            .collect::<HashSet<_>>();
        assert_eq!(routes.len(), 34);
        for number in 101..=134 {
            assert!(routes.contains(format!("hoenn/route-{number}").as_str()));
        }
        let dive = edition
            .ways
            .iter()
            .flat_map(|way| &way.paths)
            .find(|path| path.nodes == ["hoenn/route-126/dive-entry", "hoenn/route-126/seabed"])
            .unwrap();
        assert_eq!(dive.mode, Mode::Dive);
        assert_eq!(dive.requires, ["surf", "dive"]);
        let reachable = connected(&edition, "hoenn/mossdeep-city");
        assert_eq!(reachable.len(), edition.nodes.len());
        assert!(reachable.contains("hoenn/sootopolis-city"));
        assert!(reachable.contains("hoenn/seafloor-cavern"));
        assert!(reachable.contains("hoenn/sealed-chamber"));
    }

    #[test]
    fn emerald_dive_cannot_stay_on_the_surface() {
        let mut edition = emerald();
        let seabed = edition
            .nodes
            .iter_mut()
            .find(|n| n.id == "hoenn/route-126/seabed")
            .unwrap();
        seabed.layer = NodeLayer::Surface;
        assert!(edition
            .validate(&crate::layout::bundled_atlas())
            .unwrap_err()
            .contains("incompatible traversal layer"));
    }

    #[test]
    fn emerald_cycle_deck_has_gate_access_and_jagged_pass_has_directional_access() {
        let edition = emerald();
        let way = |id| edition.ways.iter().find(|way| way.feature == id).unwrap();
        let road = way("hoenn/route-110");
        let deck = way("hoenn/seaside-cycling-road");
        let cycle = deck
            .paths
            .iter()
            .find(|path| path.mode == Mode::Bike)
            .unwrap();
        assert_eq!(
            cycle.nodes,
            ["hoenn/cycling-south-gate", "hoenn/cycling-north-gate"]
        );
        assert_eq!(cycle.requires, ["bicycle"]);
        assert!(road.paths.iter().all(|path| path.mode == Mode::Walk
            && path.nodes.iter().all(|node| !cycle.nodes.contains(node))));
        for (junction, gate) in [
            ("r110-south", &cycle.nodes[0]),
            ("r110-north", &cycle.nodes[1]),
        ] {
            assert!(deck.paths.iter().any(|path| path.mode == Mode::Walk
                && path.nodes.contains(gate)
                && path.nodes.contains(&format!("hoenn/{junction}"))));
        }
        let pass = way("hoenn/jagged-pass");
        assert!(pass.paths.iter().any(|path| path.mode == Mode::Trail
            && path.direction == Direction::Forward
            && path.nodes == ["hoenn/mt-chimney", "hoenn/r112-pass"]));
        assert!(pass.paths.iter().any(|path| path.mode == Mode::Bike
            && path.direction == Direction::Forward
            && path.requires == ["acro-bike"]
            && path.nodes == ["hoenn/r112-pass", "hoenn/mt-chimney"]));
    }

    #[test]
    fn separate_nodes_do_not_merge_at_an_overpass() {
        let mut edition = hgss();
        edition
            .ways
            .retain(|way| way.feature == "johto/magnet-train" || way.feature == "johto/route-32");
        let reachable = connected(&edition, "johto/goldenrod-station");
        assert!(reachable.contains("kanto/saffron-station"));
        assert!(!reachable.contains("johto/route-32-cave-junction"));
    }
}
