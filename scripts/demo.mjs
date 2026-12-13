import { runRisk, humanRisk } from '../skills/biq-risk-window/scripts/run.mjs';
import { runEvents, humanEvents } from '../skills/biq-event-window/scripts/run.mjs';
import { runQuote, humanQuote } from '../skills/biq-quote-check/scripts/run.mjs';

console.log('OFFLINE FIXTURE DEMO | historical BIQ catalog example and captured unsigned quotes\n');
const quote = await runQuote({ fixture: true, resource: 'brief', cap: '0.01' });
console.log(humanQuote(quote) + '\n');

const risk = await runRisk({ fixture: true });
const input = async () => JSON.parse(JSON.stringify(risk));
const window = await runEvents({ from: '2026-10-10T12:15:00Z', to: '2026-10-10T12:45:00Z' }, { input });
console.log(humanEvents(window) + '\n');
console.log(humanRisk(risk) + '\n');

const replay = await runRisk({ stdin: true, 'as-of': risk.digest.refresh.refreshAt }, { input });
console.log('Same snapshot at ' + replay.digest.asOf + ' | ' + replay.digest.refresh.decision + ' | ' + replay.paymentStatus);
try {
  await runQuote({ fixture: true, resource: 'calendar', cap: '0.01' });
} catch (error) {
  if (error.code !== 'PRICE_ABOVE_CAP') throw error;
  console.log('Calendar fixture | ' + error.code + ' | listed ' + error.quote.listedUsd + ' | cap ' + error.quote.capUsd);
}
console.log('Actual spend $0.00. All inputs in this demo are local fixtures.');
