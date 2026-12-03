/* Packed sprite atlas coordinates. Each enemy has a distinct source cell. */
export const SHEET_SIZE = 1536;
export const SHEET_FILE = {
  "creatures-a": "ash-visual/creatures-a.webp",
  "creatures-b": "ash-visual/creatures-b.webp",
  "creatures-c": "ash-visual/creatures-c.webp",
  "creatures-d": "ash-visual/creatures-d.webp",
  "creatures-e": "ash-visual/creatures-e.webp",
  "creatures-f": "ash-visual/creatures-f.webp"
} as const;
export const SPRITE_ATLAS = {
  "cultist": {
    "sheet": "creatures-a",
    "box": [
      7,
      7,
      315,
      354
    ],
    "scale": 1
  },
  "jaw_worm": {
    "sheet": "creatures-a",
    "box": [
      391,
      7,
      356,
      286
    ],
    "scale": 1
  },
  "acid_slime_m": {
    "sheet": "creatures-a",
    "box": [
      775,
      7,
      347,
      249
    ],
    "scale": 1
  },
  "spike_slime_m": {
    "sheet": "creatures-a",
    "box": [
      1159,
      7,
      347,
      308
    ],
    "scale": 1
  },
  "spike_slime_s": {
    "sheet": "creatures-a",
    "box": [
      7,
      391,
      216,
      201
    ],
    "scale": 0.68
  },
  "acid_slime_s": {
    "sheet": "creatures-a",
    "box": [
      391,
      391,
      293,
      172
    ],
    "scale": 0.66
  },
  "looter": {
    "sheet": "creatures-a",
    "box": [
      775,
      391,
      326,
      355
    ],
    "scale": 1
  },
  "green_louse": {
    "sheet": "creatures-a",
    "box": [
      1159,
      391,
      344,
      246
    ],
    "scale": 0.83
  },
  "red_louse": {
    "sheet": "creatures-a",
    "box": [
      7,
      775,
      345,
      234
    ],
    "scale": 0.83
  },
  "fungi_beast": {
    "sheet": "creatures-a",
    "box": [
      391,
      775,
      354,
      353
    ],
    "scale": 1
  },
  "blue_slaver": {
    "sheet": "creatures-a",
    "box": [
      775,
      775,
      336,
      346
    ],
    "scale": 1
  },
  "red_slaver": {
    "sheet": "creatures-a",
    "box": [
      1159,
      775,
      341,
      353
    ],
    "scale": 1
  },
  "gremlin_nob": {
    "sheet": "creatures-b",
    "box": [
      7,
      7,
      359,
      344
    ],
    "scale": 1.05
  },
  "lagavulin": {
    "sheet": "creatures-b",
    "box": [
      391,
      7,
      351,
      354
    ],
    "scale": 1.05
  },
  "sentry": {
    "sheet": "creatures-b",
    "box": [
      775,
      7,
      272,
      347
    ],
    "scale": 1.05
  },
  "acid_slime_l": {
    "sheet": "creatures-b",
    "box": [
      1159,
      7,
      356,
      336
    ],
    "scale": 1.19
  },
  "spike_slime_l": {
    "sheet": "creatures-b",
    "box": [
      7,
      391,
      356,
      345
    ],
    "scale": 1.19
  },
  "slime_boss": {
    "sheet": "creatures-b",
    "box": [
      391,
      391,
      355,
      362
    ],
    "scale": 1.15
  },
  "hexaghost": {
    "sheet": "creatures-b",
    "box": [
      775,
      391,
      329,
      351
    ],
    "scale": 1.15
  },
  "the_guardian": {
    "sheet": "creatures-b",
    "box": [
      1159,
      391,
      356,
      348
    ],
    "scale": 1.15
  },
  "byrd": {
    "sheet": "creatures-b",
    "box": [
      7,
      775,
      355,
      342
    ],
    "scale": 1
  },
  "chosen": {
    "sheet": "creatures-b",
    "box": [
      391,
      775,
      332,
      352
    ],
    "scale": 1
  },
  "shelled_parasite": {
    "sheet": "creatures-b",
    "box": [
      775,
      775,
      354,
      318
    ],
    "scale": 1
  },
  "spheric_guardian": {
    "sheet": "creatures-b",
    "box": [
      1159,
      775,
      339,
      348
    ],
    "scale": 1
  },
  "snake_plant": {
    "sheet": "creatures-c",
    "box": [
      7,
      7,
      335,
      346
    ],
    "scale": 1
  },
  "snecko": {
    "sheet": "creatures-c",
    "box": [
      391,
      7,
      323,
      353
    ],
    "scale": 1
  },
  "centurion": {
    "sheet": "creatures-c",
    "box": [
      775,
      7,
      320,
      361
    ],
    "scale": 1
  },
  "mystic": {
    "sheet": "creatures-c",
    "box": [
      1159,
      7,
      244,
      346
    ],
    "scale": 1
  },
  "mugger": {
    "sheet": "creatures-c",
    "box": [
      7,
      391,
      346,
      362
    ],
    "scale": 1
  },
  "gremlin_leader": {
    "sheet": "creatures-c",
    "box": [
      391,
      391,
      333,
      336
    ],
    "scale": 1.05
  },
  "book_of_stabbing": {
    "sheet": "creatures-c",
    "box": [
      775,
      391,
      337,
      362
    ],
    "scale": 1.05
  },
  "taskmaster": {
    "sheet": "creatures-c",
    "box": [
      1159,
      391,
      344,
      362
    ],
    "scale": 1.05
  },
  "bronze_automaton": {
    "sheet": "creatures-c",
    "box": [
      7,
      775,
      343,
      348
    ],
    "scale": 1.15
  },
  "bronze_orb": {
    "sheet": "creatures-c",
    "box": [
      391,
      775,
      325,
      277
    ],
    "scale": 0.78
  },
  "the_champ": {
    "sheet": "creatures-c",
    "box": [
      775,
      775,
      352,
      354
    ],
    "scale": 1.15
  },
  "the_collector": {
    "sheet": "creatures-c",
    "box": [
      1159,
      775,
      326,
      350
    ],
    "scale": 1.15
  },
  "torch_head": {
    "sheet": "creatures-d",
    "box": [
      7,
      7,
      227,
      349
    ],
    "scale": 0.76
  },
  "darkling": {
    "sheet": "creatures-d",
    "box": [
      391,
      7,
      331,
      320
    ],
    "scale": 1
  },
  "orb_walker": {
    "sheet": "creatures-d",
    "box": [
      775,
      7,
      320,
      358
    ],
    "scale": 1
  },
  "repulsor": {
    "sheet": "creatures-d",
    "box": [
      1159,
      7,
      328,
      356
    ],
    "scale": 1
  },
  "exploder": {
    "sheet": "creatures-d",
    "box": [
      7,
      391,
      296,
      359
    ],
    "scale": 1
  },
  "spiker": {
    "sheet": "creatures-d",
    "box": [
      391,
      391,
      351,
      352
    ],
    "scale": 1
  },
  "the_maw": {
    "sheet": "creatures-d",
    "box": [
      775,
      391,
      351,
      356
    ],
    "scale": 1
  },
  "spire_growth": {
    "sheet": "creatures-d",
    "box": [
      1159,
      391,
      346,
      362
    ],
    "scale": 1
  },
  "transient": {
    "sheet": "creatures-d",
    "box": [
      7,
      775,
      331,
      349
    ],
    "scale": 1
  },
  "writhing_mass": {
    "sheet": "creatures-d",
    "box": [
      391,
      775,
      362,
      344
    ],
    "scale": 1
  },
  "giant_head": {
    "sheet": "creatures-d",
    "box": [
      775,
      775,
      345,
      352
    ],
    "scale": 1.05
  },
  "nemesis": {
    "sheet": "creatures-d",
    "box": [
      1159,
      775,
      352,
      351
    ],
    "scale": 1.05
  },
  "reptomancer": {
    "sheet": "creatures-e",
    "box": [
      7,
      7,
      338,
      354
    ],
    "scale": 1.05
  },
  "dagger": {
    "sheet": "creatures-e",
    "box": [
      391,
      7,
      299,
      321
    ],
    "scale": 0.71
  },
  "awakened_one": {
    "sheet": "creatures-e",
    "box": [
      775,
      7,
      355,
      355
    ],
    "scale": 1.15
  },
  "time_eater": {
    "sheet": "creatures-e",
    "box": [
      1159,
      7,
      325,
      351
    ],
    "scale": 1.15
  },
  "donu": {
    "sheet": "creatures-e",
    "box": [
      7,
      391,
      339,
      340
    ],
    "scale": 1.15
  },
  "deca": {
    "sheet": "creatures-e",
    "box": [
      391,
      391,
      338,
      354
    ],
    "scale": 1
  },
  "fat_gremlin": {
    "sheet": "creatures-e",
    "box": [
      775,
      391,
      349,
      354
    ],
    "scale": 0.82
  },
  "mad_gremlin": {
    "sheet": "creatures-e",
    "box": [
      1159,
      391,
      343,
      327
    ],
    "scale": 0.76
  },
  "shield_gremlin": {
    "sheet": "creatures-e",
    "box": [
      7,
      775,
      339,
      348
    ],
    "scale": 0.79
  },
  "sneaky_gremlin": {
    "sheet": "creatures-e",
    "box": [
      391,
      775,
      342,
      336
    ],
    "scale": 0.74
  },
  "gremlin_wizard": {
    "sheet": "creatures-e",
    "box": [
      775,
      775,
      334,
      356
    ],
    "scale": 0.79
  },
  "ash_slag_guard": {
    "sheet": "creatures-e",
    "box": [
      1159,
      775,
      351,
      352
    ],
    "scale": 1
  },
  "ash_rivet_warden": {
    "sheet": "creatures-f",
    "box": [
      7,
      7,
      292,
      370
    ],
    "scale": 1.05
  },
  "ash_furnace_core": {
    "sheet": "creatures-f",
    "box": [
      391,
      7,
      370,
      368
    ],
    "scale": 1.15
  },
  "ash_salt_larva": {
    "sheet": "creatures-f",
    "box": [
      775,
      7,
      370,
      267
    ],
    "scale": 0.89
  },
  "ash_backwater_shell": {
    "sheet": "creatures-f",
    "box": [
      1159,
      7,
      370,
      279
    ],
    "scale": 1.08
  },
  "ash_sluice_keeper": {
    "sheet": "creatures-f",
    "box": [
      7,
      391,
      303,
      370
    ],
    "scale": 1.15
  }
} as const;
