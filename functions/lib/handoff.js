// Questions about what a customer still owes (the remaining amount or an old debt) go to a staff member,
// never answered by the bot. Prices, offers and order status still get the bot's answer.
const BALANCE_WORDS = /متبقي|باقي|دين|ديون|مديون|كم علي|كم عليّ|كم عليك|المبلغ المتبقي|حسابي|رصيدي/;
function isBalanceQuestion(text){ return BALANCE_WORDS.test(String(text || "")); }
module.exports = { isBalanceQuestion };
