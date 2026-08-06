// Embeds a few words with OpenAI text-embedding-3-small and writes the vectors
// plus their pairwise cosine similarities to data/embeddings.json.
//
//   node scripts/embed-words.mjs

import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

process.loadEnvFile(resolve(import.meta.dirname, "../.env"));

const MODEL = "text-embedding-3-small";
const WORDS = ["income", "revenue", "umbrella"];
const OUTPUT_PATH = resolve(import.meta.dirname, "../data/embeddings.json");

const apiKey = process.env.OPENAI_API_KEY;
if (!apiKey || apiKey.length < 20) {
  console.error("OPENAI_API_KEY is missing or looks like a placeholder in .env");
  process.exit(1);
}

const response = await fetch("https://api.openai.com/v1/embeddings", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  },
  body: JSON.stringify({ model: MODEL, input: WORDS, encoding_format: "float" }),
});

if (!response.ok) {
  console.error(`OpenAI returned ${response.status}: ${await response.text()}`);
  process.exit(1);
}

const body = await response.json();

// The API returns items in request order, but index is authoritative.
const vectors = new Array(WORDS.length);
for (const item of body.data) {
  vectors[item.index] = item.embedding;
}

// OpenAI embeddings come back normalized to length 1, so cosine similarity is
// just the dot product.
function cosineSimilarity(firstVector, secondVector) {
  let sum = 0;
  for (let position = 0; position < firstVector.length; position++) {
    sum += firstVector[position] * secondVector[position];
  }
  return sum;
}

const similarities = [];
for (let left = 0; left < WORDS.length; left++) {
  for (let right = left + 1; right < WORDS.length; right++) {
    similarities.push({
      pair: [WORDS[left], WORDS[right]],
      cosine: cosineSimilarity(vectors[left], vectors[right]),
    });
  }
}

const result = {
  model: body.model,
  dimensions: vectors[0].length,
  usage: body.usage,
  embeddings: WORDS.map((word, index) => ({ word, vector: vectors[index] })),
  similarities,
};

await mkdir(dirname(OUTPUT_PATH), { recursive: true });
await writeFile(OUTPUT_PATH, JSON.stringify(result, null, 2));

console.log(`model: ${result.model} (${result.dimensions} dims)`);
console.log(`tokens: ${body.usage.total_tokens}`);
for (const { pair, cosine } of similarities) {
  console.log(`${pair[0]} vs ${pair[1]}: ${cosine.toFixed(4)}`);
}
console.log(`written to ${OUTPUT_PATH}`);
