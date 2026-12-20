import { migrationData, patrolData, sanctuaryData } from './generated/zones.js';

export interface Vector { x: number; y: number; z: number }
export interface Rotation { pitch: number; yaw: number; roll: number }
export interface Sphere { type: 'sphere'; center: Vector; radius: number }
export interface Box { type: 'box'; center: Vector; halfExtent: Vector; rotation: Rotation }
export interface Polygon { type: 'polygon'; points: Vector[] }
export type Zone = Sphere | Box | Polygon;
export const migrationZones: Record<string, Zone> = migrationData;
export const patrolZones: Record<string, Zone> = patrolData;
export const sanctuaries: Record<string, Zone> = sanctuaryData;
