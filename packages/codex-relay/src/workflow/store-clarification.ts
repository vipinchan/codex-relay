import { type DB, type Tx } from "./store-support.js";

export async function openClarifications(conn: DB | Tx, conversationId: string, threadId: string) {
  const rows = await conn
    .prepare(`SELECT json_extract(q.value,'$.id') question_id,
      json_extract(q.value,'$.question') question, json_extract(m.activity_json,'$.details.approvalAnswerKinds[' || q.key || ']') answer_kind
      FROM bot_messages m,json_each(json_extract(m.activity_json,'$.details.questions')) q
      WHERE m.conversation_id=? AND json_extract(m.activity_json,'$.kind')='structuredUserInput'
      AND json_extract(m.activity_json,'$.threadId')=?
      AND json_extract(m.activity_json,'$.details.approvalResolved')=1 ORDER BY m.seq,q.key`)
    .all(conversationId, threadId);
  const unresolved = new Map<string, string>();
  for (const row of rows) {
    if (row.answer_kind === "clarification")
      unresolved.set(String(row.question_id), String(row.question));
    else if (row.answer_kind === "choice") unresolved.delete(String(row.question_id));
  }
  return [...unresolved.values()];
}
