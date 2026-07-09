// content/verified-content.js — TWO-TIER MODEL (matches the frontend).
//   status "verified": authoritative, taught normally, counts as mastery.
//   status "preview":  sourced but not speaker-confirmed; served with a visible
//                      rating and routed to review. Never masquerades as verified.
//   status "quarantine": never served.
// Rule honored: if not 100% sure, don't teach as verified — flag it as preview.

export const CONTENT = {
  afr: [
    { id:"afr_hello",   en:"Hello",     target:"Hallo",     status:"verified", tip:"Everyday greeting. 'Goeiedag' is more formal." },
    { id:"afr_thanks",  en:"Thank you", target:"Dankie",    status:"verified", tip:"'Baie dankie' = thank you very much." },
    { id:"afr_yes",     en:"Yes",       target:"Ja",        status:"verified" },
    { id:"afr_no",      en:"No",        target:"Nee",       status:"verified" },
    { id:"afr_please",  en:"Please",    target:"Asseblief", status:"verified", tip:"Shortened to 'asb' in writing." },
    { id:"afr_goodbye", en:"Goodbye",   target:"Totsiens",  status:"verified" },
    { id:"afr_water",   en:"Water",     target:"Water",     status:"verified", tip:"Pronounced 'VAH-ter'." },
    { id:"afr_food",    en:"Food",      target:"Kos",       status:"verified" },
    { id:"afr_house",   en:"House",     target:"Huis",      status:"verified" },
    { id:"afr_money",   en:"Money",     target:"Geld",      status:"verified", tip:"The 'g' is throaty, like 'ch' in 'loch'." },
  ],
  tsn: [
    { id:"tsn_hello",    en:"Hello (one person)", target:"Dumela",      status:"preview", tip:"'Dumelang' for a group, or one person to show respect." },
    { id:"tsn_hello_pl", en:"Hello (a group)",    target:"Dumelang",    status:"preview" },
    { id:"tsn_thanks",   en:"Thank you",          target:"Ke a leboga", status:"preview", tip:"'Ke itumetse' is also common." },
    { id:"tsn_yes",      en:"Yes",                target:"Ee",          status:"preview" },
    { id:"tsn_no",       en:"No",                 target:"Nnyaa",       status:"preview" },
    { id:"tsn_sorry",    en:"Sorry / excuse me",  target:"Intshwarele", status:"preview" },
    { id:"tsn_howareyou",en:"How are you?",       target:"Le kae?",     status:"preview", tip:"Literally 'where are you?'." },
  ],
  zul: [
    { id:"zul_hello_sg", en:"Hello (one person)", target:"Sawubona",   status:"preview", tip:"'Sanibonani' to many. Literally 'I see you'." },
    { id:"zul_hello_pl", en:"Hello (many)",       target:"Sanibonani", status:"preview" },
    { id:"zul_thanks",   en:"Thank you",          target:"Ngiyabonga", status:"preview" },
    { id:"zul_yes",      en:"Yes",                target:"Yebo",       status:"preview" },
    { id:"zul_no",       en:"No",                 target:"Cha",        status:"preview" },
  ],
  xho: [
    { id:"xho_hello",    en:"Hello (one person)", target:"Molo",    status:"preview", tip:"'Molweni' to a group." },
    { id:"xho_hello_pl", en:"Hello (a group)",    target:"Molweni", status:"preview" },
    { id:"xho_thanks",   en:"Thank you",          target:"Enkosi",  status:"preview" },
    { id:"xho_yes",      en:"Yes",                target:"Ewe",     status:"preview" },
    { id:"xho_no",       en:"No",                 target:"Hayi",    status:"preview" },
  ],
  sasl: [
    { id:"sasl_hello",  en:"Hello",     status:"preview", mode:"sign", video:null, sign:"Open flat hand near the forehead, palm out, small outward wave." },
    { id:"sasl_thanks", en:"Thank you", status:"preview", mode:"sign", video:null, sign:"Flat hand from chin/lips moves forward and down, palm up." },
    { id:"sasl_yes",    en:"Yes",       status:"preview", mode:"sign", video:null, sign:"A fist 'nods' at the wrist, like a head nodding." },
    { id:"sasl_please", en:"Please",    status:"preview", mode:"sign", video:null, sign:"Flat hand on the chest makes a small circular motion." },
  ],
};

export function verificationRating(word, lang){
  if (word.status === "verified") return { rating:"verified", label:"Verified", level:3 };
  if (lang === "sasl") return word.video
    ? { rating:"preview", label:"Sign clip — pending Deaf-educator review", level:2 }
    : { rating:"unverified", label:"Unverified — awaiting licensed sign video", level:1 };
  return { rating:"preview", label:"Community preview — help verify", level:2 };
}

export function teachableWords(lang){
  return (CONTENT[lang] ?? []).filter(w => w.status==="verified" || w.status==="preview");
}
export function verifiedWords(lang){ return (CONTENT[lang] ?? []).filter(w=>w.status==="verified"); }
export function previewWords(lang){ return (CONTENT[lang] ?? []).filter(w=>w.status==="preview"); }
export function quarantinedWords(lang){ return (CONTENT[lang] ?? []).filter(w=>w.status==="quarantine"); }
export function availableLanguages(){ return Object.keys(CONTENT).filter(l=>teachableWords(l).length>0); }
export function findTeachable(lang, wordId){ return teachableWords(lang).find(w=>w.id===wordId) ?? null; }
