export type PokemonForm = { id: number; slug: string; default: boolean; battleOnly: boolean };
export type Variety = {
  id: number;
  slug: string;
  default: boolean;
  types: string[];
  height: number;
  weight: number;
  forms: PokemonForm[];
};
export type Species = { id: number; slug: string; generation: number; names: Record<string, string>; varieties: Variety[] };
export type Pokedex = { source: string; species: Species[] };

export function dexHref(id: number): string { return `#pokedex/${id}`; }

export function speciesIdFromHash(hash: string): number | undefined {
  const id = /^#pokedex\/(\d+)(?:\?.*)?$/.exec(hash)?.[1];
  return id === undefined ? undefined : Number(id);
}

export const STAT_KEYS = ['hp', 'attack', 'defense', 'special-attack', 'special-defense', 'speed'] as const;
export type BaseStats = (number | null)[];
export type Learnset = [move: number, method: number, level: number | null, enhancement?: number];
export type VarietyDetail = {
  stats: BaseStats;
  abilities: { name: string; hidden: boolean }[];
  learnsets: Record<number, Learnset[]>;
};
export type SpeciesDetail = {
  genus?: string;
  flavor?: { text: string; version: string; locale?: string };
  captureRate: number | null;
  evolution: { id: number; parent: number | null }[];
  varieties: Record<number, VarietyDetail>;
};
export type Move = {
  name: string;
  type: string;
  category: string;
  power: number | null;
  accuracy: number | null;
  pp: number | null;
};
export type MoveCatalog = {
  moves: Record<number, Move>;
  editions: { id: number; name: string }[];
  versions?: { id: number; groupId: number; name: string }[];
  methods: Record<number, { key: string; name: string }>;
};
