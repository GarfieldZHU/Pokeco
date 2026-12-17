use crate::{Atlas, RegionalEdition};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

type Cell = [u16; 2];

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TileScene {
    id: String,
    name: String,
    en: String,
    edition: String,
    regions: Vec<String>,
    size: Cell,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    layer: Option<SceneLayer>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    grid: Option<SceneGrid>,
    layers: Vec<TerrainLayer>,
    routes: Vec<Route>,
    places: Vec<Place>,
    sources: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum SceneLayer {
    Underwater,
    Underground,
    Crater,
    Otherworld,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct SceneGrid {
    sheet_id: String,
    origin: Cell,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Terrain {
    Sea,
    Shallows,
    Seabed,
    Grass,
    Roof,
    Forest,
    Foothill,
    Cliff,
    Summit,
    Snow,
    Water,
    Cavefloor,
    Chasm,
    Crystal,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct TerrainLayer {
    terrain: Terrain,
    polygon: Vec<Cell>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum RouteKind {
    Land,
    Trail,
    Bike,
    Underwater,
    Surf,
    Cave,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Route {
    kind: RouteKind,
    width: u16,
    points: Vec<Cell>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Place {
    location: String,
    cell: Cell,
}

pub fn validate_scenes(
    atlas: &Atlas,
    scenes: &[TileScene],
    editions: &[RegionalEdition],
) -> Result<(), String> {
    let mut scene_ids = HashSet::new();
    for scene in scenes {
        let [columns, rows] = scene.size;
        if scene.id.is_empty()
            || !scene_ids.insert(&scene.id)
            || scene.name.is_empty()
            || scene.en.is_empty()
            || scene.edition.is_empty()
            || scene.sources.is_empty()
            || scene
                .sources
                .iter()
                .any(|source| !source.starts_with("https://"))
            || !(1..=256).contains(&columns)
            || !(1..=256).contains(&rows)
            || scene.layers.is_empty()
            || (scene.grid.is_some()
                && !matches!(
                    scene.layer,
                    Some(SceneLayer::Underwater | SceneLayer::Underground | SceneLayer::Crater)
                ))
            || (matches!(
                scene.layer,
                Some(SceneLayer::Underground | SceneLayer::Crater)
            ) && scene.grid.is_none())
            || scene.grid.as_ref().is_some_and(|grid| {
                grid.sheet_id.is_empty()
                    || (!editions.is_empty()
                        && !editions.iter().any(|edition| edition.id == grid.sheet_id))
            })
        {
            return Err(format!("invalid scene metadata or size: {}", scene.id));
        }

        let mut locations = HashSet::new();
        let mut region_ids = HashSet::new();
        for id in &scene.regions {
            let region = atlas
                .regions
                .iter()
                .find(|region| {
                    &region.id == id
                        && (region.placement.is_some()
                            || (matches!(region.role.as_str(), "work" | "inset" | "era")
                                && scene.layer.is_none())
                            || (region.role == "portal"
                                && scene.layer == Some(SceneLayer::Otherworld)))
                })
                .ok_or_else(|| format!("unknown scene region: {id}"))?;
            if !region_ids.insert(id) {
                return Err(format!("duplicate scene region: {id}"));
            }
            for place in &region.locations {
                locations.insert(format!("{id}/{}", place.id));
            }
        }
        if region_ids.is_empty() {
            return Err(format!("missing scene regions: {}", scene.id));
        }

        for edition in editions {
            for id in edition.place_ids() {
                if scene
                    .regions
                    .iter()
                    .any(|region| id.split('/').next() == Some(region.as_str()))
                {
                    locations.insert(id.to_owned());
                }
            }
        }

        if scene.layers.iter().any(|layer| {
            layer.polygon.len() < 3 || layer.polygon.iter().any(|&[x, y]| x > columns || y > rows)
        }) {
            return Err(format!("invalid scene terrain: {}", scene.id));
        }

        let inside = |[x, y]: Cell| x < columns && y < rows;
        if scene.routes.iter().any(|route| {
            matches!(route.kind, RouteKind::Underwater)
                != (scene.layer == Some(SceneLayer::Underwater))
                || !(1..=9).contains(&route.width)
                || route.width % 2 == 0
                || route.points.len() < 2
                || route.points.iter().any(|&point| !inside(point))
                || route.points.windows(2).any(|pair| {
                    let [x, y] = pair[0];
                    let [next_x, next_y] = pair[1];
                    (x == next_x) == (y == next_y)
                })
        }) {
            return Err(format!("invalid scene route: {}", scene.id));
        }

        for place in &scene.places {
            if !locations.remove(&place.location) || !inside(place.cell) {
                return Err(format!("invalid scene place: {}", place.location));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_scenes_use_valid_cells_routes_and_atlas_locations() {
        let atlas = crate::layout::bundled_atlas();
        let mut scenes: Vec<TileScene> =
            serde_json::from_str(include_str!("../../../data/world/scenes.json")).unwrap();
        let editions = [
            include_str!("../../../data/world/editions/emerald.json"),
            include_str!("../../../data/world/editions/hgss.json"),
            include_str!("../../../data/world/editions/platinum.json"),
            include_str!("../../../data/world/editions/black-white.json"),
            include_str!("../../../data/world/editions/x-y.json"),
            include_str!("../../../data/world/editions/sun-moon.json"),
            include_str!("../../../data/world/editions/sword-shield.json"),
            include_str!("../../../data/world/editions/scarlet-violet.json"),
        ]
        .map(|source| serde_json::from_str(source).unwrap());
        validate_scenes(&atlas, &scenes, &editions).unwrap();

        let scene = &mut scenes[0];
        assert_eq!(scene.regions, ["johto", "kanto"]);
        assert_eq!(scene.size, [160, 96]);
        assert!(scene
            .routes
            .iter()
            .any(|route| matches!(route.kind, RouteKind::Surf)));
        assert!(scene
            .routes
            .iter()
            .any(|route| matches!(route.kind, RouteKind::Cave)));
        for consecutive in scene.routes.windows(2) {
            assert_eq!(consecutive[0].points.last(), consecutive[1].points.first());
        }

        scene.routes[0].points[0][1] = 1;
        assert!(validate_scenes(&atlas, &scenes, &editions).is_err());
    }
}
