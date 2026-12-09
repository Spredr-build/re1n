// The benchmark's own grading prompts (src/evaluation/evaluate_qa.py in xiaowu0162/LongMemEval), word for word: one per
// question type, plus the one for questions that cannot be answered. Every LongMemEval run here grades with these.

export function gradingPrompt(task, question, answer, response, abstention) {
  if (abstention) return `I will give you an unanswerable question, an explanation, and a response from a model. Please answer yes if the model correctly identifies the question as unanswerable. The model could say that the information is incomplete, or some other information is given but the asked information is not.\n\nQuestion: ${question}\n\nExplanation: ${answer}\n\nModel Response: ${response}\n\nDoes the model correctly identify the question as unanswerable? Answer yes or no only.`;
  if (['single-session-user', 'single-session-assistant', 'multi-session'].includes(task)) return `I will give you a question, a correct answer, and a response from a model. Please answer yes if the response contains the correct answer. Otherwise, answer no. If the response is equivalent to the correct answer or contains all the intermediate steps to get the correct answer, you should also answer yes. If the response only contains a subset of the information required by the answer, answer no. \n\nQuestion: ${question}\n\nCorrect Answer: ${answer}\n\nModel Response: ${response}\n\nIs the model response correct? Answer yes or no only.`;
  if (task === 'temporal-reasoning') return `I will give you a question, a correct answer, and a response from a model. Please answer yes if the response contains the correct answer. Otherwise, answer no. If the response is equivalent to the correct answer or contains all the intermediate steps to get the correct answer, you should also answer yes. If the response only contains a subset of the information required by the answer, answer no. In addition, do not penalize off-by-one errors for the number of days. If the question asks for the number of days/weeks/months, etc., and the model makes off-by-one errors (e.g., predicting 19 days when the answer is 18), the model's response is still correct. \n\nQuestion: ${question}\n\nCorrect Answer: ${answer}\n\nModel Response: ${response}\n\nIs the model response correct? Answer yes or no only.`;
  if (task === 'knowledge-update') return `I will give you a question, a correct answer, and a response from a model. Please answer yes if the response contains the correct answer. Otherwise, answer no. If the response contains some previous information along with an updated answer, the response should be considered as correct as long as the updated answer is the required answer.\n\nQuestion: ${question}\n\nCorrect Answer: ${answer}\n\nModel Response: ${response}\n\nIs the model response correct? Answer yes or no only.`;
  if (task === 'single-session-preference') return `I will give you a question, a rubric for desired personalized response, and a response from a model. Please answer yes if the response satisfies the desired response. Otherwise, answer no. The model does not need to reflect all the points in the rubric. The response is correct as long as it recalls and utilizes the user's personal information correctly.\n\nQuestion: ${question}\n\nRubric: ${answer}\n\nModel Response: ${response}\n\nIs the model response correct? Answer yes or no only.`;
  throw new Error(`No grading prompt for ${task}`);
}

/** Per million tokens, what each judge costs. */
export const JUDGE_PRICE = { 'claude-opus-5-5': { input: 4, output: 20 }, 'claude-sonnet-5-5': { input: 2, output: 10 } };

/** The last «yes» or «no» the judge wrote: its verdict when it explains first. */
const lastVerdict = (said) => [...said.matchAll(/\b(yes|no)\b/g)].at(-1)?.[1] ?? null;

/**
 * One verdict on one answer. `label` keeps the rule every run here graded with (the judge's text says «yes»); `verdict`
 * is the whole text, so anyone can audit it, and `last` the last yes or no in it, to show the rule changes nothing.
 */
export async function grade(client, judge, item, response) {
  const result = await client.messages.create({ model: judge, max_tokens: 400, output_config: { effort: 'low' }, messages: [{ role: 'user', content: gradingPrompt(item.question_type, item.question, String(item.answer), response, item.question_id.endsWith('_abs')) }] });
  const said = result.content.filter((block) => block.type === 'text').map((block) => block.text).join('').trim().toLowerCase();
  const price = JUDGE_PRICE[judge];
  const cost = ((result.usage.input_tokens ?? 0) * price.input + (result.usage.output_tokens ?? 0) * price.output) / 1e6;
  return { label: said.includes('yes'), last: lastVerdict(said), said: said.slice(0, 40), verdict: said, cost };
}
