import { generateKeyPairSync } from "crypto";
import { TrustedKeys } from "../trusted-keys";

describe("TrustedKeys", () => {
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const ec = generateKeyPairSync("ec", { namedCurve: "P-521" });
  const pss = generateKeyPairSync("rsa-pss", { modulusLength: 2048 });

  it.each(["pkcs1", "spki"] as const)("loads a %s PEM", (type) => {
    const keys = new TrustedKeys(rsa.publicKey.export({ type, format: "pem" }).toString());

    expect(keys.keyFor().algorithms).toEqual(["RS256", "RS384", "RS512"]);
  });

  it("takes the JWK alg, or derives it from the key when there is none", () => {
    const keys = new TrustedKeys(
      rsa.publicKey.export({ type: "spki", format: "pem" }).toString(),
      JSON.stringify({ keys: [
        { ...ec.publicKey.export({ format: "jwk" }), kid: "ec" },
        { ...rsa.publicKey.export({ format: "jwk" }), kid: "rsa", alg: "PS256" }
      ] })
    );

    expect(keys.keyFor("ec").algorithms).toEqual(["ES512"]);
    expect(keys.keyFor("rsa").algorithms).toEqual(["PS256"]);
  });

  it("derives PS algorithms for an RSA-PSS PEM", () => {
    const keys = new TrustedKeys(pss.publicKey.export({ type: "spki", format: "pem" }).toString());

    expect(keys.keyFor().algorithms).toEqual(["PS256", "PS384", "PS512"]);
  });

  it("serves only public key material", () => {
    const keys = new TrustedKeys(
      rsa.publicKey.export({ type: "spki", format: "pem" }).toString(),
      JSON.stringify({ keys: [{ ...ec.privateKey.export({ format: "jwk" }), kid: "ec" }] })
    );

    expect(keys.toJwks().keys[0]).not.toHaveProperty("d");
  });

  it.each([
    ["a key without kid", JSON.stringify({ keys: [ec.publicKey.export({ format: "jwk" })] })],
    ["a value without keys", JSON.stringify([])],
    ["invalid JSON", "not json"],
    ["null", "null"],
    ["a non-string kid", JSON.stringify({ keys: [{ ...ec.publicKey.export({ format: "jwk" }), kid: 5 }] })],
    ["duplicate kids", JSON.stringify({ keys: [
      { ...ec.publicKey.export({ format: "jwk" }), kid: "a" },
      { ...rsa.publicKey.export({ format: "jwk" }), kid: "a" }
    ] })],
    ...["HS256", "none", "ES256"].map(alg => [`alg ${alg} on an RSA key`, JSON.stringify({ keys: [{ ...rsa.publicKey.export({ format: "jwk" }), kid: "a", alg }] })])
  ])("rejects a key set with %s", (_, keySet) => {
    expect(() => new TrustedKeys(rsa.publicKey.export({ type: "spki", format: "pem" }).toString(), keySet)).toThrow(/^IDP_JWKS: /);
  });
});
