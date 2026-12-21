/**
 * node scripts/import-idle-art.mjs: brings Yokai Idle's other character art into Yokai Cards.
 * AI branch only: none of this art is by the Yokai Idle artist (Idle credits it to OttoTsuma), so it
 * must never reach main or dev. The script stops on any other branch.
 *
 *   1. Copies the source PNGs we don't have yet into art/yokai/ai/<group>/ (never bundled).
 *   2. Makes the card-sized copy of each drawing listed in CARD_ART:
 *      public/yokai/assets/characters/ai/<name>.webp, framed like the artist's drawings (same canvas
 *      shape, the character filling it), so the usual artFit works. Small drawings are not enlarged.
 *
 *   3. Does the same for every drawing in src/games/yokai/adminLooks.json, the looks of the later sets'
 *      placeholder cards. Item and place icons need no copy: the cards use Idle's own PNGs in
 *      public/yokai/assets/icons/_ITEMS/ and _ICONS/SKILLS/. After editing that file, run this, then give
 *      the cards their name, baseJa and art in adminCards.json by hand.
 *
 * It does not touch cards.json or adminCards.json: point a card's "art" at the new file by hand.
 * The Idle repo is ../idle, or IDLE_DIR. Existing files are kept; --force remakes them.
 */
import { execSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import sharp from 'sharp';

const branch = execSync('git branch --show-current').toString().trim();
if (branch !== 'AI') {
  console.error(`This art is AI-made and only allowed on the AI branch (now on "${branch}").`);
  process.exit(1);
}
const force = process.argv.includes('--force');
const idle = process.env.IDLE_DIR ?? '../idle';

/** Source folders in the Idle repo → folder under art/yokai/ai/. */
const GROUPS = {
  idle: `${idle}/public/assets/_CHARACTERS`,
  'idle-chibi-folder': `${idle}/public/assets/_CHARACTERS/chibi`,
  'idle-cards': `${idle}/public/assets/_CHARACTERS/cards`,
  'mod-alt': `${idle}/mod/Alt_Images`,
  'mod-unsorted': `${idle}/mod/unsorted`,
  'mod-chibi': `${idle}/mod/chibi_idle`,
};
// art/yokai/ai/new/ holds drawings made for the cards, not from Idle: nothing is copied there.
/** Already in art/yokai/characters/ (the artist's drawings, or smaller copies of them), or not a character. */
const SKIP = /^(Char_\d+.*|Gashadokuro|Player_02|(kappa|kitsune|oni|tengu)_head|.*_Ore|Black_Tanto2|Geta|Ice_Nodachi|steel|04da9f1a.*)\.png$/;

/** Card-sized file name → source drawing ("<group>/<file>"). */
const CARD_ART = {
  // New yokai
  jinmenju: 'idle-chibi-folder/Jinmenju.png',
  korpokkur: 'idle-chibi-folder/Korpokkur.png',
  kijimuna: 'idle-chibi-folder/Kijimuna.png',
  kenmun: 'idle/Kenmun.png',
  bakefurugeta: 'idle/Bekefurugeta.png',
  'azuki-arai': 'idle/Azuki_arai.png',
  'kyuubi-kitsune': 'idle/Kyuubi_no_kiune.png',
  wanyudo: 'idle/Wanyudo.png',
  kasha: 'idle/Kasha.png',
  furaribi: 'idle-chibi-folder/Furaribi.png',
  'aka-oni': 'idle-chibi-folder/oni.png',
  onibi: 'idle/Onibi.png',
  hiderigami: 'idle-chibi-folder/Hiderigami.png',
  sazaeoni: 'idle-chibi-folder/Sazaeoni.png',
  yadomori: 'idle/Yadomori.png',
  ushioni: 'idle-chibi-folder/Ushioni.png',
  amabie: 'idle/Amabie.png',
  tsukumogami: 'idle-chibi-folder/Tsukumogami.png',
  shiranui: 'idle-chibi-folder/Shiranui.png',
  'yamata-no-orochi': 'idle/Yamatanoorochi.png',
  'oshiroi-baba': 'idle/Oshiroi_Baba.png',
  yukinba: 'idle/Yukinba.png',
  kirin: 'idle-chibi-folder/Kirin.png',
  enmadaiou: 'idle/Enmadaiou.png',
  'jade-cat': 'idle/jade_cat.png',
  'hitotsume-kozo': 'idle/Hitotsume_Kozo.png',
  mokumokuren: 'idle-chibi-folder/Mokumokuren.png',
  nikusui: 'idle/Nikusui.png',
  'dark-samurai': 'idle/Dark_Samurai.png',
  kokuko: 'idle/Kokuko.png',
  'okuri-inu': 'idle-chibi-folder/Okuri_inu.png',
  yamauba: 'idle/Yamauba.png',
  hyakume: 'idle-chibi-folder/Gyakume.png',
  shirime: 'idle-chibi-folder/Shirime.png',
  'inugami-gyobu': 'idle/Inugami_Gyobu.png',
  'konaki-jiji': 'idle-chibi-folder/Konaki_Jiji.png',
  komainu: 'idle/Komainu_Guardian.png',
  'kyodai-katatsumuri': 'idle-chibi-folder/Kyodai_katatsumuri.png',
  'tsurube-otoshi': 'idle-chibi-folder/Tsurube_otoshi.png',
  yamawaro: 'idle/Yamawaro.png',
  yatagarasu: 'idle/Yatagarasu.png',
  fuujin: 'idle-chibi-folder/Fuujin.png',
  oogama: 'idle-chibi-folder/Oogama.png',
  oomukade: 'idle/Oomukade.png',
  // The Jōmon cards that took their name and drawing from Yokai Idle's own pick (its scripts/yokai-cards-art.json).
  // shadow-raiko-oni is Miko, by the artist (characters/miko.webp).
  kunoichi: 'mod-unsorted/ninja.png',
  tabibito: 'idle/Human.png',
  yosei: 'mod-unsorted/Hannya fairy.png',
  tenko: 'idle-chibi-folder/Kyuubi_no_kiune.png',
  kaizoku: 'idle-cards/Kaizoku.png',
  hienma: 'idle/Hienma.png',
  kawako: 'idle/kappa2.png',
  'blue-kokuko': 'idle/Kokuko_blue.png',
  'komainu-miko': 'idle-chibi-folder/Komainu_Guardian.png',
  momotaro: 'idle/Momotaro.png',
  'swimsuit-hienma': 'idle/Hienma_bikini.png',
  chopirako: 'idle/Zashiki2.png',
  'elder-oshiroi-baba': 'idle/Oshiroi_Baba_Old.png',
  'bridal-bakefurugeta': 'idle/Bekefurugeta_Wedding.png',
  'baku-onna': 'idle/Baku_onna.png',
  yako: 'mod-alt/Kokuko.png',
  'byobu-nozoki': 'idle/Byobu_nozoki.png',
  'pale-gashadokuro': 'idle-chibi-folder/Gashadokuro_blue.png',
  // Idle's retouched versions of the artist's drawings, the ones its cards show. Read straight from ../idle: no copy in art/.
  bakeneko: 'idle-chibi-folder/Char_24.png',
  oni: 'idle-chibi-folder/Char_04.png',
  gashadokuro: 'idle-chibi-folder/Gashadokuro.png',
  nekomata: 'idle-chibi-folder/Char_25.png',
  bakecyochin: 'idle-chibi-folder/Char_55.png',
  gozu: 'idle-chibi-folder/Char_56.png',
  'oni-festival-spirit': 'idle-chibi-folder/Char_74.png',
  kappa: 'idle-chibi-folder/Char_02.png',
  oogoi: 'idle-chibi-folder/Char_38_Oogoi.png',
  umibozu: 'idle-chibi-folder/Char_28.png',
  'ame-onna': 'idle-chibi-folder/Char_31.png',
  ryu: 'idle-chibi-folder/Char_39.png',
  oonamazu: 'idle-chibi-folder/Char_33.png',
  rokurokubi: 'idle-chibi-folder/Char_10.png',
  ubume: 'idle-chibi-folder/Char_13.png',
  'futakuchi-onna': 'idle-chibi-folder/Char_20.png',
  uwan: 'idle-chibi-folder/Char_21.png',
  yosuzume: 'idle-chibi-folder/Char_22.png',
  nue: 'idle-chibi-folder/Char_58.png',
  tesso: 'idle-chibi-folder/Char_62.png',
  makuragaeshi: 'idle-chibi-folder/Char_63.png',
  tanuki: 'idle-chibi-folder/Char_06.png',
  'tofu-kozo': 'idle-chibi-folder/Char_15.png',
  jubokko: 'idle-chibi-folder/Char_73.png',
  tengu: 'idle-chibi-folder/Char_03.png',
  raijin: 'idle-chibi-folder/Char_50.png',
  'raiko-oni': 'idle-chibi-folder/Char_72.png',
  'yuki-onna': 'idle-chibi-folder/Char_07.png',
  nurikabe: 'idle-chibi-folder/Char_11.png',
  dorotabo: 'idle-chibi-folder/Char_49.png',
  'oni-miner': 'idle-chibi-folder/Char_75.png',
  jorogumo: 'idle-chibi-folder/Char_09.png',
  kamaitachi: 'idle-chibi-folder/Char_19.png',
  'ittan-momen': 'idle-chibi-folder/Char_23.png',
  'zashiki-warashi': 'idle-chibi-folder/Char_26.png',
  hakutaku: 'idle-chibi-folder/Char_53.png',
  // Other looks of yokai we already have
  'shadow-bakecyochin': 'mod-alt/Bakecyochin.png',
  'spirit-umibozu': 'idle-chibi-folder/Umibozu.png',
  'shadow-zashiki-warashi': 'idle/Zashiki.png',
};

const { looks } = JSON.parse(readFileSync('src/games/yokai/adminLooks.json', 'utf8'));
for (const look of looks) CARD_ART[look.art] = look.src;

let copied = 0;
for (const [group, dir] of Object.entries(GROUPS)) {
  const out = `art/yokai/ai/${group}`;
  mkdirSync(out, { recursive: true });
  for (const file of readdirSync(dir)) {
    if (!/\.png$/i.test(file) || (group !== 'mod-chibi' && SKIP.test(file)) || !statSync(`${dir}/${file}`).isFile()) continue;
    if (!force && existsSync(`${out}/${file}`)) continue;
    copyFileSync(`${dir}/${file}`, `${out}/${file}`);
    copied++;
  }
}

// The artist's drawings are 4244×6000 with the character filling the page; ours are 1536 tall.
const RATIO = 4244 / 6000;
const MAX_H = 1536;
const FILL = 0.96;
mkdirSync('public/yokai/assets/characters/ai', { recursive: true });
let made = 0;
for (const [name, source] of Object.entries(CARD_ART)) {
  const out = `public/yokai/assets/characters/ai/${name}.webp`;
  if (!force && existsSync(out)) continue;
  const trimmed = await sharp(existsSync(`art/yokai/ai/${source}`) ? `art/yokai/ai/${source}` : source.replace(/^[^/]+/, (group) => GROUPS[group])).ensureAlpha().trim({ threshold: 8 }).toBuffer({ resolveWithObject: true });
  const { width, height } = trimmed.info;
  // The canvas that just holds the character, then shrunk to 1536 tall if it is bigger.
  const fullH = Math.max(height / FILL, width / FILL / RATIO);
  const scale = Math.min(1, MAX_H / fullH);
  const canvasH = Math.round(fullH * scale);
  const canvasW = Math.round(canvasH * RATIO);
  const body = await sharp(trimmed.data).resize(Math.round(width * scale), Math.round(height * scale), { fit: 'inside' }).toBuffer({ resolveWithObject: true });
  await sharp({ create: { width: canvasW, height: canvasH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: body.data, left: Math.round((canvasW - body.info.width) / 2), top: Math.round((canvasH - body.info.height) / 2) }])
    .webp({ quality: 80, effort: 6 })
    .toFile(out);
  made++;
}
console.log(`${copied} source drawings copied, ${made} card pictures made.`);
