// Generated from extracted game data. Do not edit by hand.

import type { CharacterModel } from "../models.js";
import { animations } from "../animations/be2d22dc67f894363619ecda566fd7361d7beb6edc00387cdb638ee3f4313f98.js";

export const model: CharacterModel = {
    "animationBank": "be2d22dc67f894363619ecda566fd7361d7beb6edc00387cdb638ee3f4313f98",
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
                "name": "BP_Allosaurus_Adult_JumpingHoriz",
                "samples": [
                    {
                        "clip": "A_Allosaurus_Adult_JumpHorizDescend_Legacy",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_JumpHorizDescend_Legacy",
                        "position": [
                            400,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_JumpHorizDescend_Legacy",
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
                        "interpolationTime": 0.3
                    },
                    {}
                ],
                "name": "BS_Allosaurus_Adult_AdditiveLean",
                "samples": [
                    {
                        "clip": "A_Allosaurus_WalkFLeanL",
                        "position": [
                            -1,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_WalkFLeanR",
                        "position": [
                            1,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_WalkFLeanL",
                        "position": [
                            -1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_WalkFLeanR",
                        "position": [
                            1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_TrotLeanL",
                        "position": [
                            -1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_TrotLeanR",
                        "position": [
                            1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_SprintLeanL",
                        "position": [
                            -1,
                            4,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_SprintLeanR",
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
                "name": "BS_Allosaurus_Adult_Crouch",
                "samples": [
                    {
                        "clip": "A_Allosaurus_Adult_CrouchMoveF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_CrouchMoveF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_CrouchMoveF",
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
                "name": "BS_Allosaurus_Adult_HillSlide",
                "samples": [
                    {
                        "clip": "A_Allosaurus_Adult_HillSlideR",
                        "position": [
                            -90,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_HillSlideF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_HillSlideL",
                        "position": [
                            90,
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
                "name": "BS_Allosaurus_Adult_Injured_Body_Walking",
                "samples": [
                    {
                        "clip": "A_Allosaurus_Adult_Injured_Body_WalkF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Injured_Body_WalkF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Injured_Body_TrotF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Injured_Body_RunF",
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
                        "interpolationTime": 0.45,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Allosaurus_Adult_Injured_Legs_Walking",
                "samples": [
                    {
                        "clip": "A_Allosaurus_Adult_Injured_Leg_RunF",
                        "position": [
                            0,
                            3,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Injured_Leg_TrotF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Injured_Leg_WalkF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Injured_Leg_WalkF",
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
                        "interpolationTime": 0.3,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {
                        "interpolationTime": 0.45,
                        "interpolationType": "EFilterInterpolationType::BSIT_Average"
                    },
                    {}
                ],
                "name": "BS_Allosaurus_Adult_Injured_LegsBody_Walking",
                "samples": [
                    {
                        "clip": "A_Allosaurus_Adult_Injured_LegBody_RunF",
                        "position": [
                            0,
                            3,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Injured_LegBody_TrotF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Injured_LegBody_WalkF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Injured_LegBody_WalkF",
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
                    {},
                    {},
                    {}
                ],
                "name": "BS_Allosaurus_Adult_Slide",
                "samples": [
                    {
                        "clip": "A_Allosaurus_Adult_SlideF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_SlideR",
                        "position": [
                            -90,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_SlideB",
                        "position": [
                            -180,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_SlideL",
                        "position": [
                            90,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_SlideB",
                        "position": [
                            180,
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
                "name": "BS_Allosaurus_Adult_Swim",
                "samples": [
                    {
                        "clip": "A_Allosaurus_Swim",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Swim",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_SwimTurnLeft",
                        "position": [
                            -1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_SwimTurnLeft",
                        "position": [
                            -1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_SwimTurnRight",
                        "position": [
                            1,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_SwimTurnRight",
                        "position": [
                            1,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Swim",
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
                "name": "BS_Allosaurus_Adult_Walk",
                "samples": [
                    {
                        "clip": "A_Allosaurus_Adult_TrotF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_WalkF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_WalkF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_RunF",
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
                "name": "BS_Allosaurus_Adult_Walk_Aggressive",
                "samples": [
                    {
                        "clip": "A_Allosaurus_Adult_Ambush_TrotF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Ambush_WalkF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Ambush_Idle",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Ambush_RunF",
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
                "name": "BS_Allosaurus_Juvenile_Walk",
                "samples": [
                    {
                        "clip": "A_Allosaurus_Adult_TrotF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_WalkF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_WalkF",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Juvenile_RunF",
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
                "name": "BS_Allosaurus_Juvenile_Walk_Aggressive",
                "samples": [
                    {
                        "clip": "A_Allosaurus_Adult_Ambush_TrotF",
                        "position": [
                            0,
                            2,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Ambush_WalkF",
                        "position": [
                            0,
                            1,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Adult_Ambush_Idle",
                        "position": [
                            0,
                            0,
                            0
                        ]
                    },
                    {
                        "clip": "A_Allosaurus_Juvenile_Ambush_RunF",
                        "position": [
                            0,
                            3,
                            0
                        ]
                    }
                ]
            }
        ],
        "transitions": []
    },
    "bytes": 1157980,
    "displayName": "Allosaurus",
    "eyeColors": {
        "Color_Iris_Primary": {
            "a": 1,
            "b": 0.076172,
            "g": 0.333824,
            "hex": "E99C4E",
            "r": 0.8125
        },
        "Color_Iris_Secondary": {
            "a": 1,
            "b": 0.235,
            "g": 0.6125,
            "hex": "FFCE85",
            "r": 2.5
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
        "Iris_Blur": 5,
        "Iris_Outline_Scale": 0.75,
        "Iris_Scale": 0.6,
        "IsCarcass": 0,
        "Pupil Scale": 0.25,
        "RefractionDepthBias": 0
    },
    "eyeTextures": {
        "Iris Texture": "characters/shared/textures/Character/Eye/T_AnimalEyes_Iris_1.webp",
        "Pupil Texture": "characters/shared/textures/Character/Eye/T_AnimalEyes_Pupil_3.webp",
        "T_AnimalEyes_Pupil_3": "characters/shared/textures/Character/Eye/T_AnimalEyes_Pupil_3.webp"
    },
    "id": "allosaurus",
    "materialRoles": {
        "m_masterskin_dinosaur": "body",
        "m_runtimegoreskin_dinosaur": "body",
        "m_runtimegoreskin_dinosaur_vtx": "body",
        "mi_allosaurus_body": "body",
        "mi_allosaurus_body_runtimegore": "body",
        "mi_allosaurus_eye": "eyes",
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
    "model": "characters/allosaurus/model.glb",
    "morphTargets": [
        "Allosaurus_Adult_Master",
        "Allosaurus_Elder_Master",
        "Allosaurus_Juvenile_Morph",
        "BodyGore",
        "LegGore",
        "NeckGore"
    ],
    "name": "Allosaurus",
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
                "arriveTangentWeight": 0.083333336,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0.06437794,
                "leaveTangentWeight": 0.3362632,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.25,
                "value": 0.3
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.375,
                "value": 0.35
            },
            {
                "arriveTangent": 1.4,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 1.4,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.5,
                "value": 0.79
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
                "arriveTangentWeight": 0.083333336,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0.06437794,
                "leaveTangentWeight": 0.3362632,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.25,
                "value": 0.3
            },
            {
                "arriveTangent": 0,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 0,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.375,
                "value": 0.35
            },
            {
                "arriveTangent": 1.4,
                "arriveTangentWeight": 0,
                "interpMode": "RCIM_Linear",
                "leaveTangent": 1.4,
                "leaveTangentWeight": 0,
                "tangentMode": "RCTM_Auto",
                "tangentWeightMode": "RCTWM_WeightedNone",
                "time": 0.5,
                "value": 0.79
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
                "value": 1.1
            }
        ]
    },
    "skinBindings": {
        "Adult_Base_ColorOverlay": {
            "path": "characters/allosaurus/textures/T_Allosaurus_Adult_Pattern_1.webp"
        },
        "Base_Mask": {
            "path": "characters/allosaurus/textures/T_Allosaurus_M.webp"
        },
        "Base_NormalMap": {
            "path": "characters/allosaurus/textures/T_Allosaurus_N.webp"
        },
        "Base_RoughAlbedoCavityMap": {
            "path": "characters/allosaurus/textures/T_Allosaurus_RAC.webp"
        },
        "Base_VFX_Mask": {
            "path": "characters/allosaurus/textures/T_Allosaurus_Mask_VFX.webp"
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
            "path": "characters/shared/textures/T_DinoDetail4A_N.webp"
        },
        "Hatchling_Base_ColorOverlay": {
            "path": "characters/allosaurus/textures/T_Allosaurus_Hatchling_Pattern.webp"
        },
        "Juvenile_Base_ColorOverlay": {
            "path": "characters/allosaurus/textures/T_Allosaurus_Juvenile_Pattern.webp"
        },
        "PM_Diffuse": {
            "path": "characters/allosaurus/textures/T_Allosaurus_RAC.webp"
        },
        "PM_Normals": {
            "path": "characters/allosaurus/textures/T_Allosaurus_N.webp"
        },
        "T_Allosaurus_M": {
            "path": "characters/allosaurus/textures/T_Allosaurus_M.webp"
        },
        "T_Allosaurus_Mask_VFX": {
            "path": "characters/allosaurus/textures/T_Allosaurus_Mask_VFX.webp"
        },
        "T_RexAdult_Base_M": {
            "path": "characters/shared/textures/T_RexAdult_Base_M.webp"
        }
    },
    "skinColors": {
        "ClawColor": {
            "a": 1,
            "b": 0.020345,
            "g": 0.027994,
            "hex": "312E27",
            "r": 0.03125
        },
        "Color1_RedLayer": {
            "a": 1,
            "b": 0.048172,
            "g": 0.040915,
            "hex": "5E393E",
            "r": 0.111932
        },
        "Color2_GreenLayer": {
            "a": 1,
            "b": 0.155926,
            "g": 0.181164,
            "hex": "83766E",
            "r": 0.226966
        },
        "Color3_BlueLayer": {
            "a": 1,
            "b": 0.052861,
            "g": 0.057805,
            "hex": "4A4441",
            "r": 0.068478
        },
        "Color4_CyanLayer": {
            "a": 1,
            "b": 0.057805,
            "g": 0.114435,
            "hex": "755F44",
            "r": 0.177888
        },
        "Color5_MagentaLayer": {
            "a": 1,
            "b": 0.019382,
            "g": 0.0185,
            "hex": "252526",
            "r": 0.0185
        },
        "Color6_YellowLayer": {
            "a": 1,
            "b": 0.552083,
            "g": 0.804129,
            "hex": "FFE8C4",
            "r": 1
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
            "b": 0.049121,
            "g": 0.058436,
            "hex": "61443E",
            "r": 0.119792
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
                "adult": "characters/allosaurus/textures/T_Allosaurus_Adult_Pattern_1.webp",
                "hatchling": "characters/allosaurus/textures/T_Allosaurus_Hatchling_Pattern.webp",
                "juvenile": "characters/allosaurus/textures/T_Allosaurus_Juvenile_Pattern.webp"
            },
            "themes": [
                {
                    "key": "Default",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_GreenLayer.webp"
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
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_GreenLayer.webp"
                            }
                        ]
                    }
                },
                {
                    "key": "Tertiary",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_GreenLayer.webp"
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
                "adult": "characters/allosaurus/textures/T_Allosaurus_Adult_Pattern_2.webp",
                "hatchling": "characters/allosaurus/textures/T_Allosaurus_Hatchling_Pattern.webp",
                "juvenile": "characters/allosaurus/textures/T_Allosaurus_Juvenile_Pattern.webp"
            },
            "themes": [
                {
                    "key": "Default",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_GreenLayer.webp"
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
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_GreenLayer.webp"
                            }
                        ]
                    }
                },
                {
                    "key": "Tertiary",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_GreenLayer.webp"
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
                "adult": "characters/allosaurus/textures/T_Allosaurus_Adult_Pattern_3.webp",
                "hatchling": "characters/allosaurus/textures/T_Allosaurus_Hatchling_Pattern.webp",
                "juvenile": "characters/allosaurus/textures/T_Allosaurus_Juvenile_Pattern.webp"
            },
            "themes": [
                {
                    "key": "Default",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_GreenLayer.webp"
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
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_GreenLayer.webp"
                            }
                        ]
                    }
                },
                {
                    "key": "Tertiary",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Male Display",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_RedLayer.webp"
                            },
                            {
                                "key": "Markings",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_MagentaLayer.webp"
                            },
                            {
                                "key": "Flank",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_BlueLayer.webp"
                            },
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_GreenLayer.webp"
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
                "adult": "characters/allosaurus/textures/T_Allosaurus_Simple_Skin_Test.webp",
                "hatchling": "characters/allosaurus/textures/T_Allosaurus_Simple_Skin_Test.webp",
                "juvenile": "characters/allosaurus/textures/T_Allosaurus_Simple_Skin_Test.webp"
            },
            "themes": [
                {
                    "key": "Default",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette4_SimpleBrown/T_Allosaurus_palette4_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette4_SimpleBrown/T_Allosaurus_palette4_GreenLayer.webp"
                            }
                        ]
                    }
                },
                {
                    "key": "Secondary",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette5_SimpleGrey/T_Allosaurus_palette5_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette5_SimpleGrey/T_Allosaurus_palette5_GreenLayer.webp"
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
                "adult": "characters/allosaurus/textures/Allosaurus_Spotted_Test1.webp",
                "hatchling": "characters/allosaurus/textures/Allosaurus_Spotted_Test1.webp",
                "juvenile": "characters/allosaurus/textures/Allosaurus_Spotted_Test1.webp"
            },
            "themes": [
                {
                    "key": "Default",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_CyanLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_GreenLayer.webp"
                            }
                        ]
                    }
                },
                {
                    "key": "Secondary",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Body",
                                "texture": "characters/austroraptor/textures/Gradients/Palette5/T_Austroraptor_palette5_BlueLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/austroraptor/textures/Gradients/Palette5/T_Austroraptor_palette5_CyanLayer.webp"
                            }
                        ]
                    }
                },
                {
                    "key": "Tertiary",
                    "value": {
                        "colorsBySection": [
                            {
                                "key": "Body",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_BlueLayer.webp"
                            },
                            {
                                "key": "Underbelly",
                                "texture": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_GreenLayer.webp"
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
            "name": "Allosaurus_Spotted_Test1.webp",
            "path": "characters/allosaurus/textures/Allosaurus_Spotted_Test1.webp"
        },
        {
            "name": "T_Allosaurus_Palette1_BlueLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_BlueLayer.webp"
        },
        {
            "name": "T_Allosaurus_Palette1_CyanLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_CyanLayer.webp"
        },
        {
            "name": "T_Allosaurus_Palette1_GreenLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_GreenLayer.webp"
        },
        {
            "name": "T_Allosaurus_Palette1_MagentaLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_MagentaLayer.webp"
        },
        {
            "name": "T_Allosaurus_Palette1_RedLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette1/T_Allosaurus_Palette1_RedLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette2_BlueLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_BlueLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette2_CyanLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_CyanLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette2_GreenLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_GreenLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette2_MagentaLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_MagentaLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette2_RedLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette2/T_Allosaurus_palette2_RedLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette3_BlueLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_BlueLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette3_CyanLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_CyanLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette3_GreenLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_GreenLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette3_MagentaLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_MagentaLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette3_RedLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette3/T_Allosaurus_palette3_RedLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette4_CyanLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette4_SimpleBrown/T_Allosaurus_palette4_CyanLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette4_GreenLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette4_SimpleBrown/T_Allosaurus_palette4_GreenLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette5_CyanLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette5_SimpleGrey/T_Allosaurus_palette5_CyanLayer.webp"
        },
        {
            "name": "T_Allosaurus_palette5_GreenLayer.webp",
            "path": "characters/allosaurus/textures/Gradients/Palette5_SimpleGrey/T_Allosaurus_palette5_GreenLayer.webp"
        },
        {
            "name": "T_Allosaurus_Adult_Pattern_1.webp",
            "path": "characters/allosaurus/textures/T_Allosaurus_Adult_Pattern_1.webp"
        },
        {
            "name": "T_Allosaurus_Adult_Pattern_2.webp",
            "path": "characters/allosaurus/textures/T_Allosaurus_Adult_Pattern_2.webp"
        },
        {
            "name": "T_Allosaurus_Adult_Pattern_3.webp",
            "path": "characters/allosaurus/textures/T_Allosaurus_Adult_Pattern_3.webp"
        },
        {
            "name": "T_Allosaurus_Hatchling_Pattern.webp",
            "path": "characters/allosaurus/textures/T_Allosaurus_Hatchling_Pattern.webp"
        },
        {
            "name": "T_Allosaurus_Juvenile_Pattern.webp",
            "path": "characters/allosaurus/textures/T_Allosaurus_Juvenile_Pattern.webp"
        },
        {
            "name": "T_Allosaurus_M.webp",
            "path": "characters/allosaurus/textures/T_Allosaurus_M.webp"
        },
        {
            "name": "T_Allosaurus_Mask_VFX.webp",
            "path": "characters/allosaurus/textures/T_Allosaurus_Mask_VFX.webp"
        },
        {
            "name": "T_Allosaurus_N.webp",
            "path": "characters/allosaurus/textures/T_Allosaurus_N.webp"
        },
        {
            "name": "T_Allosaurus_RAC.webp",
            "path": "characters/allosaurus/textures/T_Allosaurus_RAC.webp"
        },
        {
            "name": "T_Allosaurus_Simple_Skin_Test.webp",
            "path": "characters/allosaurus/textures/T_Allosaurus_Simple_Skin_Test.webp"
        },
        {
            "name": "T_Austroraptor_palette5_BlueLayer.webp",
            "path": "characters/austroraptor/textures/Gradients/Palette5/T_Austroraptor_palette5_BlueLayer.webp"
        },
        {
            "name": "T_Austroraptor_palette5_CyanLayer.webp",
            "path": "characters/austroraptor/textures/Gradients/Palette5/T_Austroraptor_palette5_CyanLayer.webp"
        }
    ],
    "animations": animations
};
