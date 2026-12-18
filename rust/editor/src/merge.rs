//! Maintainer merge-back helper: promotes a verified `MapOverrideV1` file into
//! canonical `data/world/regional-layouts/<sheetId>.json` and `data/world/town-buildings.json`.

use std::fs;
use std::path::Path;

use pokeco_core::override_model::{validate_override, MapOverrideV1};
use serde_json::{json, Value};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MergeReport {
    pub sheet_id: String,
    pub summary: Vec<String>,
    pub layout_changed: bool,
    pub buildings_changed: bool,
}

fn round_2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

/// Applies a verified `MapOverrideV1` JSON file to `world_dir` (dry-run when `write == false`).
pub fn apply_override_to_world_dir(
    override_path: &Path,
    world_dir: &Path,
    write: bool,
) -> Result<MergeReport, String> {
    let raw = fs::read_to_string(override_path)
        .map_err(|e| format!("failed to read {}: {e}", override_path.display()))?;
    let override_data: MapOverrideV1 = serde_json::from_str(&raw).map_err(|e| {
        format!(
            "invalid MapOverrideV1 JSON in {}: {e}",
            override_path.display()
        )
    })?;
    if !validate_override(&override_data) {
        return Err(format!(
            "invalid MapOverrideV1 contract: {}",
            override_path.display()
        ));
    }

    let sheet_id = override_data.sheet_id.clone();
    let mut summary = Vec::new();

    // 1. regional-layouts/<sheet_id>.json
    let layout_path = world_dir
        .join("regional-layouts")
        .join(format!("{sheet_id}.json"));
    let layout_text = fs::read_to_string(&layout_path)
        .map_err(|e| format!("failed to read {}: {e}", layout_path.display()))?;
    let mut layout: Value = serde_json::from_str(&layout_text)
        .map_err(|e| format!("invalid layout JSON {}: {e}", layout_path.display()))?;
    let mut layout_changed = false;

    if let Some(places) = &override_data.places {
        let nodes = layout
            .get_mut("nodes")
            .and_then(Value::as_object_mut)
            .ok_or_else(|| format!("missing `nodes` object in {}", layout_path.display()))?;
        for patch in places {
            if patch.op == "move" {
                if let (Some(cell), Some(prev)) = (patch.cell, nodes.get(&patch.id).cloned()) {
                    let nx = cell[0].round() as i64;
                    let ny = cell[1].round() as i64;
                    let next = json!([nx, ny]);
                    if prev != next {
                        nodes.insert(patch.id.clone(), next);
                        layout_changed = true;
                        summary.push(format!(
                            "[layout] move place {}: {} -> [{nx}, {ny}]",
                            patch.id, prev
                        ));
                    }
                }
            } else if patch.op == "add" {
                if let Some(cell) = patch.cell {
                    let nx = cell[0].round() as i64;
                    let ny = cell[1].round() as i64;
                    nodes.insert(patch.id.clone(), json!([nx, ny]));
                    layout_changed = true;
                    summary.push(format!(
                        "[layout] add place position {} at [{nx}, {ny}]",
                        patch.id
                    ));
                }
            }
        }
    }

    // 2. town-buildings.json
    let buildings_path = world_dir.join("town-buildings.json");
    let buildings_text = fs::read_to_string(&buildings_path)
        .map_err(|e| format!("failed to read {}: {e}", buildings_path.display()))?;
    let mut town_file: Value = serde_json::from_str(&buildings_text)
        .map_err(|e| format!("invalid town-buildings JSON: {e}"))?;
    let mut buildings_changed = false;

    if let Some(building_patches) = &override_data.buildings {
        let nodes_ref = layout.get("nodes").and_then(Value::as_object);
        if let Some(towns) = town_file.get_mut("towns").and_then(Value::as_array_mut) {
            for patch in building_patches {
                let owner = towns.iter_mut().find(|t| {
                    t.get("sheetId").and_then(Value::as_str) == Some(sheet_id.as_str())
                        && (patch.town_id.as_deref().is_some_and(|tid| {
                            t.get("townId").and_then(Value::as_str) == Some(tid)
                        }) || t.get("buildings").and_then(Value::as_array).is_some_and(
                            |list| {
                                list.iter().any(|b| {
                                    b.get("id").and_then(Value::as_str) == Some(patch.id.as_str())
                                })
                            },
                        ))
                });
                let Some(owner_town) = owner else {
                    summary.push(format!(
                        "[buildings] skipped {} {} (no matching town container)",
                        patch.op, patch.id
                    ));
                    continue;
                };
                let town_id = owner_town
                    .get("townId")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let town_center = nodes_ref
                    .and_then(|n| n.get(&town_id))
                    .and_then(Value::as_array)
                    .and_then(|arr| Some([arr.first()?.as_f64()?, arr.get(1)?.as_f64()?]));
                let Some([tcx, tcy]) = town_center else {
                    summary.push(format!(
                        "[buildings] skipped {} {} (missing node position for {town_id})",
                        patch.op, patch.id
                    ));
                    continue;
                };
                let Some(list) = owner_town
                    .get_mut("buildings")
                    .and_then(Value::as_array_mut)
                else {
                    continue;
                };
                let existing_idx = list
                    .iter()
                    .position(|b| b.get("id").and_then(Value::as_str) == Some(patch.id.as_str()));

                match patch.op.as_str() {
                    "remove" => {
                        if let Some(i) = existing_idx {
                            list.remove(i);
                            buildings_changed = true;
                            summary.push(format!("[buildings] remove {} from {town_id}", patch.id));
                        }
                    }
                    "move" | "update" => {
                        if let Some(i) = existing_idx {
                            if let Some(obj) = list[i].as_object_mut() {
                                if let Some([cx, cy]) = patch.center {
                                    obj.insert(
                                        "center".to_string(),
                                        json!([round_2(cx - tcx), round_2(cy - tcy)]),
                                    );
                                }
                                if let Some([w, h]) = patch.size {
                                    obj.insert("size".to_string(), json!([w, h]));
                                }
                                if let Some(names) = &patch.names {
                                    obj.insert("names".to_string(), json!(names));
                                }
                                buildings_changed = true;
                                summary
                                    .push(format!("[buildings] update {} in {town_id}", patch.id));
                            }
                        }
                    }
                    "add" => {
                        if let (Some([cx, cy]), Some([w, h]), Some(names)) =
                            (patch.center, patch.size, &patch.names)
                        {
                            list.push(json!({
                                "id": patch.id,
                                "kind": patch.category.as_deref().unwrap_or("house"),
                                "center": [round_2(cx - tcx), round_2(cy - tcy)],
                                "size": [w, h],
                                "source": "reviewed",
                                "names": names,
                            }));
                            buildings_changed = true;
                            summary.push(format!("[buildings] add {} to {town_id}", patch.id));
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    if let Some(routes) = &override_data.routes {
        for route in routes {
            summary.push(format!(
                "[routes] manual review note for {} {} (mode={}, waypoints={})",
                route.op,
                route.id,
                route.mode.as_deref().unwrap_or("unchanged"),
                route.points.as_ref().map_or(0, Vec::len)
            ));
        }
    }

    if write {
        if layout_changed {
            let formatted = serde_json::to_string_pretty(&layout)
                .map_err(|e| format!("failed to format layout: {e}"))?;
            fs::write(&layout_path, format!("{formatted}\n"))
                .map_err(|e| format!("failed to write {}: {e}", layout_path.display()))?;
        }
        if buildings_changed {
            let formatted = serde_json::to_string_pretty(&town_file)
                .map_err(|e| format!("failed to format town-buildings: {e}"))?;
            fs::write(&buildings_path, format!("{formatted}\n"))
                .map_err(|e| format!("failed to write {}: {e}", buildings_path.display()))?;
        }
    }

    Ok(MergeReport {
        sheet_id,
        summary,
        layout_changed,
        buildings_changed,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merge_supports_dry_run_and_write_on_temp_world() {
        let dir = std::env::temp_dir().join(format!("pokeco-rust-merge-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("regional-layouts")).unwrap();
        fs::write(
            dir.join("regional-layouts/sample.json"),
            r#"{"size":[20,20],"nodes":{"johto/new-bark-town":[5,5]}}"#,
        )
        .unwrap();
        fs::write(
            dir.join("town-buildings.json"),
            r#"{"schemaVersion":1,"towns":[{"sheetId":"sample","townId":"johto/new-bark-town","buildings":[{"id":"johto/elm-lab","kind":"lab","center":[1,0],"size":[2,2],"source":"sample","names":{"zh":"空木研究所","en":"Elm's Lab"}}]}]}"#,
        )
        .unwrap();
        let override_path = dir.join("sample.override.json");
        fs::write(
            &override_path,
            r#"{"schemaVersion":1,"sheetId":"sample","places":[{"op":"move","id":"johto/new-bark-town","cell":[6,7]}],"buildings":[{"op":"move","id":"johto/elm-lab","center":[8,7]}]}"#,
        )
        .unwrap();

        let dry = apply_override_to_world_dir(&override_path, &dir, false).unwrap();
        assert!(dry.layout_changed && dry.buildings_changed);
        let unchanged = fs::read_to_string(dir.join("regional-layouts/sample.json")).unwrap();
        assert!(unchanged.contains("[5,5]"));

        apply_override_to_world_dir(&override_path, &dir, true).unwrap();
        let updated_layout: Value = serde_json::from_str(
            &fs::read_to_string(dir.join("regional-layouts/sample.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(
            updated_layout["nodes"]["johto/new-bark-town"],
            json!([6, 7])
        );

        let updated_towns: Value =
            serde_json::from_str(&fs::read_to_string(dir.join("town-buildings.json")).unwrap())
                .unwrap();
        assert_eq!(
            updated_towns["towns"][0]["buildings"][0]["center"],
            json!([2.0, 0.0])
        );

        let _ = fs::remove_dir_all(&dir);
    }
}
