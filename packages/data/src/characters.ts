// Generated from extracted game data. Do not edit by hand.

/** Represents dietary classifications and mutation diet restrictions. */
export const enum Diet {
    HERBIVORE = "herbivore",
    OMNIVORE = "omnivore",
    CARNIVORE = "carnivore",
    /** Indicates no dietary restriction. */
    ANY = "any",
}

/** Represents a character species. */
export interface Character {
    /** Display name. */
    name: string;
    diet: Exclude<Diet, Diet.ANY>;
}

/** Character metadata indexed by species identifier. */
export const characters = {
    "allosaurus": {
        "diet": Diet.CARNIVORE,
        "name": "Allosaurus"
    },
    "austroraptor": {
        "diet": Diet.CARNIVORE,
        "name": "Austroraptor"
    },
    "baryonyx": {
        "diet": Diet.CARNIVORE,
        "name": "Baryonyx"
    },
    "beipiaosaurus": {
        "diet": Diet.OMNIVORE,
        "name": "Beipiaosaurus"
    },
    "carnotaurus": {
        "diet": Diet.CARNIVORE,
        "name": "Carnotaurus"
    },
    "ceratosaurus": {
        "diet": Diet.CARNIVORE,
        "name": "Ceratosaurus"
    },
    "deinosuchus": {
        "diet": Diet.CARNIVORE,
        "name": "Deinosuchus"
    },
    "diabloceratops": {
        "diet": Diet.HERBIVORE,
        "name": "Diabloceratops"
    },
    "dilophosaurus": {
        "diet": Diet.CARNIVORE,
        "name": "Dilophosaurus"
    },
    "dryosaurus": {
        "diet": Diet.HERBIVORE,
        "name": "Dryosaurus"
    },
    "gallimimus": {
        "diet": Diet.OMNIVORE,
        "name": "Gallimimus"
    },
    "herrerasaurus": {
        "diet": Diet.CARNIVORE,
        "name": "Herrerasaurus"
    },
    "hypsilophodon": {
        "diet": Diet.HERBIVORE,
        "name": "Hypsilophodon"
    },
    "kentrosaurus": {
        "diet": Diet.HERBIVORE,
        "name": "Kentrosaurus"
    },
    "maiasaura": {
        "diet": Diet.HERBIVORE,
        "name": "Maiasaura"
    },
    "omniraptor": {
        "diet": Diet.CARNIVORE,
        "name": "Omniraptor"
    },
    "oviraptor": {
        "diet": Diet.OMNIVORE,
        "name": "Oviraptor"
    },
    "pachycephalosaurus": {
        "diet": Diet.HERBIVORE,
        "name": "Pachycephalosaurus"
    },
    "pteranodon": {
        "diet": Diet.CARNIVORE,
        "name": "Pteranodon"
    },
    "stegosaurus": {
        "diet": Diet.HERBIVORE,
        "name": "Stegosaurus"
    },
    "tenontosaurus": {
        "diet": Diet.HERBIVORE,
        "name": "Tenontosaurus"
    },
    "triceratops": {
        "diet": Diet.HERBIVORE,
        "name": "Triceratops"
    },
    "troodon": {
        "diet": Diet.CARNIVORE,
        "name": "Troodon"
    },
    "tyrannosaurus": {
        "diet": Diet.CARNIVORE,
        "name": "Tyrannosaurus"
    }
} satisfies Record<string, Character>;
