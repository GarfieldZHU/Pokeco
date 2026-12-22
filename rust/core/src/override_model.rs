//! Canonical vector map data structures, Red-Alert-style footprint collision engine,
//! and non-destructive `MapOverrideV1` merger shared by `pokeco-world` and `pokeco-editor`.

use std::collections::{BTreeSet, HashMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::geometry::{building_footprint_cells, point_in_polygon, Point};

pub const DEFAULT_BUILDABLE_TERRAINS: &[&str] = &[
    "land", "city", "sand", "foothill", "marsh", "basin", "forest",
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AtlasNames {
    pub zh: String,
    pub en: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ja: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RegionalLayer {
    pub terrain: String,
    pub polygon: Vec<Point>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RegionalPlace {
    pub id: String,
    pub name: String,
    pub en: String,
    pub kind: String,
    pub cell: Point,
    #[serde(default)]
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub overview: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RegionalSegment {
    pub feature: String,
    pub mode: String,
    pub points: Vec<Point>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub offshore_only: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RegionalSheet {
    pub size: Point,
    pub chunk_size: u32,
    pub regions: Vec<String>,
    pub edition: String,
    pub layers: Vec<RegionalLayer>,
    pub places: Vec<RegionalPlace>,
    pub segments: Vec<RegionalSegment>,
    #[serde(default)]
    pub dive_points: Vec<Point>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TownBuildingEntry {
    pub id: String,
    pub kind: String,
    pub center: Point,
    pub size: Point,
    pub source: String,
    pub names: AtlasNames,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TownExterior {
    pub sheet_id: String,
    pub town_id: String,
    pub center: Point,
    pub world: Point,
    pub cell: f64,
    #[serde(default)]
    pub paths: Vec<Vec<Point>>,
    #[serde(default)]
    pub buildings: Vec<TownBuildingEntry>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildingTypeDef {
    pub id: String,
    pub names: AtlasNames,
    pub default_size: Point,
    pub default_color: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub roof_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub allowed_terrains: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlaceOverride {
    pub op: String,
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cell: Option<Point>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub names: Option<AtlasNames>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteOverride {
    pub op: String,
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub segment_index: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub points: Option<Vec<Point>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildingOverride {
    pub op: String,
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub town_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub names: Option<AtlasNames>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub center: Option<Point>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<Point>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub roof_color: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MapOverrideV1 {
    pub schema_version: u32,
    pub sheet_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub building_types: Option<Vec<BuildingTypeDef>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub places: Option<Vec<PlaceOverride>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub routes: Option<Vec<RouteOverride>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub buildings: Option<Vec<BuildingOverride>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorBuilding {
    pub id: String,
    pub sheet_id: String,
    pub town_id: String,
    pub category: String,
    pub kind: String,
    pub names: AtlasNames,
    pub center: Point,
    pub size: Point,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub roof_color: Option<String>,
    pub source: String,
    pub built_in: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CellCollisionStatus {
    Ok,
    Terrain,
    Building,
    Bounds,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FootprintCellCheck {
    pub x: i32,
    pub y: i32,
    pub terrain: String,
    pub status: CellCollisionStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blocker: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlacementCheckResult {
    pub valid: bool,
    pub cells: Vec<FootprintCellCheck>,
    pub reasons: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppliedMapState {
    pub sheet: RegionalSheet,
    pub towns: Vec<TownExterior>,
    pub buildings: Vec<EditorBuilding>,
    pub building_types: Vec<BuildingTypeDef>,
}

pub fn builtin_building_types() -> Vec<BuildingTypeDef> {
    let entries: &[(&str, &str, &str, &str, Point, &str, &str)] = &[
        (
            "house",
            "民宅",
            "House",
            "民家",
            [3.0, 3.0],
            "#aa634c",
            "house",
        ),
        (
            "lab",
            "研究所",
            "Laboratory",
            "研究所",
            [5.0, 4.0],
            "#327673",
            "lab",
        ),
        (
            "center",
            "宝可梦中心",
            "Pokémon Center",
            "ポケモンセンター",
            [4.0, 3.0],
            "#bd5e64",
            "center",
        ),
        (
            "shop",
            "友好商店",
            "Poké Mart",
            "フレンドリィショップ",
            [4.0, 3.0],
            "#496d97",
            "shop",
        ),
        ("gym", "道馆", "Gym", "ジム", [5.0, 4.0], "#96775c", "gym"),
        (
            "department-store",
            "百货大楼",
            "Department Store",
            "デパート",
            [6.0, 5.0],
            "#507294",
            "shop",
        ),
        ("tower", "高塔", "Tower", "塔", [4.0, 4.0], "#8d6c53", "lab"),
        (
            "station",
            "车站",
            "Station",
            "駅",
            [5.0, 3.0],
            "#465d78",
            "lab",
        ),
        (
            "gate",
            "关口",
            "Gatehouse",
            "ゲート",
            [4.0, 3.0],
            "#7a6855",
            "gym",
        ),
        (
            "cave-entrance",
            "洞口",
            "Cave Entrance",
            "洞窟の入口",
            [3.0, 3.0],
            "#5c4b44",
            "gym",
        ),
        (
            "cemetery",
            "墓园",
            "Cemetery",
            "霊園",
            [5.0, 4.0],
            "#665b6e",
            "lab",
        ),
        (
            "other",
            "其他建筑",
            "Other",
            "その他",
            [3.0, 3.0],
            "#7e7366",
            "house",
        ),
    ];
    entries
        .iter()
        .map(|&(id, zh, en, ja, size, color, roof)| BuildingTypeDef {
            id: id.to_string(),
            names: AtlasNames {
                zh: zh.to_string(),
                en: en.to_string(),
                ja: Some(ja.to_string()),
            },
            default_size: size,
            default_color: color.to_string(),
            roof_kind: Some(roof.to_string()),
            allowed_terrains: None,
        })
        .collect()
}

pub fn validate_override(override_data: &MapOverrideV1) -> bool {
    override_data.schema_version == 1
        && !override_data.sheet_id.is_empty()
        && override_data
            .sheet_id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

pub fn terrain_at_cell(sheet: &RegionalSheet, col: i32, row: i32) -> &str {
    if col < 0 || row < 0 || (col as f64) >= sheet.size[0] || (row as f64) >= sheet.size[1] {
        return "out_of_bounds";
    }
    let cx = col as f64 + 0.5;
    let cy = row as f64 + 0.5;
    for layer in sheet.layers.iter().rev() {
        if point_in_polygon(&layer.polygon, cx, cy) {
            return &layer.terrain;
        }
    }
    "ocean"
}

pub struct PlacementQuery<'a> {
    pub candidate_id: Option<&'a str>,
    pub center: Point,
    pub size: Point,
    pub allowed_terrains: Option<&'a [String]>,
    pub enabled: bool,
    pub ignore_id: Option<&'a str>,
}

pub fn check_building_placement(
    sheet: &RegionalSheet,
    existing: &[EditorBuilding],
    query: &PlacementQuery<'_>,
) -> PlacementCheckResult {
    let allowed: HashSet<&str> = match query.allowed_terrains {
        Some(list) if !list.is_empty() => list.iter().map(String::as_str).collect(),
        _ => DEFAULT_BUILDABLE_TERRAINS.iter().copied().collect(),
    };
    let footprint = building_footprint_cells(query.center, query.size);
    let mut reasons = BTreeSet::<String>::new();
    let mut cells = Vec::with_capacity(footprint.len());

    for [x, y] in footprint {
        let terrain = terrain_at_cell(sheet, x, y).to_string();
        if terrain == "out_of_bounds" {
            cells.push(FootprintCellCheck {
                x,
                y,
                terrain,
                status: CellCollisionStatus::Bounds,
                blocker: Some("sheet-bounds".to_string()),
            });
            reasons.insert("Out of sheet bounds".to_string());
            continue;
        }

        let fx = x as f64;
        let fy = y as f64;
        let overlap = existing.iter().find(|other| {
            if query.ignore_id == Some(other.id.as_str())
                || query.candidate_id == Some(other.id.as_str())
            {
                return false;
            }
            let [ox, oy] = other.center;
            let [ow, oh] = other.size;
            fx + 1.0 > ox - ow / 2.0
                && fx < ox + ow / 2.0
                && fy + 1.0 > oy - oh / 2.0
                && fy < oy + oh / 2.0
        });
        if let Some(other) = overlap {
            cells.push(FootprintCellCheck {
                x,
                y,
                terrain,
                status: CellCollisionStatus::Building,
                blocker: Some(other.id.clone()),
            });
            reasons.insert(format!("Overlaps building {}", other.id));
            continue;
        }

        if !allowed.contains(terrain.as_str()) {
            reasons.insert(format!("Unbuildable terrain: {terrain}"));
            cells.push(FootprintCellCheck {
                x,
                y,
                blocker: Some(terrain.clone()),
                terrain,
                status: CellCollisionStatus::Terrain,
            });
            continue;
        }

        cells.push(FootprintCellCheck {
            x,
            y,
            terrain,
            status: CellCollisionStatus::Ok,
            blocker: None,
        });
    }

    let valid = !query.enabled || cells.iter().all(|c| c.status == CellCollisionStatus::Ok);
    PlacementCheckResult {
        valid,
        cells,
        reasons: reasons.into_iter().collect(),
    }
}

pub fn extract_editor_buildings(sheet_id: &str, towns: &[TownExterior]) -> Vec<EditorBuilding> {
    let mut result = Vec::new();
    for town in towns {
        if town.sheet_id != sheet_id {
            continue;
        }
        for b in &town.buildings {
            result.push(EditorBuilding {
                id: b.id.clone(),
                sheet_id: town.sheet_id.clone(),
                town_id: town.town_id.clone(),
                category: b.kind.clone(),
                kind: b.kind.clone(),
                names: b.names.clone(),
                center: [town.center[0] + b.center[0], town.center[1] + b.center[1]],
                size: b.size,
                roof_color: None,
                source: b.source.clone(),
                built_in: true,
            });
        }
    }
    result
}

fn validate_route_points(size: Point, id: &str, points: &[Point]) -> Result<(), String> {
    if points.len() < 2 {
        return Err(format!("route requires at least 2 points: {id}"));
    }
    for &[x, y] in points {
        if !x.is_finite()
            || !y.is_finite()
            || x.fract() != 0.0
            || y.fract() != 0.0
            || x < 0.0
            || y < 0.0
            || x >= size[0]
            || y >= size[1]
        {
            return Err(format!(
                "route `{id}` point [{x}, {y}] must be an integer cell inside [0, {}) x [0, {})",
                size[0], size[1]
            ));
        }
    }
    for pair in points.windows(2) {
        let [ax, ay] = pair[0];
        let [bx, by] = pair[1];
        if (ax == bx) == (ay == by) {
            return Err(format!(
                "route `{id}` segment [{ax}, {ay}] -> [{bx}, {by}] must be strictly horizontal or vertical"
            ));
        }
    }
    Ok(())
}

pub fn apply_map_override(
    sheet_id: &str,
    sheet: &RegionalSheet,
    towns: &[TownExterior],
    override_data: &MapOverrideV1,
) -> Result<AppliedMapState, String> {
    if !validate_override(override_data) {
        return Err("Invalid MapOverrideV1 payload".to_string());
    }
    if override_data.sheet_id != sheet_id {
        return Err(format!(
            "Override sheetId \"{}\" does not match \"{}\"",
            override_data.sheet_id, sheet_id
        ));
    }

    // Merge extensible building type catalog (preserving deterministic order)
    let mut building_types = builtin_building_types();
    let mut type_index: HashMap<String, usize> = building_types
        .iter()
        .enumerate()
        .map(|(i, t)| (t.id.clone(), i))
        .collect();
    if let Some(custom_types) = &override_data.building_types {
        for custom in custom_types {
            if custom.id.is_empty() || custom.names.zh.is_empty() || custom.names.en.is_empty() {
                continue;
            }
            if let Some(&idx) = type_index.get(&custom.id) {
                building_types[idx] = custom.clone();
            } else {
                type_index.insert(custom.id.clone(), building_types.len());
                building_types.push(custom.clone());
            }
        }
    }

    // 1. Places (immutable copy with strict validation)
    let mut places = sheet.places.clone();
    if let Some(place_patches) = &override_data.places {
        for patch in place_patches {
            match patch.op.as_str() {
                "remove" => {
                    let before = places.len();
                    places.retain(|p| p.id != patch.id);
                    if places.len() == before {
                        return Err(format!("place remove target not found: {}", patch.id));
                    }
                }
                "move" => {
                    let Some(target) = places.iter_mut().find(|p| p.id == patch.id) else {
                        return Err(format!("place move target not found: {}", patch.id));
                    };
                    if let Some(cell) = patch.cell {
                        target.cell = cell;
                    }
                    if let Some(kind) = &patch.kind {
                        target.kind = kind.clone();
                    }
                    if let Some(names) = &patch.names {
                        target.name = names.zh.clone();
                        target.en = names.en.clone();
                    }
                }
                "add" => {
                    let (Some(cell), Some(names)) = (patch.cell, &patch.names) else {
                        return Err(format!(
                            "place add requires both `cell` and `names`: {}",
                            patch.id
                        ));
                    };
                    places.retain(|p| p.id != patch.id);
                    places.push(RegionalPlace {
                        id: patch.id.clone(),
                        kind: patch.kind.clone().unwrap_or_else(|| "landmark".to_string()),
                        name: names.zh.clone(),
                        en: names.en.clone(),
                        cell,
                        url: String::new(),
                        overview: None,
                    });
                }
                other => {
                    return Err(format!(
                        "unknown place override op `{other}` for {}",
                        patch.id
                    ));
                }
            }
        }
    }

    // 2. Routes / segments (immutable copy; match by feature ID and verify segmentIndex)
    let mut segments = sheet.segments.clone();
    if let Some(route_patches) = &override_data.routes {
        for patch in route_patches {
            match patch.op.as_str() {
                "remove" | "update" => {
                    let idx = if let Some(i) = patch.segment_index {
                        match segments.get(i) {
                            Some(seg) if seg.feature == patch.id => i,
                            Some(seg) => {
                                return Err(format!(
                                    "route {} segmentIndex {i} points to `{}` instead of `{}`",
                                    patch.op, seg.feature, patch.id
                                ));
                            }
                            None => {
                                return Err(format!(
                                    "route {} segmentIndex {i} out of bounds for `{}`",
                                    patch.op, patch.id
                                ));
                            }
                        }
                    } else {
                        segments
                            .iter()
                            .position(|seg| seg.feature == patch.id)
                            .ok_or_else(|| {
                                format!("route {} target not found: {}", patch.op, patch.id)
                            })?
                    };
                    if patch.op == "remove" {
                        segments.remove(idx);
                    } else {
                        let seg = &mut segments[idx];
                        if let Some(mode) = &patch.mode {
                            seg.mode = mode.clone();
                        }
                        if let Some(points) = &patch.points {
                            validate_route_points(sheet.size, &patch.id, points)?;
                            seg.points = points.clone();
                        }
                    }
                }
                "add" => {
                    let (Some(mode), Some(points)) = (&patch.mode, &patch.points) else {
                        return Err(format!(
                            "route add requires `mode` and `points`: {}",
                            patch.id
                        ));
                    };
                    validate_route_points(sheet.size, &patch.id, points)?;
                    segments.push(RegionalSegment {
                        feature: patch.id.clone(),
                        mode: mode.clone(),
                        points: points.clone(),
                        offshore_only: None,
                    });
                }
                other => {
                    return Err(format!(
                        "unknown route override op `{other}` for {}",
                        patch.id
                    ));
                }
            }
        }
    }

    // 3. Buildings (immutable copy with strict validation)
    let mut buildings = extract_editor_buildings(sheet_id, towns);
    if let Some(building_patches) = &override_data.buildings {
        for patch in building_patches {
            match patch.op.as_str() {
                "remove" => {
                    let before = buildings.len();
                    buildings.retain(|b| b.id != patch.id);
                    if buildings.len() == before {
                        return Err(format!("building remove target not found: {}", patch.id));
                    }
                }
                "move" | "update" => {
                    let Some(b) = buildings.iter_mut().find(|b| b.id == patch.id) else {
                        return Err(format!(
                            "building {} target not found: {}",
                            patch.op, patch.id
                        ));
                    };
                    if let Some(cat) = &patch.category {
                        b.category = cat.clone();
                        if let Some(&idx) = type_index.get(cat) {
                            if let Some(rk) = &building_types[idx].roof_kind {
                                b.kind = rk.clone();
                            }
                        }
                    }
                    if let Some(names) = &patch.names {
                        b.names = names.clone();
                    }
                    if let Some(center) = patch.center {
                        b.center = center;
                    }
                    if let Some(size) = patch.size {
                        b.size = size;
                    }
                    if let Some(color) = &patch.roof_color {
                        b.roof_color = Some(color.clone());
                    }
                }
                "add" => {
                    let (Some(center), Some(size), Some(names)) =
                        (patch.center, patch.size, &patch.names)
                    else {
                        return Err(format!(
                            "building add requires `center`, `size`, and `names`: {}",
                            patch.id
                        ));
                    };
                    let custom_town_id = format!("{sheet_id}/custom");
                    let town_id = patch
                        .town_id
                        .clone()
                        .unwrap_or_else(|| custom_town_id.clone());
                    if town_id != custom_town_id
                        && !towns
                            .iter()
                            .any(|t| t.sheet_id == sheet_id && t.town_id == town_id)
                    {
                        return Err(format!(
                            "building add target townId not found on sheet `{sheet_id}`: {town_id}"
                        ));
                    }
                    let category = patch
                        .category
                        .clone()
                        .unwrap_or_else(|| "house".to_string());
                    let roof_kind = type_index
                        .get(&category)
                        .and_then(|&idx| building_types[idx].roof_kind.clone())
                        .unwrap_or_else(|| "house".to_string());
                    buildings.retain(|b| b.id != patch.id);
                    buildings.push(EditorBuilding {
                        id: patch.id.clone(),
                        sheet_id: sheet_id.to_string(),
                        town_id,
                        category,
                        kind: roof_kind,
                        names: names.clone(),
                        center,
                        size,
                        roof_color: patch.roof_color.clone(),
                        source: "override".to_string(),
                        built_in: false,
                    });
                }
                other => {
                    return Err(format!(
                        "unknown building override op `{other}` for {}",
                        patch.id
                    ));
                }
            }
        }
    }

    // Rebuild updated TownExterior array without mutating input, synthesizing a container
    // for `<sheet_id>/custom` when custom buildings are placed outside existing towns.
    let mut updated_towns: Vec<TownExterior> = towns
        .iter()
        .map(|town| {
            if town.sheet_id != sheet_id {
                return town.clone();
            }
            let town_buildings = buildings
                .iter()
                .filter(|b| b.town_id == town.town_id)
                .map(|b| TownBuildingEntry {
                    id: b.id.clone(),
                    kind: b.kind.clone(),
                    center: [b.center[0] - town.center[0], b.center[1] - town.center[1]],
                    size: b.size,
                    source: b.source.clone(),
                    names: b.names.clone(),
                })
                .collect();
            TownExterior {
                buildings: town_buildings,
                ..town.clone()
            }
        })
        .collect();

    let custom_town_id = format!("{sheet_id}/custom");
    let has_custom_container = updated_towns
        .iter()
        .any(|t| t.sheet_id == sheet_id && t.town_id == custom_town_id);
    if !has_custom_container {
        let custom_buildings: Vec<&EditorBuilding> = buildings
            .iter()
            .filter(|b| b.town_id == custom_town_id)
            .collect();
        if !custom_buildings.is_empty() {
            let anchor = custom_buildings[0].center;
            updated_towns.push(TownExterior {
                sheet_id: sheet_id.to_string(),
                town_id: custom_town_id,
                center: anchor,
                world: [0.0, 0.0],
                cell: 1.0,
                paths: Vec::new(),
                buildings: custom_buildings
                    .into_iter()
                    .map(|b| TownBuildingEntry {
                        id: b.id.clone(),
                        kind: b.kind.clone(),
                        center: [b.center[0] - anchor[0], b.center[1] - anchor[1]],
                        size: b.size,
                        source: b.source.clone(),
                        names: b.names.clone(),
                    })
                    .collect(),
            });
        }
    }

    let next_sheet = RegionalSheet {
        places,
        segments,
        ..sheet.clone()
    };

    Ok(AppliedMapState {
        sheet: next_sheet,
        towns: updated_towns,
        buildings,
        building_types,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_sheet() -> RegionalSheet {
        RegionalSheet {
            edition: "Golden Parity Edition".to_string(),
            regions: vec!["johto".to_string()],
            size: [24.0, 24.0],
            chunk_size: 16,
            layers: vec![
                RegionalLayer {
                    terrain: "land".to_string(),
                    polygon: vec![[2.0, 2.0], [22.0, 2.0], [22.0, 22.0], [2.0, 22.0]],
                },
                RegionalLayer {
                    terrain: "water".to_string(),
                    polygon: vec![[10.0, 10.0], [16.0, 10.0], [16.0, 16.0], [10.0, 16.0]],
                },
                RegionalLayer {
                    terrain: "mountain".to_string(),
                    polygon: vec![[3.0, 14.0], [7.0, 14.0], [7.0, 18.0], [3.0, 18.0]],
                },
                RegionalLayer {
                    terrain: "city".to_string(),
                    polygon: vec![[4.0, 4.0], [9.0, 4.0], [9.0, 8.0], [4.0, 8.0]],
                },
            ],
            places: vec![RegionalPlace {
                id: "johto/new-bark-town".to_string(),
                kind: "settlement".to_string(),
                name: "若叶镇".to_string(),
                en: "New Bark Town".to_string(),
                cell: [6.0, 6.0],
                url: String::new(),
                overview: None,
            }],
            segments: vec![RegionalSegment {
                feature: "johto/route-29".to_string(),
                mode: "walk".to_string(),
                points: vec![[6.0, 6.0], [12.0, 6.0], [18.0, 6.0]],
                offshore_only: None,
            }],
            dive_points: vec![],
        }
    }

    #[test]
    fn red_alert_collision_checks_match_golden_rules() {
        let sheet = sample_sheet();
        let existing = vec![EditorBuilding {
            id: "johto/elm-lab".to_string(),
            sheet_id: "golden".to_string(),
            town_id: "johto/new-bark-town".to_string(),
            category: "lab".to_string(),
            kind: "lab".to_string(),
            names: AtlasNames {
                zh: "空木研究所".to_string(),
                en: "Elm's Lab".to_string(),
                ja: None,
            },
            center: [7.0, 6.0],
            size: [2.0, 2.0],
            roof_color: None,
            source: "golden".to_string(),
            built_in: true,
        }];

        assert_eq!(terrain_at_cell(&sheet, 0, 0), "ocean");
        assert_eq!(terrain_at_cell(&sheet, -1, 0), "out_of_bounds");
        assert_eq!(terrain_at_cell(&sheet, 6, 6), "city");
        assert_eq!(terrain_at_cell(&sheet, 12, 12), "water");
        assert_eq!(terrain_at_cell(&sheet, 5, 16), "mountain");

        assert!(!DEFAULT_BUILDABLE_TERRAINS.contains(&"waterfall"));
        let ok = check_building_placement(
            &sheet,
            &existing,
            &PlacementQuery {
                candidate_id: None,
                center: [18.0, 8.0],
                size: [2.0, 2.0],
                allowed_terrains: None,
                enabled: true,
                ignore_id: None,
            },
        );
        assert!(ok.valid);
        assert_eq!(ok.cells.len(), 4);

        let water = check_building_placement(
            &sheet,
            &existing,
            &PlacementQuery {
                candidate_id: None,
                center: [12.0, 12.0],
                size: [2.0, 2.0],
                allowed_terrains: None,
                enabled: true,
                ignore_id: None,
            },
        );
        assert!(!water.valid);
        assert!(water
            .cells
            .iter()
            .all(|c| c.status == CellCollisionStatus::Terrain));

        let overlap = check_building_placement(
            &sheet,
            &existing,
            &PlacementQuery {
                candidate_id: None,
                center: [7.5, 6.0],
                size: [2.0, 2.0],
                allowed_terrains: None,
                enabled: true,
                ignore_id: None,
            },
        );
        assert!(!overlap.valid);
        assert!(overlap
            .cells
            .iter()
            .any(|c| c.status == CellCollisionStatus::Building));

        let free = check_building_placement(
            &sheet,
            &existing,
            &PlacementQuery {
                candidate_id: None,
                center: [12.0, 12.0],
                size: [2.0, 2.0],
                allowed_terrains: None,
                enabled: false,
                ignore_id: None,
            },
        );
        assert!(free.valid);

        let allow_water = vec!["water".to_string(), "land".to_string()];
        let marina = check_building_placement(
            &sheet,
            &existing,
            &PlacementQuery {
                candidate_id: None,
                center: [12.0, 12.0],
                size: [2.0, 2.0],
                allowed_terrains: Some(&allow_water),
                enabled: true,
                ignore_id: None,
            },
        );
        assert!(marina.valid);
    }
}
