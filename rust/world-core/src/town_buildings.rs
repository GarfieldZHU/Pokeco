//! Edition-specific exterior building inventories. Footprints are authored relative to a town.
use crate::RegionalEdition;
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};

type Point = [f64; 2];

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TownBuildings {
    schema_version: u32,
    sources: BTreeMap<String, String>,
    towns: Vec<Town>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Town {
    sheet_id: String,
    town_id: String,
    #[serde(default)]
    land: Vec<Point>,
    paths: Vec<Vec<Point>>,
    buildings: Vec<Building>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Building {
    id: String,
    #[serde(rename = "kind")]
    _kind: BuildingKind,
    center: Point,
    size: Point,
    source: String,
    names: Names,
}

#[derive(Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum BuildingKind {
    Lab,
    House,
    Center,
    Shop,
    Gym,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Names {
    zh: String,
    en: String,
    ja: String,
}

fn id_segment(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 96
        && id.split('-').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        })
}

fn exterior_point(point: Point) -> bool {
    point.into_iter().all(|n| (-16.0..=16.0).contains(&n))
}

fn within_land(ring: &[Point], [x, y]: Point) -> bool {
    let mut inside = false;
    for ([ax, ay], [bx, by]) in ring
        .iter()
        .copied()
        .zip(ring.iter().copied().cycle().skip(1))
    {
        if (ay > y) != (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay) {
            inside = !inside;
        }
    }
    inside
}

impl TownBuildings {
    pub fn validate(&self, editions: &[RegionalEdition]) -> Result<(), String> {
        if self.schema_version != 1
            || self
                .sources
                .values()
                .any(|url| !url.starts_with("https://"))
        {
            return Err("invalid town building catalog or source".into());
        }
        let mut towns = HashSet::new();
        let mut buildings = HashSet::new();
        for town in &self.towns {
            let edition = editions.iter().find(|edition| edition.id == town.sheet_id);
            if !edition.is_some_and(|edition| edition.contains_settlement(&town.town_id))
                || !towns.insert((&town.sheet_id, &town.town_id))
                || town.buildings.is_empty()
                || (!town.land.is_empty()
                    && (town.land.len() < 3 || town.land.iter().any(|&p| !exterior_point(p))))
                || town
                    .paths
                    .iter()
                    .any(|path| path.len() < 2 || path.iter().any(|&p| !exterior_point(p)))
            {
                return Err(format!("invalid town exterior: {}", town.town_id));
            }
            let region = town.town_id.split('/').next().unwrap_or_default();
            for (i, building) in town.buildings.iter().enumerate() {
                let [x, y] = building.center;
                let [w, h] = building.size;
                let bounds = [x - w / 2.0, y - h / 2.0, x + w / 2.0, y + h / 2.0];
                if !building
                    .id
                    .split_once('/')
                    .is_some_and(|(prefix, id)| prefix == region && id_segment(id))
                    || !buildings.insert((&town.sheet_id, &building.id))
                    || building.id == town.town_id
                    || !self.sources.contains_key(&building.source)
                    || [&building.names.zh, &building.names.en, &building.names.ja]
                        .iter()
                        .any(|s| s.trim().is_empty())
                    || !building.size.into_iter().all(|n| (0.5..=8.0).contains(&n))
                    || !exterior_point([bounds[0], bounds[1]])
                    || !exterior_point([bounds[2], bounds[3]])
                    || (!town.land.is_empty()
                        && [
                            [bounds[0], bounds[1]],
                            [bounds[0], bounds[3]],
                            [bounds[2], bounds[1]],
                            [bounds[2], bounds[3]],
                        ]
                        .into_iter()
                        .any(|corner| !within_land(&town.land, corner)))
                    || town.buildings[..i].iter().any(|earlier| {
                        (x - earlier.center[0]).abs() * 2.0 < w + earlier.size[0]
                            && (y - earlier.center[1]).abs() * 2.0 < h + earlier.size[1]
                    })
                {
                    return Err(format!(
                        "invalid or overlapping town building: {}",
                        building.id
                    ));
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pilot_reuses_edition_settlements_and_rejects_overlapping_roofs() {
        let edition: RegionalEdition =
            serde_json::from_str(include_str!("../../../data/world/editions/hgss.json")).unwrap();
        let mut data: TownBuildings =
            serde_json::from_str(include_str!("../../../data/world/town-buildings.json")).unwrap();
        data.validate(std::slice::from_ref(&edition)).unwrap();
        let first = data.towns[0].buildings[0].center;
        data.towns[0].buildings[1].center = first;
        assert!(data
            .validate(&[edition])
            .unwrap_err()
            .contains("overlapping"));
    }
}
