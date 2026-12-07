/**
 * The web app's page editor (S6). source.ts keeps Markdown unchanged where
 * the person didn't edit it; browser.ts is the editor itself, bundled to
 * /assets/editor.js by scripts/build-assets.mjs. Nothing here decides who
 * may do what: the server checks every save through core.
 */
export { load, save, schema, md, type Loaded, type Block, type LinkKind } from "./source";
