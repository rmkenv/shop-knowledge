const http = require("http"); const log = [];
http.createServer((req, res) => { let b = ""; req.on("data", c => b += c); req.on("end", () => {
  const j = JSON.parse(b || "{}"); log.push(j); require("fs").writeFileSync(process.env.MOCKLOG, JSON.stringify(log));
  const base = { id: "msg_1", type: "message", role: "assistant", model: j.model, stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 10 } };
  let content;
  if (j.tools) content = [{ type: "tool_use", id: "tu_1", name: "save_facts", input: { facts: [
    { type: "step", task: "Lift station pump reset", asset_tag: "Elm St Lift Station", content: "Kill power at the disconnect before touching the float switch", confidence: 0.9 } ] } }];
  else if (j.messages[0].content?.[0]?.type === "document") content = [{ type: "text", text: "Kill power first.", citations: [{ type: "char_location", cited_text: "Kill power", document_index: 0, document_title: j.messages[0].content[0].title, start_char_index: 0, end_char_index: 10 }] }];
  else if (typeof j.system === "string" && j.system.startsWith("Write a draft")) content = [{ type: "text", text: "## Purpose\nReset the pump.\n## Steps\n1. Kill power.\n[ask employee: what size is the breaker?]" }];
  else content = [{ type: "text", text: "What's the first thing you check when the Elm St pump alarms?" }];
  res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ ...base, content }));
}); }).listen(4010);
