use pokeco_world::{compile_overview, validate_scenes, TileScene};
use serde::de::DeserializeOwned;
use std::{collections::BTreeMap, env, error::Error, fs, io, path::Path};

fn read_json<T: DeserializeOwned>(path: &Path) -> Result<T, Box<dyn Error>> {
    let bytes = fs::read(path).map_err(|error| format!("{}: {error}", path.display()))?;
    serde_json::from_slice(&bytes).map_err(|error| format!("{}: {error}", path.display()).into())
}

fn main() -> Result<(), Box<dyn Error>> {
    let directory = env::args_os()
        .nth(1)
        .ok_or("usage: build-atlas <world-data-dir>")?;
    let directory = Path::new(&directory);
    let atlas = compile_overview(
        read_json(&directory.join("atlas.json"))?,
        read_json(&directory.join("layout.json"))?,
        &read_json(&directory.join("geography.json"))?,
    )?;
    let scenes: Vec<TileScene> = read_json(&directory.join("scenes.json"))?;
    validate_scenes(&atlas, &scenes)?;
    let terrain: BTreeMap<String, serde_json::Value> = read_json(&directory.join("terrain.json"))?;
    for region in atlas
        .regions
        .iter()
        .filter(|region| region.placement.is_some())
    {
        if !terrain.contains_key(&region.id) {
            return Err(format!("missing terrain for {}", region.id).into());
        }
    }
    serde_json::to_writer(io::stdout().lock(), &atlas)?;
    Ok(())
}
