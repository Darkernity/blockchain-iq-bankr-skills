import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, stripVTControlCharacters } from 'node:util';

export function problem(code, message) {
  return Object.assign(new Error(message), { name: 'DeskInputError', code });
}

export function isMain(url) {
  return process.argv[1] && resolve(process.argv[1]) === fileURLToPath(url);
}

// Every CLI accepts exactly the documented flags. Reject duplicates before any I/O.
export function options(args, types) {
  const entries = Object.entries({ ...types, json: 'boolean', help: 'boolean' });
  const spec = Object.fromEntries(entries.map(([name, type]) => [name, { type }]));
  try {
    const { tokens, values } = parseArgs({ args, options: spec, tokens: true, strict: true, allowPositionals: false });
    if (tokens.some(token => token.kind !== 'option') ||
        new Set(tokens.map(token => token.name)).size !== tokens.length) throw new Error();
    return values;
  } catch {
    throw problem('USAGE', 'Unknown, repeated, or incomplete option. Use --help for this skill.');
  }
}

export async function jsonInput(stream = process.stdin) {
  if (stream.isTTY) throw problem('INPUT_REQUIRED', 'Pipe a saved Blockchain IQ JSON result into stdin.');
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > 4 * 1024 * 1024) throw problem('INPUT_TOO_LARGE', 'Use a brief or calendar JSON document under 4 MiB.');
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw problem('INVALID_JSON', 'Supply one JSON document. Use --json and npm run -s when saving a result.');
  }
}

// A thrown SDK/transport error could contain request headers. Only surface our own diagnostics.
export async function cli({ usage, types, execute, human }, args = process.argv.slice(2)) {
  const json = args.includes('--json');
  try {
    const flags = options(args, types);
    if (flags.help || args.length === 0) {
      console.log(usage);
      return 0;
    }
    const result = await execute(flags);
    console.log(json ? JSON.stringify(result, null, 2) : stripVTControlCharacters(human(result)));
    return result.paymentStatus === 'settlement_unknown' || result.paymentStatus === 'served_unsigned' ? 2 : 0;
  } catch (error) {
    const known = error.name === 'BlockchainIqError' || error.name === 'DeskInputError';
    const failure = {
      code: known ? error.code : 'COMMAND_FAILED',
      message: known ? error.message : 'The command failed. Check the input, installed dependencies and connection.',
      ...(known && error.status ? { status: error.status } : {}),
      ...(known && error.payment ? { payment: error.payment } : {}),
      ...(known && error.quote ? { quote: error.quote } : {}),
    };
    console.error(json ? JSON.stringify(failure) : stripVTControlCharacters((failure.quote ? failure.quote.mode + ' unsigned quote | ' : '') +
      '[' + failure.code + '] ' + failure.message +
      (failure.payment ? '\nPayment ' + JSON.stringify(failure.payment) : '')));
    return 1;
  }
}
