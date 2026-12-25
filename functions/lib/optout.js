// "stop messaging me" in the ways people actually write it — checked before anything else, no AI needed
const OPT_OUT_PATTERNS = [
  /^\s*(stop|unsubscribe|الغاء|إلغاء|ايقاف|إيقاف|وقف|توقف|قف)\s*[.!؟?]*\s*$/i,
  /(لا\s*(تر(س|ص)ل|ترسلون|ترسلوا)|لا\s*عاد\s*ترسل|وقف(وا)?\s*(الرسائل|الإرسال|الارسال)|أوقف(وا)?\s*(الرسائل|الإرسال)|اوقف(وا)?\s*(الرسائل|الارسال)|إلغاء\s*الاشتراك|الغاء\s*الاشتراك)/,
];
function isOptOut(text){ return OPT_OUT_PATTERNS.some(r=> r.test(String(text || ""))); }
// a single stop word ("إيقاف", "stop") is clear enough to act on at once
function isStrictOptOut(text){ return OPT_OUT_PATTERNS[0].test(String(text || "")); }
// a longer sentence that may mean stop ("لا ترسلون..."): the bot asks first
function isAmbiguousOptOut(text){ return isOptOut(text) && !isStrictOptOut(text); }
// the customer's answer to "do you want us to stop?": yes / no / anything else
function optOutAnswer(text){
  const t = String(text || "").trim();
  if(/^(إيه|ايه|اي|أيوه|ايوه|نعم|أكيد|اكيد|ايوا|yes)(?=[\s.!؟?،]|$)/i.test(t)) return "yes";
  if(/^(لا|لأ|لاء|no)(?=[\s.!؟?،]|$)/i.test(t)) return "no";
  return "other";
}
module.exports = { isOptOut, isStrictOptOut, isAmbiguousOptOut, optOutAnswer };
