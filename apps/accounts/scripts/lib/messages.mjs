// Finds every message in the code: t("..."), t`...`, m("...") and plural(n, "one", "many").
import { readFileSync } from "node:fs";
import ts from "typescript";

const text = (node) => (node && ts.isStringLiteralLike(node) ? node.text : null);

/** Must make the same key as keyOf() in src/i18n/core.ts. */
const keyOfTemplate = (node) =>
  ts.isNoSubstitutionTemplateLiteral(node)
    ? node.text
    : node.templateSpans.reduce(
        (key, span, i) => `${key}{${i}}${span.literal.text}`,
        node.head.text,
      );

const parse = (file) =>
  ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

/** Words said while the file loads, before anyone has asked for a page. */
export function saidEarly(file) {
  const found = [];
  const visit = (node) => {
    if (ts.isFunctionLike(node)) return;
    const name = ts.isCallExpression(node)
      ? node.expression.getText()
      : ts.isTaggedTemplateExpression(node) && node.tag.getText();
    if (name === "t" || name === "plural") found.push(node.getText());
    ts.forEachChild(node, visit);
  };
  visit(parse(file));
  return found;
}

export function messagesIn(file) {
  const source = parse(file);
  const found = new Set();
  const visit = (node) => {
    if (ts.isTaggedTemplateExpression(node) && node.tag.getText() === "t") {
      found.add(keyOfTemplate(node.template));
    } else if (ts.isCallExpression(node)) {
      const [first, second, third] = node.arguments;
      const name = node.expression.getText();
      if ((name === "t" || name === "m") && text(first) !== null) found.add(text(first));
      if (name === "plural" && text(second) !== null) {
        found.add(`${text(second)}|${text(third) ?? `${text(second)}s`}`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
