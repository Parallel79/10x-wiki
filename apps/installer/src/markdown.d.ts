// Markdown files bundled as text by wrangler's Text rule (wrangler.jsonc).
declare module "*.md" {
  const text: string;
  export default text;
}
