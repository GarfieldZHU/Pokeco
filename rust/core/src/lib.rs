//! Shared map data contracts, geometry primitives, and Wasm linear-memory helpers
//! reused by both `pokeco-world` (world map) and `pokeco-editor` (vector map editor).

pub mod geometry;
pub mod spatial;
pub mod wasm;

#[cfg(feature = "serde")]
pub mod override_model;
