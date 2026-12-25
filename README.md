# FIST: Ultra Edition - Dossier Generator

This module is a supplement to the unofficial [FIST: Ultra Edition system](https://foundryvtt.com/packages/fist-ultra-edition) for [Foundry Virtual Tabletop](https://foundryvtt.com). It generates operatives, enemies, and NPCs from roll tables in a step-by-step wizard, and supports custom tables.

## Installation

In Foundry, go to **Add-on Modules** > **Install Module** and paste this manifest URL:

```
https://github.com/bjricketts/fist-dossier-generator/releases/latest/download/module.json
```

Requires Foundry VTT v14, the FIST: Ultra Edition system, and its [compendium module](https://gitlab.com/olivier-grech/fist-ultra-edition-compendium).

## Usage

Click **Dossier Generator** in the Actors tab. To add your own tables, click **Table sources**, then pick, drop, or paste a table.

Add-ons can supply a table by setting `flags.fist-dossier-generator.slot` on it, for example to `op.traits`. `game.modules.get("fist-dossier-generator").api.getSlots()` lists the slots.

## Screenshots

![Operative](screenshots/operative.png)

![Hostile](screenshots/hostile.png)

## Credits

- FIST: Ultra Edition is written by B. Everett Dutton, Ripley Caldwell, T.H. Cochlin, Back-Alley Coalition, and Max Danley, with illustration and layout by B. Everett Dutton.
- The FIST: Ultra Edition system and compendium for Foundry VTT are made by [Olivier Grech](https://gitlab.com/olivier-grech).
- Fonts: Michroma, Space Grotesk, and TT2020.

This module is not affiliated with or endorsed by any of them.

## License

FIST: Ultra Edition is licensed under the Creative Commons Attribution-ShareAlike 4.0 International License available at https://creativecommons.org/licenses/by-sa/4.0/legalcode. The roll tables and pre-made actors in this module are adapted from it and shared under the same license. The codename tables are original to this module.

The software component of this module is distributed under the MIT license. The fonts are distributed under the SIL Open Font License 1.1.
