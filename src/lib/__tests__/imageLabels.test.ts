import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, LABEL_COLORS, OTHER_LABEL, labelsFor } from "../imageLabels";

const names = (image: string, rules = DEFAULT_RULES) => labelsFor(image, rules).map((l) => l.label);

describe("labelsFor", () => {
  it("labels the default registries", () => {
    expect(names("879381281832.dkr.ecr.us-east-1.amazonaws.com/app:1")).toEqual(["kaya"]);
    expect(names("602401143452.dkr.ecr.us-east-1.amazonaws.com/eks/pause:3")).toEqual(["AWS"]);
  });
  it("falls back to a single other badge", () => {
    expect(labelsFor("nginx:1.27", DEFAULT_RULES)).toEqual([OTHER_LABEL]);
  });
  it("gives an image a badge for every matching rule, in rule order, with each rule's colour", () => {
    const rules = [
      { id: "1", match: "ecr", label: "ECR", color: "red" as const },
      { id: "2", match: "prod", label: "prod", color: "sky" as const },
      { id: "3", match: "nomatch", label: "never", color: "lime" as const },
    ];
    expect(labelsFor("x.ecr.y/prod/z", rules)).toEqual([
      { label: "ECR", badge: LABEL_COLORS.red.badge },
      { label: "prod", badge: LABEL_COLORS.sky.badge },
    ]);
  });
  it("shows a label shared by two rules once", () => {
    const rules = [
      { id: "1", match: "a", label: "same", color: "red" as const },
      { id: "2", match: "b", label: "same", color: "sky" as const },
    ];
    expect(names("ab", rules)).toEqual(["same"]);
  });
  it("ignores rules with empty text", () => {
    expect(labelsFor("nginx", [{ id: "1", match: "", label: "all", color: "red" as const }])).toEqual([OTHER_LABEL]);
  });
});
