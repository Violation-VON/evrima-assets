// Generated from extracted game data. Do not edit by hand.

import type { CharacterModel } from "../models.js";
import { animations } from "../animations/b3abde479486d96d3a53619beb691171ab7fe4e6119b884be9d8dc8a4a22685c.js";

export const model: CharacterModel = {
    "animationBank": "b3abde479486d96d3a53619beb691171ab7fe4e6119b884be9d8dc8a4a22685c",
    "animationGraph": {
        "blendSpaces": [
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.2,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {},
                    {}
                ],
                "name": "BP_Baryonyx_Adult_JumpingHoriz",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_JumpHorizDescend",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_JumpHorizDescend",
                        "position": [
                            400,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_JumpHorizDescend",
                        "position": [
                            -400,
                            0,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Baryonyx_Adult_Additive_Leaning",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_WalkF_Lean_L",
                        "position": [
                            -1,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_WalkF_Lean_L",
                        "position": [
                            -1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_WalkF_Lean_R",
                        "position": [
                            1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_WalkF_Lean_R",
                        "position": [
                            1,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_TrotF_Lean_L",
                        "position": [
                            -1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_TrotF_Lean_R",
                        "position": [
                            1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_RunF_Lean_L",
                        "position": [
                            -1,
                            3,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_RunF_Lean_L",
                        "position": [
                            -1,
                            4,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_RunF_Lean_R",
                        "position": [
                            1,
                            3,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_RunF_Lean_R",
                        "position": [
                            1,
                            4,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Baryonyx_Adult_Crouch",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_Crouch_Idle",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Crouch_MoveF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Crouch_MoveF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.5
                    },
                    {},
                    {}
                ],
                "name": "BS_Baryonyx_Adult_HillSlide",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_HillSlideF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_HillSlideL",
                        "position": [
                            90,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_HillSlideR",
                        "position": [
                            -90,
                            0,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {
                        "interpolationTime": 0.45,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Baryonyx_Adult_Injured_Body_Walking",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Body_WalkF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Body_WalkF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Body_TrotF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Body_RunF",
                        "position": [
                            0,
                            3,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Baryonyx_Adult_Injured_Legs_Walking",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Leg_RunF",
                        "position": [
                            0,
                            3,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Leg_TrotF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Leg_WalkF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Leg_WalkF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Leg_WalkL",
                        "position": [
                            -1,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Leg_WalkL",
                        "position": [
                            -1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Leg_WalkR",
                        "position": [
                            1,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Leg_WalkR",
                        "position": [
                            1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Leg_TrotL",
                        "position": [
                            -1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Leg_TrotR",
                        "position": [
                            1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Leg_RunL",
                        "position": [
                            -1,
                            3,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_Leg_RunR",
                        "position": [
                            1,
                            3,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {
                        "interpolationTime": 0.45,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Baryonyx_Adult_Injured_LegsBody_Walking",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_Injured_LegBody_WalkF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_LegBody_WalkF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_LegBody_TrotF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Injured_LegBody_RunF",
                        "position": [
                            0,
                            3,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {},
                    {},
                    {}
                ],
                "name": "BS_Baryonyx_Adult_Slide",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_SlideB",
                        "position": [
                            -180,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SlideB",
                        "position": [
                            180,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SlideF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SlideL",
                        "position": [
                            90,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SlideR",
                        "position": [
                            -90,
                            0,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Baryonyx_Adult_Swim",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_SwimUnderwater_Sprint",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SwimUnderwater_F",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SwimUnderwater_Sprint",
                        "position": [
                            -1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SwimUnderwater_Sprint",
                        "position": [
                            1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SwimUnderwater_F",
                        "position": [
                            1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SwimUnderwater_F",
                        "position": [
                            -1,
                            1,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Baryonyx_Adult_Swim_Surface",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_SwimSurface_F_Sprint",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SwimSurface_F",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SwimSurface_F_Sprint",
                        "position": [
                            -1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SwimSurface_F_Sprint",
                        "position": [
                            1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SwimSurface_F",
                        "position": [
                            1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SwimSurface_F",
                        "position": [
                            -1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SwimSurface_F",
                        "position": [
                            -0.99769366,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_SwimSurface_F",
                        "position": [
                            0.99499834,
                            0,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Baryonyx_Adult_SwimDown",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_JumpHorizDescend",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_JumpHorizDescend",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Baryonyx_Adult_SwimUp",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_Underwater_JumpVertAscend",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Underwater_JumpVertAscend",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Baryonyx_Adult_Walk",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_TrotF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_WalkF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_WalkF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_RunF",
                        "position": [
                            0,
                            3,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_WalkL",
                        "position": [
                            -1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_WalkL",
                        "position": [
                            -1,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_WalkR",
                        "position": [
                            1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_WalkR",
                        "position": [
                            1,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_TrotL",
                        "position": [
                            -1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_TrotR",
                        "position": [
                            1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_RunL",
                        "position": [
                            -1,
                            3,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_RunR",
                        "position": [
                            1,
                            3,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Baryonyx_Adult_WaterLatch",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_Underwater_RunF",
                        "position": [
                            0,
                            3,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Underwater_TrotF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Underwater_WalkF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_Underwater_WalkF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    }
                ]
            },
            {
                "interpolation": [
                    {
                        "interpolationTime": 0.2,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {},
                    {}
                ],
                "name": "BS_Baryonyx_Adult_WaterWalk",
                "samples": [
                    {
                        "clip": "A_Baryonyx_Adult_WalkF",
                        "position": [
                            1,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_WalkF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Baryonyx_Adult_TrotF",
                        "position": [
                            2,
                            0,
                            0
                        ]
                    }
                ]
            }
        ],
        "transitions": []
    },
    "bytes": 1451200,
    "displayName": "Baryonyx",
    "eyeColors": {
        "Color_Iris_Primary": {
            "a": 1,
            "b": 0.028347,
            "g": 0.057769,
            "hex": "58442F",
            "r": 0.098958
        },
        "Color_Iris_Secondary": {
            "a": 1,
            "b": 0.174558,
            "g": 0.355737,
            "hex": "CDA174",
            "r": 0.609375
        },
        "Color_Sclera": {
            "a": 0,
            "b": 0.00375,
            "g": 0.005511,
            "hex": "20100C",
            "r": 0.015
        },
        "EyeCarcassColor": {
            "a": 0,
            "b": 0.650833,
            "g": 0.71,
            "hex": "CADCD3",
            "r": 0.591667
        }
    },
    "eyeScalars": {
        "Blink": 1,
        "Iris_Blur": 1,
        "Iris_Outline_Scale": 0.452,
        "Iris_Scale": 0.6,
        "IsCarcass": 0,
        "Pupil Scale": 0.35,
        "RefractionDepthBias": 0
    },
    "eyeTextures": {
        "Iris Texture": "characters/shared/textures/Character/Eye/T_AnimalEyes_Iris_1.webp",
        "Pupil Texture": "characters/shared/textures/Character/Eye/T_AnimalEyes_Pupil_2.webp",
        "T_AnimalEyes_Iris_1": "characters/shared/textures/Character/Eye/T_AnimalEyes_Iris_1.webp",
        "T_AnimalEyes_Pupil_2": "characters/shared/textures/Character/Eye/T_AnimalEyes_Pupil_2.webp"
    },
    "id": "baryonyx",
    "materialRoles": {
        "m_masterskin_dinosaur": "body",
        "m_runtimegoreskin_dinosaur": "body",
        "m_runtimegoreskin_dinosaur_vtx": "body",
        "mi_baryonyx_body": "body",
        "mi_baryonyx_body_runtimegore": "body",
        "mi_baryonyx_eye": "eyes",
        "mi_compsognathus_body": "body",
        "mi_compsognathus_body_runtimegore": "body",
        "mi_compsognathus_body_vtx_runtimegore": "body",
        "mi_compsognathus_eye": "eyes",
        "mi_dinosaurskin_base_runtimegore": "body",
        "mi_parasaurolophus_body": "body",
        "mi_parasaurolophus_body_runtimegore": "body",
        "mi_parasaurolophus_eye": "eyes",
        "mi_psittacosaurus_body": "body",
        "mi_psittacosaurus_body_masked": "body",
        "mi_psittacosaurus_body_masked_runtimegore": "body",
        "mi_psittacosaurus_body_runtimegore": "body",
        "mi_psittacosaurus_eye": "eyes",
        "mi_pterodactylus_body": "body",
        "mi_pterodactylus_body_runtimegore": "body",
        "mi_pterodactylus_body_vtx": "body",
        "mi_pterodactylus_body_vtx_runtimegore": "body",
        "mi_pterodactylus_eye": "eyes",
        "mi_quetzalcoatlus_body": "body",
        "mi_quetzalcoatlus_body_runtimegore": "body",
        "mi_quetzalcoatlus_eye": "eyes",
        "mi_spinosaurus_body_runtimegore": "body"
    },
    "model": "characters/baryonyx/model.glb",
    "morphTargets": [
        "Baryonyx_Adult_Master",
        "Baryonyx_Elder_Master",
        "Baryonyx_Juvenile_Morph",
        "BodyGore",
        "LegGore",
        "NeckGore"
    ],
    "name": "Baryonyx",
    "nativeGrowth": {
        "curve": [
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0,
                "value": 0
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.25,
                "value": 0.25
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.37,
                "value": 0.5
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.5,
                "value": 0.65
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.75,
                "value": 0.75000006
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.875,
                "value": 1
            }
        ],
        "flags": {},
        "morphs": {}
    },
    "opacityMaskClipValue": 0.33,
    "scaleCurves": {
        "ordinary": [
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0,
                "value": 0.115
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.25,
                "value": 0.25
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.5,
                "value": 0.75
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.75,
                "value": 1
            }
        ],
        "prime": [
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0,
                "value": 0.115
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.25,
                "value": 0.25
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.5,
                "value": 0.75
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.75,
                "value": 1
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 1,
                "value": 1.05
            }
        ]
    },
    "skinBindings": {
        "Adult_Base_ColorOverlay": {
            "path": "characters/baryonyx/textures/T_Baryonyx_Adult_Pattern_1.webp"
        },
        "Base_Mask": {
            "path": "characters/baryonyx/textures/T_Baryonyx_Mask_TMC.webp"
        },
        "Base_NormalMap": {
            "path": "characters/baryonyx/textures/T_Baryonyx_N.webp"
        },
        "Base_RoughAlbedoCavityMap": {
            "path": "characters/baryonyx/textures/T_Baryonyx_Mask_RAC.webp"
        },
        "Base_VFX_Mask": {
            "path": "characters/baryonyx/textures/T_Baryonix_VFX_M.webp"
        },
        "BonePositionTexture": {
            "path": "characters/shared/textures/DefaultTexture.webp"
        },
        "BoneRotationTexture": {
            "path": "characters/shared/textures/DefaultTexture.webp"
        },
        "BoneWeightsTexture": {
            "path": "characters/shared/textures/DefaultTexture.webp"
        },
        "Detail_NormalMap": {
            "path": "characters/shared/textures/Character/Skin/T_DinoSkinDetail_5_N.webp"
        },
        "Hatchling_Base_ColorOverlay": {
            "path": "characters/baryonyx/textures/T_Baryonyx_Hatchling_Pattern.webp"
        },
        "Juvenile_Base_ColorOverlay": {
            "path": "characters/baryonyx/textures/T_Baryonyx_Juvenile_Pattern.webp"
        },
        "PM_Diffuse": {
            "path": "characters/baryonyx/textures/T_Baryonyx_Mask_RAC.webp"
        },
        "PM_Normals": {
            "path": "characters/shared/textures/Character/Skin/T_DinoSkinDetail_5_N.webp"
        },
        "T_Baryonix_VFX_M": {
            "path": "characters/baryonyx/textures/T_Baryonix_VFX_M.webp"
        },
        "T_Baryonyx_Mask_TMC": {
            "path": "characters/baryonyx/textures/T_Baryonyx_Mask_TMC.webp"
        }
    },
    "skinColors": {
        "ClawColor": {
            "a": 1,
            "b": 0.065104,
            "g": 0.089582,
            "hex": "595448",
            "r": 0.1
        },
        "Color1_RedLayer": {
            "a": 1,
            "b": 0.152926,
            "g": 0.132868,
            "hex": "4C666D",
            "r": 0.072272
        },
        "Color2_GreenLayer": {
            "a": 1,
            "b": 0.191202,
            "g": 0.266356,
            "hex": "9F8D79",
            "r": 0.346704
        },
        "Color3_BlueLayer": {
            "a": 1,
            "b": 0.042311,
            "g": 0.06301,
            "hex": "6D473A",
            "r": 0.152926
        },
        "Color4_CyanLayer": {
            "a": 1,
            "b": 0.08022,
            "g": 0.152926,
            "hex": "926D50",
            "r": 0.287441
        },
        "Color5_MagentaLayer": {
            "a": 1,
            "b": 0.013702,
            "g": 0.013702,
            "hex": "1F1F1F",
            "r": 0.013702
        },
        "Color6_YellowLayer": {
            "a": 1,
            "b": 0,
            "g": 0,
            "hex": "000000",
            "r": 0
        },
        "Detail_Normal_Intensity": {
            "a": 1,
            "b": 1,
            "g": 2,
            "hex": "FFFFFF",
            "r": 2
        },
        "MinBBox": {
            "a": 0,
            "b": 0,
            "g": 0,
            "hex": "000000",
            "r": 0
        },
        "MouthColor": {
            "a": 1,
            "b": 0.17946799,
            "g": 0.2230473,
            "hex": "AA8275",
            "r": 0.4
        },
        "SizeBBox": {
            "a": 0,
            "b": 0,
            "g": 0,
            "hex": "000000",
            "r": 0
        },
        "TeethColor": {
            "a": 1,
            "b": 0.175,
            "g": 0.25226068,
            "hex": "A08A74",
            "r": 0.35
        }
    },
    "skinMasked": false,
    "skinPatterns": [
        {
            "name": "Pattern1",
            "nativeIndex": 0,
            "textures": {
                "adult": "characters/baryonyx/textures/T_Baryonyx_Adult_Pattern_1.webp",
                "hatchling": "characters/baryonyx/textures/T_Baryonyx_Hatchling_Pattern.webp",
                "juvenile": "characters/baryonyx/textures/T_Baryonyx_Juvenile_Pattern.webp"
            },
            "themes": [
                {
                    "key": "Default",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_GreenLayer.webp"
                            }
                        ]
                    }
                }
            ]
        },
        {
            "name": "Pattern2",
            "nativeIndex": 1,
            "textures": {
                "adult": "characters/baryonyx/textures/T_Baryonyx_Adult_Pattern_2.webp",
                "hatchling": "characters/baryonyx/textures/T_Baryonyx_Hatchling_Pattern.webp",
                "juvenile": "characters/baryonyx/textures/T_Baryonyx_Juvenile_Pattern.webp"
            },
            "themes": [
                {
                    "key": "Default",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_GreenLayer.webp"
                            }
                        ]
                    }
                },
                {
                    "key": "Secondary",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_GreenLayer.webp"
                            },
                            {
                                "key": "Mouth",
                                "texture": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_MouthColor.webp"
                            }
                        ]
                    }
                }
            ]
        },
        {
            "name": "Pattern3",
            "nativeIndex": 2,
            "textures": {
                "adult": "characters/baryonyx/textures/T_Baryonyx_Adult_Pattern_3.webp",
                "hatchling": "characters/baryonyx/textures/T_Baryonyx_Hatchling_Pattern.webp",
                "juvenile": "characters/baryonyx/textures/T_Baryonyx_Juvenile_Pattern.webp"
            },
            "themes": [
                {
                    "key": "Default",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_GreenLayer.webp"
                            }
                        ]
                    }
                },
                {
                    "key": "Secondary",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_GreenLayer.webp"
                            },
                            {
                                "key": "Mouth",
                                "texture": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_MouthColor.webp"
                            }
                        ]
                    }
                }
            ]
        },
        {
            "name": "Pattern4",
            "nativeIndex": 3,
            "textures": {
                "adult": "characters/baryonyx/textures/T_Baryonyx_Adult_Pattern_4_Royal.webp",
                "hatchling": "characters/baryonyx/textures/T_Baryonyx_Hatchling_Pattern.webp",
                "juvenile": "characters/baryonyx/textures/T_Baryonyx_Juvenile_Pattern.webp"
            },
            "themes": [
                {
                    "key": "Default",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/baryonyx/textures/Gradients/Palette4Royal/T_Baryonyx_palette4_Royal_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/baryonyx/textures/Gradients/Palette4Royal/T_Baryonyx_palette4_Royal_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/baryonyx/textures/Gradients/Palette4Royal/T_Baryonyx_palette4_Royal_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/baryonyx/textures/Gradients/Palette4Royal/T_Baryonyx_palette4_Royal_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/baryonyx/textures/Gradients/Palette4Royal/T_Baryonyx_palette4_Royal_GreenLayer.webp"
                            },
                            {
                                "key": "Mouth",
                                "texture": "characters/baryonyx/textures/Gradients/Palette4Royal/T_Baryonyx_palette4_Royal_MouthColor.webp"
                            }
                        ]
                    }
                }
            ]
        },
        {
            "name": "Pattern5",
            "nativeIndex": 4,
            "textures": {
                "adult": "characters/baryonyx/textures/T_Baryonyx_Adult_Pattern_5_Brindle.webp",
                "hatchling": "characters/baryonyx/textures/T_Baryonyx_Juvenile_Pattern_5.webp",
                "juvenile": "characters/baryonyx/textures/T_Baryonyx_Juvenile_Pattern_5.webp"
            },
            "themes": [
                {
                    "key": "Default",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/baryonyx/textures/Gradients/Palette5Brindle/T_Baryonyx_palette5_Brindle_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/baryonyx/textures/Gradients/Palette5Brindle/T_Baryonyx_palette5_Brindle_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/baryonyx/textures/Gradients/Palette5Brindle/T_Baryonyx_palette5_Brindle_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/baryonyx/textures/Gradients/Palette5Brindle/T_Baryonyx_palette5_Brindle_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/baryonyx/textures/Gradients/Palette5Brindle/T_Baryonyx_palette5_Brindle_GreenLayer.webp"
                            },
                            {
                                "key": "Mouth",
                                "texture": "characters/baryonyx/textures/Gradients/Palette5Brindle/T_Baryonyx_palette5_Brindle_MouthColor.webp"
                            }
                        ]
                    }
                }
            ]
        },
        {
            "name": "Pattern6",
            "nativeIndex": 5,
            "textures": {
                "adult": "characters/baryonyx/textures/T_Baryonyx_Simple_Skin_Test.webp",
                "hatchling": "characters/baryonyx/textures/T_Baryonyx_Simple_Skin_Test.webp",
                "juvenile": "characters/baryonyx/textures/T_Baryonyx_Simple_Skin_Test.webp"
            },
            "themes": [
                {
                    "key": "Default",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Flank",
                                "texture": "characters/baryonyx/textures/Gradients/Palette6Simple/T_Baryonyx_palette6_Simple_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/baryonyx/textures/Gradients/Palette6Simple/T_Baryonyx_palette6_Simple_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/baryonyx/textures/Gradients/Palette6Simple/T_Baryonyx_palette6_Simple_GreenLayer.webp"
                            },
                            {
                                "key": "Mouth",
                                "texture": "characters/baryonyx/textures/Gradients/Palette6Simple/T_Baryonyx_palette6_Simple_Mouthcolour.webp"
                            }
                        ]
                    }
                }
            ]
        }
    ],
    "skinScalars": {
        "BloodAmount": 0,
        "BoneWeightsRowsPerFrame": 0,
        "CarcassGoreTiling": 0.5,
        "Detail_Scale": 12,
        "DirectionWet": 0,
        "DirtAmount": 0,
        "DryBloodAmount": 0,
        "DryDuckweedAmount": 0,
        "DryMudAmount": 0,
        "DuckweedAmount": 0,
        "DustAmount": 0,
        "EndFrame": 0,
        "Frame": 0,
        "FullWetAmount": 0,
        "GrowthAmount": 1,
        "HatchlingToJuvenilePoint": 0.33,
        "IsEnvenomated": 0,
        "IsFemale": 0,
        "IsHallucinating": 0,
        "IsSignaling": 0,
        "LowFood": 0,
        "LowHealth": 0,
        "MorphCarcassGore": 0,
        "MouthGore": 0,
        "MudAmount": 0,
        "NumBones": 0,
        "NumFrames": 1,
        "Playrate": 1,
        "PrevFrame": 0,
        "RefractionDepthBias": 0,
        "RottenCarcassGore": 0,
        "SS_Mask_Intensity": 0.2,
        "SampleRate": 30,
        "SandAmount": 0,
        "SkinNoiseTiling": 8,
        "StartFrame": 0,
        "TimeOffset": 0,
        "VomitAmount": 0
    },
    "textures": [
        {
            "name": "T_Baryonyx_palette1_BlueLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_BlueLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette1_CyanLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_CyanLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette1_GreenLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_GreenLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette1_MagentaLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_MagentaLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette1_RedLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette1/T_Baryonyx_palette1_RedLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette2_BlueLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_BlueLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette2_CyanLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_CyanLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette2_GreenLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_GreenLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette2_MagentaLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_MagentaLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette2_MouthColor.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_MouthColor.webp"
        },
        {
            "name": "T_Baryonyx_palette2_RedLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette2/T_Baryonyx_palette2_RedLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette4_Royal_BlueLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette4Royal/T_Baryonyx_palette4_Royal_BlueLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette4_Royal_CyanLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette4Royal/T_Baryonyx_palette4_Royal_CyanLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette4_Royal_GreenLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette4Royal/T_Baryonyx_palette4_Royal_GreenLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette4_Royal_MagentaLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette4Royal/T_Baryonyx_palette4_Royal_MagentaLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette4_Royal_MouthColor.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette4Royal/T_Baryonyx_palette4_Royal_MouthColor.webp"
        },
        {
            "name": "T_Baryonyx_palette4_Royal_RedLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette4Royal/T_Baryonyx_palette4_Royal_RedLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette5_Brindle_BlueLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette5Brindle/T_Baryonyx_palette5_Brindle_BlueLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette5_Brindle_CyanLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette5Brindle/T_Baryonyx_palette5_Brindle_CyanLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette5_Brindle_GreenLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette5Brindle/T_Baryonyx_palette5_Brindle_GreenLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette5_Brindle_MagentaLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette5Brindle/T_Baryonyx_palette5_Brindle_MagentaLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette5_Brindle_MouthColor.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette5Brindle/T_Baryonyx_palette5_Brindle_MouthColor.webp"
        },
        {
            "name": "T_Baryonyx_palette5_Brindle_RedLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette5Brindle/T_Baryonyx_palette5_Brindle_RedLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette6_Simple_BlueLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette6Simple/T_Baryonyx_palette6_Simple_BlueLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette6_Simple_CyanLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette6Simple/T_Baryonyx_palette6_Simple_CyanLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette6_Simple_GreenLayer.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette6Simple/T_Baryonyx_palette6_Simple_GreenLayer.webp"
        },
        {
            "name": "T_Baryonyx_palette6_Simple_Mouthcolour.webp",
            "path": "characters/baryonyx/textures/Gradients/Palette6Simple/T_Baryonyx_palette6_Simple_Mouthcolour.webp"
        },
        {
            "name": "T_Baryonix_VFX_M.webp",
            "path": "characters/baryonyx/textures/T_Baryonix_VFX_M.webp"
        },
        {
            "name": "T_Baryonyx_Adult_Pattern_1.webp",
            "path": "characters/baryonyx/textures/T_Baryonyx_Adult_Pattern_1.webp"
        },
        {
            "name": "T_Baryonyx_Adult_Pattern_2.webp",
            "path": "characters/baryonyx/textures/T_Baryonyx_Adult_Pattern_2.webp"
        },
        {
            "name": "T_Baryonyx_Adult_Pattern_3.webp",
            "path": "characters/baryonyx/textures/T_Baryonyx_Adult_Pattern_3.webp"
        },
        {
            "name": "T_Baryonyx_Adult_Pattern_4_Royal.webp",
            "path": "characters/baryonyx/textures/T_Baryonyx_Adult_Pattern_4_Royal.webp"
        },
        {
            "name": "T_Baryonyx_Adult_Pattern_5_Brindle.webp",
            "path": "characters/baryonyx/textures/T_Baryonyx_Adult_Pattern_5_Brindle.webp"
        },
        {
            "name": "T_Baryonyx_Hatchling_Pattern.webp",
            "path": "characters/baryonyx/textures/T_Baryonyx_Hatchling_Pattern.webp"
        },
        {
            "name": "T_Baryonyx_Juvenile_Pattern.webp",
            "path": "characters/baryonyx/textures/T_Baryonyx_Juvenile_Pattern.webp"
        },
        {
            "name": "T_Baryonyx_Juvenile_Pattern_5.webp",
            "path": "characters/baryonyx/textures/T_Baryonyx_Juvenile_Pattern_5.webp"
        },
        {
            "name": "T_Baryonyx_Mask_RAC.webp",
            "path": "characters/baryonyx/textures/T_Baryonyx_Mask_RAC.webp"
        },
        {
            "name": "T_Baryonyx_Mask_TMC.webp",
            "path": "characters/baryonyx/textures/T_Baryonyx_Mask_TMC.webp"
        },
        {
            "name": "T_Baryonyx_N.webp",
            "path": "characters/baryonyx/textures/T_Baryonyx_N.webp"
        },
        {
            "name": "T_Baryonyx_Simple_Skin_Test.webp",
            "path": "characters/baryonyx/textures/T_Baryonyx_Simple_Skin_Test.webp"
        }
    ],
    "animations": animations
};
