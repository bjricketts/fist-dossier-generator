# Contributing

`module/` is the installable module. `tools/build.mjs` rebuilds its packs and `scripts/generated.mjs` from the JSON files in `tools/`. It needs a checkout of the [compendium module](https://gitlab.com/olivier-grech/fist-ultra-edition-compendium).

```bash
npm install
export FIST_COMPENDIUM=/path/to/fist-ultra-edition-compendium
npm run build
npm test
npm run test:ui
```

The tests use a stand-in for Foundry, and `test:ui` needs Chrome.

To release, update `version` and `download` in `module/module.json`, update the changelog, and push a tag such as `v1.0.1`.
