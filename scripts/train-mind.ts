// Trains the small net that lives in a door box. Run: npx tsx scripts/train-mind.ts
import { writeFileSync } from 'node:fs';
import { DIM, HEARD, HIDDEN, look, think, type Heard, type Net } from '../src/shared/mind';

const mix = (...parts: string[][]): string[] => parts.reduce<string[]>((all, p) => all.flatMap((a) => p.map((b) => `${a} ${b}`.replace(/\s+/g, ' ').trim())), ['']);
const DOOR = ['the door', 'this door', 'door', 'the exit', 'this exit', 'the gate', 'the garden door', 'the main door', 'the back door', 'the kitchen door', 'the fire exit', 'the shutter'];
const HI = ['दरवाज़ा', 'ये दरवाज़ा', 'मेन दरवाज़ा', 'गेट', 'पीछे का दरवाज़ा', 'रास्ता'];
const HR = ['darwaza', 'ye darwaza', 'main darwaza', 'gate', 'peeche ka darwaza', 'rasta', 'door', 'exit'];
const TA = ['கதவு', 'இந்த கதவு', 'மெயின் கதவு', 'வாசல்', 'பின் கதவு', 'வழி'];
const TR = ['kadhavu', 'indha kadhavu', 'door', 'main door', 'vaasal', 'vazhi', 'gate'];
const SAY: Record<Heard, string[]> = {
  shut: [
    ...mix(DOOR, ['is locked', 'is stuck', 'is jammed', 'is blocked', 'is shut', 'is closed', "won't open", 'will not open', 'does not open', "doesn't open", 'is not opening', "isn't opening", 'cannot be opened', 'has a chain on it', 'is chained', 'has boxes in front of it', 'is not working']),
    ...mix(['i', 'we'], ["can't open", 'cannot open', 'are not able to open', 'could not open'], ['the door', 'it', 'this exit']),
    'locked', "it's locked", 'they locked it', 'somebody locked the door', 'there is a lock on the door', 'who has the key', 'where is the key', 'no way out here', 'you cannot get out this way', 'boxes are blocking the way', 'something is blocking the exit', 'tables are in front of the door', 'there is no exit here', 'dead end',
    ...mix(HI, ['बंद है', 'नहीं खुल रहा', 'नहीं खुल रही', 'लॉक है', 'अटक गया है', 'जाम है', 'ब्लॉक है', 'पर ताला लगा है', 'खुलता नहीं', 'खुल नहीं रहा है']), 'ताला लगा है', 'चाबी कहाँ है', 'यहाँ से रास्ता नहीं है', 'बाहर जाने का रास्ता नहीं है',
    ...mix(HR, ['band hai', 'nahi khul raha', 'nahi khul rahi', 'nahin khul raha', 'lock hai', 'atak gaya', 'jam hai', 'block hai', 'pe tala laga hai', 'khulta nahi']), 'tala laga hai', 'chabi kahan hai', 'yahan se rasta nahi hai',
    ...mix(TA, ['திறக்கல', 'திறக்க முடியல', 'திறக்கவில்லை', 'பூட்டியிருக்கு', 'மூடியிருக்கு', 'அடைச்சிருக்கு', 'பிளாக் ஆயிருக்கு']), 'சாவி எங்க', 'இங்க வழி இல்ல', 'வெளிய போக முடியல',
    ...mix(TR, ['thirakala', 'thirakka mudiyala', 'poottirukku', 'lock aagirukku', 'moodirukku', 'adaichirukku']), 'saavi enga', 'inga vazhi illa',
  ],
  smoke: [
    ...mix(['there is', "there's", 'i see', 'i can see', 'so much', 'heavy', 'black', 'lots of', 'too much', ''], ['smoke', 'fire', 'flames'], ['here', 'at the door', 'near the exit', 'at the main door', 'on the stairs', 'coming', 'everywhere', '']),
    "i can't breathe", 'i cannot breathe', 'it is burning', 'the curtain is burning', 'the ceiling is on fire', 'the door is hot', 'smoke is coming from the kitchen', 'fire fire', 'fire near the stage', 'the smoke is coming in', 'it is on fire', 'something is burning', 'the smoke is getting thick', 'the kitchen is burning',
    ...mix(['यहाँ', 'दरवाज़े पर', 'सीढ़ी पर', 'गेट पर', 'बहुत', ''], ['धुआँ है', 'धुआं है', 'आग है', 'आग लगी है', 'आग लग गई', 'धुआँ आ रहा है', 'धुआं भर गया है']), 'साँस नहीं आ रही', 'जल रहा है', 'आग आग',
    ...mix(['yahan', 'darwaze pe', 'seedhi pe', 'gate pe', 'bahut', ''], ['dhuan hai', 'dhua hai', 'aag hai', 'aag lagi hai', 'aag lag gayi', 'dhuan aa raha hai']), 'saans nahi aa rahi', 'jal raha hai', 'aag aag',
    ...mix(['இங்க', 'கதவு கிட்ட', 'படிக்கட்டுல', 'வாசல்ல', ''], ['புகை', 'புகை வருது', 'புகையா இருக்கு', 'தீ', 'தீ பிடிச்சிருச்சு', 'தீ எரியுது']), 'மூச்சு விட முடியல', 'எரியுது',
    ...mix(['inga', 'door kitta', 'padikattula', ''], ['pugai', 'pugai varudhu', 'pugaiya irukku', 'thee', 'thee pudichiruchu', 'thee eriyudhu']), 'moochu vida mudiyala', 'eriyudhu',
  ],
  help: [
    'help', 'help me', 'please help', 'somebody help', 'help us', 'i am trapped', 'we are trapped', "i'm stuck inside", 'we are stuck inside', 'people are trapped inside', 'my friend is still inside', 'there are people inside', 'someone fell down', 'she fell', 'he is not moving', 'i cannot walk', "i can't walk", "i can't see anything", 'i am hurt', 'someone is hurt', 'there is a child here', 'we need an ambulance', 'call an ambulance', 'staff are still in the kitchen', 'two people are in the toilet', 'i am in a wheelchair', 'i am blind please guide me', 'do not push', 'people are falling', 'they are crushing us', 'save me', 'save us',
    'बचाओ', 'मदद करो', 'मेरी मदद करो', 'कोई मदद करो', 'हम फँस गए हैं', 'मैं फँस गया हूँ', 'अंदर लोग हैं', 'मेरा दोस्त अंदर है', 'वो गिर गई', 'कोई गिर गया', 'मुझे चोट लगी है', 'मैं चल नहीं सकता', 'कुछ दिख नहीं रहा', 'धक्का मत दो', 'एम्बुलेंस बुलाओ',
    'bachao', 'madad karo', 'help karo', 'hum phas gaye', 'main phas gaya', 'andar log hain', 'mera dost andar hai', 'wo gir gayi', 'koi gir gaya', 'mujhe chot lagi hai', 'chal nahi sakta', 'dhakka mat do', 'ambulance bulao',
    'காப்பாத்துங்க', 'உதவி பண்ணுங்க', 'மாட்டிக்கிட்டோம்', 'நான் மாட்டிக்கிட்டேன்', 'உள்ள ஆளுங்க இருக்காங்க', 'என் நண்பன் உள்ள இருக்கான்', 'விழுந்துட்டாங்க', 'அடிபட்டிருக்கு', 'நடக்க முடியல', 'எதுவும் தெரியல', 'தள்ளாதீங்க',
    'kaapathunga', 'udhavi pannunga', 'maattikittom', 'ulla aalunga irukkanga', 'en friend ulla irukkan', 'vizhundhutanga', 'adipattirukku', 'nadakka mudiyala', 'thallaadheenga',
  ],
  clear: [
    ...mix(DOOR, ['is open', 'is open now', 'is clear', 'is free', 'is not locked', 'is not blocked', 'opens', 'opened', 'is unlocked', 'works']),
    'come this way', 'this way is open', 'this way is clear', 'you can get out here', 'i am outside', 'we got out', 'there is no smoke here', 'no smoke here', 'no fire here', 'it is safe here', 'the way is clear', 'go this way', 'everybody is out', 'we opened it',
    ...mix(HI, ['खुला है', 'खुल गया', 'खुली है', 'साफ़ है', 'बंद नहीं है']), 'इधर आओ', 'यहाँ से निकलो', 'यहाँ धुआँ नहीं है', 'आग नहीं है', 'हम बाहर आ गए', 'यहाँ से जा सकते हैं',
    ...mix(HR, ['khula hai', 'khul gaya', 'khuli hai', 'saaf hai', 'band nahi hai']), 'idhar aao', 'yahan se niklo', 'yahan dhuan nahi hai', 'aag nahi hai', 'hum bahar aa gaye',
    ...mix(TA, ['திறந்திருக்கு', 'திறந்துருச்சு', 'திறந்தாச்சு', 'பூட்டல']), 'இங்க வாங்க', 'இங்க புகை இல்ல', 'தீ இல்ல', 'வெளிய வந்துட்டோம்', 'இந்த வழியா போங்க',
    ...mix(TR, ['thirandhirukku', 'thirandhuruchu', 'thirandhaachu']), 'inga vaanga', 'inga pugai illa', 'thee illa', 'veliya vandhuttom',
  ],
  other: [
    'one more beer please', 'two cocktails', 'where is the toilet', 'i love this song', 'turn up the music', 'the dj is great', 'what is your name', 'dance with me', 'take a photo', 'what time do you close', 'the bar is closed', 'the kitchen is closed', 'can i have the menu', 'where are you', 'hello', 'cheers', 'happy new year', 'the bill please', 'i lost my phone', 'who is singing', 'this place is so big', 'let us go home', 'is there parking', 'i am tired', 'it is so hot here', 'smoking area is where', 'can i smoke here', 'do you have a lighter', 'the floor is sticky', 'happy birthday', 'my drink is empty', 'open the bottle', 'open a tab', 'play another song', 'give me water', 'nice shirt', 'see you tomorrow', 'close the tab', 'the show is at ten', 'we want the table near the stage', 'this song is fire', 'that dj is on fire', 'the party is lit', 'the fish is burnt',
    'एक और बीयर', 'टॉयलेट कहाँ है', 'गाना बदलो', 'नाचो', 'बिल दे दो', 'क्या नाम है', 'पानी दो', 'फोटो लो', 'बहुत मज़ा आ रहा है', 'नमस्ते', 'कितने बजे बंद होता है', 'मेन्यू दो', 'खाना कब आएगा', 'घर चलते हैं',
    'ek aur beer', 'toilet kahan hai', 'gaana badlo', 'nacho', 'bill de do', 'kya naam hai', 'paani do', 'photo lo', 'bahut maza aa raha hai', 'menu do', 'khana kab aayega', 'ghar chalte hain',
    'இன்னொரு பீர்', 'பாத்ரூம் எங்க', 'பாட்டு மாத்துங்க', 'ஆடலாம் வா', 'பில் கொடுங்க', 'உங்க பேர் என்ன', 'தண்ணி கொடுங்க', 'போட்டோ எடு', 'சாப்பாடு எப்ப வரும்', 'வீட்டுக்கு போலாம்', 'செம பாட்டு',
    'innoru beer', 'bathroom enga', 'paattu maathunga', 'aadalaam vaa', 'bill kudunga', 'unga per enna', 'thanni kudunga', 'saapadu eppo varum', 'veetukku polaam',
  ],
};
let s = 7; const rnd = () => { s = (Math.imul(1664525, s) + 1013904223) >>> 0; return s / 2 ** 32; };
// Every meaning gets the same weight, whatever the number of examples
const data = HEARD.flatMap((h, c) => [...new Set(SAY[h])].map((t) => ({ t, x: look(t), c, w: 260 / new Set(SAY[h]).size })));
const n = HEARD.length; const init = (len: number, k: number) => Float32Array.from({ length: len }, () => (rnd() - 0.5) * k);
const net: Net = { a: init(DIM * HIDDEN, 0.3), ab: new Float32Array(HIDDEN), b: init(HIDDEN * n, 0.6), bb: new Float32Array(n) };
const ROUNDS = 60;
for (let e = 0; e < ROUNDS; e++) {
  const rate = 0.35 * (1 - e / ROUNDS) + 0.02;
  for (let i = data.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [data[i], data[j]] = [data[j], data[i]]; }
  for (const d of data) {
    const { hidden, p } = think(net, d.x); const lr = rate * Math.min(3, d.w);
    const g = p.map((v, c) => v - +(c === d.c));
    for (let h = 0; h < HIDDEN; h++) {
      let back = 0; for (let c = 0; c < n; c++) back += g[c] * net.b[h * n + c];
      back *= 1 - hidden[h] ** 2;
      for (let c = 0; c < n; c++) net.b[h * n + c] -= lr * (g[c] * hidden[h] + 1e-4 * net.b[h * n + c]);
      net.ab[h] -= lr * back;
      for (const [k, v] of d.x) net.a[k * HIDDEN + h] -= lr * back * v;
    }
    for (let c = 0; c < n; c++) net.bb[c] -= lr * g[c];
  }
}
const pack = (v: Float32Array) => { const m = Math.max(1e-9, ...[...v].map(Math.abs)) / 127; return [Buffer.from(Int8Array.from(v, (q) => Math.round(q / m)).buffer).toString('base64'), m] as const; };
const [a, sa] = pack(net.a); const [ab, sab] = pack(net.ab); const [b, sb] = pack(net.b); const [bb, sbb] = pack(net.bb);
writeFileSync('src/shared/mindNet.ts', `/** Made by scripts/train-mind.ts from ${data.length} sentences. ${Math.round((DIM * HIDDEN) / 1024)} KB. Do not edit by hand. */\nexport const NET = ${JSON.stringify({ a, sa, ab, sab, b, sb, bb, sbb })};\n`);
const right = data.filter((d) => { const { p } = think(net, d.x); return p.indexOf(Math.max(...p)) === d.c; }).length;
console.log(`${right} of ${data.length} training sentences right`);
