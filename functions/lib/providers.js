// The AI provider the bot writes replies with. Each provider gets the same instructions and the same
// JSON answer format (reply / needs_human / opt_out), and the answer comes back the same way for all three.
const { draftReply: draftClaude, systemPrompt } = require("./ai");

const PROVIDERS = {
  claude:{ label:"Claude", defaultModel:"claude-sonnet-5-5", models:["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"] },
  chatgpt:{ label:"ChatGPT", defaultModel:"", models:[] },   // the model name is typed in settings
  gemini:{ label:"Gemini", defaultModel:"", models:[] },
};
const SCHEMA = {
  type:"object",
  properties:{
    reply:{ type:"string" },
    needs_human:{ type:"boolean" },
    opt_out:{ type:"boolean" },
  },
  required:["reply", "needs_human", "opt_out"],
  additionalProperties:false,
};
// the answer text -> { reply, needsHuman, optOut } or null (not usable)
function parseAnswer(text){
  try{
    const out = JSON.parse(String(text || ""));
    if(typeof out.reply !== "string" || !out.reply.trim()) return null;
    return { reply:out.reply.trim(), needsHuman:!!out.needs_human, optOut:!!out.opt_out };
  }catch(e){ return null; }
}
// the same history shape the Claude call uses: customer turns and bot turns, merged in runs, starting with the customer
function chatTurns(history){
  const turns = [];
  for(const m of history){
    const role = m.direction === "in" ? "user" : "assistant";
    if(!turns.length && role === "assistant") continue;
    const last = turns[turns.length - 1];
    if(last && last.role === role) last.text += "\n" + m.text;
    else turns.push({ role, text:m.text });
  }
  return turns;
}
function openaiBody(model, ctx, history){
  return { model, response_format:{ type:"json_schema", json_schema:{ name:"reply", schema:SCHEMA, strict:true } },
    messages:[{ role:"system", content:systemPrompt(ctx) }, ...chatTurns(history).map(t=>({ role:t.role, content:t.text }))] };
}
function geminiBody(ctx, history){
  return { systemInstruction:{ parts:[{ text:systemPrompt(ctx) }] },
    contents:chatTurns(history).map(t=>({ role:t.role === "assistant" ? "model" : "user", parts:[{ text:t.text }] })),
    generationConfig:{ responseMimeType:"application/json", responseSchema:{ type:"OBJECT", properties:{ reply:{type:"STRING"}, needs_human:{type:"BOOLEAN"}, opt_out:{type:"BOOLEAN"} }, required:["reply","needs_human","opt_out"] } } };
}
// one call per provider; a failed call or an unusable answer returns null (the caller hands the chat to staff)
async function draftWithProvider({ provider, model, key, ctx, history }){
  if(provider === "claude") return draftClaude({ apiKey:key, ctx, history, model: model || PROVIDERS.claude.defaultModel });
  if(provider === "chatgpt"){
    const res = await fetch("https://api.openai.com/v1/chat/completions", { method:"POST", headers:{ "Content-Type":"application/json", "Authorization":`Bearer ${key}` }, body:JSON.stringify(openaiBody(model, ctx, history)), signal:AbortSignal.timeout(30000) });
    if(!res.ok) throw new Error(`ChatGPT ${res.status}`);
    const j = await res.json();
    return parseAnswer(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content);
  }
  if(provider === "gemini"){
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method:"POST", headers:{ "Content-Type":"application/json", "x-goog-api-key":key }, body:JSON.stringify(geminiBody(ctx, history)), signal:AbortSignal.timeout(30000) });
    if(!res.ok) throw new Error(`Gemini ${res.status}`);
    const j = await res.json();
    return parseAnswer(j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts[0] && j.candidates[0].content.parts[0].text);
  }
  return null;
}
module.exports = { PROVIDERS, parseAnswer, openaiBody, geminiBody, draftWithProvider };
