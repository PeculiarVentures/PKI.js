import { describe, expect, it } from "vitest";
import { Attribute } from "./index";

// SEQUENCE { OID 1.2.840.113549.1.9.14 (extensionRequest), SET {} }
const EMPTY_VALUES_ATTRIBUTE = "300d06092a864886f70d01090e3100";

describe("Attribute", () => {
  it("parses an empty values SET as an empty array", () => {
    const attribute = Attribute.fromBER(Buffer.from(EMPTY_VALUES_ATTRIBUTE, "hex"));

    expect(attribute.type).toBe("1.2.840.113549.1.9.14");
    expect(attribute.values).toEqual([]);
    expect(attribute.toJSON()).toEqual({ type: "1.2.840.113549.1.9.14", values: [] });
    expect(Buffer.from(attribute.toSchema().toBER()).toString("hex")).toBe(EMPTY_VALUES_ATTRIBUTE);
  });
});
