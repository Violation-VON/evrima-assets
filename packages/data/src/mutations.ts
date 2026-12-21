// Generated from extracted game data. Do not edit by hand.

import { Diet } from "./characters.js";

/** Represents a native mutation definition. */
export interface Mutation {
    /** In-game description. */
    description: string;
    /** Dietary restriction. */
    diet: Diet;
    /** Indicates an exceptional classification in the native mutation type. */
    exceptional: boolean;
    /** Indicates whether selection is restricted to females. */
    femaleOnly: boolean;
    /** Indicates whether the native definition specifies an unlock requirement. */
    requiresUnlock: boolean;
    /** Native effect values in EffectValue, EffectValueLife2, EffectValueLife3 order. */
    values: [number, number, number];
}

/** Mutation definitions indexed by name. */
export const mutations = {
    "Accelerated Prey Drive": {
        "description": "Deal more damage to animals with low health",
        "diet": Diet.CARNIVORE,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.1,
            0.15,
            0.2
        ]
    },
    "Advanced Gestation": {
        "description": "Faster Egg Gestation/Incubation/Cooldown Rate",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": true,
        "requiresUnlock": false,
        "values": [
            0.5,
            0.75,
            1
        ]
    },
    "Augmented Tapetum": {
        "description": "Have increased vision at night",
        "diet": Diet.CARNIVORE,
        "exceptional": true,
        "femaleOnly": false,
        "requiresUnlock": true,
        "values": [
            1,
            2,
            3
        ]
    },
    "Barometric Sensitivity": {
        "description": "Receive an indication prior to storms or droughts, no value",
        "diet": Diet.HERBIVORE,
        "exceptional": true,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            1,
            1,
            1
        ]
    },
    "Cannibalistic": {
        "description": "For species that are not, by default, cannibals. Adds their own species as a preferred prey for nutrients, no value",
        "diet": Diet.CARNIVORE,
        "exceptional": true,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            1,
            1,
            1
        ]
    },
    "Cellular Regeneration": {
        "description": "Recovers health slightly faster",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.1,
            0.15,
            0.25
        ]
    },
    "Congenital Hypoalgesia": {
        "description": "Reduce incoming damage when fighting larger species",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.15,
            0.2,
            0.25
        ]
    },
    "Efficient Digestion": {
        "description": "Your food drains more slowly",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.2,
            0.25,
            0.3
        ]
    },
    "Enhanced Digestion": {
        "description": "Decrease nutrition decay rate",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": true,
        "values": [
            0.1,
            0.15,
            0.25
        ]
    },
    "Enlarged meniscus": {
        "description": "Fall damage hits stamina before draining health, no value",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            1,
            1,
            1
        ]
    },
    "Epidermal Fibrosis": {
        "description": "Increase bleed resistance",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.15,
            0.2,
            0.25
        ]
    },
    "Featherweight": {
        "description": "Your footprints fade much faster",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.15,
            0.35,
            0.5
        ]
    },
    "Heightened Ghrelin": {
        "description": "Increase overeating capacity by a large amount",
        "diet": Diet.ANY,
        "exceptional": true,
        "femaleOnly": false,
        "requiresUnlock": true,
        "values": [
            0.25,
            0.5,
            0.75
        ]
    },
    "Hematophagy": {
        "description": "Restore some thirst when eating",
        "diet": Diet.CARNIVORE,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.15,
            0.25,
            0.35
        ]
    },
    "Hemomania": {
        "description": "Do extra damage on a bleeding target",
        "diet": Diet.CARNIVORE,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.05,
            0.07,
            0.1
        ]
    },
    "Hydrodynamic": {
        "description": "Increased swimming speed",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.15,
            0.2,
            0.25
        ]
    },
    "Hydroregenerative": {
        "description": "Recover health faster during rain",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.25,
            0.5,
            0.75
        ]
    },
    "Hypermetabolic Inanition": {
        "description": "The less hunger you have, the more damage you deal",
        "diet": Diet.CARNIVORE,
        "exceptional": true,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.15,
            0.2,
            0.25
        ]
    },
    "Hypervigilance": {
        "description": "Increases camera angles when eating and drinking. Increases footsteps audio from others",
        "diet": Diet.HERBIVORE,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.5,
            0.6,
            0.7
        ]
    },
    "Increased Inspiratory Capacity": {
        "description": "Increased O2 capacity",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.15,
            0.2,
            0.25
        ]
    },
    "Infrasound Communication": {
        "description": "Make significantly less noise when talking in chat",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.5,
            0.6,
            0.7
        ]
    },
    "Multichambered Lungs": {
        "description": "Reduce stamina regeneration threshold",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": true,
        "values": [
            0.05,
            0.1,
            0.15
        ]
    },
    "NHJ-INF": {
        "description": "N&%J3, 8iU$&#@0, no value",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            1,
            1,
            1
        ]
    },
    "NHJ-UND": {
        "description": "N&%J3, 7ie%$*#, no value",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            1,
            1,
            1
        ]
    },
    "Nocturnal": {
        "description": "Faster health / locked health recovery during the night",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.05,
            0.07,
            0.1
        ]
    },
    "Osteophagic": {
        "description": "Able to consume bones to regenerate fractures faster",
        "diet": Diet.CARNIVORE,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": true,
        "values": [
            0.15,
            0.2,
            0.3
        ]
    },
    "Osteosclerosis": {
        "description": "Resist or Reduce Fracture damage",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.2,
            0.25,
            0.3
        ]
    },
    "Parthenogenesis": {
        "description": "Allows the player to nest without a mate, no value",
        "diet": Diet.ANY,
        "exceptional": true,
        "femaleOnly": true,
        "requiresUnlock": false,
        "values": [
            1,
            1,
            1
        ]
    },
    "Photosynthetic Regeneration": {
        "description": "Regenerates stamina faster during the day",
        "diet": Diet.HERBIVORE,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.1,
            0.15,
            0.2
        ]
    },
    "Photosynthetic Tissue": {
        "description": "Faster health / locked health recovery during the day",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.05,
            0.07,
            0.1
        ]
    },
    "Prolific Reproduction": {
        "description": "Your babies have increased health and stamina regen. Your babies require less food. Your babies grow faster",
        "diet": Diet.ANY,
        "exceptional": true,
        "femaleOnly": true,
        "requiresUnlock": false,
        "values": [
            0.1,
            0.15,
            0.2
        ]
    },
    "Reabsorption": {
        "description": "Recover a small amount of water during the rainy weather or while swimming in drinkable water",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            1,
            2,
            3
        ]
    },
    "Reinforced Tendons": {
        "description": "Jumping costs less stamina",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": true,
        "values": [
            0.25,
            0.35,
            0.5
        ]
    },
    "Reniculate Kidneys": {
        "description": "Can drink saltwater, no value",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": true,
        "values": [
            1,
            1,
            1
        ]
    },
    "Sequential Hermaphroditism": {
        "description": "Taking this mutation will change your asset sex. Does not inherit by offspring, no value",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            1,
            1,
            1
        ]
    },
    "Social Behavior": {
        "description": "Increased group size. Only applies to group leader",
        "diet": Diet.HERBIVORE,
        "exceptional": true,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            1.5,
            2,
            3
        ]
    },
    "Submerged Optical Retention": {
        "description": "Increased underwater vision range",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.05,
            0.1,
            0.2
        ]
    },
    "Sustained Hydration": {
        "description": "Your water drains more slowly",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.2,
            0.25,
            0.3
        ]
    },
    "Truculency": {
        "description": "Bucking has a higher chance to dismount latched animals",
        "diet": Diet.HERBIVORE,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.05,
            0.1,
            0.15
        ]
    },
    "Wader": {
        "description": "Less hindered when wading through shallow water",
        "diet": Diet.ANY,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.25,
            0.5,
            0.75
        ]
    },
    "Xerocole Adaptation": {
        "description": "Gain some water when eating plants",
        "diet": Diet.HERBIVORE,
        "exceptional": false,
        "femaleOnly": false,
        "requiresUnlock": false,
        "values": [
            0.15,
            0.2,
            0.25
        ]
    }
} satisfies Record<string, Mutation>;
