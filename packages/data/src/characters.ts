// Generated from extracted game data. Do not edit by hand.

export const enum Diet {
    Herbivore = "herbivore",
    Omnivore = "omnivore",
    Carnivore = "carnivore",
}

export interface Character {
    name: string;
    diet: Diet;
}

export const characters: Record<string, Character> = {
    "allosaurus": {
        "diet": Diet.Carnivore,
        "name": "Allosaurus"
    },
    "austroraptor": {
        "diet": Diet.Carnivore,
        "name": "Austroraptor"
    },
    "baryonyx": {
        "diet": Diet.Carnivore,
        "name": "Baryonyx"
    },
    "beipiaosaurus": {
        "diet": Diet.Omnivore,
        "name": "Beipiaosaurus"
    },
    "carnotaurus": {
        "diet": Diet.Carnivore,
        "name": "Carnotaurus"
    },
    "ceratosaurus": {
        "diet": Diet.Carnivore,
        "name": "Ceratosaurus"
    },
    "deinosuchus": {
        "diet": Diet.Carnivore,
        "name": "Deinosuchus"
    },
    "diabloceratops": {
        "diet": Diet.Herbivore,
        "name": "Diabloceratops"
    },
    "dilophosaurus": {
        "diet": Diet.Carnivore,
        "name": "Dilophosaurus"
    },
    "dryosaurus": {
        "diet": Diet.Herbivore,
        "name": "Dryosaurus"
    },
    "gallimimus": {
        "diet": Diet.Omnivore,
        "name": "Gallimimus"
    },
    "herrerasaurus": {
        "diet": Diet.Carnivore,
        "name": "Herrerasaurus"
    },
    "hypsilophodon": {
        "diet": Diet.Herbivore,
        "name": "Hypsilophodon"
    },
    "kentrosaurus": {
        "diet": Diet.Herbivore,
        "name": "Kentrosaurus"
    },
    "maiasaura": {
        "diet": Diet.Herbivore,
        "name": "Maiasaura"
    },
    "omniraptor": {
        "diet": Diet.Carnivore,
        "name": "Omniraptor"
    },
    "oviraptor": {
        "diet": Diet.Omnivore,
        "name": "Oviraptor"
    },
    "pachycephalosaurus": {
        "diet": Diet.Herbivore,
        "name": "Pachycephalosaurus"
    },
    "pteranodon": {
        "diet": Diet.Carnivore,
        "name": "Pteranodon"
    },
    "stegosaurus": {
        "diet": Diet.Herbivore,
        "name": "Stegosaurus"
    },
    "tenontosaurus": {
        "diet": Diet.Herbivore,
        "name": "Tenontosaurus"
    },
    "triceratops": {
        "diet": Diet.Herbivore,
        "name": "Triceratops"
    },
    "troodon": {
        "diet": Diet.Carnivore,
        "name": "Troodon"
    },
    "tyrannosaurus": {
        "diet": Diet.Carnivore,
        "name": "Tyrannosaurus"
    }
};
