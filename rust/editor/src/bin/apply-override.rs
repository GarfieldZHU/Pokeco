use std::path::PathBuf;
use std::process;

use pokeco_editor::merge::apply_override_to_world_dir;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut override_path: Option<PathBuf> = None;
    let mut world_dir = PathBuf::from("data/world");
    let mut write = false;

    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--write" => write = true,
            "--world" => {
                i += 1;
                if let Some(val) = args.get(i) {
                    world_dir = PathBuf::from(val);
                } else {
                    eprintln!("Missing value for --world");
                    process::exit(1);
                }
            }
            arg if arg.starts_with('-') => {
                eprintln!("Unknown flag: {arg}");
                process::exit(1);
            }
            arg => override_path = Some(PathBuf::from(arg)),
        }
        i += 1;
    }

    let Some(path) = override_path else {
        eprintln!(
            "Usage: cargo run --locked -p pokeco-editor --bin apply-override -- <data/overrides/sheet.override.json> [--world data/world] [--write]"
        );
        process::exit(1);
    };

    match apply_override_to_world_dir(&path, &world_dir, write) {
        Ok(report) => {
            println!(
                "{} {} ({} items):",
                if write {
                    "Applied"
                } else {
                    "Dry-run preview for"
                },
                report.sheet_id,
                report.summary.len()
            );
            for line in &report.summary {
                println!("  {line}");
            }
            if !write {
                println!(
                    "Re-run with --write to merge into {}, then run `cargo test --locked --workspace`.",
                    world_dir.display()
                );
            }
        }
        Err(err) => {
            eprintln!("Error: {err}");
            process::exit(1);
        }
    }
}
