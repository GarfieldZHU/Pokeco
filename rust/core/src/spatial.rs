//! Packed, immutable bounding-box hierarchy. Leaves retain the input ordinal.

pub type Bounds = [f64; 4];

pub fn intersects(a: Bounds, b: Bounds) -> bool {
    a[0] <= b[2] && a[1] <= b[3] && a[2] >= b[0] && a[3] >= b[1]
}

fn merge(a: Bounds, b: Bounds) -> Bounds {
    [
        a[0].min(b[0]),
        a[1].min(b[1]),
        a[2].max(b[2]),
        a[3].max(b[3]),
    ]
}

#[derive(Clone, Copy)]
struct Entry {
    bounds: Bounds,
    id: usize,
}

struct Node {
    bounds: Bounds,
    start: usize,
    end: usize,
    // Zero denotes a leaf. Branches store the right child; the left is next.
    right: usize,
}

pub struct PackedBounds {
    entries: Vec<Entry>,
    nodes: Vec<Node>,
}

impl PackedBounds {
    pub fn new(bounds: &[Bounds]) -> Option<Self> {
        if bounds
            .iter()
            .any(|b| !b.iter().all(|v| v.is_finite()) || b[0] > b[2] || b[1] > b[3])
        {
            return None;
        }
        let mut index = Self {
            entries: bounds
                .iter()
                .enumerate()
                .map(|(id, &bounds)| Entry { bounds, id })
                .collect(),
            nodes: Vec::new(),
        };
        if !index.entries.is_empty() {
            index.pack(0, index.entries.len());
        }
        Some(index)
    }

    fn pack(&mut self, start: usize, end: usize) -> usize {
        let bounds = self.entries[start..end]
            .iter()
            .map(|entry| entry.bounds)
            .reduce(merge)
            .unwrap();
        let node = self.nodes.len();
        self.nodes.push(Node {
            bounds,
            start,
            end,
            right: 0,
        });
        if end - start > 8 {
            let axis = usize::from(bounds[3] - bounds[1] > bounds[2] - bounds[0]);
            let pivot = bounds[axis] * 0.5 + bounds[axis + 2] * 0.5;
            let mut split = start;
            for i in start..end {
                let entry = self.entries[i];
                if entry.bounds[axis] * 0.5 + entry.bounds[axis + 2] * 0.5 < pivot {
                    self.entries.swap(i, split);
                    split += 1;
                }
            }
            // Pathological clustered/identical rectangles retain a balanced tree.
            let count = end - start;
            let mid = if split - start < count / 4 || end - split < count / 4 {
                count / 2
            } else {
                split - start
            };
            self.pack(start, start + mid);
            self.nodes[node].right = self.pack(start + mid, end);
        }
        node
    }

    pub fn query(&self, bounds: Bounds, out: &mut Vec<usize>) {
        out.clear();
        if !self.nodes.is_empty() {
            self.visit(0, bounds, out);
        }
        // Restore published catalog and segment order, independently of tree partitioning.
        if out.len() <= 32 {
            for i in 1..out.len() {
                let id = out[i];
                let mut j = i;
                while j > 0 && out[j - 1] > id {
                    out[j] = out[j - 1];
                    j -= 1;
                }
                out[j] = id;
            }
        } else {
            // Dense range results are restored to input order in linear time.
            let mut marks = vec![0_u64; self.entries.len().div_ceil(64)];
            for &id in out.iter() {
                marks[id / 64] |= 1 << (id % 64);
            }
            out.clear();
            for (word, mut bits) in marks.into_iter().enumerate() {
                while bits != 0 {
                    out.push(word * 64 + bits.trailing_zeros() as usize);
                    bits &= bits - 1;
                }
            }
        }
    }

    fn visit(&self, at: usize, bounds: Bounds, out: &mut Vec<usize>) {
        let node = &self.nodes[at];
        if !intersects(node.bounds, bounds) {
            return;
        }
        if node.right == 0 {
            out.extend(
                self.entries[node.start..node.end]
                    .iter()
                    .filter(|entry| intersects(entry.bounds, bounds))
                    .map(|entry| entry.id),
            );
        } else {
            self.visit(at + 1, bounds, out);
            self.visit(node.right, bounds, out);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn packed_matches_linear_including_edges_and_identical_bounds() {
        let bounds: Vec<_> = (0..1000)
            .map(|i| {
                let x = (i % 31) as f64;
                let y = (i / 31) as f64;
                [x, y, x + (i % 4) as f64, y + (i % 3) as f64]
            })
            .collect();
        let index = PackedBounds::new(&bounds).unwrap();
        let mut actual = Vec::new();
        for x in -1..33 {
            for y in -1..35 {
                let query = [x as f64, y as f64, x as f64 + 2., y as f64];
                index.query(query, &mut actual);
                let expected: Vec<_> = bounds
                    .iter()
                    .enumerate()
                    .filter(|(_, b)| intersects(**b, query))
                    .map(|(id, _)| id)
                    .collect();
                assert_eq!(actual, expected);
            }
        }
        assert!(PackedBounds::new(&[[0., 0., f64::NAN, 1.]]).is_none());
    }
}
