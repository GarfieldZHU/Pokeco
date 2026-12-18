//! Dedicated Rust & Wasm engine for the Pokéco Vector Map Editor.
//!
//! Compiled into its own `pokeco_editor.wasm` module and loaded ONLY by the editor UI,
//! keeping the online world map's `world.wasm` completely isolated and zero-dependency.

#[cfg(not(target_arch = "wasm32"))]
pub mod merge;

use std::cell::RefCell;

use pokeco_core::geometry::Point;
use pokeco_core::override_model::{
    apply_map_override, check_building_placement, terrain_at_cell, validate_override,
    AppliedMapState, MapOverrideV1, PlacementCheckResult, PlacementQuery, RegionalSheet,
    TownExterior,
};
use pokeco_core::wasm::{alloc_bytes, dealloc_bytes, read_utf8};
use serde::Deserialize;

#[derive(Debug, Clone)]
pub struct EditorSession {
    pub sheet_id: String,
    pub base_sheet: RegionalSheet,
    pub base_towns: Vec<TownExterior>,
    pub state: AppliedMapState,
}

impl EditorSession {
    pub fn load(
        sheet_id: String,
        base_sheet: RegionalSheet,
        base_towns: Vec<TownExterior>,
        override_data: Option<MapOverrideV1>,
    ) -> Result<Self, String> {
        let initial = override_data.unwrap_or(MapOverrideV1 {
            schema_version: 1,
            sheet_id: sheet_id.clone(),
            updated_at: None,
            building_types: Some(Vec::new()),
            places: Some(Vec::new()),
            routes: Some(Vec::new()),
            buildings: Some(Vec::new()),
        });
        let state = apply_map_override(&sheet_id, &base_sheet, &base_towns, &initial)?;
        Ok(Self {
            sheet_id,
            base_sheet,
            base_towns,
            state,
        })
    }

    pub fn apply(&mut self, override_data: &MapOverrideV1) -> Result<&AppliedMapState, String> {
        self.state = apply_map_override(
            &self.sheet_id,
            &self.base_sheet,
            &self.base_towns,
            override_data,
        )?;
        Ok(&self.state)
    }

    pub fn terrain_at(&self, col: i32, row: i32) -> &str {
        terrain_at_cell(&self.state.sheet, col, row)
    }

    pub fn check_placement(&self, req: &PlacementRequest) -> PlacementCheckResult {
        check_building_placement(
            &self.state.sheet,
            &self.state.buildings,
            &PlacementQuery {
                candidate_id: req.id.as_deref(),
                center: req.center,
                size: req.size,
                allowed_terrains: req.allowed_terrains.as_deref(),
                enabled: req.enabled.unwrap_or(true),
                ignore_id: req.ignore_id.as_deref(),
            },
        )
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadSessionRequest {
    pub sheet_id: String,
    pub sheet: RegionalSheet,
    pub towns: Vec<TownExterior>,
    #[serde(rename = "override")]
    pub override_data: Option<MapOverrideV1>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlacementRequest {
    pub id: Option<String>,
    pub center: Point,
    pub size: Point,
    pub allowed_terrains: Option<Vec<String>>,
    pub enabled: Option<bool>,
    pub ignore_id: Option<String>,
}

thread_local! {
    static SESSION: RefCell<Option<EditorSession>> = const { RefCell::new(None) };
    static RESULT_BUF: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn write_result(bytes: Vec<u8>) {
    RESULT_BUF.with_borrow_mut(|buf| *buf = bytes);
}

fn write_error(msg: impl Into<String>) -> i32 {
    write_result(msg.into().into_bytes());
    0
}

#[no_mangle]
extern "C" fn editor_alloc(len: usize) -> *mut u8 {
    alloc_bytes(len)
}

#[no_mangle]
unsafe extern "C" fn editor_dealloc(ptr: *mut u8, len: usize) {
    dealloc_bytes(ptr, len)
}

#[no_mangle]
extern "C" fn editor_result_ptr() -> *const u8 {
    RESULT_BUF.with_borrow(|buf| buf.as_ptr())
}

#[no_mangle]
extern "C" fn editor_result_len() -> usize {
    RESULT_BUF.with_borrow(Vec::len)
}

#[no_mangle]
unsafe extern "C" fn editor_load_session(ptr: *const u8, len: usize) -> i32 {
    let text = match read_utf8(ptr, len) {
        Ok(s) => s,
        Err(e) => return write_error(e),
    };
    let req: LoadSessionRequest = match serde_json::from_str(text) {
        Ok(v) => v,
        Err(e) => return write_error(format!("invalid load request: {e}")),
    };
    match EditorSession::load(req.sheet_id, req.sheet, req.towns, req.override_data) {
        Ok(session) => {
            let json = match serde_json::to_vec(&session.state) {
                Ok(v) => v,
                Err(e) => return write_error(format!("serialize failed: {e}")),
            };
            SESSION.with_borrow_mut(|slot| *slot = Some(session));
            write_result(json);
            1
        }
        Err(e) => write_error(e),
    }
}

#[no_mangle]
unsafe extern "C" fn editor_apply_override(ptr: *const u8, len: usize) -> i32 {
    let text = match read_utf8(ptr, len) {
        Ok(s) => s,
        Err(e) => return write_error(e),
    };
    let patch: MapOverrideV1 = match serde_json::from_str(text) {
        Ok(v) => v,
        Err(e) => return write_error(format!("invalid MapOverrideV1: {e}")),
    };
    SESSION.with_borrow_mut(|slot| {
        let Some(session) = slot.as_mut() else {
            return write_error("no editor session loaded");
        };
        match session.apply(&patch) {
            Ok(state) => match serde_json::to_vec(state) {
                Ok(json) => {
                    write_result(json);
                    1
                }
                Err(e) => write_error(format!("serialize failed: {e}")),
            },
            Err(e) => write_error(e),
        }
    })
}

#[no_mangle]
unsafe extern "C" fn editor_check_placement(ptr: *const u8, len: usize) -> i32 {
    let text = match read_utf8(ptr, len) {
        Ok(s) => s,
        Err(e) => return write_error(e),
    };
    let req: PlacementRequest = match serde_json::from_str(text) {
        Ok(v) => v,
        Err(e) => return write_error(format!("invalid PlacementRequest: {e}")),
    };
    SESSION.with_borrow(|slot| {
        let Some(session) = slot.as_ref() else {
            return write_error("no editor session loaded");
        };
        let result = session.check_placement(&req);
        match serde_json::to_vec(&result) {
            Ok(json) => {
                write_result(json);
                1
            }
            Err(e) => write_error(format!("serialize failed: {e}")),
        }
    })
}

#[no_mangle]
extern "C" fn editor_terrain_at(col: i32, row: i32) -> i32 {
    SESSION.with_borrow(|slot| {
        let Some(session) = slot.as_ref() else {
            return write_error("no editor session loaded");
        };
        let terrain = session.terrain_at(col, row).as_bytes().to_vec();
        write_result(terrain);
        1
    })
}

#[no_mangle]
unsafe extern "C" fn editor_validate_override(ptr: *const u8, len: usize) -> i32 {
    let Ok(text) = read_utf8(ptr, len) else {
        return 0;
    };
    let Ok(patch) = serde_json::from_str::<MapOverrideV1>(text) else {
        return 0;
    };
    i32::from(validate_override(&patch))
}

#[cfg(test)]
mod tests {
    use super::*;
    use pokeco_core::override_model::{
        AtlasNames, BuildingOverride, BuildingTypeDef, CellCollisionStatus, PlaceOverride,
        RegionalLayer, RegionalPlace, RegionalSegment, RouteOverride, TownBuildingEntry,
    };

    #[test]
    fn editor_session_preserves_base_and_applies_override_and_collision() {
        let sheet = RegionalSheet {
            edition: "Test".to_string(),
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
                points: vec![[6.0, 6.0], [12.0, 6.0]],
                offshore_only: None,
            }],
            dive_points: vec![],
        };
        let towns = vec![TownExterior {
            sheet_id: "golden".to_string(),
            town_id: "johto/new-bark-town".to_string(),
            center: [6.0, 6.0],
            world: [100.0, 100.0],
            cell: 1.0,
            paths: vec![],
            buildings: vec![TownBuildingEntry {
                id: "johto/elm-lab".to_string(),
                kind: "lab".to_string(),
                center: [1.0, 0.0],
                size: [2.0, 2.0],
                source: "golden".to_string(),
                names: AtlasNames {
                    zh: "空木研究所".to_string(),
                    en: "Elm's Lab".to_string(),
                    ja: None,
                },
            }],
        }];

        let mut session = EditorSession::load("golden".to_string(), sheet, towns, None).unwrap();
        assert_eq!(session.terrain_at(12, 12), "water");

        let patch = MapOverrideV1 {
            schema_version: 1,
            sheet_id: "golden".to_string(),
            updated_at: None,
            building_types: Some(vec![BuildingTypeDef {
                id: "marina".to_string(),
                names: AtlasNames {
                    zh: "水上码头".to_string(),
                    en: "Marina".to_string(),
                    ja: None,
                },
                default_size: [3.0, 2.0],
                default_color: "#3f8ea8".to_string(),
                roof_kind: Some("lab".to_string()),
                allowed_terrains: Some(vec!["water".to_string(), "land".to_string()]),
            }]),
            places: Some(vec![PlaceOverride {
                op: "move".to_string(),
                id: "johto/new-bark-town".to_string(),
                cell: Some([7.0, 6.0]),
                kind: None,
                names: None,
            }]),
            routes: Some(vec![RouteOverride {
                op: "update".to_string(),
                id: "johto/route-29".to_string(),
                segment_index: Some(0),
                mode: Some("bike".to_string()),
                points: None,
            }]),
            buildings: Some(vec![BuildingOverride {
                op: "move".to_string(),
                id: "johto/elm-lab".to_string(),
                town_id: None,
                category: None,
                names: None,
                center: Some([8.0, 6.0]),
                size: None,
                roof_color: None,
            }]),
        };

        let merged = session.apply(&patch).unwrap();
        assert_eq!(merged.sheet.places[0].cell, [7.0, 6.0]);
        assert_eq!(merged.sheet.segments[0].mode, "bike");
        assert_eq!(merged.buildings[0].center, [8.0, 6.0]);
        // Base sheet remains untouched!
        assert_eq!(session.base_sheet.places[0].cell, [6.0, 6.0]);

        let blocked = session.check_placement(&PlacementRequest {
            id: None,
            center: [12.0, 12.0],
            size: [2.0, 2.0],
            allowed_terrains: None,
            enabled: Some(true),
            ignore_id: None,
        });
        assert!(!blocked.valid);
        assert!(blocked
            .cells
            .iter()
            .all(|c| c.status == CellCollisionStatus::Terrain));
    }
}
