import type { Point } from './atlas-types.js';
export type { Point };
export type GestureCamera = { focus: Point; scale: number };

export const FIELD_VIEW_CELLS: Point = [16, 12];

export function fieldViewScale(viewport: Point, fit: number, cellPixels: number): number {
  const [columns, rows] = FIELD_VIEW_CELLS;
  const pixelsPerCell = Math.min(viewport[0] / columns, viewport[1] / rows);
  return Math.max(1, pixelsPerCell / (fit * cellPixels));
}

export function zoomCamera(
  camera: GestureCamera, viewport: Point, fit: number, before: Point, after: Point, scale: number,
): GestureCamera {
  const [x, y] = viewport;
  return {
    focus: [
      camera.focus[0] + (before[0] - x / 2) / (fit * camera.scale) - (after[0] - x / 2) / (fit * scale),
      camera.focus[1] + (before[1] - y / 2) / (fit * camera.scale) - (after[1] - y / 2) / (fit * scale),
    ],
    scale,
  };
}

export function interpolateCamera(start: GestureCamera, end: GestureCamera, progress: number): GestureCamera {
  const t = 1 - (1 - Math.min(1, Math.max(0, progress))) ** 3;
  const mix = (from: number, to: number) => from + (to - from) * t;
  return {
    focus: [mix(start.focus[0], end.focus[0]), mix(start.focus[1], end.focus[1])],
    scale: start.scale * (end.scale / start.scale) ** t,
  };
}

export class OverviewZoom {
  private overshoot = 0;
  private last = -Infinity;

  reset(): void {
    this.overshoot = 0;
    this.last = -Infinity;
  }

  update(requestedScale: number, time: number): boolean {
    if (requestedScale >= 1 || time - this.last > 450) this.overshoot = 0;
    this.last = time;
    this.overshoot += Math.max(0, -Math.log(requestedScale));
    return this.overshoot >= 0.22;
  }
}

type Contact = { start: Point; point: Point; kind: string };
type Motion = { before: Point; after: Point; factor: number };

function midpoint(a: Point, b: Point): Point {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export class MapGestures<T> {
  private readonly contacts = new Map<number, Contact>();
  private moved = false;
  private suspended = false;
  private lastTap: { target: T | undefined; point: Point; time: number; kind: string } | undefined;

  get active(): boolean {
    return this.contacts.size > 0;
  }

  get dragging(): boolean {
    return this.active && this.moved;
  }

  clearTap(): void {
    this.lastTap = undefined;
  }

  suspend(): void {
    if (this.active) {
      this.suspended = true;
      this.moved = true;
    }
    this.clearTap();
  }

  start(id: number, point: Point, kind: string): boolean {
    const first = this.contacts.values().next().value;
    if (this.suspended || this.contacts.has(id) || this.contacts.size >= 2 || (first && (first.kind !== 'touch' || kind !== 'touch'))) return false;
    this.contacts.set(id, { start: point, point, kind });
    if (this.contacts.size === 2) {
      this.moved = true;
      this.clearTap();
    }
    return true;
  }

  move(id: number, point: Point): Motion | undefined {
    const contact = this.contacts.get(id);
    if (!contact || this.suspended) return;
    const previous = contact.point;
    contact.point = point;
    if (this.contacts.size === 2) {
      const [first, second] = this.contacts.values();
      const other = (first === contact ? second : first).point;
      return {
        before: midpoint(previous, other), after: midpoint(point, other),
        factor: Math.max(8, distance(point, other)) / Math.max(8, distance(previous, other)),
      };
    }
    const threshold = contact.kind === 'touch' ? 10 : 4;
    if (!this.moved && distance(contact.start, point) < threshold) return;
    const before = this.moved ? previous : contact.start;
    this.moved = true;
    this.clearTap();
    return { before, after: point, factor: 1 };
  }

  end(id: number, point: Point, time: number, hit: () => T | undefined):
    { target: T | undefined; double: boolean } | undefined {
    const contact = this.contacts.get(id);
    if (!contact) return;
    const tap = !this.moved && distance(contact.start, point) < (contact.kind === 'touch' ? 10 : 4);
    this.contacts.delete(id);
    if (!this.active) {
      this.moved = false;
      this.suspended = false;
    }
    const previous = this.lastTap;
    this.clearTap();
    if (!tap) return;
    if (previous?.kind === contact.kind && time - previous.time <= 420
      && distance(previous.point, point) <= (contact.kind === 'touch' ? 22 : 8)) {
      // The first tap may have moved the target before the second tap lands.
      return { target: previous.target, double: true };
    }
    const target = hit();
    this.lastTap = { target, point, time, kind: contact.kind };
    return { target, double: false };
  }

  cancel(id: number): void {
    if (!this.contacts.delete(id)) return;
    this.clearTap();
    if (!this.active) {
      this.moved = false;
      this.suspended = false;
    }
  }
}
