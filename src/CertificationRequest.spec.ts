import * as asn1js from "asn1js";
import { describe, expect, it } from "vitest";
import { AttributeTypeAndValue, CertificationRequest, getAlgorithmParameters, getCrypto } from "./index";

// Made by `openssl req -new -subj /CN=plain` with a P-256 key: its attributes [0] (a0 00) is empty
const OPENSSL_CSR =
  "3081ca30720201003010310e300c06035504030c05706c61696e3059301306072a8648ce3d020106082a8648ce3d03010703420004c45d2452cc018cd7720f279e9b2c8a4d2200449187ca170b998e691b85c36f7e009f8557c6aca4c9fafb90503d4a37546d8b27c60420abdddd07c38956df17c9a000300a06082a8648ce3d0403020348003045022100f6885083f598126a276da529af65c810c7f866232bac6fd3640d2c3e80f781a402206686db275da3a6e9dc1b5e25f3b129f14c2e4c9a66301516ad17515d4cb1a2a9";

describe("CertificationRequest", () => {
  it("encodes the mandatory empty attributes [0] when no attributes are set", async () => {
    const crypto = getCrypto(true);
    const algorithm = getAlgorithmParameters("ECDSA", "generateKey") as any;
    const { privateKey, publicKey } = (await crypto.generateKey(algorithm.algorithm, true, algorithm.usages)) as Required<CryptoKeyPair>;

    const csr = new CertificationRequest();
    csr.subject.typesAndValues.push(new AttributeTypeAndValue({ type: "2.5.4.3", value: new asn1js.Utf8String({ value: "example.com" }) }));
    await csr.subjectPublicKeyInfo.importKey(publicKey);
    await csr.sign(privateKey, "SHA-256");

    const der = csr.toSchema().toBER();
    const request = asn1js.fromBER(der).result as asn1js.Sequence;
    const info = (request.valueBlock.value[0] as asn1js.Sequence).valueBlock.value as asn1js.BaseBlock[];

    // version, subject, subjectPKInfo and attributes
    expect(info).toHaveLength(4);
    expect(info[3].idBlock.tagClass).toBe(3); // CONTEXT-SPECIFIC
    expect(info[3].idBlock.tagNumber).toBe(0); // [0]
    expect((info[3] as asn1js.Constructed).valueBlock.value).toHaveLength(0);
    expect(await CertificationRequest.fromBER(der).verify()).toBe(true);
  });

  it("keeps the empty attributes [0] of a parsed request when it is encoded again", () => {
    const csr = CertificationRequest.fromBER(Buffer.from(OPENSSL_CSR, "hex"));

    expect(Buffer.from(csr.toSchema(true).toBER()).toString("hex")).toBe(OPENSSL_CSR);
  });
});
