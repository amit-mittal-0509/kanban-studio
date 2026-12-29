import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const schema = JSON.parse(readFileSync(new URL("./kanban-schema.json", import.meta.url)));
const sample = JSON.parse(readFileSync(new URL("./kanban-example.json", import.meta.url)));

assert.equal(schema["$schema"], "https://json-schema.org/draft/2020-12/schema");
assert.deepEqual(Object.keys(sample).sort(), [...schema.required].sort());
assert.ok(Number.isInteger(sample.version) && sample.version >= 0);
assert.ok(schema.properties.role.enum.includes(sample.role));
assert.ok(sample.columns.length > 0);

const columnIds = new Set();
sample.columns.forEach((column, position) => {
  assert.deepEqual(Object.keys(column).sort(), [...schema.$defs.column.required].sort());
  assert.ok(column.id && column.title);
  assert.equal(column.position, position);
  assert.ok(!columnIds.has(column.id));
  columnIds.add(column.id);
});

const cardIds = new Set();
const cardPositions = new Set();
sample.cards.forEach((card) => {
  assert.deepEqual(Object.keys(card).sort(), [...schema.$defs.card.required].sort());
  assert.ok(columnIds.has(card.columnId));
  assert.ok(card.id && card.title);
  assert.ok(Number.isInteger(card.position) && card.position >= 0);
  assert.ok(schema.$defs.card.properties.priority.enum.includes(card.priority));
  assert.ok(card.dueDate === null || /^\d{4}-\d{2}-\d{2}$/.test(card.dueDate));
  assert.ok(!cardIds.has(card.id));
  const placement = `${card.columnId}:${card.position}`;
  assert.ok(!cardPositions.has(placement));
  cardIds.add(card.id);
  cardPositions.add(placement);
});

console.log("Kanban schema example checks passed.");
