declare const data: {
    migrationZones: typeof import("./dist/zones.js").migrationZones;
    patrolZones: typeof import("./dist/zones.js").patrolZones;
    sanctuaries: typeof import("./dist/zones.js").sanctuaries;
};

export default data;
