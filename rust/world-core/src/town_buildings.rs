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
    #[serde(rename = "roofColor", default)]
    roof_color: Option<String>,
}

#[derive(Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum BuildingKind {
    Lab,
    House,
    Center,
    Shop,
    Gym,
    #[serde(rename = "cave-entrance")]
    CaveEntrance,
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

fn exterior_point(point: Point, limit: f64) -> bool {
    point.into_iter().all(|n| (-limit..=limit).contains(&n))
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
            let limit = if town.sheet_id == "platinum" || town.town_id == "kalos/lumiose-city" {
                36.0
            } else {
                16.0
            };
            let edition = editions.iter().find(|edition| edition.id == town.sheet_id);
            if !edition.is_some_and(|edition| edition.contains_exterior_host(&town.town_id))
                || !towns.insert((&town.sheet_id, &town.town_id))
                || town.buildings.is_empty()
                || town
                    .paths
                    .iter()
                    .any(|path| path.len() < 2 || path.iter().any(|&p| !exterior_point(p, limit)))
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
                    || building.roof_color.as_ref().is_some_and(|color| {
                        color.len() != 7
                            || !color.starts_with('#')
                            || !color.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
                    })
                    || [&building.names.zh, &building.names.en, &building.names.ja]
                        .iter()
                        .any(|s| s.trim().is_empty())
                    || !building.size.into_iter().all(|n| (0.5..=8.0).contains(&n))
                    || !exterior_point([bounds[0], bounds[1]], limit)
                    || !exterior_point([bounds[2], bounds[3]], limit)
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
    fn all_exteriors_reuse_edition_settlements_and_reject_overlapping_roofs() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../data/world");
        let sheets: BTreeMap<String, serde_json::Value> =
            serde_json::from_str(include_str!("../../../data/world/world-sheets.json")).unwrap();
        let editions: Vec<RegionalEdition> = sheets
            .keys()
            .map(|id| {
                let path = root.join("editions").join(format!("{id}.json"));
                let bytes =
                    std::fs::read(&path).unwrap_or_else(|err| panic!("{}: {err}", path.display()));
                serde_json::from_slice(&bytes).unwrap_or_else(|err| panic!("{id}: {err}"))
            })
            .collect();
        let mut data: TownBuildings =
            serde_json::from_str(include_str!("../../../data/world/town-buildings.json")).unwrap();
        data.validate(&editions).unwrap();
        for edition in &editions {
            let Some(index) = data
                .towns
                .iter()
                .position(|town| town.sheet_id == edition.id && town.buildings.len() >= 2)
            else {
                continue;
            };
            let buildings = &mut data.towns[index].buildings;
            let original = buildings[1].center;
            buildings[1].center = buildings[0].center;
            assert!(
                data.validate(&editions)
                    .unwrap_err()
                    .contains("overlapping"),
                "{}",
                edition.id
            );
            data.towns[index].buildings[1].center = original;
        }
    }
}
