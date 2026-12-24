import { describe, it, assert, beforeAll } from "vitest";
import * as asn1js from "asn1js";
import * as pkijs from "./index";

const checkDate = new Date("2026-01-01T00:00:00Z");

const COMMON_NAME = "2.5.4.3";
const ORGANIZATION = "2.5.4.10";
const ORGANIZATIONAL_UNIT = "2.5.4.11";
const EMAIL_ADDRESS = "1.2.840.113549.1.9.1";

let serial = 1;

const attribute = (type: string, value: string) => new pkijs.AttributeTypeAndValue({ type, value: new asn1js.Utf8String({ value }) });
const o = (value: string) => attribute(ORGANIZATION, value);
const ou = (value: string) => attribute(ORGANIZATIONAL_UNIT, value);

/** An RDN: a common name, or the attributes of a multi-valued RDN */
type RDN = string | pkijs.AttributeTypeAndValue[];

/** Encodes a name with the RDNs in this order, e.g. `name("A", [o("Org"), ou("Unit")])` is CN=A, O=Org+OU=Unit */
const name = (...rdns: RDN[]) => {
  const sequence = new asn1js.Sequence({
    value: rdns.map((rdn) => new asn1js.Set({ value: (typeof rdn === "string" ? [attribute(COMMON_NAME, rdn)] : rdn).map((item) => item.toSchema()) })),
  });

  return new pkijs.RelativeDistinguishedNames({ schema: asn1js.fromBER(sequence.toBER()).result });
};

const dns = (value: string) => new pkijs.GeneralName({ type: 2, value });
const email = (value: string) => new pkijs.GeneralName({ type: 1, value });
const uri = (value: string) => new pkijs.GeneralName({ type: 6, value });
const ip = (...value: number[]) => new pkijs.GeneralName({ type: 7, value: new asn1js.OctetString({ valueHex: new Uint8Array(value).buffer }) });
const directory = (...rdns: RDN[]) => new pkijs.GeneralName({ type: 4, value: name(...rdns) });
const registeredID = (value: string) => new pkijs.GeneralName({ type: 8, value });

const subjectAltName = (altNames: pkijs.GeneralName[]) => new pkijs.Extension({ extnID: "2.5.29.17", critical: false, extnValue: new pkijs.AltName({ altNames }).toSchema().toBER(false) });

interface Constraints {
  permitted?: pkijs.GeneralName[];
  excluded?: pkijs.GeneralName[];
}

const nameConstraints = ({ permitted, excluded }: Constraints) => {
  const subtrees = (names: pkijs.GeneralName[]) => names.map((base) => new pkijs.GeneralSubtree({ base }));
  const value = new pkijs.NameConstraints({
    ...(permitted ? { permittedSubtrees: subtrees(permitted) } : {}),
    ...(excluded ? { excludedSubtrees: subtrees(excluded) } : {}),
  });

  return new pkijs.Extension({ extnID: "2.5.29.30", critical: true, extnValue: value.toSchema().toBER(false) });
};

describe("CertificateChainValidationEngine name constraints", () => {
  let keys: CryptoKeyPair[];

  beforeAll(async () => {
    const crypto = pkijs.getCrypto(true);
    const generateKey = () => crypto.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as Promise<CryptoKeyPair>;
    keys = await Promise.all([generateKey(), generateKey(), generateKey(), generateKey()]);
  });

  async function createCertificate(
    subject: pkijs.RelativeDistinguishedNames,
    issuer: pkijs.RelativeDistinguishedNames,
    key: number,
    issuerKey: number,
    ca: boolean,
    extensions: pkijs.Extension[] = [],
  ) {
    const certificate = new pkijs.Certificate();
    certificate.version = 2;
    certificate.serialNumber = new asn1js.Integer({ value: serial++ });
    certificate.issuer = issuer;
    certificate.subject = subject;
    certificate.notBefore.value = new Date("2025-01-01T00:00:00Z");
    certificate.notAfter.value = new Date("2027-01-01T00:00:00Z");
    certificate.extensions = [new pkijs.Extension({ extnID: "2.5.29.19", critical: true, extnValue: new pkijs.BasicConstraints({ cA: ca }).toSchema().toBER(false) }), ...extensions];
    await certificate.subjectPublicKeyInfo.importKey(keys[key].publicKey);
    await certificate.sign(keys[issuerKey].privateKey, "SHA-256");

    return new pkijs.Certificate({ schema: certificate.toSchema() });
  }

  /** Root -> CA 1 -> CA 2 -> end entity */
  async function verify(constraints: [Constraints?, Constraints?], altNames: pkijs.GeneralName[], subject = name("EE")) {
    const [first, second] = constraints.map((o) => (o ? [nameConstraints(o)] : []));
    const root = await createCertificate(name("Root"), name("Root"), 0, 0, true);
    const ca1 = await createCertificate(name("CA 1"), name("Root"), 1, 0, true, first);
    const ca2 = await createCertificate(name("CA 2"), name("CA 1"), 2, 1, true, second);
    const endEntity = await createCertificate(subject, name("CA 2"), 3, 2, false, altNames.length > 0 ? [subjectAltName(altNames)] : []);

    return new pkijs.CertificateChainValidationEngine({ trustedCerts: [root], certs: [ca1, ca2, endEntity], checkDate }).verify();
  }

  for (const [form, inside, constraint, outside, otherConstraint] of [
    ["dNSName", dns("a.good.example"), dns("good.example"), dns("a.bad.example"), dns("bad.example")],
    ["rfc822Name", email("me@good.example"), email("good.example"), email("me@bad.example"), email("bad.example")],
    ["uniformResourceIdentifier", uri("https://good.example/x"), uri("good.example"), uri("https://bad.example/x"), uri("bad.example")],
    ["iPAddress", ip(10, 0, 0, 1), ip(10, 0, 0, 0, 255, 0, 0, 0), ip(192, 168, 0, 1), ip(192, 168, 0, 0, 255, 255, 0, 0)],
  ] as const) {
    describe(form, () => {
      it("accepts a permitted name", async () => {
        const result = await verify([{ permitted: [constraint] }], [inside]);
        assert.isTrue(result.result, result.resultMessage);
      });

      for (const [order, names] of [
        ["permitted name first", [inside, outside]],
        ["permitted name last", [outside, inside]],
      ] as const) {
        it(`rejects two names of which one is not permitted (${order})`, async () => {
          const result = await verify([{ permitted: [constraint] }], [...names]);
          assert.isFalse(result.result);
          assert.equal(result.resultCode, 41);
        });

        it(`rejects two names of which one is excluded (${order})`, async () => {
          const result = await verify([{ excluded: [constraint] }], [...names]);
          assert.isFalse(result.result);
          assert.equal(result.resultCode, 42);
        });
      }

      it("rejects a name that only the CA further down permits", async () => {
        const result = await verify([{ permitted: [constraint] }, { permitted: [otherConstraint] }], [outside]);
        assert.isFalse(result.result);
        assert.equal(result.resultCode, 41);
      });

      it("accepts names that different subtrees of one CA permit", async () => {
        const result = await verify([{ permitted: [constraint, otherConstraint] }], [inside, outside]);
        assert.isTrue(result.result, result.resultMessage);
      });
    });
  }

  it("does not restrict names of other forms", async () => {
    const result = await verify([{ permitted: [dns("good.example")] }], [email("me@bad.example")]);
    assert.isTrue(result.result, result.resultMessage);
  });

  describe("directoryName", () => {
    it("checks the directory names of the SubjectAltName too", async () => {
      const constraints: Constraints = { permitted: [directory("A")] };
      const root = await createCertificate(name("Root"), name("Root"), 0, 0, true);
      const ca = await createCertificate(name("A", "CA"), name("Root"), 1, 0, true, [nameConstraints(constraints)]);
      const verifyNames = async (altNames: pkijs.GeneralName[]) => {
        const endEntity = await createCertificate(name("A", "EE"), name("A", "CA"), 2, 1, false, [subjectAltName(altNames)]);

        return new pkijs.CertificateChainValidationEngine({ trustedCerts: [root], certs: [ca, endEntity], checkDate }).verify();
      };

      const good = await verifyNames([directory("A", "x")]);
      assert.isTrue(good.result, good.resultMessage);
      const bad = await verifyNames([directory("A", "x"), directory("B")]);
      assert.isFalse(bad.result);
      assert.equal(bad.resultCode, 41);
    });

    it("compares from the start of the name", async () => {
      const result = await verify([{ excluded: [directory("A")] }], [], name("B", "A"));
      assert.isTrue(result.result, result.resultMessage);
    });

    it("accepts a certificate without a subject", async () => {
      const result = await verify([{ excluded: [directory("A")] }], [dns("a.example")], name());
      assert.isTrue(result.result, result.resultMessage);
    });

    // RDNs match in order, and the attributes of one RDN match in any order (RFC 5280, 7.1)
    for (const [title, constraint, names, inSubtree] of [
      ["a name with more RDNs", [[o("Org")]], [[o("Org")], [ou("Unit")]], true],
      ["the attributes of an RDN in any order", [[o("Org"), ou("Unit")]], [[ou("Unit"), o("Org")], "EE"], true],
      ["an RDN with more attributes", [[o("Org")]], [[o("Org"), ou("Unit")]], false],
      ["two RDNs against one multi-valued RDN", [[o("Org")], [ou("Unit")]], [[o("Org"), ou("Unit")]], false],
      ["a multi-valued RDN against two RDNs", [[o("Org"), ou("Unit")]], [[o("Org")], [ou("Unit")]], false],
      ["an RDN that repeats an attribute", [[o("Org"), o("Org")]], [[o("Org"), ou("Unit")]], false],
    ] as [string, RDN[], RDN[], boolean][]) {
      it(`${inSubtree ? "matches" : "does not match"} ${title} (permitted subject)`, async () => {
        const result = await verify([undefined, { permitted: [directory(...constraint)] }], [], name(...names));
        assert.equal(result.result, inSubtree, result.resultMessage);
        if (!inSubtree) assert.equal(result.resultCode, 41);
      });

      it(`${inSubtree ? "matches" : "does not match"} ${title} (excluded SubjectAltName)`, async () => {
        const result = await verify([undefined, { excluded: [directory(...constraint)] }], [directory(...names)]);
        assert.equal(result.result, !inSubtree, result.resultMessage);
        if (inSubtree) assert.equal(result.resultCode, 42);
      });
    }
  });

  /**
   * Root -> CA 1 -> CA 2 -> end entity. CA 2 has the issuer O=Org, OU=Unit and the subject O=Org+OU=Unit,
   * which have the same attributes in other RDNs
   */
  async function verifyDifferentRDNs(constraints: Constraints, altNames: pkijs.GeneralName[], ca1Name = name([o("Org")], [ou("Unit")]), ca2Name = name([o("Org"), ou("Unit")])) {
    const root = await createCertificate(name("Root"), name("Root"), 0, 0, true);
    const ca1 = await createCertificate(ca1Name, name("Root"), 1, 0, true, [nameConstraints(constraints)]);
    const ca2 = await createCertificate(ca2Name, ca1Name, 2, 1, true, [subjectAltName(altNames)]);
    const endEntity = await createCertificate(name("EE"), ca2Name, 3, 2, false, [subjectAltName([dns("good.example")])]);

    return new pkijs.CertificateChainValidationEngine({ trustedCerts: [root], certs: [ca1, ca2, endEntity], checkDate }).verify();
  }

  describe("certificate whose issuer and subject differ only in the RDNs", () => {
    it("is not self-issued, so its names are checked", async () => {
      const result = await verifyDifferentRDNs({ permitted: [dns("good.example")] }, [dns("bad.example")]);
      assert.isFalse(result.result);
      assert.equal(result.resultCode, 41);
    });

    it("is not self-issued when its issuer RDN repeats an attribute", async () => {
      const result = await verifyDifferentRDNs({ permitted: [dns("good.example")] }, [dns("bad.example")], name([o("Org"), o("Org")]), name([o("Org"), ou("Unit")]));
      assert.isFalse(result.result);
      assert.equal(result.resultCode, 41);
    });

    it("is not self-issued, so its unsupported name forms are checked", async () => {
      const result = await verifyDifferentRDNs({ permitted: [registeredID("1.2.3.4")] }, [registeredID("1.2.3.5")]);
      assert.isFalse(result.result);
      assert.equal(result.resultCode, 18);
    });
  });

  describe("e-mail address of the subject", () => {
    const subject = name("EE", [attribute(EMAIL_ADDRESS, "me@bad.example")]);

    it("must not be excluded when there is no SubjectAltName", async () => {
      const result = await verify([{ excluded: [email("bad.example")] }], [], subject);
      assert.isFalse(result.result);
      assert.equal(result.resultCode, 42);
    });

    it("must be permitted when there is no SubjectAltName", async () => {
      const result = await verify([{ permitted: [email("good.example")] }], [], subject);
      assert.isFalse(result.result);
      assert.equal(result.resultCode, 41);
    });
  });
});
