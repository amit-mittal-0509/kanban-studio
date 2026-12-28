import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const schema = JSON.parse(readFileSync(new URL("./kanban-schema.json", import.meta.url)));
const sample = JSON.parse(readFileSync(new URL("./kanban-example.json", import.meta.url)));

assert.equal(schema["$schema"], "https://json-schema.org/draft/2020-12/schema");
assert.deepEqual(Object.keys(sample).sort(), ["board", "user"]);
assert.deepEqual(Object.keys(sample.user).sort(), ["id", "username"]);
assert.deepEqual(
  Object.keys(sample.board).sort(),
  ["cards", "columns", "id", "userId", "version"],
);
assert.equal(sample.board.userId, sample.user.id);
assert.ok(Number.isInteger(sample.board.version) && sample.board.version >= 0);
assert.ok(sample.board.columns.length > 0);

const columnIds = new Set();
sample.board.columns.forEach((column, position) => {
  assert.deepEqual(Object.keys(column).sort(), ["id", "position", "title"]);
  assert.ok(column.id && column.title);
  assert.equal(column.position, position);
  assert.ok(!columnIds.has(column.id));
  columnIds.add(column.id);
});

const cardIds = new Set();
const cardPositions = new Set();
sample.board.cards.forEach((card) => {
  assert.deepEqual(Object.keys(card).sort(), ["columnId", "details", "id", "position", "title"]);
  assert.ok(columnIds.has(card.columnId));
  assert.ok(card.id && card.title);
  assert.ok(Number.isInteger(card.position) && card.position >= 0);
  assert.ok(!cardIds.has(card.id));
  const placement = `${card.columnId}:${card.position}`;
  assert.ok(!cardPositions.has(placement));
  cardIds.add(card.id);
  cardPositions.add(placement);
});

console.log("Kanban schema example checks passed.");
