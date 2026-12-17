#[cfg(feature = "compiler")]
use serde::{Deserialize, Serialize};
#[cfg(feature = "compiler")]
use std::collections::{HashMap, HashSet};

#[cfg(feature = "compiler")]
mod edition;
#[cfg(feature = "compiler")]
pub use edition::{RegionalEdition, RegionalLayout};
#[cfg(feature = "compiler")]
mod layout;
#[cfg(feature = "compiler")]
pub use layout::{compile_overview, AtlasCatalog, WorldGeography, WorldLayout};
mod render;
#[cfg(feature = "compiler")]
mod scene;
#[cfg(feature = "compiler")]
pub use scene::{validate_scenes, TileScene};
#[cfg(feature = "compiler")]
mod town_buildings;
#[cfg(feature = "compiler")]
pub use town_buildings::TownBuildings;

#[cfg(feature = "compiler")]
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Atlas {
    pub schema_version: u32,
    pub logical_size: [u32; 2],
    pub regions: Vec<Region>,
    pub links: Vec<Link>,
    #[serde(default)]
    pub ridges: Vec<Ridge>,
}

#[cfg(feature = "compiler")]
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Ridge {
    pub id: String,
    pub name: String,
    pub en: String,
    pub regions: [String; 2],
    #[serde(default)]
    pub polygon: Vec<[f64; 2]>,
    pub source: String,
}

#[cfg(feature = "compiler")]
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Region {
    pub id: String,
    pub name: String,
    pub en: String,
    pub role: String,
    pub placement: Option<[f64; 4]>,
    pub parent: Option<String>,
    pub coverage: String,
    #[serde(default)]
    pub source: String,
    pub terrain: String,
    pub locations: Vec<Location>,
}

#[cfg(feature = "compiler")]
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Location {
    pub id: String,
    pub name: String,
    pub en: String,
    pub kind: String,
    pub point: [f64; 2],
    pub upstream_id: Option<String>,
}

#[cfg(feature = "compiler")]
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Link {
    pub from: String,
    pub to: String,
    pub kind: String,
    pub source: String,
}

#[cfg(feature = "compiler")]
pub fn validate(atlas: &Atlas) -> Result<(), String> {
    if atlas.schema_version != 1 || atlas.logical_size.contains(&0) {
        return Err("invalid schema version or logical size".into());
    }
    let mut regions = HashMap::new();
    let mut nodes = HashSet::new();
    for region in &atlas.regions {
        if regions.insert(region.id.as_str(), region).is_some() || region.id.is_empty() {
            return Err(format!("invalid region ID: {}", region.id));
        }
        if !matches!(
            region.role.as_str(),
            "region" | "inset" | "era" | "portal" | "work" | "announced"
        ) || (region.role == "region") != region.placement.is_some()
        {
            return Err(format!("invalid map role or placement: {}", region.id));
        }
        if region.source.is_empty() || region.coverage.is_empty() {
            return Err(format!("missing source or coverage: {}", region.id));
        }
        if let Some([x, y, w, h]) = region.placement {
            let [width, height] = atlas.logical_size.map(f64::from);
            if !(x >= 0.0 && y >= 0.0 && w > 0.0 && h > 0.0 && x + w <= width && y + h <= height) {
                return Err(format!("placement outside atlas: {}", region.id));
            }
        }
        for location in &region.locations {
            if location.id.is_empty() || !nodes.insert(format!("{}/{}", region.id, location.id)) {
                return Err(format!("invalid location ID: {}", location.id));
            }
            if !location.point.iter().all(|v| (0.0..=1.0).contains(v)) {
                return Err(format!("point outside local scene: {}", location.id));
            }
        }
    }
    for region in &atlas.regions {
        let mut parent = region.parent.as_deref();
        let mut seen = HashSet::from([region.id.as_str()]);
        if matches!(region.role.as_str(), "inset" | "era" | "portal") && parent.is_none() {
            return Err(format!("missing parent: {}", region.id));
        }
        while let Some(id) = parent {
            if !seen.insert(id) {
                return Err(format!("cyclic parent link: {}", region.id));
            }
            parent = regions
                .get(id)
                .ok_or_else(|| format!("unknown parent: {id}"))?
                .parent
                .as_deref();
        }
    }
    let mut edges = HashSet::new();
    for link in &atlas.links {
        if link.from == link.to
            || !nodes.contains(&link.from)
            || !nodes.contains(&link.to)
            || !matches!(
                link.kind.as_str(),
                "land" | "surf" | "cave" | "ferry" | "air" | "portal"
            )
            || link.source.is_empty()
            || !edges.insert((&link.from, &link.to, &link.kind))
        {
            return Err(format!("invalid link: {} → {}", link.from, link.to));
        }
    }
    let [width, height] = atlas.logical_size.map(f64::from);
    let mut ridge_ids = HashSet::new();
    for ridge in &atlas.ridges {
        let [first, second] = &ridge.regions;
        if ridge.id.is_empty()
            || !ridge_ids.insert(&ridge.id)
            || first == second
            || ridge.regions.iter().any(|id| {
                regions
                    .get(id.as_str())
                    .and_then(|region| region.placement)
                    .is_none()
            })
            || ridge.polygon.len() < 3
            || ridge
                .polygon
                .iter()
                .any(|[x, y]| !(0.0..=width).contains(x) || !(0.0..=height).contains(y))
            || ridge.source.is_empty()
        {
            return Err(format!("invalid ridge: {}", ridge.id));
        }
    }
    Ok(())
}

#[no_mangle]
pub extern "C" fn pokeco_abi_version() -> u32 {
    1
}

#[no_mangle]
pub extern "C" fn project_axis(origin: f64, extent: f64, local: f64) -> f64 {
    origin + extent * local
}

#[no_mangle]
pub extern "C" fn snapped(value: f64, grid: f64) -> f64 {
    if grid > 0.0 {
        (value / grid).round() * grid
    } else {
        value
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(feature = "compiler")]
    fn atlas() -> Atlas {
        layout::bundled_atlas()
    }

    #[cfg(feature = "compiler")]
    #[test]
    fn bundled_atlas_passes_validation() {
        let atlas = atlas();
        validate(&atlas).unwrap();
        assert_eq!(
            atlas
                .regions
                .iter()
                .filter(|region| region.role == "region")
                .count(),
            9
        );
    }

    #[cfg(feature = "compiler")]
    #[test]
    fn invalid_points_and_links_fail_validation() {
        let mut atlas = atlas();
        atlas.regions[0].locations[0].point = [-0.01, 0.0];
        assert!(validate(&atlas).is_err());
        atlas.regions[0].locations[0].point = [0.5, 0.5];
        atlas.links[0].to = "missing/place".into();
        assert!(validate(&atlas).is_err());
    }

    #[cfg(feature = "compiler")]
    #[test]
    fn silver_range_spans_the_shared_boundary_and_route_27_uses_the_waterfall() {
        let mut atlas = atlas();
        let ridge = &atlas.ridges[0];
        let boundary = atlas
            .regions
            .iter()
            .find(|r| r.id == "kanto")
            .unwrap()
            .placement
            .unwrap()[0];
        assert!(ridge.polygon.iter().any(|[x, _]| *x < boundary));
        assert!(ridge.polygon.iter().any(|[x, _]| *x > boundary));
        assert!(atlas
            .links
            .iter()
            .any(|link| link.from == "johto/route-27" && link.to == "kanto/tohjo-falls"));
        assert!(atlas
            .links
            .iter()
            .any(|link| link.from == "kanto/tohjo-falls" && link.to == "kanto/route-27"));
        atlas.ridges[0].polygon[0][0] = -1.0;
        assert!(validate(&atlas).is_err());
    }

    #[test]
    fn projection_uses_local_coordinates() {
        assert_eq!(project_axis(10.0, 120.0, 0.25), 40.0);
        assert_eq!(snapped(19.0, 4.0), 20.0);
    }
}
