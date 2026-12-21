// Existing preview grouping rules. These are not a native animation graph.
export type PostureRole =
    | "stand"
    | "enter"
    | "rest"
    | "leave"
    | "sleep"
    | "sleeping"
    | "wake";
interface AnimationRules {
    motions: [string, string, string[]][];
    postureFamilies: { id: string; roles: Record<PostureRole, string[]> }[];
}
export const animationRules = {
    motions: [
        ["idle", "Idle", ["idle", "idlestill", "idle2"]],
        ["walk", "Walk", ["walkf", "walkfv3"]],
        ["trot", "Trot", ["trotf"]],
        ["run", "Run", ["runf", "runfaggressive", "runhopf"]],
        ["swim", "Swim", ["swimf", "surfaceswimf", "swimsurfacef"]],
        ["underwater", "Underwater swim", ["underwaterswimf"]],
        ["swimidle", "Swim idle", ["swimidle"]],
        [
            "fly",
            "Fly",
            [
                "flyf",
                "flightf",
                "flyforward",
                "flightforward",
                "fly",
                "flight",
                "flapf",
                "flap",
                "flapforward",
                "flyidle",
                "flightidle",
            ],
        ],
        ["glide", "Glide", ["glidef", "glideforward", "glideidle", "glide"]],
        ["sleep", "Sleep", ["sleepidle"]],
        ["quadidle", "Ground idle", ["quadidle"]],
        ["quadwalk", "Ground walk", ["quadwalkf"]],
        ["quadrun", "Ground run", ["quadrunf"]],
    ],
    postureFamilies: [
        {
            id: "quadrupedal",
            roles: {
                stand: ["quadidle", "idle", "idlestill", "idle2"],
                enter: ["quadstandtosit"],
                rest: ["sitidle"],
                leave: ["quadsittostand"],
                sleep: ["sittosleep"],
                sleeping: ["sleepidle"],
                wake: ["sleeptosit"],
            },
        },
        {
            id: "upright",
            roles: {
                stand: ["idle", "idlestill", "idle2"],
                enter: ["standtosit"],
                rest: ["sitidle"],
                leave: ["sittostand"],
                sleep: ["sittosleep"],
                sleeping: ["sleepidle"],
                wake: ["sleeptosit"],
            },
        },
    ],
} satisfies AnimationRules;
