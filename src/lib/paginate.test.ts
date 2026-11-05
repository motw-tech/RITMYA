import { describe, expect, it } from "vitest";
import { chunk, fetchAll, inChunks } from "./paginate";

const rows = Array.from({ length: 2500 }, (_, i) => ({ id: i }));

describe("fetchAll", () => {
  it("pide páginas hasta agotar (más de 1000 filas)", async () => {
    const calls: [number, number][] = [];
    const all = await fetchAll(async (from, to) => {
      calls.push([from, to]);
      return { data: rows.slice(from, to + 1), error: null };
    });
    expect(all).toHaveLength(2500);
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("una sola petición si hay menos de una página", async () => {
    let n = 0;
    const all = await fetchAll(async (from, to) => {
      n++;
      return { data: rows.slice(from, Math.min(to + 1, 10)), error: null };
    });
    expect(all).toHaveLength(10);
    expect(n).toBe(1);
  });

  it("propaga el error", async () => {
    await expect(fetchAll(async () => ({ data: null, error: { message: "boom" } }))).rejects.toThrow("boom");
  });
});

describe("inChunks", () => {
  it("lotes de 200 sin repetidos ni vacíos", async () => {
    const ids = [...Array.from({ length: 450 }, (_, i) => `id${i}`), "id1", null, undefined, ""];
    expect(chunk(ids).map((c) => c.length)).toEqual([200, 200, 50]);
    const sizes: number[] = [];
    const out = await inChunks(ids, async (c) => {
      sizes.push(c.length);
      return { data: c.map((id) => ({ id })), error: null };
    });
    expect(sizes).toEqual([200, 200, 50]);
    expect(out).toHaveLength(450);
  });

  it("sin ids no consulta", async () => {
    let n = 0;
    expect(await inChunks([], async () => (n++, { data: [], error: null }))).toEqual([]);
    expect(n).toBe(0);
  });
});
