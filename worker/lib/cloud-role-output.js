// Workers AI can return the legacy response string or a chat.completion.
// A malformed modern envelope never falls through to a legacy field.
export function parseCloudRoleOutput(output) {
  if (!output || typeof output !== 'object' || Array.isArray(output) ||
      output.success === false || output.error != null ||
      (output.errors != null && (!Array.isArray(output.errors) || output.errors.length))) return '';
  const has = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const unsafe = value => (value?.refusal != null && value.refusal !== '') ||
    value?.function_call != null || (value?.tool_calls != null &&
      (!Array.isArray(value.tool_calls) || value.tool_calls.length));
  if (unsafe(output)) return '';
  let raw;
  if (has(output, 'choices')) {
    if (!Array.isArray(output.choices) || output.choices.length !== 1) return '';
    const choice = output.choices[0], message = choice?.message;
    if (!message || choice.finish_reason !== 'stop' ||
        (choice.index != null && choice.index !== 0) || message.role !== 'assistant' ||
        unsafe(choice) || unsafe(message) || typeof message.content !== 'string') return '';
    raw = message.content;
    if (has(output, 'response') && output.response !== raw) return '';
  } else {
    if (output.finish_reason != null && output.finish_reason !== 'stop') return '';
    raw = output.response;
  }
  if (typeof raw !== 'string') return '';
  const text = raw.trim();
  if (text.length < 2 || Array.from(text).length > 220 || /[<>\u0000-\u001F]|https?:\/\//i.test(text) ||
      /^(?:i (?:cannot|can['’]t|am unable to) (?:assist|comply|fulfill|generate)|(?:抱歉|对不起)[，,。 ]*(?:我无法|我不能)|我无法(?:协助|满足|生成))/i.test(text)) return '';
  return text;
}
