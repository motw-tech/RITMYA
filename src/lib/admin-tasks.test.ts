import { describe, expect, it } from "vitest";
import { placeTask, positionBetween, type AdminTask } from "./admin-tasks";

const t = (id: string, status: AdminTask["status"], position: number): AdminTask => ({ id, title: id, notes: null, status, position, assignee: null });

describe("positionBetween", () => {
  it("columna vacía, principio, final y en medio", () => {
    expect(positionBetween(null, null)).toBe(1);
    expect(positionBetween(null, 3)).toBe(2);
    expect(positionBetween(3, null)).toBe(4);
    expect(positionBetween(1, 2)).toBe(1.5);
  });
});

describe("placeTask", () => {
  const tasks = [t("a", "backlog", 1), t("b", "backlog", 2), t("c", "backlog", 3), t("d", "doing", 1)];
  it("a otra columna, al final o delante de una tarjeta", () => {
    expect(placeTask(tasks, "a", "doing", null)).toBe(2);
    expect(placeTask(tasks, "a", "doing", "d")).toBe(0);
    expect(placeTask(tasks, "d", "later", null)).toBe(1);
  });
  it("dentro de la misma columna", () => {
    expect(placeTask(tasks, "c", "backlog", "a")).toBe(0);
    expect(placeTask(tasks, "a", "backlog", "c")).toBe(2.5);
    expect(placeTask(tasks, "a", "backlog", null)).toBe(4);
  });
  it("soltar en el mismo sitio no cambia nada", () => {
    expect(placeTask(tasks, "a", "backlog", "b")).toBeNull();
    expect(placeTask(tasks, "c", "backlog", null)).toBeNull();
  });
});
