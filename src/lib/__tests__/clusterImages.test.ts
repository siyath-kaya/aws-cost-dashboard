import { describe, expect, it } from "vitest";
import { extractImages } from "../clusterImagesService";

const dep = (namespace: string, name: string, containers: [string, string][], init: [string, string][] = []) => ({
  metadata: { namespace, name },
  spec: { template: { spec: { containers: containers.map(([n, i]) => ({ name: n, image: i })), initContainers: init.map(([n, i]) => ({ name: n, image: i })) } } },
});

describe("extractImages", () => {
  it("returns one row per container, init containers included, sorted", () => {
    const rows = extractImages({
      items: [
        dep("prod", "web", [["app", "web:2"], ["proxy", "envoy:1"]], [["migrate", "web:2"]]),
        dep("dev", "api", [["app", "api:1"]]),
      ],
    });
    expect(rows).toEqual([
      { namespace: "dev", deployment: "api", container: "app", image: "api:1" },
      { namespace: "prod", deployment: "web", container: "app", image: "web:2" },
      { namespace: "prod", deployment: "web", container: "migrate", image: "web:2" },
      { namespace: "prod", deployment: "web", container: "proxy", image: "envoy:1" },
    ]);
  });

  it("drops duplicate rows", () => {
    const d = dep("a", "b", [["c", "i:1"]]);
    expect(extractImages({ items: [d, d] })).toHaveLength(1);
  });

  it("sorts by plain string comparison like Python (uppercase before lowercase)", () => {
    const rows = extractImages({ items: [dep("a", "b", [["c", "z"]]), dep("A", "b", [["c", "z"]])] });
    expect(rows.map((r) => r.namespace)).toEqual(["A", "a"]);
  });

  it("copes with an empty list and incomplete entries", () => {
    expect(extractImages({})).toEqual([]);
    expect(extractImages({ items: [{ metadata: { name: "x" } }] })).toEqual([]);
  });
});
