import { assert, beforeAll, describe, it } from "vitest";
import * as asn1js from "asn1js";
import * as pkijs from "./index";
import * as utils from "../test/utils";

const data = new Uint8Array([1, 2, 3, 4, 5]).buffer;

describe("SignedData", () => {
  describe("signer identified by subjectKeyIdentifier", () => {
    let signer: utils.CertificateWithPrivateKey;
    let sha1KeyId: ArrayBuffer;
    let sha256KeyId: ArrayBuffer;

    beforeAll(async () => {
      const crypto = pkijs.getCrypto(true);
      signer = await utils.createSelfSignedCertificate("SHA-256", "ECDSA");
      const publicKey = signer.certificate.subjectPublicKeyInfo.subjectPublicKey.valueBlock.valueHexView as BufferSource;
      sha1KeyId = await crypto.digest("SHA-1", publicKey);
      // RFC 7093, Section 2, method 1
      sha256KeyId = (await crypto.digest("SHA-256", publicKey)).slice(0, 20);
    });

    async function certificateWithKeyId(keyId?: ArrayBuffer): Promise<pkijs.Certificate> {
      const certificate = pkijs.Certificate.fromBER(signer.certificate.toSchema().toBER());
      if (keyId) {
        certificate.extensions!.push(
          new pkijs.Extension({
            extnID: pkijs.id_SubjectKeyIdentifier,
            extnValue: new asn1js.OctetString({ valueHex: keyId }).toBER(),
          }),
        );
        await certificate.sign(signer.privateKey, "SHA-256");
      }

      return certificate;
    }

    async function verify(certificates: pkijs.Certificate[], keyId: ArrayBuffer) {
      const signedData = new pkijs.SignedData({
        version: 3,
        encapContentInfo: new pkijs.EncapsulatedContentInfo({
          eContentType: pkijs.id_ContentType_Data,
          eContent: new asn1js.OctetString({ valueHex: data }),
        }),
        signerInfos: [
          new pkijs.SignerInfo({
            version: 3,
            sid: new asn1js.Primitive({ idBlock: { tagClass: 3, tagNumber: 0 }, valueHex: keyId }),
          }),
        ],
        certificates,
      });
      await signedData.sign(signer.privateKey, 0, "SHA-256");
      const parsed = new pkijs.SignedData({ schema: asn1js.fromBER(signedData.toSchema(true).toBER()).result });

      return parsed.verify({ signer: 0, extendedMode: true });
    }

    it("matches a subjectKeyIdentifier extension that is not the SHA-1 hash of the key", async () => {
      const result = await verify([await certificateWithKeyId(sha256KeyId)], sha256KeyId);
      assert.isTrue(result.signatureVerified);
    });

    it("prefers the certificate with the matching extension", async () => {
      const result = await verify([await certificateWithKeyId(sha256KeyId), await certificateWithKeyId(sha1KeyId)], sha1KeyId);
      assert.deepEqual(result.signerCertificate?.extensions?.at(-1)?.parsedValue?.valueBlock.valueHex, sha1KeyId);
    });

    it("falls back to the SHA-1 hash of the key when no extension matches", async () => {
      for (const certificate of [await certificateWithKeyId(), await certificateWithKeyId(sha256KeyId)]) {
        const result = await verify([certificate], sha1KeyId);
        assert.isTrue(result.signatureVerified);
      }
    });

    it("rejects a key identifier that matches no certificate", async () => {
      let error: unknown;
      try {
        await verify([await certificateWithKeyId(sha256KeyId)], new Uint8Array(20).buffer);
      } catch (e) {
        error = e;
      }
      assert.instanceOf(error, pkijs.SignedDataVerifyError);
      assert.equal((error as pkijs.SignedDataVerifyError).code, 3);
    });
  });
});
