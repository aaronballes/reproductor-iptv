// Comprueba que todo texto escrito en t('…') tiene su traducción en apps/web/src/en.ts.
// Los que llegan por una variable, como t(item.label), los mira mejoras.cjs.
const ts = require('typescript');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '../apps/web/src');
const leer = (f) => ts.createSourceFile(f, fs.readFileSync(path.join(dir, f), 'utf8'), ts.ScriptTarget.Latest, true);
const texto = (n) => ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n);

const traducidos = new Set();
(function claves(n) {
  if (ts.isPropertyAssignment(n)) traducidos.add(n.name.text);
  ts.forEachChild(n, claves);
})(leer('en.ts'));

const faltan = [];
for (const f of fs.readdirSync(dir).filter((x) => /\.tsx?$/.test(x) && x !== 'en.ts')) {
  // Dentro de t(…) puede haber varios: t(a ? 'uno' : 'otro').
  const enT = (n) => {
    if (texto(n) && !traducidos.has(n.text)) faltan.push(`${f}: ${n.text}`);
    if (ts.isConditionalExpression(n)) [n.whenTrue, n.whenFalse].forEach(enT);
  };
  (function mirar(n) {
    if (ts.isCallExpression(n) && n.expression.getText() === 't') enT(n.arguments[0]);
    ts.forEachChild(n, mirar);
  })(leer(f));
}
if (faltan.length) {
  console.error(`✘ Faltan traducciones al inglés en apps/web/src/en.ts:\n${faltan.join('\n')}`);
  process.exit(1);
}
console.log(`✔ inglés: los ${traducidos.size} textos de la app tienen traducción`);
