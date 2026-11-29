// Writes dist/tokens.css, dist/theme.css and dist/motion.css from the compiled token source.
import { writeFileSync } from "node:fs";
import { tailwindThemeCss, tokensCss } from "../dist/css.js";
import { motionCss } from "../dist/motion-css.js";

writeFileSync(new URL("../dist/tokens.css", import.meta.url), tokensCss());
writeFileSync(new URL("../dist/theme.css", import.meta.url), tailwindThemeCss());
writeFileSync(new URL("../dist/motion.css", import.meta.url), motionCss());
console.log("wrote dist/tokens.css, dist/theme.css and dist/motion.css");
