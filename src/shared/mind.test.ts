import assert from 'node:assert/strict';
import test from 'node:test';
import { HEARD, signFor, understand, type Heard } from './mind';

// None of these sentences is in scripts/train-mind.ts
const NEW: [string, Heard][] = [
  ['hey this door is totally locked man', 'shut'], ["the garden exit won't open", 'shut'], ['guys the back door is jammed', 'shut'], ['it is chained from outside', 'shut'], ['the shutter is stuck', 'shut'], ['someone put crates in front of the exit', 'shut'], ['अरे ये गेट बंद है', 'shut'], ['दरवाज़ा खुल ही नहीं रहा', 'shut'], ['bhai darwaza nahi khul raha hai', 'shut'], ['gate pe tala hai', 'shut'], ['கதவு திறக்கவே மாட்டேங்குது', 'shut'], ['door thirakka mudiyala da', 'shut'],
  ['oh god there is so much smoke at this door', 'smoke'], ['the stairs are on fire', 'smoke'], ['black smoke coming from the kitchen', 'smoke'], ['i see flames near the bar', 'smoke'], ['सीढ़ियों पर बहुत धुआँ है', 'smoke'], ['idhar aag lag gayi hai', 'smoke'], ['yahan bahut dhuan aa raha hai', 'smoke'], ['இங்க ரொம்ப புகை வருது', 'smoke'], ['inga thee pudichiruchu da', 'smoke'],
  ['please somebody help me', 'help'], ['my sister is still inside the kitchen', 'help'], ['we are trapped in here', 'help'], ['बचाओ बचाओ', 'help'], ['koi madad karo please', 'help'], ['என்னை காப்பாத்துங்க', 'help'], ['ulla innum aalunga irukkanga', 'help'],
  ['this door is open now come', 'clear'], ['the exit is clear', 'clear'], ['दरवाज़ा खुला है आ जाओ', 'clear'], ['gate khul gaya', 'clear'], ['கதவு திறந்திருக்கு வாங்க', 'clear'],
  ['another beer for my friend', 'other'], ['which song is this', 'other'], ['where can i smoke', 'other'], ['bhai ek photo lo', 'other'], ['இந்த பாட்டு சூப்பர்', 'other'], ['can we get the bill', 'other'],
];
test('the small net understands sentences it has never seen, in three languages', () => {
  const wrong = NEW.filter(([t, h]) => understand(t).heard !== h).map(([t, h]) => `${t} -> ${understand(t).heard}, not ${h}`);
  assert.ok(wrong.length <= NEW.length * 0.15, wrong.join('\n'));
});
test('a warning about a door is never heard as "the way is clear"', () => {
  for (const [t, h] of NEW) if (h === 'shut' || h === 'smoke') assert.notEqual(understand(t).heard, 'clear', t);
});
test('no AI can open a door: in every case, a door that a sensor closed stays closed whatever is said', () => {
  const yes = [true, false];
  for (const deadEnd of yes) for (const smoke of yes) for (const shut of yes) for (const a of HEARD) for (const b of HEARD) {
    const s = signFor({ deadEnd, smoke, shut }, [a, b]);
    if (deadEnd || smoke || shut || [a, b].some((h) => h === 'shut' || h === 'smoke')) assert.equal(s, 'away');
    else assert.equal(s, 'come');
  }
});
test('silence changes nothing', () => {
  assert.equal(understand('').heard, 'other');
  assert.equal(signFor({ deadEnd: false, smoke: false, shut: false }, [understand('   ').heard]), 'come');
});
