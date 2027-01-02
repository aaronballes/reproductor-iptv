// Mira lo ya compilado (apps/web/dist) y avisa si algo no lo entienden las teles antiguas (Chrome 53):
// CSS que se saltarían, JavaScript moderno en la versión para ellas o funciones del navegador que no tienen.
const ts = require('typescript');
const fs = require('fs');
const path = require('path');

const assets = path.join(process.argv[2] || path.join(__dirname, '../apps/web/dist'), 'assets');
const archivos = fs.readdirSync(assets);
const leer = (f) => fs.readFileSync(path.join(assets, f), 'utf8');
const fallos = [];

const CSS = [
  [/[;{]display:\s*(inline-)?grid/, 'display: grid'],
  [/[;{](row-|column-|grid-)?gap:/, 'gap'],
  [/[;{]inset(-[a-z]+)?:/, 'inset'],
  [/[;{]aspect-ratio:/, 'aspect-ratio'],
  [/[:\s,(](min|max|clamp)\(/, 'min(), max() o clamp()'],
  [/:focus-within|:is\(|:where\(|:has\(/, ':focus-within, :is(), :where() o :has()'],
  [/#([0-9a-f]{8}|[0-9a-f]{4})\b/i, 'color con transparencia en #rrggbbaa'],
];
for (const f of archivos.filter((x) => /\.css$/.test(x))) {
  const css = leer(f).replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [re, que] of CSS) {
    const m = re.exec(css);
    if (m) fallos.push(`${f}: ${que} → …${css.slice(Math.max(0, m.index - 60), m.index + 40)}…`);
  }
  // Un selector que no conocen anula la regla entera: :focus-visible tiene que ir en una regla aparte.
  for (const m of css.match(/[^{}]*:focus-visible[^{}]*(?=\{)/g) || [])
    if (m.split(',').some((s) => s.indexOf(':focus-visible') < 0)) fallos.push(`${f}: :focus-visible junto a otros selectores → ${m}`);
}

// Lo que no es del lenguaje no lo arregla la compilación. Con «typeof X» o «window.X» delante se da por mirado.
const SIN = ['IntersectionObserver', 'AbortSignal', 'BroadcastChannel', 'structuredClone', 'OffscreenCanvas'];
const METODOS = ['replaceChildren', 'toggleAttribute', 'getAnimations', 'scrollTo', 'scrollBy', 'replaceWith', 'prepend', 'flat', 'flatMap', 'replaceAll'];
const antiguos = archivos.filter((x) => /-legacy-.*\.js$/.test(x) && !/^polyfills/.test(x));
if (!antiguos.length) fallos.push('no hay versión del código para teles antiguas');
for (const f of antiguos) {
  const sf = ts.createSourceFile(f, leer(f), ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (sf.parseDiagnostics.length) fallos.push(`${f}: no se puede leer`);
  const moderno = new Set();
  const K = ts.SyntaxKind;
  (function mirar(n) {
    // Chrome 53 ya trae clases, flechas, let/const, for…of y plantillas; esto es lo que vino después.
    if (n.kind === K.AsyncKeyword || n.kind === K.AwaitExpression) moderno.add('async/await');
    if (n.questionDotToken) moderno.add('?.');
    if (n.operatorToken && [K.QuestionQuestionToken, K.QuestionQuestionEqualsToken, K.BarBarEqualsToken, K.AmpersandAmpersandEqualsToken].indexOf(n.operatorToken.kind) >= 0) moderno.add('?? o ??=');
    if (n.kind === K.SpreadAssignment || (n.kind === K.BindingElement && n.dotDotDotToken && n.parent && n.parent.kind === K.ObjectBindingPattern)) moderno.add('{ ...objeto }');
    if (n.kind === K.CatchClause && !n.variableDeclaration) moderno.add('catch sin (e)');
    if (n.kind === K.PropertyDeclaration) moderno.add('campos de clase');
    if (n.kind === K.RegularExpressionLiteral && (/\(\?<|\\p\{/.test(n.text) || /s[a-z]*$/.test(n.text.slice(n.text.lastIndexOf('/') + 1)))) moderno.add(`expresión regular ${n.text}`);
    if (n.kind === K.NewExpression && SIN.indexOf(n.expression.text) >= 0) moderno.add(`new ${n.expression.text}`);
    ts.forEachChild(n, mirar);
  })(sf);
  if (moderno.size) fallos.push(`${f}: ${[...moderno].join(', ')}`);
}
// Estos solo se miran en el código de la app: las librerías de vídeo los comprueban antes de usarlos.
const dir = path.join(__dirname, '../apps/web/src');
for (const f of fs.readdirSync(dir).filter((x) => /\.tsx?$/.test(x))) {
  const txt = fs.readFileSync(path.join(dir, f), 'utf8');
  for (const m of METODOS) if (new RegExp(`\\.${m}\\(`).test(txt)) fallos.push(`${f}: .${m}()`);
}

if (fallos.length) {
  console.error(`✘ Teles antiguas: esto no lo entienden\n${fallos.join('\n')}`);
  process.exit(1);
}
console.log('✔ teles antiguas: el CSS y el JavaScript compilados valen para Chrome 53');
