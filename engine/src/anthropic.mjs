// An `ask` for the compiler on Anthropic's API, through the official SDK (an optional peer dependency). It keeps
// count of what compiling cost, so a store can say what it took to build.

const PRICES = { 'claude-haiku-5-5': { input: 0.10, output: 0.50 }, 'claude-sonnet-5-5': { input: 2, output: 10 }, 'claude-opus-5-5': { input: 4, output: 20 } };

export async function anthropicAsk({ client = null, model = 'claude-haiku-5-5', effort = 'low' } = {}) {
  const sdk = client ?? new (await import('@anthropic-ai/sdk')).default();
  const bill = { calls: 0, inputTokens: 0, outputTokens: 0, dollars: 0 };
  const price = PRICES[model] ?? null;
  async function ask(system, content, { schema } = {}) {
    const response = await sdk.messages.create({ model, max_tokens: 4000, system, messages: [{ role: 'user', content }], output_config: { effort, ...(schema ? { format: { type: 'json_schema', schema } } : {}) } });
    bill.calls += 1;
    bill.inputTokens += response.usage.input_tokens ?? 0;
    bill.outputTokens += response.usage.output_tokens ?? 0;
    if (price) bill.dollars += ((response.usage.input_tokens ?? 0) * price.input + (response.usage.output_tokens ?? 0) * price.output) / 1e6;
    const text = response.content.filter((block) => block.type === 'text').map((block) => block.text).join('').trim();
    return schema ? JSON.parse(text) : text;
  }
  return { ask, bill };
}
