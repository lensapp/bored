import { createPublicKey, JsonWebKey, KeyObject } from "crypto";
import type { Algorithm } from "jsonwebtoken";

export type TrustedKey = {
  kid?: string;
  alg?: Algorithm;
  key: KeyObject;
  algorithms: Algorithm[];
};

type KeySetEntry = JsonWebKey & { kid?: unknown; alg?: string };

const rsaAlgorithms: Algorithm[] = ["RS256", "RS384", "RS512"];
const pssAlgorithms: Algorithm[] = ["PS256", "PS384", "PS512"];
const curveAlgorithms: Record<string, Algorithm> = {
  "prime256v1": "ES256",
  "secp384r1": "ES384",
  "secp521r1": "ES512"
};

function algorithmsFor(key: KeyObject): Algorithm[] {
  if (key.asymmetricKeyType === "rsa") return rsaAlgorithms;
  if (key.asymmetricKeyType === "rsa-pss") return pssAlgorithms;

  const curveAlgorithm = curveAlgorithms[key.asymmetricKeyDetails?.namedCurve || ""];

  if (key.asymmetricKeyType === "ec" && curveAlgorithm) return [curveAlgorithm];

  throw new Error(`unsupported key type: ${key.asymmetricKeyType}`);
}

function fromKeySetEntry(entry: KeySetEntry): TrustedKey {
  if (typeof entry.kid !== "string" || !entry.kid) {
    throw new Error("every key in the key set must have a kid");
  }

  const key = createPublicKey({ key: entry, format: "jwk" });
  const derived = algorithmsFor(key);
  const allowed = key.asymmetricKeyType === "rsa" ? [...derived, ...pssAlgorithms] : derived;
  const alg = entry.alg as Algorithm | undefined;

  if (alg && !allowed.includes(alg)) {
    throw new Error(`key ${entry.kid}: alg ${alg} does not match key type ${key.asymmetricKeyType}`);
  }

  return { kid: entry.kid, alg, key, algorithms: alg ? [alg] : derived };
}

function parseKeySet(keySet: string): TrustedKey[] {
  const { keys } = JSON.parse(keySet) ?? {};

  if (!Array.isArray(keys)) {
    throw new Error("key set must be a JWKS object with a keys array");
  }

  const trusted = keys.map(fromKeySetEntry);

  if (new Set(trusted.map(key => key.kid)).size !== trusted.length) {
    throw new Error("key set has duplicate kids");
  }

  return trusted;
}

/**
 * Keys the server trusts: the IdP public key (PEM) and an optional JWKS key set.
 * A token is verified with the key its kid names, or with the IdP public key
 * when it has no kid or the kid is not in the key set.
 */
export class TrustedKeys {
  private readonly defaultKey: TrustedKey;
  private readonly keysById: Map<string, TrustedKey>;

  constructor(publicKeyPem: string, keySet?: string) {
    const key = createPublicKey(publicKeyPem);

    this.defaultKey = { key, algorithms: algorithmsFor(key) };

    try {
      this.keysById = new Map(keySet ? parseKeySet(keySet).map(key => [key.kid as string, key]) : []);
    } catch (error) {
      throw new Error(`IDP_JWKS: ${(error as Error).message}`);
    }
  }

  keyFor(kid?: string): TrustedKey {
    return (kid && this.keysById.get(kid)) || this.defaultKey;
  }

  toJwks() {
    const keys = [...this.keysById.values(), this.defaultKey].map(({ kid, alg, key }) => ({
      ...key.export({ format: "jwk" }),
      ...(kid && { kid }),
      ...(alg && { alg }),
      use: "sig"
    }));

    return { keys };
  }
}
