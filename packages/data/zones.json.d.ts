import type { Zone } from "./dist/zones.js";

declare const data: {
    migrationZones: Record<string, Zone>;
    patrolZones: Record<string, Zone>;
    sanctuaries: Record<string, Zone>;
};

export default data;
