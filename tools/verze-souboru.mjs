// Přidá k odkazům na vlastní soubory webu verzi (?v=…), aby prohlížeč po nasazení nové verze
// nevzal z mezipaměti starý soubor. Bez toho by se mohl potkat nový app.js se starým net.js
// a stránka by se nenačetla (GitHub Pages nechává soubory v mezipaměti 10 minut).
// Spouští se při sestavení webu: node tools/verze-souboru.mjs _site <verze>
import fs from 'node:fs';
import path from 'node:path';

const [dir, ver] = process.argv.slice(2);
if (!dir || !/^[\w.-]{1,40}$/.test(ver || '')) {
  console.error('Použití: node tools/verze-souboru.mjs <složka webu> <verze>');
  process.exit(1);
}
let n = 0;
const edit = (file, fn) => {
  const p = path.join(dir, file);
  const before = fs.readFileSync(p, 'utf8');
  const after = fn(before);
  fs.writeFileSync(p, after);
  return after !== before;
};

// index.html: hlavní skript a styly
const html = edit('index.html', (s) =>
  s.replace(/(<script type="module" src="js\/app\.js)(")/, `$1?v=${ver}$2`).replace(/(href="css\/style\.css)(")/, `$1?v=${ver}$2`)
);
if (!html) {
  console.error('index.html: odkaz na js/app.js ani css/style.css nenalezen.');
  process.exit(1);
}
// moduly: import … from './x.js' i import('./x.js')
for (const f of fs.readdirSync(path.join(dir, 'js')).filter((f) => f.endsWith('.js'))) {
  edit(path.join('js', f), (s) =>
    s.replace(/((?:\bfrom\s*|\bimport\s*\(\s*)(['"]))(\.\/[\w.-]+\.js)\2/g, (m, pre, q, spec) => {
      n++;
      return `${pre}${spec}?v=${ver}${q}`;
    })
  );
}
console.log(`Verze ${ver}: upraveno index.html a ${n} importů.`);
