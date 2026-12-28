use pokeco_world::{
    compile_overview, validate_scenes, RegionalEdition, RegionalLayout, TileScene, TownBuildings,
};
use serde::de::DeserializeOwned;
use std::{collections::BTreeMap, env, error::Error, fs, io, path::Path};

fn read_json<T: DeserializeOwned>(path: &Path) -> Result<T, Box<dyn Error>> {
    let bytes = fs::read(path).map_err(|error| format!("{}: {error}", path.display()))?;
    serde_json::from_slice(&bytes).map_err(|error| format!("{}: {error}", path.display()).into())
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = env::args_os().skip(1);
    let directory = args
        .next()
        .ok_or("usage: build-atlas <world-data-dir> [asset-dir]")?;
    let assets = args.next().map(|path| Path::new(&path).join("regions"));
    let directory = Path::new(&directory);
    let atlas = compile_overview(
        read_json(&directory.join("atlas.json"))?,
        read_json(&directory.join("layout.json"))?,
        &read_json(&directory.join("geography.json"))?,
    )?;
    let scenes: Vec<TileScene> = read_json(&directory.join("scenes.json"))?;
    #[derive(serde::Deserialize)]
    struct Registration {
        cuts: Vec<u16>,
    }
    let registration = directory.join("world-sheets.json");
    let sheets: BTreeMap<String, Registration> = if registration.is_file() {
        read_json(&registration)?
    } else {
        BTreeMap::new()
    };
    let mut editions = Vec::new();
    for file in fs::read_dir(directory.join("editions"))? {
        let path = file?.path();
        if path.extension().is_some_and(|ext| ext == "json") {
            let edition: RegionalEdition = read_json(&path)?;
            if path.file_stem().and_then(|stem| stem.to_str()) != Some(&edition.id) {
                return Err(
                    format!("edition ID does not match filename: {}", path.display()).into(),
                );
            }
            edition
                .validate(&atlas)
                .map_err(|error| format!("{}: {error}", path.display()))?;
            let layout_dir = directory.join("regional-layouts");
            let layout_path = layout_dir.join(format!("{}.json", edition.id));
            if layout_path.is_file() {
                let layout: RegionalLayout = read_json(&layout_path)?;
                let mut sheet = layout
                    .compile(&edition)
                    .map_err(|error| format!("{}: {error}", layout_path.display()))?;
                if let Some(output) = &assets {
                    if let Some(config) = sheets.get(&edition.id) {
                        sheet.derive_contours(&config.cuts);
                    }
                    fs::create_dir_all(output)?;
                    fs::write(
                        output.join(format!("{}.json", edition.id)),
                        serde_json::to_vec(&sheet)?,
                    )?;
                    let chunks = output.join(&edition.id);
                    fs::create_dir_all(&chunks)?;
                    for ([x, y], chunk) in sheet.terrain_chunks() {
                        fs::write(
                            chunks.join(format!("{x}-{y}.json")),
                            serde_json::to_vec(&chunk)?,
                        )?;
                    }
                }
            }
            editions.push(edition);
        }
    }
    validate_scenes(&atlas, &scenes, &editions)?;
    let buildings = directory.join("town-buildings.json");
    if buildings.is_file() {
        read_json::<TownBuildings>(&buildings)?.validate(&editions)?;
    }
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
