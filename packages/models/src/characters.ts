// Generated from extracted game data. Do not edit by hand.

import type { Animation, CharacterModel, Texture } from "./models.js";
import { animations as bank_skel_allosaurus } from "./animations/skel-allosaurus.js";
import { animations as bank_skel_austroraptor } from "./animations/skel-austroraptor.js";
import { animations as bank_skel_baryonyx } from "./animations/skel-baryonyx.js";
import { animations as bank_skel_beipiaosaurus } from "./animations/skel-beipiaosaurus.js";
import { animations as bank_skel_carnotaurus } from "./animations/skel-carnotaurus.js";
import { animations as bank_skel_ceratosaurus } from "./animations/skel-ceratosaurus.js";
import { animations as bank_skel_deinosuchus } from "./animations/skel-deinosuchus.js";
import { animations as bank_skel_diabloceratops } from "./animations/skel-diabloceratops.js";
import { animations as bank_skel_dilophosaurus } from "./animations/skel-dilophosaurus.js";
import { animations as bank_skel_dryosaurus } from "./animations/skel-dryosaurus.js";
import { animations as bank_skel_gallimimus } from "./animations/skel-gallimimus.js";
import { animations as bank_skel_herrerasaurus } from "./animations/skel-herrerasaurus.js";
import { animations as bank_skel_hypsilophodon } from "./animations/skel-hypsilophodon.js";
import { animations as bank_skel_kentrosaurus } from "./animations/skel-kentrosaurus.js";
import { animations as bank_skel_maiasaura } from "./animations/skel-maiasaura.js";
import { animations as bank_skel_omniraptor } from "./animations/skel-omniraptor.js";
import { animations as bank_skel_oviraptor } from "./animations/skel-oviraptor.js";
import { animations as bank_skel_pachycephalosaurus } from "./animations/skel-pachycephalosaurus.js";
import { animations as bank_skel_pteranodon } from "./animations/skel-pteranodon.js";
import { animations as bank_skel_stegosaur } from "./animations/skel-stegosaur.js";
import { animations as bank_skel_tenontosaurus } from "./animations/skel-tenontosaurus.js";
import { animations as bank_skel_triceratops } from "./animations/skel-triceratops.js";
import { animations as bank_skel_troodon } from "./animations/skel-troodon.js";
import { animations as bank_skel_tyrannosaurus } from "./animations/skel-tyrannosaurus.js";
import { model as model_allosaurus } from "./characters/allosaurus.js";
import { model as model_austroraptor } from "./characters/austroraptor.js";
import { model as model_baryonyx } from "./characters/baryonyx.js";
import { model as model_beipiaosaurus } from "./characters/beipiaosaurus.js";
import { model as model_carnotaurus } from "./characters/carnotaurus.js";
import { model as model_ceratosaurus } from "./characters/ceratosaurus.js";
import { model as model_deinosuchus } from "./characters/deinosuchus.js";
import { model as model_diabloceratops } from "./characters/diabloceratops.js";
import { model as model_dilophosaurus } from "./characters/dilophosaurus.js";
import { model as model_dryosaurus } from "./characters/dryosaurus.js";
import { model as model_gallimimus } from "./characters/gallimimus.js";
import { model as model_herrerasaurus } from "./characters/herrerasaurus.js";
import { model as model_hypsilophodon } from "./characters/hypsilophodon.js";
import { model as model_kentrosaurus } from "./characters/kentrosaurus.js";
import { model as model_maiasaura } from "./characters/maiasaura.js";
import { model as model_omniraptor } from "./characters/omniraptor.js";
import { model as model_oviraptor } from "./characters/oviraptor.js";
import { model as model_pachycephalosaurus } from "./characters/pachycephalosaurus.js";
import { model as model_pteranodon } from "./characters/pteranodon.js";
import { model as model_stegosaurus } from "./characters/stegosaurus.js";
import { model as model_tenontosaurus } from "./characters/tenontosaurus.js";
import { model as model_triceratops } from "./characters/triceratops.js";
import { model as model_troodon } from "./characters/troodon.js";
import { model as model_tyrannosaurus } from "./characters/tyrannosaurus.js";

/** Animation clips indexed by skeleton bank identifier. */
export const animationBanks = {
    "skel-allosaurus": bank_skel_allosaurus,
    "skel-austroraptor": bank_skel_austroraptor,
    "skel-baryonyx": bank_skel_baryonyx,
    "skel-beipiaosaurus": bank_skel_beipiaosaurus,
    "skel-carnotaurus": bank_skel_carnotaurus,
    "skel-ceratosaurus": bank_skel_ceratosaurus,
    "skel-deinosuchus": bank_skel_deinosuchus,
    "skel-diabloceratops": bank_skel_diabloceratops,
    "skel-dilophosaurus": bank_skel_dilophosaurus,
    "skel-dryosaurus": bank_skel_dryosaurus,
    "skel-gallimimus": bank_skel_gallimimus,
    "skel-herrerasaurus": bank_skel_herrerasaurus,
    "skel-hypsilophodon": bank_skel_hypsilophodon,
    "skel-kentrosaurus": bank_skel_kentrosaurus,
    "skel-maiasaura": bank_skel_maiasaura,
    "skel-omniraptor": bank_skel_omniraptor,
    "skel-oviraptor": bank_skel_oviraptor,
    "skel-pachycephalosaurus": bank_skel_pachycephalosaurus,
    "skel-pteranodon": bank_skel_pteranodon,
    "skel-stegosaur": bank_skel_stegosaur,
    "skel-tenontosaurus": bank_skel_tenontosaurus,
    "skel-triceratops": bank_skel_triceratops,
    "skel-troodon": bank_skel_troodon,
    "skel-tyrannosaurus": bank_skel_tyrannosaurus,
} satisfies Record<string, Animation[]>;

/** Shared texture assets. */
export const sharedTextures: Texture[] = [
    {
        "name": "defaulttexture.webp",
        "path": "characters/shared/textures/defaulttexture.webp"
    },
    {
        "name": "animaleyes-iris-1.webp",
        "path": "characters/shared/textures/character/eye/animaleyes-iris-1.webp"
    },
    {
        "name": "animaleyes-iris-2.webp",
        "path": "characters/shared/textures/character/eye/animaleyes-iris-2.webp"
    },
    {
        "name": "animaleyes-pupil-1.webp",
        "path": "characters/shared/textures/character/eye/animaleyes-pupil-1.webp"
    },
    {
        "name": "animaleyes-pupil-2.webp",
        "path": "characters/shared/textures/character/eye/animaleyes-pupil-2.webp"
    },
    {
        "name": "animaleyes-pupil-3.webp",
        "path": "characters/shared/textures/character/eye/animaleyes-pupil-3.webp"
    },
    {
        "name": "dinoskindetail-1-n.webp",
        "path": "characters/shared/textures/character/skin/dinoskindetail-1-n.webp"
    },
    {
        "name": "dinoskindetail-4-n.webp",
        "path": "characters/shared/textures/character/skin/dinoskindetail-4-n.webp"
    },
    {
        "name": "dinoskindetail-5-n.webp",
        "path": "characters/shared/textures/character/skin/dinoskindetail-5-n.webp"
    },
    {
        "name": "dinodetail4-n.webp",
        "path": "characters/shared/textures/dinodetail4-n.webp"
    },
    {
        "name": "dinodetail4a-n.webp",
        "path": "characters/shared/textures/dinodetail4a-n.webp"
    },
    {
        "name": "t-rex-adult-base-m.webp",
        "path": "characters/shared/textures/t-rex-adult-base-m.webp"
    }
];

/** Character model metadata indexed by model identifier. */
export const models = {
    "allosaurus": model_allosaurus,
    "austroraptor": model_austroraptor,
    "baryonyx": model_baryonyx,
    "beipiaosaurus": model_beipiaosaurus,
    "carnotaurus": model_carnotaurus,
    "ceratosaurus": model_ceratosaurus,
    "deinosuchus": model_deinosuchus,
    "diabloceratops": model_diabloceratops,
    "dilophosaurus": model_dilophosaurus,
    "dryosaurus": model_dryosaurus,
    "gallimimus": model_gallimimus,
    "herrerasaurus": model_herrerasaurus,
    "hypsilophodon": model_hypsilophodon,
    "kentrosaurus": model_kentrosaurus,
    "maiasaura": model_maiasaura,
    "omniraptor": model_omniraptor,
    "oviraptor": model_oviraptor,
    "pachycephalosaurus": model_pachycephalosaurus,
    "pteranodon": model_pteranodon,
    "stegosaurus": model_stegosaurus,
    "tenontosaurus": model_tenontosaurus,
    "triceratops": model_triceratops,
    "troodon": model_troodon,
    "tyrannosaurus": model_tyrannosaurus,
} satisfies Record<string, CharacterModel>;
