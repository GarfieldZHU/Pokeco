use crate::{validate, Atlas, Link, Region, Ridge};
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};

#[derive(Deserialize)]
pub struct AtlasCatalog {
    schema_version: u32,
    regions: Vec<Region>,
    links: Vec<Link>,
    ridges: Vec<Ridge>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WorldLayout {
    schema_version: u32,
    logical_size: [u32; 2],
    placements: BTreeMap<String, [u32; 4]>,
    ridges: BTreeMap<String, Vec<[f64; 2]>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WorldGeography {
    schema_version: u32,
    sources: BTreeMap<String, Source>,
    entries: BTreeMap<String, GeographyEntry>,
    relations: Vec<Relation>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Source {
    title: String,
    url: String,
    basis: SourceBasis,
}

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
enum SourceBasis {
    Official,
    GameTranscript,
    DeveloperInterview,
    Secondary,
    PromotionalScan,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct GeographyEntry {
    mode: PlacementMode,
    sources: Vec<String>,
}

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
enum PlacementMode {
    AnchoredPair,
    Schematic,
    Indexed,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Relation {
    from: String,
    to: String,
    kind: RelationKind,
    continuity: Continuity,
    sources: Vec<String>,
}

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
enum Continuity {
    CoreGames,
    Anime,
}

#[derive(Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
enum RelationKind {
    WestAdjacent,
    Distant,
    EastOf,
    NortheastOf,
    SouthOf,
    AssociatedArea,
    Within,
    EarlierEra,
    Portal,
    Travel,
    Itinerary,
}

fn valid_sources(source_ids: &[String], geography: &WorldGeography) -> bool {
    !source_ids.is_empty()
        && source_ids
            .iter()
            .all(|id| geography.sources.contains_key(id))
}

pub fn compile_overview(
    mut catalog: AtlasCatalog,
    mut layout: WorldLayout,
    geography: &WorldGeography,
) -> Result<Atlas, String> {
    if layout.schema_version != 1 || geography.schema_version != 1 {
        return Err("unsupported layout or geography schema version".into());
    }
    if geography.sources.iter().any(|(id, source)| {
        id.is_empty() || source.title.trim().is_empty() || !source.url.starts_with("https://")
    }) {
        return Err("invalid geography source index".into());
    }
    let mut placements = BTreeMap::new();
    let mut region_ids = HashSet::new();
    for region in &mut catalog.regions {
        if !region_ids.insert(region.id.clone()) {
            return Err(format!("duplicate catalog region: {}", region.id));
        }
        let evidence = geography
            .entries
            .get(&region.id)
            .ok_or_else(|| format!("missing geography review: {}", region.id))?;
        if !valid_sources(&evidence.sources, geography)
            || region.placement.is_some()
            || !region.source.is_empty()
        {
            return Err(format!(
                "invalid geography or duplicate catalog metadata: {}",
                region.id
            ));
        }
        region.source = geography.sources[&evidence.sources[0]].url.clone();
        if let Some(rectangle) = layout.placements.remove(&region.id) {
            if evidence.mode == PlacementMode::Indexed {
                return Err(format!("indexed entry cannot be placed: {}", region.id));
            }
            let rectangle = rectangle.map(f64::from);
            region.placement = Some(rectangle);
            placements.insert(region.id.clone(), rectangle);
        } else if evidence.mode != PlacementMode::Indexed {
            return Err(format!("missing overview placement: {}", region.id));
        }
    }
    if !layout.placements.is_empty()
        || geography
            .entries
            .keys()
            .any(|id| !region_ids.contains(id.as_str()))
    {
        return Err("layout or geography references an unknown region".into());
    }

    let mut relation_ids = HashSet::new();
    let mut anchored = HashSet::new();
    for relation in &geography.relations {
        if relation.from == relation.to
            || !region_ids.contains(relation.from.as_str())
            || !region_ids.contains(relation.to.as_str())
            || !relation_ids.insert((&relation.from, &relation.to, &relation.kind))
            || !valid_sources(&relation.sources, geography)
            || (relation.continuity == Continuity::Anime
                && relation.kind != RelationKind::Itinerary)
        {
            return Err(format!(
                "invalid relation: {} → {}",
                relation.from, relation.to
            ));
        }
        let first = placements.get(relation.from.as_str()).copied();
        let second = placements.get(relation.to.as_str()).copied();
        if relation.kind == RelationKind::WestAdjacent {
            if !relation.sources.iter().any(|id| {
                matches!(
                    geography.sources[id].basis,
                    SourceBasis::Official | SourceBasis::GameTranscript
                )
            }) || !first
                .zip(second)
                .is_some_and(|(west, east)| shared_boundary(west, east).is_some())
            {
                return Err(format!(
                    "expected sourced shared boundary: {} west of {}",
                    relation.from, relation.to
                ));
            }
            anchored.extend([relation.from.as_str(), relation.to.as_str()]);
        } else if let Some((a, b)) = first.zip(second) {
            let [x, y, w, h] = a;
            let [other_x, other_y, other_w, other_h] = b;
            let east = x + w / 2.0 > other_x + other_w / 2.0;
            let north = y + h / 2.0 < other_y + other_h / 2.0;
            let valid = match relation.kind {
                RelationKind::Distant => {
                    x + w < other_x
                        || other_x + other_w < x
                        || y + h < other_y
                        || other_y + other_h < y
                }
                RelationKind::EastOf => east,
                RelationKind::NortheastOf => east && north,
                RelationKind::SouthOf => y + h / 2.0 > other_y + other_h / 2.0,
                _ => true,
            };
            if !valid {
                return Err(format!(
                    "placement contradicts geography: {} → {}",
                    relation.from, relation.to
                ));
            }
        }
    }
    for (id, entry) in &geography.entries {
        if (entry.mode == PlacementMode::AnchoredPair) != anchored.contains(id.as_str()) {
            return Err(format!(
                "anchored placement must belong to a sourced pair: {id}"
            ));
        }
    }

    for relation in geography.relations.iter().filter(|relation| {
        matches!(
            relation.kind,
            RelationKind::AssociatedArea
                | RelationKind::Within
                | RelationKind::EarlierEra
                | RelationKind::Portal
        )
    }) {
        if !catalog.regions.iter().any(|region| {
            region.id == relation.from && region.parent.as_deref() == Some(relation.to.as_str())
        }) {
            return Err(format!(
                "catalog parent contradicts geography: {}",
                relation.from
            ));
        }
    }

    let rectangles: Vec<_> = placements.iter().collect();
    for (i, (first, &[x, y, w, h])) in rectangles.iter().copied().enumerate() {
        for (second, &[bx, by, bw, bh]) in rectangles.iter().skip(i + 1).copied() {
            if x < bx + bw && bx < x + w && y < by + bh && by < y + h {
                return Err(format!(
                    "overlapping overview placements: {first}, {second}"
                ));
            }
        }
    }

    for ridge in &mut catalog.ridges {
        let [west, east] = &ridge.regions;
        let a = placements
            .get(west.as_str())
            .ok_or_else(|| format!("missing ridge region: {west}"))?;
        let b = placements
            .get(east.as_str())
            .ok_or_else(|| format!("missing ridge region: {east}"))?;
        let [x, top, width, height] = shared_boundary(*a, *b)
            .ok_or_else(|| format!("ridge needs a shared boundary: {}", ridge.id))?;
        let points = layout
            .ridges
            .remove(&ridge.id)
            .ok_or_else(|| format!("missing layout ridge: {}", ridge.id))?;
        if !ridge.polygon.is_empty()
            || points
                .iter()
                .any(|[u, v]| !(-1.0..=1.0).contains(u) || !(0.0..=1.0).contains(v))
            || !points.iter().any(|[u, _]| *u < 0.0)
            || !points.iter().any(|[u, _]| *u > 0.0)
        {
            return Err(format!("invalid boundary-relative ridge: {}", ridge.id));
        }
        ridge.polygon = points
            .into_iter()
            .map(|[u, v]| [x + u * width, top + v * height])
            .collect();
    }
    if !layout.ridges.is_empty() {
        return Err("layout references an unknown ridge".into());
    }
    let atlas = Atlas {
        schema_version: catalog.schema_version,
        logical_size: layout.logical_size,
        regions: catalog.regions,
        links: catalog.links,
        ridges: catalog.ridges,
    };
    validate(&atlas)?;
    Ok(atlas)
}

fn shared_boundary([x, y, w, h]: [f64; 4], [bx, by, bw, bh]: [f64; 4]) -> Option<[f64; 4]> {
    // The authored land profiles meet at the same normalized points on a common vertical scale.
    (x + w == bx && y == by && h == bh && w > 0.0 && bw > 0.0 && h > 0.0).then_some([
        bx,
        y,
        w.min(bw),
        h,
    ])
}

#[cfg(test)]
pub(crate) fn bundled_atlas() -> Atlas {
    compile_overview(
        serde_json::from_str(include_str!("../../../data/world/atlas.json")).unwrap(),
        serde_json::from_str(include_str!("../../../data/world/layout.json")).unwrap(),
        &serde_json::from_str(include_str!("../../../data/world/geography.json")).unwrap(),
    )
    .unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moving_the_pair_moves_its_ridge_and_breaking_the_pair_is_rejected() {
        let catalog =
            || serde_json::from_str(include_str!("../../../data/world/atlas.json")).unwrap();
        let geography =
            serde_json::from_str(include_str!("../../../data/world/geography.json")).unwrap();
        let layout = || -> WorldLayout {
            serde_json::from_str(include_str!("../../../data/world/layout.json")).unwrap()
        };
        let atlas = compile_overview(catalog(), layout(), &geography).unwrap();
        let mut moved = layout();
        for id in ["johto", "kanto"] {
            moved.placements.get_mut(id).unwrap()[0] -= 20;
        }
        let shifted = compile_overview(catalog(), moved, &geography).unwrap();
        for (before, after) in atlas.ridges[0]
            .polygon
            .iter()
            .zip(&shifted.ridges[0].polygon)
        {
            assert_eq!([before[0] - 20.0, before[1]], *after);
        }
        let mut split = layout();
        split.placements.get_mut("johto").unwrap()[0] -= 10;
        assert!(compile_overview(catalog(), split, &geography)
            .unwrap_err()
            .contains("shared boundary"));
        let mut touching = layout();
        touching
            .placements
            .insert("unova".into(), [744, 375, 206, 182]);
        assert!(compile_overview(catalog(), touching, &geography)
            .unwrap_err()
            .contains("contradicts geography: unova → johto"));
    }

    #[test]
    fn evidence_and_unknown_placement_ids_are_rejected() {
        let catalog =
            || serde_json::from_str(include_str!("../../../data/world/atlas.json")).unwrap();
        let layout = || {
            serde_json::from_str::<WorldLayout>(include_str!("../../../data/world/layout.json"))
                .unwrap()
        };
        let mut geography: WorldGeography =
            serde_json::from_str(include_str!("../../../data/world/geography.json")).unwrap();
        let mut invalid = layout();
        invalid.placements.insert("kitakami".into(), [0, 0, 20, 20]);
        assert!(compile_overview(catalog(), invalid, &geography)
            .unwrap_err()
            .contains("indexed entry"));
        geography
            .entries
            .get_mut("hoenn")
            .unwrap()
            .sources
            .push("missing".into());
        assert!(compile_overview(catalog(), layout(), &geography).is_err());
    }
}
