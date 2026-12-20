// Embeddings travel to and from Postgres (pgvector halfvec) as their text form "[0.1,-0.2,...]".
export function toSql(vector: Float32Array) {
  return `[${Array.from(vector, value => value.toPrecision(6)).join(",")}]`;
}

export function fromSql(text: string) {
  return Float32Array.from(text.slice(1, -1).split(","), Number);
}

export function normalize(vector: Float32Array) {
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < vector.length; i++) vector[i] /= norm;
  return vector;
}

/** What gets embedded for a video: its title and the start of its description, without links. */
export function videoText(title: string, description: string) {
  const body = description
    .split("\n")
    .filter(line => !/https?:\/\/|^\s*#|subscribe|follow us|patreon|sponsor/i.test(line))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
  return body ? `${title}\n${body}` : title;
}

export function tagText(name: string, description: string) {
  return description.trim() ? `${name.trim()}: ${description.trim()}` : name.trim();
}
