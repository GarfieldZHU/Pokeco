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
    exclusions: Vec<Exclusion>,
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
    Bike,
    Surf,
    Cave,
    Rail,
    Ferry,
    Dive,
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
struct Exclusion {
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
        for item in &self.exclusions {
            if !qualified(&item.id)
                || !labeled(&item.en, &item.name)
                || !cited(&item.source)
                || places.contains_key(item.id.as_str())
                || !exclusions.insert(&item.id)
            {
                return Err(format!("invalid edition exclusion: {}", item.id));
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
            if !places
                .get(way.feature.as_str())
                .is_some_and(|p| p.kind.is_way())
                || !mapped.insert(way.feature.as_str())
                || way.paths.is_empty()
            {
                return Err(format!("invalid way: {}", way.feature));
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
                        Mode::Rail if node.kind != NodeKind::Station => {
                            return Err(format!("rail requires a station: {id}"))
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
