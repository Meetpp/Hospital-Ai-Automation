// Reads every sample paper in test/papers with the AI and compares it with expected.json.
// Usage: npm run accuracy            (uses Gemini; needs GEMINI_API_KEY)
//        npm run accuracy -- --fake  (uses the fake AI, to check the script itself)
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config.js';
import { FakeAiProvider } from '../src/providers/ai/fakeAiProvider.js';
import { GeminiAiProvider } from '../src/providers/ai/geminiAiProvider.js';
import { emptyFields, FIELD_KEYS, ReadResultSchema, type FieldKey, type ReadResult } from '../src/providers/ai/schema.js';
import { detectFileType } from '../src/rules/fileType.js';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../test/papers');
const useFake = process.argv.includes('--fake');
if (!useFake && !config.GEMINI_API_KEY) {
  console.error('GEMINI_API_KEY is empty in .env. Add it, or run with --fake.');
  process.exit(1);
}
const ai = useFake ? new FakeAiProvider() : new GeminiAiProvider();

const norm = (v: unknown) =>
  v === null || v === undefined ? null : String(v).toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();

type Outcome = 'correct' | 'wrong' | 'missing';
const totals = { correct: 0, wrong: 0, missing: 0 };

for (const name of readdirSync(dir).filter((n) => existsSync(path.join(dir, n, 'expected.json'))).sort()) {
  const file = ['paper.png', 'paper.jpg', 'paper.webp', 'paper.pdf'].map((f) => path.join(dir, name, f)).find(existsSync);
  if (!file) { console.log(`\n${name}: no paper file`); continue; }
  const data = readFileSync(file);
  const mimeType = detectFileType(data) ?? 'application/octet-stream';
  const expected = JSON.parse(readFileSync(path.join(dir, name, 'expected.json'), 'utf8')) as { type: string; fields: Record<FieldKey, unknown> };
  expected.fields = { ...emptyFields(), ...expected.fields }; // fields added later are not on older sample papers

  let result: ReadResult | null = null;
  for (let attempt = 1; attempt <= 2 && !result; attempt++) {
    try {
      const parsed = ReadResultSchema.safeParse(await ai.readDocument({ data, mimeType, fileName: path.basename(file), typeHint: expected.type }));
      if (parsed.success) result = parsed.data;
    } catch (e) {
      console.error(`  ${name}: attempt ${attempt} failed: ${(e as Error).message}`);
    }
  }
  console.log(`\n${name}  (${mimeType})`);
  if (!result) { console.log('  FAILED: no valid answer after 2 tries'); totals.missing += FIELD_KEYS.filter((k) => expected.fields[k] !== null).length; continue; }

  const rows: { field: string; outcome: Outcome; expected: unknown; got: unknown }[] = [];
  for (const k of FIELD_KEYS) {
    const want = norm(expected.fields[k]);
    const got = norm(result.fields[k]);
    if (want === got) { if (want !== null) rows.push({ field: k, outcome: 'correct', expected: expected.fields[k], got: result.fields[k] }); continue; }
    rows.push({ field: k, outcome: got === null ? 'missing' : 'wrong', expected: expected.fields[k], got: result.fields[k] });
  }
  const typeOk = result.type === expected.type;
  const c = rows.filter((r) => r.outcome === 'correct').length;
  const w = rows.filter((r) => r.outcome === 'wrong').length;
  const m = rows.filter((r) => r.outcome === 'missing').length;
  totals.correct += c; totals.wrong += w; totals.missing += m;
  console.log(`  type: ${result.type} ${typeOk ? '(right)' : `(expected ${expected.type})`}`);
  console.log(`  correct ${c} · wrong ${w} · missing ${m}${result.unclearFields.length ? ` · AI marked unclear: ${result.unclearFields.join(', ')}` : ''}`);
  for (const r of rows.filter((x) => x.outcome !== 'correct')) {
    console.log(`    ${r.outcome.toUpperCase().padEnd(7)} ${r.field}: expected ${JSON.stringify(r.expected)}, got ${JSON.stringify(r.got)}`);
  }
}

const all = totals.correct + totals.wrong + totals.missing;
console.log(`\nTOTAL (${useFake ? 'fake AI' : `Gemini ${config.GEMINI_MODEL}`}): correct ${totals.correct} · wrong ${totals.wrong} · missing ${totals.missing}` +
  (all ? ` · ${Math.round((totals.correct / all) * 100)}% right` : ''));
console.log('"Wrong" includes a detail the AI filled in that is not on the paper.');
