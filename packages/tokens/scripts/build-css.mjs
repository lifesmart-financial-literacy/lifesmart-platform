// Writes dist/tokens.css and dist/theme.css from the compiled token source.
import { writeFileSync } from "node:fs";
import { tailwindThemeCss, tokensCss } from "../dist/css.js";

writeFileSync(new URL("../dist/tokens.css", import.meta.url), tokensCss());
writeFileSync(new URL("../dist/theme.css", import.meta.url), tailwindThemeCss());
console.log("wrote dist/tokens.css and dist/theme.css");
