import fs from 'fs';

// 1. Initialize the global variable that zh.js/en.js expect
global.window = {};
global.LINGO = { zh: {}, en: {} };

console.log('--- Loading Data Files ---');
try {
  eval(fs.readFileSync('./zh.js', 'utf8'));
  console.log('✅ zh.js loaded');
} catch (e) {
  console.error('❌ zh.js error:', e.message);
  process.exit(1);
}

try {
  eval(fs.readFileSync('./en.js', 'utf8'));
  console.log('✅ en.js loaded');
} catch (e) {
  console.error('❌ en.js error:', e.message);
  process.exit(1);
}

// 2. Extract the data
const zhWords = LINGO.zh?.words || [];
const enWords = LINGO.en?.words || [];
const zhStories = LINGO.zh?.stories || {};
const enStories = LINGO.en?.stories || {};

console.log(`📊 Stats: ${zhWords.length} ZH words, ${enWords.length} EN words`);
console.log(`📖 Stories: ${Object.keys(zhStories).length} ZH levels, ${Object.keys(enStories).length} EN levels`);

// 3. Prepare folders
const dir = (p) => fs.mkdirSync(p, { recursive: true });
dir('./data/zh');
dir('./data/en');

// 4. Split Chinese Words by HSK Level (4th item in array)
const zhGroups = {};
zhWords.forEach((w, i) => {
  const lvl = Number(w[3]); 
  if (lvl >= 1 && lvl <= 9) {
    zhGroups[lvl] = zhGroups[lvl] || [];
    zhGroups[lvl].push({
      id: `z${lvl}_${i}`,
      s: w[0], // Simplified
      t: w[0], // Traditional (using simplified for now)
      p: w[1], // Pinyin
      en: w[2], // English meaning
      hsk: lvl
    });
  }
});

for (const [lvl, words] of Object.entries(zhGroups)) {
  const content = `// HSK ${lvl} - ${words.length} words\nwindow.ZH_WORDS = window.ZH_WORDS || [];\nwindow.ZH_WORDS.push(${JSON.stringify(words)});\n`;
  fs.writeFileSync(`./data/zh/hsk${lvl}.js`, content);
  console.log(`  ✍️  data/zh/hsk${lvl}.js (${words.length} words)`);
}

// 5. Split English Words by CEFR Level (3rd item in array)
const enGroups = {};
enWords.forEach((w, i) => {
  const lvl = String(w[2] || '').toUpperCase(); 
  if (['A1','A2','B1','B2','C1','C2'].includes(lvl)) {
    enGroups[lvl] = enGroups[lvl] || [];
    enGroups[lvl].push({
      id: `e${lvl}_${i}`,
      w: w[0],
      pos: w[1],
      cefr: lvl,
      en: w[4] || w[3] || '', 
      zh: '' 
    });
  }
});

for (const [lvl, words] of Object.entries(enGroups)) {
  const content = `// CEFR ${lvl} - ${words.length} words\nwindow.EN_WORDS = window.EN_WORDS || [];\nwindow.EN_WORDS.push(${JSON.stringify(words)});\n`;
  fs.writeFileSync(`./data/en/${lvl.toLowerCase()}.js`, content);
  console.log(`  ✍️  data/en/${lvl.toLowerCase()}.js (${words.length} words)`);
}

// 6. Save Stories separately
if (Object.keys(zhStories).length > 0) {
  fs.writeFileSync('./data/zh/stories.js', `window.ZH_STORIES = ${JSON.stringify(zhStories)};\n`);
  console.log(`  ✍️  data/zh/stories.js`);
}
if (Object.keys(enStories).length > 0) {
  fs.writeFileSync('./data/en/stories.js', `window.EN_STORIES = ${JSON.stringify(enStories)};\n`);
  console.log(`  ✍️  data/en/stories.js`);
}

console.log('\n🎉 Done! Check the ./data folder.');